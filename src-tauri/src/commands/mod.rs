pub mod auth;
pub mod data;
pub mod finance;
pub mod notes;
pub mod tasks;

use crate::error::AppError;
use auth::DbState;

/// Ejecuta trabajo bloqueante (disco, Argon2, diálogos) fuera del hilo async.
pub async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, AppError> + Send + 'static,
) -> Result<T, AppError> {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?
}

pub async fn with_conn<T: Send + 'static>(
    state: &DbState,
    f: impl FnOnce(&rusqlite::Connection) -> Result<T, AppError> + Send + 'static,
) -> Result<T, AppError> {
    let pool = state.pool()?;
    blocking(move || f(&*pool.get()?)).await
}

/// Un UPDATE que no toca filas significa que el registro no existe o ya se borró.
pub fn expect_row(changed: usize, id: &str) -> Result<(), AppError> {
    if changed == 0 {
        Err(AppError::NotFound(id.to_string()))
    } else {
        Ok(())
    }
}
