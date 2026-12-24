use std::path::Path;
use rusqlite::Connection;
use r2d2::Pool;
use r2d2_sqlite::SqliteConnectionManager;
use argon2::{Argon2, Params, Algorithm, Version};
use zeroize::Zeroizing;
use crate::error::AppError;

pub type DbPool = Pool<SqliteConnectionManager>;

#[derive(Clone, Copy, serde::Serialize, serde::Deserialize)]
pub struct ArgonParams {
    pub m_cost: u32,
    pub t_cost: u32,
    pub p_cost: u32,
}

impl Default for ArgonParams {
    fn default() -> Self {
        Self { m_cost: 19456, t_cost: 2, p_cost: 1 }
    }
}

/// Deriva una clave de 32 bytes con Argon2id y la retorna como 64 chars hex.
pub fn derive_key(password: &str, salt: &[u8], p: ArgonParams) -> Result<Zeroizing<String>, AppError> {
    // Los parámetros vienen de un archivo: un valor absurdo agotaría la memoria.
    if p.m_cost > 1 << 20 || p.t_cost > 20 || p.p_cost > 16 {
        return Err(AppError::Internal("parámetros de Argon2 fuera de rango".into()));
    }
    let params = Params::new(p.m_cost, p.t_cost, p.p_cost, Some(32))
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut key = Zeroizing::new([0u8; 32]);
    argon2
        .hash_password_into(password.as_bytes(), salt, key.as_mut())
        .map_err(|e| AppError::Internal(e.to_string()))?;
    Ok(Zeroizing::new(key.iter().map(|b| format!("{:02x}", b)).collect()))
}

fn key_pragma(name: &str, raw_key_hex: &str) -> Zeroizing<String> {
    Zeroizing::new(format!("PRAGMA {name} = \"x'{raw_key_hex}'\""))
}

/// Abre una sola conexión y confirma que la clave descifra la base.
pub fn open_checked(db_path: &Path, raw_key_hex: &str) -> Result<Connection, AppError> {
    let conn = Connection::open(db_path)?;
    conn.execute_batch(&key_pragma("key", raw_key_hex))?;
    conn.query_row("SELECT count(*) FROM sqlite_master", [], |_| Ok(()))
        .map_err(|e| match e.sqlite_error_code() {
            Some(rusqlite::ErrorCode::NotADatabase) => AppError::WrongPassword,
            _ => AppError::from(e),
        })?;
    Ok(conn)
}

/// Recifra la base. No debe haber otras conexiones abiertas. El salt no cambia,
/// así que todo ocurre en un único archivo y en una sola operación.
pub fn rekey(db_path: &Path, old_key: &str, new_key: &str) -> Result<(), AppError> {
    let conn = open_checked(db_path, old_key)?;
    let mode: String = conn.query_row("PRAGMA journal_mode=DELETE", [], |r| r.get(0))?;
    if mode != "delete" {
        return Err(AppError::Db("la base está en uso; inténtalo de nuevo".into()));
    }
    conn.execute_batch(&key_pragma("rekey", new_key))?;
    Ok(())
}

/// Abre el pool con SQLCipher usando clave cruda (hex).
pub fn build_pool(db_path: &Path, raw_key_hex: &str) -> Result<DbPool, AppError> {
    // Con una clave mala r2d2 reintenta 30 s; se comprueba antes.
    drop(open_checked(db_path, raw_key_hex)?);

    let pragma = key_pragma("key", raw_key_hex);
    let manager = SqliteConnectionManager::file(db_path).with_init(move |conn| {
        conn.execute_batch(&pragma)?;
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;")?;
        Ok(())
    });
    let pool = Pool::builder()
        .max_size(4)
        .build(manager)
        .map_err(|e| AppError::Db(e.to_string()))?;
    Ok(pool)
}

/// Runner de migraciones idempotente.
pub fn run_migrations(conn: &Connection) -> Result<(), AppError> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
           version    INTEGER PRIMARY KEY,
           applied_at TEXT NOT NULL DEFAULT (datetime('now'))
         );"
    )?;
    let current: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);

    if current < 1 {
        // Todo o nada: una migración a medias dejaría el esquema inconsistente.
        let tx = conn.unchecked_transaction()?;
        tx.execute_batch(MIGRATION_V1)?;
        tx.execute("INSERT INTO schema_migrations(version) VALUES (1)", [])?;
        tx.commit()?;
    }
    if current < 2 {
        let tx = conn.unchecked_transaction()?;
        tx.execute_batch(MIGRATION_V2)?;
        tx.execute("INSERT INTO schema_migrations(version) VALUES (2)", [])?;
        tx.commit()?;
    }
    if current < 3 {
        let tx = conn.unchecked_transaction()?;
        tx.execute_batch(MIGRATION_V3)?;
        tx.execute("INSERT INTO schema_migrations(version) VALUES (3)", [])?;
        tx.commit()?;
    }
    Ok(())
}

// Imágenes de facturas como data URL: dentro de la base quedan cifradas y van en los respaldos.
const MIGRATION_V3: &str = "
CREATE TABLE receipts (
  id             INTEGER PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  image          TEXT NOT NULL
);
CREATE INDEX idx_receipts_tx ON receipts(transaction_id);
";

