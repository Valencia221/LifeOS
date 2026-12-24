mod commands;
mod db;
mod error;
mod recur;

use commands::auth::DbState;
use commands::{auth::*, data::*, finance::*, notes::*, tasks::*};
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Debe ir primero: un segundo clic enfoca la ventana abierta en vez de abrir otra sobre la misma DB.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .manage(DbState(std::sync::Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            // auth
            is_first_run, setup_db, unlock_db, lock_db, get_user_name, change_password,
            // notas
            get_notes, save_note, delete_note, search_notes, set_pinned,
            // tareas
            get_tasks, save_task, update_task_status, delete_task,
            // finanzas
            save_transaction, delete_transaction, get_receipts, get_transactions, get_monthly_summary, get_trend,
            search_transactions, run_recurring, export_transactions_csv, import_transactions_csv,
            // datos
            list_trash, restore_item, purge_item, empty_trash, get_config, set_config, get_links,
            pick_backup_dir, backup_db, run_auto_backup, restore_backup, export_all, import_notes, export_note,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar LifeOS");
}
