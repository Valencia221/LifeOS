//! Papelera, ajustes guardados, respaldos, importación y exportación.
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::{DialogExt, FilePath};
use zeroize::Zeroizing;

use crate::commands::auth::{db_path, key_for, salt_path, DbState};
use crate::commands::{blocking, expect_row, finance, notes, tasks, with_conn};
use crate::db::open_checked;
use crate::error::AppError;

#[derive(Serialize)]
pub struct TrashItem {
    pub kind: String,
    pub id: String,
    pub title: String,
    pub deleted_at: String,
}

#[derive(Serialize)]
pub struct Links {
    pub tasks: Vec<(String, String)>,
    pub transactions: Vec<(String, String)>,
}

// ── Papelera ──────────────────────────────────────────────

fn table(kind: &str) -> Result<&'static str, AppError> {
    match kind {
        "note" => Ok("notes"),
        "task" => Ok("tasks"),
        "transaction" => Ok("transactions"),
        _ => Err(AppError::Internal("tipo desconocido".into())),
    }
}

pub fn trash(conn: &Connection) -> Result<Vec<TrashItem>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT 'note', id, title, updated_at FROM notes WHERE is_deleted=1
         UNION ALL SELECT 'task', id, title, updated_at FROM tasks WHERE is_deleted=1
         UNION ALL SELECT 'transaction', id, category || ' · ' || date || ' · ' || amount, updated_at
                   FROM transactions WHERE is_deleted=1
         ORDER BY 4 DESC",
    )?;
    let items = stmt
        .query_map([], |r| Ok(TrashItem { kind: r.get(0)?, id: r.get(1)?, title: r.get(2)?, deleted_at: r.get(3)? }))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(items)
}

pub fn restore(conn: &Connection, kind: &str, id: &str) -> Result<(), AppError> {
    let sql = format!("UPDATE {} SET is_deleted=0 WHERE id=?1 AND is_deleted=1", table(kind)?);
    expect_row(conn.execute(&sql, [id])?, id)
}

/// Borrado definitivo. Solo de lo que ya está en la papelera.
pub fn purge(conn: &Connection, kind: &str, id: &str) -> Result<(), AppError> {
    let tx = conn.unchecked_transaction()?;
    if kind == "note" {
        for t in ["tasks", "transactions"] {
            tx.execute(
                &format!("UPDATE {t} SET note_id=NULL WHERE note_id IN (SELECT id FROM notes WHERE id=?1 AND is_deleted=1)"),
                [id],
            )?;
        }
    }
    // En las notas, el trigger de borrado limpia también el índice de búsqueda.
    let sql = format!("DELETE FROM {} WHERE id=?1 AND is_deleted=1", table(kind)?);
    expect_row(tx.execute(&sql, [id])?, id)?;
    tx.commit()?;
    Ok(())
}

pub fn purge_all(conn: &Connection) -> Result<(), AppError> {
    for item in trash(conn)? {
        purge(conn, &item.kind, &item.id)?;
    }
    Ok(())
}

// ── Ajustes guardados en la base (viajan con los respaldos) ──

fn config(conn: &Connection, key: &str) -> Result<Option<String>, AppError> {
    Ok(conn.query_row("SELECT value FROM app_config WHERE key=?1", [key], |r| r.get(0)).optional()?)
}

fn put_config(conn: &Connection, key: &str, value: &str) -> Result<(), AppError> {
    conn.execute("INSERT OR REPLACE INTO app_config(key,value) VALUES (?1,?2)", [key, value])?;
    Ok(())
}