const MIGRATION_V2: &str = "
ALTER TABLE notes        ADD COLUMN pinned     INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks        ADD COLUMN due_time   TEXT;
ALTER TABLE tasks        ADD COLUMN recurrence TEXT;
ALTER TABLE tasks        ADD COLUMN anchor_day INTEGER;
ALTER TABLE transactions ADD COLUMN recurrence TEXT;
ALTER TABLE transactions ADD COLUMN anchor_day INTEGER;
";

const MIGRATION_V1: &str = "
CREATE TABLE IF NOT EXISTS notes (
  id           TEXT PRIMARY KEY,
  title        TEXT NOT NULL DEFAULT '',
  content_md   TEXT NOT NULL DEFAULT '',
  content_json TEXT,
  tags         TEXT NOT NULL DEFAULT '[]',
  is_deleted   INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tasks (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  description TEXT,
  due_date    TEXT,
  status      TEXT NOT NULL DEFAULT 'pending'
                CHECK(status IN ('pending','in_progress','done','cancelled')),
  priority    TEXT NOT NULL DEFAULT 'medium'
                CHECK(priority IN ('low','medium','high')),
  note_id     TEXT REFERENCES notes(id),
  is_deleted  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS transactions (
  id          TEXT PRIMARY KEY,
  amount      REAL NOT NULL CHECK(amount >= 0),
  type        TEXT NOT NULL CHECK(type IN ('income','expense')),
  category    TEXT NOT NULL,
  description TEXT,
  date        TEXT NOT NULL,
  note_id     TEXT REFERENCES notes(id),
  is_deleted  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_config (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notes_updated    ON notes(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_due        ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date DESC);

CREATE TRIGGER IF NOT EXISTS trg_notes_updated
AFTER UPDATE ON notes FOR EACH ROW
BEGIN UPDATE notes SET updated_at = datetime('now') WHERE id = NEW.id; END;

CREATE TRIGGER IF NOT EXISTS trg_tasks_updated
AFTER UPDATE ON tasks FOR EACH ROW
BEGIN UPDATE tasks SET updated_at = datetime('now') WHERE id = NEW.id; END;

CREATE TRIGGER IF NOT EXISTS trg_tx_updated
AFTER UPDATE ON transactions FOR EACH ROW
BEGIN UPDATE transactions SET updated_at = datetime('now') WHERE id = NEW.id; END;

CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
  note_id UNINDEXED,
  title,
  content_md
);

CREATE TRIGGER IF NOT EXISTS trg_notes_fts_ai
AFTER INSERT ON notes FOR EACH ROW BEGIN
  INSERT INTO notes_fts(note_id, title, content_md)
  VALUES (NEW.id, NEW.title, NEW.content_md);
END;

CREATE TRIGGER IF NOT EXISTS trg_notes_fts_ad
AFTER DELETE ON notes FOR EACH ROW BEGIN
  DELETE FROM notes_fts WHERE note_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_notes_fts_au
AFTER UPDATE ON notes FOR EACH ROW BEGIN
  UPDATE notes_fts SET title = NEW.title, content_md = NEW.content_md
  WHERE note_id = NEW.id;
END;
";

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    #[test]
    fn migrations_are_idempotent() {
        let conn = Connection::open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        // Segunda ejecucion no debe fallar ni duplicar
        run_migrations(&conn).unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 3);
    }

    #[test]
    fn wrong_key_rekey_and_backup() {
        let dir = std::env::temp_dir();
        let path = dir.join(format!("lifeos-test-{}.db", uuid::Uuid::new_v4()));
        let copy = path.with_extension("bak");
        let key = |p: &str| derive_key(p, &[1u8; 16], ArgonParams::default()).unwrap();
        let (old, new) = (key("contraseña-vieja"), key("contraseña-nueva"));
        {
            let pool = build_pool(&path, &old).unwrap();
            let conn = pool.get().unwrap();
            run_migrations(&conn).unwrap();
            conn.execute("INSERT INTO app_config(key,value) VALUES ('k','v')", []).unwrap();
        }
        let read = |p: &Path, k: &str| -> Result<String, AppError> {
            Ok(open_checked(p, k)?.query_row("SELECT value FROM app_config WHERE key='k'", [], |r| r.get(0))?)
        };

        let start = std::time::Instant::now();
        assert!(matches!(build_pool(&path, &new), Err(AppError::WrongPassword)));
        assert!(start.elapsed().as_secs() < 5);

        rekey(&path, &old, &new).unwrap();
        assert!(matches!(read(&path, &old), Err(AppError::WrongPassword)));
        assert_eq!(read(&path, &new).unwrap(), "v");

        // El respaldo debe quedar cifrado con la misma clave, nunca en claro.
        open_checked(&path, &new).unwrap()
            .execute("VACUUM INTO ?1", [copy.to_str().unwrap()]).unwrap();
        assert_eq!(read(&copy, &new).unwrap(), "v");
        assert!(!std::fs::read(&copy).unwrap().starts_with(b"SQLite format 3"));
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(&copy);
    }
}
