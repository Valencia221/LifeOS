use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::commands::auth::DbState;
use crate::commands::{expect_row, with_conn};
use crate::error::AppError;
use crate::recur::next_date;

#[derive(Debug, Serialize)]
pub struct Task {
    pub id: String,
    pub title: String,
    pub description: Option<String>,
    pub due_date: Option<String>,
    pub due_time: Option<String>,
    pub status: String,
    pub priority: String,
    pub note_id: Option<String>,
    pub recurrence: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
pub struct TaskInput {
    pub id: Option<String>,
    pub title: String,
    pub description: Option<String>,
    pub due_date: Option<String>,
    pub due_time: Option<String>,
    pub status: String,
    pub priority: String,
    pub note_id: Option<String>,
    pub recurrence: Option<String>,
}

const COLS: &str = "id, title, description, due_date, due_time, status, priority, note_id, recurrence";

fn row_to_task(r: &rusqlite::Row) -> rusqlite::Result<Task> {
    Ok(Task {
        id: r.get(0)?,
        title: r.get(1)?,
        description: r.get(2)?,
        due_date: r.get(3)?,
        due_time: r.get(4)?,
        status: r.get(5)?,
        priority: r.get(6)?,
        note_id: r.get(7)?,
        recurrence: r.get(8)?,
    })
}

fn find(conn: &Connection, id: &str) -> Result<Task, AppError> {
    Ok(conn.query_row(&format!("SELECT {COLS} FROM tasks WHERE id = ?1"), [id], row_to_task)?)
}

pub fn list(conn: &Connection) -> Result<Vec<Task>, AppError> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM tasks WHERE is_deleted = 0 ORDER BY due_date IS NULL, due_date, due_time"
    ))?;
    let tasks = stmt.query_map([], row_to_task)?.collect::<Result<Vec<_>, _>>()?;
    Ok(tasks)
}

/// Crea (sin `id`) o actualiza.
pub fn save(conn: &Connection, task: TaskInput) -> Result<Task, AppError> {
    let tx = conn.unchecked_transaction()?;
    let id = match &task.id {
        None => {
            let id = Uuid::new_v4().to_string();
            tx.execute(
                "INSERT INTO tasks(id, title, description, due_date, due_time, status, priority, note_id, recurrence, anchor_day)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, CAST(substr(?4, 9, 2) AS INTEGER))",
                rusqlite::params![id, task.title, task.description, task.due_date, task.due_time,
                    task.status, task.priority, task.note_id, task.recurrence],
            )?;
            id
        }
        Some(id) => {
            let changed = tx.execute(
                "UPDATE tasks SET title=?1, description=?2, due_date=?3, due_time=?4, status=?5, priority=?6,
                   note_id=?7, recurrence=?8,
                   anchor_day = CASE WHEN due_date IS ?3 THEN anchor_day ELSE CAST(substr(?3, 9, 2) AS INTEGER) END
                 WHERE id=?9 AND is_deleted=0",
                rusqlite::params![task.title, task.description, task.due_date, task.due_time, task.status,
                    task.priority, task.note_id, task.recurrence, id],
            )?;
            expect_row(changed, id)?;
            id.clone()
        }
    };
    roll(&tx, &id)?;
    let saved = find(&tx, &id)?;
    tx.commit()?;
    Ok(saved)
}

pub fn set_status(conn: &Connection, id: &str, status: &str) -> Result<(), AppError> {
    let tx = conn.unchecked_transaction()?;
    let changed = tx.execute("UPDATE tasks SET status=?1 WHERE id=?2 AND is_deleted=0", [status, id])?;
    expect_row(changed, id)?;
    roll(&tx, id)?;
    tx.commit()?;
    Ok(())
}

/// Al completar una tarea recurrente nace la siguiente, y la serie pasa a ella.
fn roll(conn: &Connection, id: &str) -> Result<(), AppError> {
    let task = find(conn, id)?;
    let (Some(freq), Some(due), "done") = (&task.recurrence, &task.due_date, task.status.as_str()) else {
        return Ok(());
    };
    let anchor: Option<u32> = conn.query_row("SELECT anchor_day FROM tasks WHERE id=?1", [id], |r| r.get(0))?;
    let Some(next) = next_date(due, freq, anchor) else { return Ok(()) };
    conn.execute(
        "INSERT INTO tasks(id, title, description, due_date, due_time, status, priority, note_id, recurrence, anchor_day)
         SELECT ?1, title, description, ?2, due_time, 'pending', priority, note_id, recurrence, anchor_day
         FROM tasks WHERE id=?3",
        [&Uuid::new_v4().to_string(), &next, id],
    )?;
    conn.execute("UPDATE tasks SET recurrence=NULL WHERE id=?1", [id])?;
    Ok(())
}

#[tauri::command]
pub async fn get_tasks(state: State<'_, DbState>) -> Result<Vec<Task>, AppError> {
    with_conn(&state, list).await
}

#[tauri::command]
pub async fn save_task(task: TaskInput, state: State<'_, DbState>) -> Result<Task, AppError> {
    with_conn(&state, move |c| save(c, task)).await
}

#[tauri::command]
pub async fn update_task_status(id: String, status: String, state: State<'_, DbState>) -> Result<(), AppError> {
    with_conn(&state, move |c| set_status(c, &id, &status)).await
}

#[tauri::command]
pub async fn delete_task(id: String, state: State<'_, DbState>) -> Result<(), AppError> {
    with_conn(&state, move |conn| {
        let changed = conn.execute("UPDATE tasks SET is_deleted=1 WHERE id=?1 AND is_deleted=0", [&id])?;
        expect_row(changed, &id)
    })
    .await
}
