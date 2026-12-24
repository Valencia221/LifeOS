use std::fs;

use rusqlite::{Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use uuid::Uuid;

use crate::commands::auth::DbState;
use crate::commands::{blocking, expect_row, with_conn};
use crate::error::AppError;
use crate::recur::{next_date, today};

#[derive(Debug, Serialize)]
pub struct Transaction {
    pub id: String,
    pub amount: f64,
    #[serde(rename = "type")]
    pub tx_type: String,
    pub category: String,
    pub description: Option<String>,
    pub date: String,
    pub note_id: Option<String>,
    pub recurrence: Option<String>,
    pub receipt_count: i64,
}

#[derive(Debug, Default, Deserialize)]
pub struct TransactionInput {
    pub id: Option<String>,
    pub amount: f64,
    #[serde(rename = "type")]
    pub tx_type: String,
    pub category: String,
    pub description: Option<String>,
    pub date: String,
    pub note_id: Option<String>,
    pub recurrence: Option<String>,
    /// Reemplaza todas las facturas; `None` las deja como están.
    pub receipts: Option<Vec<String>>,
}

#[derive(Debug, Serialize)]
pub struct CategoryBreakdown {
    pub category: String,
    pub total: f64,
    #[serde(rename = "type")]
    pub tx_type: String,
}

#[derive(Debug, Serialize)]
pub struct MonthlySummary {
    pub month: String,
    pub total_income: f64,
    pub total_expenses: f64,
    pub balance: f64,
    pub by_category: Vec<CategoryBreakdown>,
}

#[derive(Debug, Serialize)]
pub struct MonthTotal {
    pub month: String,
    pub income: f64,
    pub expense: f64,
}

const COLS: &str = "id, amount, type, category, description, date, note_id, recurrence,
    (SELECT count(*) FROM receipts WHERE transaction_id = transactions.id)";

fn row_to_tx(r: &rusqlite::Row) -> rusqlite::Result<Transaction> {
    Ok(Transaction {
        id: r.get(0)?,
        amount: r.get(1)?,
        tx_type: r.get(2)?,
        category: r.get(3)?,
        description: r.get(4)?,
        date: r.get(5)?,
        note_id: r.get(6)?,
        recurrence: r.get(7)?,
        receipt_count: r.get(8)?,
    })
}

fn check_month(month: &str) -> Result<(), AppError> {
    chrono::NaiveDate::parse_from_str(&format!("{month}-01"), "%Y-%m-%d")
        .ok()
        .filter(|_| month.len() == 7)
        .map(|_| ())
        .ok_or_else(|| AppError::Internal("mes inválido".into()))
}

fn check(tx: &TransactionInput) -> Result<(), AppError> {
    let valid_date = tx.date.len() == 10 && chrono::NaiveDate::parse_from_str(&tx.date, "%Y-%m-%d").is_ok();
    if !tx.amount.is_finite() || tx.amount <= 0.0 {
        return Err(AppError::Internal("monto inválido".into()));
    }
    if !valid_date {
        return Err(AppError::Internal("fecha inválida".into()));
    }
    let receipts = tx.receipts.as_deref().unwrap_or_default();
    let valid_image = |r: &String| {
        r.len() <= 8 << 20 && ["webp", "png", "jpeg"].iter().any(|t| r.starts_with(&format!("data:image/{t};base64,")))
    };
    if receipts.len() > 10 || !receipts.iter().all(valid_image) {
        return Err(AppError::Internal("facturas inválidas: máximo 10 imágenes de 8 MB".into()));
    }
    Ok(())
}

/// Crea, o actualiza si ya trae `id`. Son varias escrituras: llamar dentro de una transacción.
pub fn save(conn: &Connection, tx: TransactionInput) -> Result<Transaction, AppError> {
    check(&tx)?;
    let id = tx.id.unwrap_or_else(|| Uuid::new_v4().to_string());
    let changed = conn.execute(
        "INSERT INTO transactions(id, amount, type, category, description, date, note_id, recurrence, anchor_day)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, CAST(substr(?6, 9, 2) AS INTEGER))
         ON CONFLICT(id) DO UPDATE SET
           amount=excluded.amount, type=excluded.type, category=excluded.category,
           description=excluded.description, note_id=excluded.note_id, recurrence=excluded.recurrence,
           anchor_day = CASE WHEN transactions.date = excluded.date THEN transactions.anchor_day ELSE excluded.anchor_day END,
           date=excluded.date
         WHERE transactions.is_deleted = 0",
        rusqlite::params![id, tx.amount, tx.tx_type, tx.category, tx.description, tx.date, tx.note_id, tx.recurrence],
    )?;
    expect_row(changed, &id)?;
    if let Some(receipts) = &tx.receipts {
        conn.execute("DELETE FROM receipts WHERE transaction_id=?1", [&id])?;
        for image in receipts {
            conn.execute("INSERT INTO receipts(transaction_id, image) VALUES (?1, ?2)", [&id, image])?;
        }
    }
    Ok(conn.query_row(&format!("SELECT {COLS} FROM transactions WHERE id=?1"), [&id], row_to_tx)?)
}

pub fn receipts(conn: &Connection, id: &str) -> Result<Vec<String>, AppError> {
    let mut stmt = conn.prepare("SELECT image FROM receipts WHERE transaction_id=?1 ORDER BY id")?;
    let images = stmt.query_map([id], |r| r.get(0))?.collect::<Result<Vec<_>, _>>()?;
    Ok(images)
}

/// Genera las repeticiones vencidas. La recurrencia vive solo en la más reciente,
/// así que borrarla detiene la serie.
pub fn materialize(conn: &Connection, today: &str) -> Result<usize, AppError> {
    // IMMEDIATE: dos llamadas simultáneas no pueden duplicar.
    let db = rusqlite::Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
    let mut created = 0;
    loop {
        let pending: Vec<(String, String, String, Option<u32>)> = db
            .prepare("SELECT id, date, recurrence, anchor_day FROM transactions WHERE recurrence IS NOT NULL AND is_deleted=0")?
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect::<Result<_, _>>()?;
        let due: Vec<_> = pending
            .into_iter()
            .filter_map(|(id, date, freq, anchor)| {
                next_date(&date, &freq, anchor).filter(|n| n.as_str() <= today).map(|n| (id, n))
            })
            .collect();
        if due.is_empty() || created > 2000 {
            break;
        }
        for (id, next) in due {
            db.execute(
                "INSERT INTO transactions(id, amount, type, category, description, date, note_id, recurrence, anchor_day)
                 SELECT ?1, amount, type, category, description, ?2, note_id, recurrence, anchor_day
                 FROM transactions WHERE id=?3",
                [&Uuid::new_v4().to_string(), &next, &id],
            )?;
            db.execute("UPDATE transactions SET recurrence=NULL WHERE id=?1", [&id])?;
            created += 1;
        }
    }
    db.commit()?;
    Ok(created)
}

pub fn month_rows(conn: &Connection, month: &str) -> Result<Vec<Transaction>, AppError> {
    check_month(month)?;
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM transactions
         WHERE date >= ?1 || '-01' AND date <= ?1 || '-31' AND is_deleted = 0
         ORDER BY date DESC"
    ))?;
    let txs = stmt.query_map([month], row_to_tx)?.collect::<Result<Vec<_>, _>>()?;
    Ok(txs)
}

