use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::commands::auth::DbState;
use crate::commands::{expect_row, with_conn};
use crate::error::AppError;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Note {
    pub id: String,
    pub title: String,
    pub content_md: String,
    pub content_json: Option<String>,
    pub tags: Vec<String>,
    pub is_deleted: bool,
    pub created_at: String,
    pub updated_at: String,
    pub pinned: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct NotePreview {
    pub id: String,
    pub title: String,
    pub snippet: String,
    pub updated_at: String,
}

#[derive(Debug, Default, Deserialize)]
pub struct NoteInput {
    pub id: Option<String>,
    pub title: String,
    pub content_md: String,
    pub content_json: Option<String>,
    pub tags: Vec<String>,
}

const SELECT: &str = "SELECT id, title, content_md, content_json, tags, is_deleted, created_at, updated_at, pinned
                      FROM notes WHERE is_deleted = 0";

fn row_to_note(r: &rusqlite::Row) -> rusqlite::Result<Note> {
    let tags: String = r.get(4)?;
    Ok(Note {
        id: r.get(0)?,
        title: r.get(1)?,
        content_md: r.get(2)?,
        content_json: r.get(3)?,
        tags: serde_json::from_str(&tags).unwrap_or_default(),
        is_deleted: r.get::<_, i32>(5)? != 0,
        created_at: r.get(6)?,
        updated_at: r.get(7)?,
        pinned: r.get::<_, i32>(8)? != 0,
    })
}

pub fn find(conn: &rusqlite::Connection, id: &str) -> Result<Note, AppError> {
    conn.query_row(&format!("{SELECT} AND id = ?1"), [id], row_to_note)
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => AppError::NotFound(id.to_string()),
            e => e.into(),
        })
}

/// Cada palabra va como literal con prefijo, para que el usuario no inyecte sintaxis FTS5.
fn to_fts_query(input: &str) -> String {
    input
        .split_whitespace()
        .map(|w| format!("\"{}\"*", w.replace('"', "\"\"")))
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn list(conn: &rusqlite::Connection) -> Result<Vec<Note>, AppError> {
    let mut stmt = conn.prepare(&format!("{SELECT} ORDER BY updated_at DESC"))?;
    let notes = stmt.query_map([], row_to_note)?.collect::<Result<Vec<_>, _>>()?;
    Ok(notes)
}

pub fn save(conn: &rusqlite::Connection, note: NoteInput) -> Result<Note, AppError> {
    let id = note.id.unwrap_or_else(|| Uuid::new_v4().to_string());
    let tags = serde_json::to_string(&note.tags)?;
    // Un guardado tardío no debe modificar una nota ya borrada.
    let changed = conn.execute(
        "INSERT INTO notes(id, title, content_md, content_json, tags)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET
           title        = excluded.title,
           content_md   = excluded.content_md,
           content_json = excluded.content_json,
           tags         = excluded.tags
         WHERE notes.is_deleted = 0",
        rusqlite::params![id, note.title, note.content_md, note.content_json, tags],
    )?;
    expect_row(changed, &id)?;
    find(conn, &id)
}

#[tauri::command]
pub async fn get_notes(state: State<'_, DbState>) -> Result<Vec<Note>, AppError> {
    with_conn(&state, list).await
}

#[tauri::command]
pub async fn save_note(note: NoteInput, state: State<'_, DbState>) -> Result<Note, AppError> {
    with_conn(&state, move |c| save(c, note)).await
}

#[tauri::command]
pub async fn set_pinned(id: String, pinned: bool, state: State<'_, DbState>) -> Result<(), AppError> {
    with_conn(&state, move |conn| {
        let changed = conn.execute("UPDATE notes SET pinned=?1 WHERE id=?2 AND is_deleted=0", rusqlite::params![pinned, id])?;
        expect_row(changed, &id)
    })
    .await
}

#[tauri::command]
pub async fn delete_note(id: String, state: State<'_, DbState>) -> Result<(), AppError> {
    with_conn(&state, move |conn| {
        let changed = conn.execute("UPDATE notes SET is_deleted = 1 WHERE id = ?1 AND is_deleted = 0", [&id])?;
        expect_row(changed, &id)
    })
    .await
}

pub fn search(conn: &rusqlite::Connection, query: &str) -> Result<Vec<NotePreview>, AppError> {
    let query = to_fts_query(query);
    if query.is_empty() {
        return Ok(vec![]);
    }
    // Las coincidencias se marcan con \u{2} y \u{3}: la interfaz las resalta sin usar HTML.
    let mut stmt = conn.prepare(
        "SELECT n.id, n.title, snippet(notes_fts, 2, char(2), char(3), '…', 12), n.updated_at
         FROM notes_fts
         JOIN notes n ON notes_fts.note_id = n.id
         WHERE notes_fts MATCH ?1 AND n.is_deleted = 0
         ORDER BY n.updated_at DESC
         LIMIT 50",
    )?;
    let previews = stmt
        .query_map([&query], |r| {
            Ok(NotePreview { id: r.get(0)?, title: r.get(1)?, snippet: r.get(2)?, updated_at: r.get(3)? })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(previews)
}

#[tauri::command]
pub async fn search_notes(query: String, state: State<'_, DbState>) -> Result<Vec<NotePreview>, AppError> {
    with_conn(&state, move |c| search(c, &query)).await
}

#[cfg(test)]
mod tests {
    use super::to_fts_query;

    #[test]
    fn search_accepts_any_text() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::db::run_migrations(&conn).unwrap();
        conn.execute("INSERT INTO notes(id, title, content_md) VALUES ('n', 'C++ avanzado', 'x')", []).unwrap();
        let hits = |q: &str| -> i64 {
            conn.query_row("SELECT count(*) FROM notes_fts WHERE notes_fts MATCH ?1", [to_fts_query(q)], |r| r.get(0))
                .unwrap()
        };
        assert_eq!(hits("avanz"), 1);
        for raro in ["\"", "a-b", "C++", "(", "NOT"] {
            hits(raro);
        }
    }
}
