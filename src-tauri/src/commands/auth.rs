use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use zeroize::Zeroizing;

use crate::commands::{blocking, with_conn};
use crate::db::{build_pool, derive_key, open_checked, rekey, run_migrations, ArgonParams, DbPool};
use crate::error::AppError;

pub struct DbState(pub Mutex<Option<DbPool>>);

impl DbState {
    pub fn pool(&self) -> Result<DbPool, AppError> {
        let guard = self.0.lock().map_err(|e| AppError::Internal(e.to_string()))?;
        guard.clone().ok_or(AppError::Locked)
    }

    pub fn replace(&self, pool: Option<DbPool>) -> Result<(), AppError> {
        *self.0.lock().map_err(|e| AppError::Internal(e.to_string()))? = pool;
        Ok(())
    }
}

#[derive(Serialize, Deserialize)]
struct SaltFile {
    version: u8,
    salt_b64: String,
    argon2_params: ArgonParams,
}

pub fn db_path(app: &AppHandle) -> Result<PathBuf, AppError> {
    let dir = app.path().app_data_dir().map_err(|e| AppError::Io(e.to_string()))?;
    fs::create_dir_all(&dir)?;
    Ok(dir.join("lifeos.db"))
}

pub fn salt_path(app: &AppHandle) -> Result<PathBuf, AppError> {
    Ok(db_path(app)?.with_file_name("lifeos.salt.json"))
}

fn check_new_password(password: &str) -> Result<(), AppError> {
    if password.chars().count() < 8 {
        return Err(AppError::Internal("la contraseña debe tener al menos 8 caracteres".into()));
    }
    Ok(())
}

/// Clave derivada con el salt y los parámetros guardados.
pub fn key_for(salt_file: &Path, password: &str) -> Result<Zeroizing<String>, AppError> {
    let broken = |why: &str| AppError::Internal(format!(
        "{why} el archivo {}; recupéralo de un respaldo", salt_file.file_name().unwrap_or_default().to_string_lossy()));
    let raw = fs::read_to_string(salt_file).map_err(|_| broken("falta"))?;
    let file: SaltFile = serde_json::from_str(&raw).map_err(|_| broken("está dañado"))?;
    let salt = B64.decode(&file.salt_b64).map_err(|_| broken("está dañado"))?;
    derive_key(password, &salt, file.argon2_params)
}

#[tauri::command]
pub async fn is_first_run(app: AppHandle) -> Result<bool, AppError> {
    Ok(!salt_path(&app)?.exists())
}

#[tauri::command]
pub async fn setup_db(
    name: String,
    password: String,
    app: AppHandle,
    state: State<'_, DbState>,
) -> Result<(), AppError> {
    let password = Zeroizing::new(password);
    check_new_password(&password)?;
    let sp = salt_path(&app)?;
    let dp = db_path(&app)?;

    let pool = blocking(move || {
        // Sobrescribir el salt dejaría la base existente imposible de descifrar.
        if sp.exists() || dp.exists() {
            return Err(AppError::Internal("ya existe una base de datos de LifeOS".into()));
        }
        let mut salt = [0u8; 16];
        rand::thread_rng().fill_bytes(&mut salt);
        let params = ArgonParams::default();
        let file = SaltFile { version: 1, salt_b64: B64.encode(salt), argon2_params: params };
        fs::write(&sp, serde_json::to_string(&file)?)?;

        let created = (|| {
            let pool = build_pool(&dp, &derive_key(&password, &salt, params)?)?;
            let conn = pool.get()?;
            run_migrations(&conn)?;
            conn.execute("INSERT OR REPLACE INTO app_config(key,value) VALUES ('user_name', ?1)", [&name])?;
            drop(conn);
            Ok(pool)
        })();

        if created.is_err() {
            // Todos estos archivos son nuevos: se borran para poder reintentar.
            for f in [sp.clone(), dp.clone(), dp.with_extension("db-wal"), dp.with_extension("db-shm")] {
                let _ = fs::remove_file(f);
            }
        }
        created
    })
    .await?;

    state.replace(Some(pool))
}

#[tauri::command]
pub async fn unlock_db(
    password: String,
    app: AppHandle,
    state: State<'_, DbState>,
) -> Result<(), AppError> {
    let password = Zeroizing::new(password);
    let sp = salt_path(&app)?;
    let dp = db_path(&app)?;
    let pool = blocking(move || {
        let pool = build_pool(&dp, &key_for(&sp, &password)?)?;
        // Aplica migraciones pendientes en bases ya existentes.
        run_migrations(&*pool.get()?)?;
        Ok(pool)
    })
    .await?;
    state.replace(Some(pool))
}

#[tauri::command]
pub async fn lock_db(state: State<'_, DbState>) -> Result<(), AppError> {
    state.replace(None)
}

#[tauri::command]
pub async fn get_user_name(state: State<'_, DbState>) -> Result<String, AppError> {
    with_conn(&state, |conn| {
        use rusqlite::OptionalExtension;
        let name = conn
            .query_row("SELECT value FROM app_config WHERE key='user_name'", [], |r| r.get(0))
            .optional()?;
        Ok(name.unwrap_or_default())
    })
    .await
}

#[tauri::command]
pub async fn change_password(
    current: String,
    new: String,
    app: AppHandle,
    state: State<'_, DbState>,
) -> Result<(), AppError> {
    let current = Zeroizing::new(current);
    let new = Zeroizing::new(new);
    check_new_password(&new)?;
    state.pool()?; // solo con la app desbloqueada
    let sp = salt_path(&app)?;
    let dp = db_path(&app)?;

    let (old_key, new_key) = {
        let (sp, dp) = (sp.clone(), dp.clone());
        blocking(move || {
            let old = key_for(&sp, &current)?;
            open_checked(&dp, &old)?; // contraseña actual incorrecta: no se toca nada
            Ok((old, key_for(&sp, &new)?))
        })
        .await?
    };

    state.replace(None)?; // rekey necesita ser la única conexión
    let (result, pool) = blocking(move || {
        let result = rekey(&dp, &old_key, &new_key);
        let key = if result.is_ok() { &new_key } else { &old_key };
        Ok((result, build_pool(&dp, key)))
    })
    .await?;
    match pool {
        Ok(pool) => {
            state.replace(Some(pool))?;
            result
        }
        // Sin pool queda bloqueada: la interfaz vuelve a pedir la contraseña.
        Err(e) => Err(result.err().unwrap_or_else(|| {
            AppError::Internal(format!("contraseña cambiada, pero {e}; vuelve a desbloquear"))
        })),
    }
}