pub fn summary(conn: &Connection, month: &str) -> Result<MonthlySummary, AppError> {
    check_month(month)?;
    let mut stmt = conn.prepare(
        "SELECT category, type, SUM(amount) FROM transactions
         WHERE date >= ?1 || '-01' AND date <= ?1 || '-31' AND is_deleted = 0
         GROUP BY category, type ORDER BY 3 DESC",
    )?;
    let by_category = stmt
        .query_map([month], |r| {
            Ok(CategoryBreakdown { category: r.get(0)?, tx_type: r.get(1)?, total: r.get(2)? })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    // fold y no sum(): la suma de una lista vacía es -0.0 y se vería "-$ 0".
    let total = |kind: &str| by_category.iter().filter(|c| c.tx_type == kind).fold(0.0, |acc, c| acc + c.total);
    let (total_income, total_expenses) = (total("income"), total("expense"));
    Ok(MonthlySummary {
        month: month.to_string(),
        total_income,
        total_expenses,
        balance: total_income - total_expenses,
        by_category,
    })
}

/// Totales de los `count` meses que terminan en `month`, incluidos los vacíos.
pub fn trend(conn: &Connection, month: &str, count: u32) -> Result<Vec<MonthTotal>, AppError> {
    check_month(month)?;
    let end = chrono::NaiveDate::parse_from_str(&format!("{month}-01"), "%Y-%m-%d")
        .map_err(|e| AppError::Internal(e.to_string()))?;
    (0..count.clamp(1, 24))
        .rev()
        .filter_map(|back| end.checked_sub_months(chrono::Months::new(back)))
        .map(|d| {
            let month = d.format("%Y-%m").to_string();
            let s = summary(conn, &month)?;
            Ok(MonthTotal { month, income: s.total_income, expense: s.total_expenses })
        })
        .collect()
}

pub fn search(conn: &Connection, query: &str) -> Result<Vec<Transaction>, AppError> {
    let like = format!("%{}%", query.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"));
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM transactions
         WHERE is_deleted = 0 AND (category LIKE ?1 ESCAPE '\\' OR IFNULL(description,'') LIKE ?1 ESCAPE '\\')
         ORDER BY date DESC LIMIT 20"
    ))?;
    let txs = stmt.query_map([like], row_to_tx)?.collect::<Result<Vec<_>, _>>()?;
    Ok(txs)
}

fn csv_escape(s: &str) -> String {
    // Excel ejecuta como fórmula lo que empiece por estos caracteres.
    let s = if s.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        format!("'{s}")
    } else {
        s.to_string()
    };
    if s.contains([',', ';', '"', '\n', '\r']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s
    }
}