pub fn links(conn: &Connection, note_id: &str) -> Result<Links, AppError> {
    let pairs = |sql: &str| -> Result<Vec<(String, String)>, AppError> {
        let mut stmt = conn.prepare(sql)?;
        let rows = stmt.query_map([note_id], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()?;
        Ok(rows)
    };
    Ok(Links {
        tasks: pairs("SELECT id, title FROM tasks WHERE note_id=?1 AND is_deleted=0 ORDER BY due_date")?,
        transactions: pairs(
            "SELECT id, category || ' · ' || date || ' · ' || amount FROM transactions
             WHERE note_id=?1 AND is_deleted=0 ORDER BY date DESC",
        )?,
    })
}

// ── Respaldos ─────────────────────────────────────────────

/// Copia cifrada (misma contraseña) más su salt, en `target` y `target.salt.json`.
pub fn write_backup(conn: &Connection, salt: &Path, target: &Path) -> Result<(), AppError> {
    // Se escribe aparte y se renombra: si falla, la copia anterior sigue intacta.
    let tmp = target.with_extension("tmp");
    let _ = fs::remove_file(&tmp);
    let written = conn
        .execute("VACUUM INTO ?1", [tmp.to_string_lossy()])
        .map_err(AppError::from)
        .and_then(|_| Ok(fs::rename(&tmp, target)?))
        .and_then(|_| Ok(fs::copy(salt, target.with_extension("salt.json"))?));
    if written.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    written.map(|_| ())
}

const AUTO_PREFIX: &str = "lifeos-auto-";

/// Si toca según la frecuencia configurada, crea una copia y conserva las últimas N.
pub fn auto_backup(conn: &Connection, salt: &Path, now: chrono::NaiveDateTime) -> Result<Option<PathBuf>, AppError> {
    let every = match config(conn, "backup_freq")?.as_deref() {
        Some("daily") => 1,
        Some("weekly") => 7,
        _ => return Ok(None),
    };
    let Some(dir) = config(conn, "backup_dir")?.map(PathBuf::from) else { return Ok(None) };
    let last = config(conn, "last_backup")?
        .and_then(|d| chrono::NaiveDate::parse_from_str(&d, "%Y-%m-%d").ok());
    if last.is_some_and(|d| (now.date() - d).num_days() < every) {
        return Ok(None);
    }
    if !dir.is_dir() {
        return Err(AppError::Io("la carpeta de respaldos no está disponible".into()));
    }
    let target = dir.join(format!("{AUTO_PREFIX}{}.db", now.format("%Y%m%d-%H%M%S")));
    write_backup(conn, salt, &target)?;
    put_config(conn, "last_backup", &now.date().to_string())?;

    // Rotación: solo se tocan archivos creados por esta función.
    let keep = config(conn, "backup_keep")?.and_then(|k| k.parse::<usize>().ok()).unwrap_or(7).clamp(1, 100);
    let mut copies: Vec<PathBuf> = fs::read_dir(&dir)?
        .filter_map(|e| Some(e.ok()?.path()))
        .filter(|p| {
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
            name.starts_with(AUTO_PREFIX) && name.ends_with(".db")
        })
        .collect();
    copies.sort();
    for old in copies.iter().take(copies.len().saturating_sub(keep)) {
        fs::remove_file(old)?;
        let _ = fs::remove_file(old.with_extension("salt.json"));
    }
    Ok(Some(target))
}

/// Reemplaza la base actual por una copia, tras comprobar que la contraseña la abre.
/// No debe haber conexiones abiertas sobre `db`.
pub fn restore_files(backup: &Path, password: &str, db: &Path, salt: &Path) -> Result<(), AppError> {
    let backup_salt = backup.with_extension("salt.json");
    let key = key_for(&backup_salt, password)?;
    drop(open_checked(backup, &key)?);
    let (new_db, new_salt) = (db.with_extension("new"), salt.with_extension("new"));
    fs::copy(backup, &new_db)?;
    fs::copy(&backup_salt, &new_salt)?;
    for stale in [db.with_extension("db-wal"), db.with_extension("db-shm")] {
        let _ = fs::remove_file(stale);
    }
    fs::rename(&new_db, db)?;
    fs::rename(&new_salt, salt)?;
    Ok(())
}

// ── Exportar / importar ───────────────────────────────────

fn file_name(title: &str, id: &str) -> String {
    let clean: String = title
        .chars()
        .map(|c| if c.is_alphanumeric() || matches!(c, ' ' | '-' | '_') { c } else { '_' })
        .take(60)
        .collect();
    let short: String = id.chars().take(8).collect();
    format!("{}-{short}.md", clean.trim())
}

/// Todo en texto claro dentro de `dir` (que no debe existir).
pub fn export_into(conn: &Connection, dir: &Path) -> Result<(), AppError> {
    fs::create_dir(dir)?;
    fs::create_dir(dir.join("notas"))?;
    for n in notes::list(conn)? {
        let tags = n.tags.iter().map(|t| format!("#{t}")).collect::<Vec<_>>().join(" ");
        let text = format!("# {}\n{tags}\n\n{}\n", n.title, n.content_md);
        fs::write(dir.join("notas").join(file_name(&n.title, &n.id)), text)?;
    }
    fs::write(dir.join("tareas.json"), serde_json::to_string_pretty(&tasks::list(conn)?)?)?;
    let mut stmt = conn.prepare("SELECT DISTINCT substr(date,1,7) FROM transactions WHERE is_deleted=0 ORDER BY 1")?;
    let months = stmt.query_map([], |r| r.get::<_, String>(0))?.collect::<Result<Vec<_>, _>>()?;
    let mut all = vec![];
    for m in months {
        all.extend(finance::month_rows(conn, &m)?);
    }
    fs::create_dir(dir.join("facturas"))?;
    for tx in all.iter().filter(|t| t.receipt_count > 0) {
        for (i, image) in finance::receipts(conn, &tx.id)?.iter().enumerate() {
            let Some((head, data)) = image.split_once(";base64,") else { continue };
            let ext = head.rsplit('/').next().unwrap_or("webp");
            let bytes = B64.decode(data).map_err(|e| AppError::Internal(e.to_string()))?;
            // El id es el mismo de la columna `id` del CSV.
            fs::write(dir.join("facturas").join(format!("{}-{}-{}.{ext}", tx.date, tx.id, i + 1)), bytes)?;
        }
    }
    fs::write(dir.join("transacciones.csv"), finance::to_csv(&all))?;
    Ok(())
}

fn path_of(picked: FilePath) -> Result<PathBuf, AppError> {
    picked.into_path().map_err(|e| AppError::Io(e.to_string()))
}

fn stamp() -> String {
    chrono::Local::now().format("%Y%m%d-%H%M%S").to_string()
}

// ── Comandos ──────────────────────────────────────────────

#[tauri::command]
pub async fn list_trash(state: State<'_, DbState>) -> Result<Vec<TrashItem>, AppError> {
    with_conn(&state, trash).await
}

#[tauri::command]
pub async fn restore_item(kind: String, id: String, state: State<'_, DbState>) -> Result<(), AppError> {
    with_conn(&state, move |c| restore(c, &kind, &id)).await
}

#[tauri::command]
pub async fn purge_item(kind: String, id: String, state: State<'_, DbState>) -> Result<(), AppError> {
    with_conn(&state, move |c| purge(c, &kind, &id)).await
}

#[tauri::command]
pub async fn empty_trash(state: State<'_, DbState>) -> Result<(), AppError> {
    with_conn(&state, purge_all).await
}

#[tauri::command]
pub async fn get_config(state: State<'_, DbState>) -> Result<BTreeMap<String, String>, AppError> {
    with_conn(&state, |conn| {
        let mut stmt = conn.prepare("SELECT key, value FROM app_config")?;
        let map = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()?;
        Ok(map)
    })
    .await
}

#[tauri::command]
pub async fn set_config(key: String, value: String, state: State<'_, DbState>) -> Result<(), AppError> {
    // `backup_dir` solo lo fija el diálogo nativo (pick_backup_dir).
    if !["categories", "budgets", "backup_freq", "backup_keep"].contains(&key.as_str()) {
        return Err(AppError::Internal("ajuste no permitido".into()));
    }
    with_conn(&state, move |c| put_config(c, &key, &value)).await
}

#[tauri::command]
pub async fn get_links(note_id: String, state: State<'_, DbState>) -> Result<Links, AppError> {
    with_conn(&state, move |c| links(c, &note_id)).await
}

#[tauri::command]
pub async fn pick_backup_dir(app: AppHandle, state: State<'_, DbState>) -> Result<Option<String>, AppError> {
    let pool = state.pool()?;
    blocking(move || {
        let Some(dir) = app.dialog().file().blocking_pick_folder() else { return Ok(None) };
        let dir = path_of(dir)?.to_string_lossy().into_owned();
        put_config(&*pool.get()?, "backup_dir", &dir)?;
        Ok(Some(dir))
    })
    .await
}

/// Copia manual. `None` si se cancela.
#[tauri::command]
pub async fn backup_db(app: AppHandle, state: State<'_, DbState>) -> Result<Option<String>, AppError> {
    let pool = state.pool()?;
    let sp = salt_path(&app)?;
    let dp = db_path(&app)?;
    blocking(move || {
        let Some(target) = app.dialog().file().set_file_name("lifeos-respaldo.db").blocking_save_file() else {
            return Ok(None);
        };
        let target = path_of(target)?;
        if target.parent() == dp.parent() {
            return Err(AppError::Io("elige una carpeta distinta a la de los datos de LifeOS".into()));
        }
        write_backup(&*pool.get()?, &sp, &target)?;
        Ok(Some(target.to_string_lossy().into_owned()))
    })
    .await
}

#[tauri::command]
pub async fn run_auto_backup(app: AppHandle, state: State<'_, DbState>) -> Result<Option<String>, AppError> {
    let pool = state.pool()?;
    let sp = salt_path(&app)?;
    blocking(move || {
        let done = auto_backup(&*pool.get()?, &sp, chrono::Local::now().naive_local())?;
        Ok(done.map(|p| p.to_string_lossy().into_owned()))
    })
    .await
}

/// Restaura y deja la app bloqueada. `false` si se cancela.
#[tauri::command]
pub async fn restore_backup(password: String, app: AppHandle, state: State<'_, DbState>) -> Result<bool, AppError> {
    let password = Zeroizing::new(password);
    let sp = salt_path(&app)?;
    let dp = db_path(&app)?;
    // Con datos existentes solo se puede restaurar desbloqueado (conociendo la contraseña actual).
    let current = state.pool().ok();
    if current.is_none() && dp.exists() {
        return Err(AppError::Locked);
    }
    let picked = {
        let app = app.clone();
        blocking(move || {
            app.dialog().file().add_filter("Respaldo de LifeOS", &["db"]).blocking_pick_file().map(path_of).transpose()
        })
        .await?
    };
    let Some(backup) = picked else { return Ok(false) };
    if backup.parent() == dp.parent() && backup.file_name() == dp.file_name() {
        return Err(AppError::Io("elige una copia, no la base en uso".into()));
    }

    let (b, s, d) = (backup.clone(), sp.clone(), dp.clone());
    let password = blocking(move || {
        // Se valida antes de tocar nada.
        drop(open_checked(&b, &key_for(&b.with_extension("salt.json"), &password)?)?);
        if let Some(pool) = current {
            let safety = d.with_file_name(format!("antes-de-restaurar-{}.db", stamp()));
            write_backup(&*pool.get()?, &s, &safety)?;
        }
        Ok(password)
    })
    .await?;

    state.replace(None)?;
    blocking(move || restore_files(&backup, &password, &dp, &sp)).await?;
    Ok(true)
}

/// Exporta todo sin cifrar a una carpeta nueva dentro de la elegida.
#[tauri::command]
pub async fn export_all(app: AppHandle, state: State<'_, DbState>) -> Result<Option<String>, AppError> {
    let pool = state.pool()?;
    blocking(move || {
        let Some(dir) = app.dialog().file().blocking_pick_folder() else { return Ok(None) };
        let dir = path_of(dir)?.join(format!("LifeOS-export-{}", stamp()));
        export_into(&*pool.get()?, &dir)?;
        Ok(Some(dir.to_string_lossy().into_owned()))
    })
    .await
}

#[tauri::command]
pub async fn import_notes(app: AppHandle, state: State<'_, DbState>) -> Result<usize, AppError> {
    let pool = state.pool()?;
    blocking(move || {
        let Some(files) = app.dialog().file().add_filter("Markdown", &["md"]).blocking_pick_files() else {
            return Ok(0);
        };
        let conn = pool.get()?;
        let mut count = 0;
        for file in files {
            let path = path_of(file)?;
            if fs::metadata(&path)?.len() > 5 << 20 {
                return Err(AppError::Io(format!("{} supera 5 MB", path.display())));
            }
            let title = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            let content_md = fs::read_to_string(&path)?;
            notes::save(&conn, notes::NoteInput { title, content_md, ..Default::default() })?;
            count += 1;
        }
        Ok(count)
    })
    .await
}

#[tauri::command]
pub async fn export_note(id: String, app: AppHandle, state: State<'_, DbState>) -> Result<Option<String>, AppError> {
    let pool = state.pool()?;
    blocking(move || {
        let note = notes::find(&*pool.get()?, &id)?;
        let Some(path) = app.dialog().file().set_file_name(file_name(&note.title, &note.id)).blocking_save_file() else {
            return Ok(None);
        };
        let path = path_of(path)?;
        fs::write(&path, format!("# {}\n\n{}\n", note.title, note.content_md))?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{build_pool, derive_key, rekey, run_migrations, ArgonParams};

    /// Ciclo completo sobre una base cifrada real en una carpeta temporal.
    #[test]
    fn full_life_cycle() {
        let root = std::env::temp_dir().join(format!("lifeos-it-{}", uuid::Uuid::new_v4()));
        let backups = root.join("copias");
        fs::create_dir_all(&backups).unwrap();
        let (db, salt) = (root.join("lifeos.db"), root.join("lifeos.salt.json"));
        let salt_bytes = [7u8; 16];
        fs::write(&salt, format!(
            r#"{{"version":1,"salt_b64":"{}","argon2_params":{{"m_cost":19456,"t_cost":2,"p_cost":1}}}}"#,
            base64::engine::general_purpose::STANDARD.encode(salt_bytes))).unwrap();
        let key = |p: &str| derive_key(p, &salt_bytes, ArgonParams::default()).unwrap();

        let pool = build_pool(&db, &key("clave-original")).unwrap();
        let conn = pool.get().unwrap();
        run_migrations(&conn).unwrap();

        // Notas + búsqueda
        let note = notes::save(&conn, notes::NoteInput {
            title: "Arriendo".into(), content_md: "pagar el apartamento".into(), ..Default::default() }).unwrap();
        assert_eq!(notes::search(&conn, "apart").unwrap().len(), 1);
        for empty in ["", "   "] {
            assert!(notes::search(&conn, empty).unwrap().is_empty());
        }

        // Tarea recurrente: al completarla aparece la siguiente
        let task = tasks::save(&conn, tasks::TaskInput {
            title: "Pagar".into(), due_date: Some("2026-01-31".into()), status: "pending".into(),
            priority: "high".into(), note_id: Some(note.id.clone()), recurrence: Some("monthly".into()),
            ..Default::default() }).unwrap();
        tasks::set_status(&conn, &task.id, "done").unwrap();
        tasks::set_status(&conn, &task.id, "done").unwrap(); // repetir no duplica
        let all = tasks::list(&conn).unwrap();
        assert_eq!(all.len(), 2);
        assert!(all.iter().any(|t| t.due_date.as_deref() == Some("2026-02-28") && t.status == "pending"));

        // Finanzas: recurrencia, resumen real, tendencia, búsqueda e importación
        finance::save(&conn, finance::TransactionInput {
            amount: 100.0, tx_type: "expense".into(), category: "Vivienda".into(), date: "2026-01-31".into(),
            recurrence: Some("monthly".into()), note_id: Some(note.id.clone()), ..Default::default() }).unwrap();
        assert_eq!(finance::materialize(&conn, "2026-03-31").unwrap(), 2);
        assert_eq!(finance::materialize(&conn, "2026-03-31").unwrap(), 0);
        assert_eq!(finance::summary(&conn, "2026-02").unwrap().total_expenses, 100.0);
        assert_eq!(finance::import_csv(&conn, "fecha;monto;descripción\n05/03/2026;1.500.000;Sueldo\n").unwrap(), 1);
        assert_eq!(finance::summary(&conn, "2026-03").unwrap().balance, 1_499_900.0);
        assert!(finance::import_csv(&conn, "fecha,monto\n2026-03-01,5\nmal,5\n").is_err());
        assert_eq!(finance::month_rows(&conn, "2026-03").unwrap().len(), 2, "importación todo o nada");
        assert_eq!(finance::trend(&conn, "2026-03", 6).unwrap().len(), 6);
        assert!(finance::summary(&conn, "2020-01").unwrap().total_income.is_sign_positive());
        assert_eq!(finance::search(&conn, "suel").unwrap().len(), 1);
        assert!(finance::search(&conn, "%").unwrap().is_empty());
        assert!(finance::summary(&conn, "2026-1' OR 1").is_err());
        assert_eq!(links(&conn, &note.id).unwrap().transactions.len(), 3);

        // Facturas: guardar, conservar al editar, validar, exportar y borrar en cascada
        let input = |id: Option<String>, receipts: Option<Vec<String>>| finance::TransactionInput {
            id, amount: 9.0, tx_type: "expense".into(), category: "Salud".into(), date: "2025-05-05".into(),
            receipts, ..Default::default() };
        let image = "data:image/webp;base64,aG9sYQ==".to_string();
        let bill = finance::save(&conn, input(None, Some(vec![image.clone(), image.clone()]))).unwrap();
        assert_eq!(bill.receipt_count, 2);
        assert_eq!(finance::save(&conn, input(Some(bill.id.clone()), None)).unwrap().receipt_count, 2);
        assert_eq!(finance::save(&conn, input(Some(bill.id.clone()), Some(vec![image.clone()]))).unwrap().receipt_count, 1);
        assert_eq!(finance::receipts(&conn, &bill.id).unwrap(), [image]);
        assert!(finance::save(&conn, input(None, Some(vec!["data:text/html;base64,x".into()]))).is_err());
        export_into(&conn, &root.join("export-facturas")).unwrap();
        let file = root.join(format!("export-facturas/facturas/2025-05-05-{}-1.webp", bill.id));
        assert_eq!(fs::read(file).unwrap(), b"hola");
        conn.execute("UPDATE transactions SET is_deleted=1 WHERE id=?1", [&bill.id]).unwrap();
        purge(&conn, "transaction", &bill.id).unwrap();
        assert!(finance::receipts(&conn, &bill.id).unwrap().is_empty());

        // Papelera: restaurar y borrar de verdad (también del índice de búsqueda)
        conn.execute("UPDATE notes SET is_deleted=1 WHERE id=?1", [&note.id]).unwrap();
        assert_eq!(trash(&conn).unwrap().len(), 1);
        restore(&conn, "note", &note.id).unwrap();
        assert!(purge(&conn, "note", &note.id).is_err(), "no se purga lo que no está en la papelera");
        assert_eq!(links(&conn, &note.id).unwrap().tasks.len(), 2);

        // Exportar todo
        export_into(&conn, &root.join("export")).unwrap();
        assert_eq!(fs::read_dir(root.join("export/notas")).unwrap().count(), 1);
        assert!(fs::read_to_string(root.join("export/transacciones.csv")).unwrap().contains("Sueldo"));

        // Respaldo automático con rotación
        put_config(&conn, "backup_dir", &backups.to_string_lossy()).unwrap();
        put_config(&conn, "backup_freq", "daily").unwrap();
        put_config(&conn, "backup_keep", "2").unwrap();
        let at = |d: &str| chrono::NaiveDateTime::parse_from_str(&format!("{d} 10:00:00"), "%Y-%m-%d %H:%M:%S").unwrap();
        for day in ["2026-03-01", "2026-03-02", "2026-03-03"] {
            assert!(auto_backup(&conn, &salt, at(day)).unwrap().is_some());
            assert!(auto_backup(&conn, &salt, at(day)).unwrap().is_none());
        }
        assert_eq!(fs::read_dir(&backups).unwrap().count(), 4, "2 copias y sus salt");
        let copy = backups.join("lifeos-auto-20260303-100000.db");

        conn.execute("UPDATE notes SET is_deleted=1 WHERE id=?1", [&note.id]).unwrap();
        purge_all(&conn).unwrap();
        assert!(notes::search(&conn, "apart").unwrap().is_empty());
        drop(conn);
        drop(pool);

        // Restaurar recupera la nota purgada; contraseña mala no toca nada
        assert!(matches!(restore_files(&copy, "otra-clave-mala", &db, &salt), Err(AppError::WrongPassword)));
        restore_files(&copy, "clave-original", &db, &salt).unwrap();
        assert_eq!(notes::list(&open_checked(&db, &key("clave-original")).unwrap()).unwrap().len(), 1);

        // Cambio de contraseña
        rekey(&db, &key("clave-original"), &key("clave-nueva-1")).unwrap();
        assert_eq!(notes::list(&open_checked(&db, &key("clave-nueva-1")).unwrap()).unwrap().len(), 1);
        fs::remove_dir_all(&root).unwrap();
    }
}