pub fn to_csv(txs: &[Transaction]) -> String {
    let mut csv = String::from("id,amount,type,category,description,date\n");
    for tx in txs {
        let fields = [
            csv_escape(&tx.id),
            tx.amount.to_string(),
            csv_escape(&tx.tx_type),
            csv_escape(&tx.category),
            csv_escape(tx.description.as_deref().unwrap_or("")),
            csv_escape(&tx.date),
        ];
        csv.push_str(&fields.join(","));
        csv.push('\n');
    }
    csv
}

/// Filas de un CSV con comillas; el separador (`,` o `;`) se deduce del encabezado.
fn csv_rows(text: &str) -> Vec<Vec<String>> {
    let header = text.lines().next().unwrap_or("");
    let sep = if header.matches(';').count() > header.matches(',').count() { ';' } else { ',' };
    let (mut rows, mut row, mut field, mut quoted) = (vec![], vec![], String::new(), false);
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' if quoted && chars.peek() == Some(&'"') => field.push(chars.next().unwrap_or('"')),
            '"' => quoted = !quoted,
            c if c == sep && !quoted => row.push(std::mem::take(&mut field)),
            '\n' if !quoted => {
                row.push(std::mem::take(&mut field));
                rows.push(std::mem::take(&mut row));
            }
            '\r' if !quoted => {}
            c => field.push(c),
        }
    }
    if !field.is_empty() || !row.is_empty() {
        row.push(field);
        rows.push(row);
    }
    rows.retain(|r| r.iter().any(|f| !f.trim().is_empty()));
    rows
}

/// Acepta `1.234,50` (Colombia), `1,234.50` y `-420.000`.
fn parse_amount(raw: &str) -> Option<f64> {
    let s: String = raw.chars().filter(|c| c.is_ascii_digit() || matches!(c, '.' | ',' | '-')).collect();
    let thousands = |sep: char| s.split(sep).skip(1).all(|g| g.len() == 3) && s.contains(sep);
    let normalized = match (s.rfind('.'), s.rfind(',')) {
        (Some(d), Some(c)) if c > d => s.replace('.', "").replace(',', "."),
        (Some(_), Some(_)) => s.replace(',', ""),
        (Some(_), None) if thousands('.') => s.replace('.', ""),
        (None, Some(_)) if thousands(',') => s.replace(',', ""),
        _ => s.replace(',', "."),
    };
    normalized.parse().ok().filter(|v: &f64| v.is_finite())
}

/// Importa todo o nada. Columnas: fecha/date, monto/amount y opcionalmente tipo, categoría, descripción.
/// Sin columna de tipo, un monto negativo es un gasto.
pub fn import_csv(conn: &Connection, text: &str) -> Result<usize, AppError> {
    let rows = csv_rows(text.trim_start_matches('\u{feff}'));
    let header: Vec<String> = rows.first().map(|h| h.iter().map(|c| c.trim().to_lowercase()).collect()).unwrap_or_default();
    let col = |names: &[&str]| header.iter().position(|h| names.contains(&h.as_str()));
    let (Some(date), Some(amount)) = (col(&["date", "fecha"]), col(&["amount", "monto", "valor", "importe"])) else {
        return Err(AppError::Internal("el CSV necesita las columnas fecha y monto".into()));
    };
    let kind = col(&["type", "tipo"]);
    let category = col(&["category", "categoria", "categoría"]);
    let description = col(&["description", "descripcion", "descripción", "concepto"]);

    let db = conn.unchecked_transaction()?;
    for (i, row) in rows.iter().enumerate().skip(1) {
        let get = |c: Option<usize>| c.and_then(|c| row.get(c)).map(|s| s.trim()).unwrap_or("");
        let bad = |what: &str| AppError::Internal(format!("fila {}: {what}", i + 1));
        let value = parse_amount(get(Some(amount))).ok_or_else(|| bad("monto inválido"))?;
        let raw_date = get(Some(date));
        let parsed = ["%Y-%m-%d", "%d/%m/%Y"]
            .iter()
            .find_map(|f| chrono::NaiveDate::parse_from_str(raw_date, f).ok())
            .ok_or_else(|| bad("fecha inválida (usa AAAA-MM-DD o DD/MM/AAAA)"))?;
        let tx_type = match get(kind).to_lowercase().as_str() {
            "income" | "ingreso" => "income",
            "expense" | "gasto" => "expense",
            _ if value < 0.0 => "expense",
            _ => "income",
        };
        let category = get(category);
        save(&db, TransactionInput {
            amount: value.abs(),
            tx_type: tx_type.into(),
            category: if category.is_empty() { "Otro".into() } else { category.into() },
            description: Some(get(description).to_string()).filter(|d| !d.is_empty()),
            date: parsed.format("%Y-%m-%d").to_string(),
            ..Default::default()
        })
        .map_err(|e| bad(&e.to_string()))?;
    }
    db.commit()?;
    Ok(rows.len().saturating_sub(1))
}

#[tauri::command]
pub async fn save_transaction(tx: TransactionInput, state: State<'_, DbState>) -> Result<Transaction, AppError> {
    with_conn(&state, move |c| {
        let db = c.unchecked_transaction()?;
        let saved = save(&db, tx)?;
        db.commit()?;
        materialize(c, &today())?;
        Ok(saved)
    })
    .await
}

#[tauri::command]
pub async fn get_receipts(id: String, state: State<'_, DbState>) -> Result<Vec<String>, AppError> {
    with_conn(&state, move |c| receipts(c, &id)).await
}

#[tauri::command]
pub async fn run_recurring(state: State<'_, DbState>) -> Result<usize, AppError> {
    with_conn(&state, |c| materialize(c, &today())).await
}

#[tauri::command]
pub async fn delete_transaction(id: String, state: State<'_, DbState>) -> Result<(), AppError> {
    with_conn(&state, move |conn| {
        let changed = conn.execute("UPDATE transactions SET is_deleted=1 WHERE id=?1 AND is_deleted=0", [&id])?;
        expect_row(changed, &id)
    })
    .await
}

#[tauri::command]
pub async fn get_transactions(month: String, state: State<'_, DbState>) -> Result<Vec<Transaction>, AppError> {
    with_conn(&state, move |c| month_rows(c, &month)).await
}

#[tauri::command]
pub async fn get_monthly_summary(month: String, state: State<'_, DbState>) -> Result<MonthlySummary, AppError> {
    with_conn(&state, move |c| summary(c, &month)).await
}

#[tauri::command]
pub async fn get_trend(month: String, months: u32, state: State<'_, DbState>) -> Result<Vec<MonthTotal>, AppError> {
    with_conn(&state, move |c| trend(c, &month, months)).await
}

#[tauri::command]
pub async fn search_transactions(query: String, state: State<'_, DbState>) -> Result<Vec<Transaction>, AppError> {
    with_conn(&state, move |c| search(c, &query)).await
}

/// Devuelve la ruta guardada, o `None` si se cancela.
#[tauri::command]
pub async fn export_transactions_csv(
    month: String,
    app: AppHandle,
    state: State<'_, DbState>,
) -> Result<Option<String>, AppError> {
    let pool = state.pool()?;
    blocking(move || {
        let csv = to_csv(&month_rows(&*pool.get()?, &month)?);
        let Some(path) = app
            .dialog()
            .file()
            .set_title("Exportar transacciones")
            .set_file_name(format!("lifeos_transactions_{month}.csv"))
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let path = path.into_path().map_err(|e| AppError::Io(e.to_string()))?;
        fs::write(&path, csv)?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
}

/// `None` si se cancela; si no, cuántas filas entraron.
#[tauri::command]
pub async fn import_transactions_csv(app: AppHandle, state: State<'_, DbState>) -> Result<Option<usize>, AppError> {
    let pool = state.pool()?;
    blocking(move || {
        let Some(path) = app.dialog().file().add_filter("CSV", &["csv"]).blocking_pick_file() else {
            return Ok(None);
        };
        let path = path.into_path().map_err(|e| AppError::Io(e.to_string()))?;
        if fs::metadata(&path)?.len() > 5 << 20 {
            return Err(AppError::Io("el CSV supera 5 MB".into()));
        }
        // Los bancos suelen exportar en Latin-1; se tolera en vez de fallar.
        let text = String::from_utf8_lossy(&fs::read(&path)?).into_owned();
        Ok(Some(import_csv(&*pool.get()?, &text)?))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_neutralizes_formulas_and_quotes() {
        assert_eq!(csv_escape("Comida"), "Comida");
        assert_eq!(csv_escape("=1+1"), "'=1+1");
        assert_eq!(csv_escape("a,\"b\""), "\"a,\"\"b\"\"\"");
    }

    #[test]
    fn amounts_in_colombian_and_english_format() {
        for (raw, want) in [("1.234,50", 1234.5), ("1,234.50", 1234.5), ("-420.000", -420000.0),
            ("$ 1.500", 1500.0), ("1500.5", 1500.5), ("12,5", 12.5)] {
            assert_eq!(parse_amount(raw), Some(want), "{raw}");
        }
        assert_eq!(parse_amount("abc"), None);
    }
}
