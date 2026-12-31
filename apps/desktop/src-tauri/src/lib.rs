mod computer;
mod fs_scope;
mod mcp;
mod shell;

use std::fs;
use std::path::PathBuf;
use tauri::Manager;

#[tauri::command]
fn fs_write_base64(app: tauri::AppHandle, path: &str, base64_data: &str) -> Result<(), String> {
    let root = workspace_path(&app).map_err(|e| e.to_string())?;
    let bytes = base64::Engine::decode(&base64::engine::general_purpose::STANDARD, base64_data)
        .map_err(|e| e.to_string())?;
    let target = fs_scope::resolve_in_scope(&root, path).map_err(|e| e.to_string())?;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(target, bytes).map_err(|e| e.to_string())
}

#[tauri::command]
fn mcp_list_tools(server: mcp::McpServerConfig) -> Result<Vec<mcp::McpTool>, String> {
    mcp::list_tools(&server).map_err(|e| e.to_string())
}

#[tauri::command]
fn mcp_call_tool(
    server: mcp::McpServerConfig,
    tool: &str,
    arguments: serde_json::Value,
) -> Result<String, String> {
    mcp::call_tool(&server, tool, arguments).map_err(|e| e.to_string())
}

#[tauri::command]
fn sh_run(app: tauri::AppHandle, command: &str, timeout_secs: Option<u64>) -> Result<shell::ShellOutput, String> {
    let root = workspace_path(&app).map_err(|e| e.to_string())?;
    shell::run_in_dir(&root, command, timeout_secs.unwrap_or(30)).map_err(|e| e.to_string())
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
#[tauri::command]
fn sh_run(_app: tauri::AppHandle, _command: &str, _timeout_secs: Option<u64>) -> Result<shell::ShellOutput, String> {
    Err("Shell commands are not available on iOS".to_string())
}

#[tauri::command]
fn screen_capture(app: tauri::AppHandle, name: Option<&str>) -> Result<computer::CaptureResult, String> {
    let root = workspace_path(&app).map_err(|e| e.to_string())?;
    computer::capture_screen(&root, name.unwrap_or("")).map_err(|e| e.to_string())
}

#[tauri::command]
fn mouse_click(x: Option<i32>, y: Option<i32>, button: Option<&str>, double: Option<bool>) -> Result<(), String> {
    computer::mouse_click(x.unwrap_or(-1), y.unwrap_or(-1), button.unwrap_or("left"), double.unwrap_or(false))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn mouse_move(x: i32, y: i32) -> Result<(), String> {
    computer::mouse_move(x, y).map_err(|e| e.to_string())
}

#[tauri::command]
fn scroll(amount_y: i32) -> Result<(), String> {
    computer::scroll(amount_y).map_err(|e| e.to_string())
}

#[tauri::command]
fn type_text(text: &str) -> Result<(), String> {
    computer::type_text(text).map_err(|e| e.to_string())
}

#[tauri::command]
fn press_key(key: &str) -> Result<(), String> {
    computer::press_key(key).map_err(|e| e.to_string())
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
#[tauri::command]
fn screen_capture(_app: tauri::AppHandle, _name: Option<&str>) -> Result<(), String> {
    Err("Screen capture is not available on iOS".to_string())
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
#[tauri::command]
fn mouse_click(_x: Option<i32>, _y: Option<i32>, _button: Option<&str>, _double: Option<bool>) -> Result<(), String> {
    Err("Computer control is not available on iOS".to_string())
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
#[tauri::command]
fn mouse_move(_x: i32, _y: i32) -> Result<(), String> {
    Err("Computer control is not available on iOS".to_string())
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
#[tauri::command]
fn scroll(_amount_y: i32) -> Result<(), String> {
    Err("Computer control is not available on iOS".to_string())
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
#[tauri::command]
fn type_text(_text: &str) -> Result<(), String> {
    Err("Computer control is not available on iOS".to_string())
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
#[tauri::command]
fn press_key(_key: &str) -> Result<(), String> {
    Err("Computer control is not available on iOS".to_string())
}

#[tauri::command]
fn secret_set(key: &str, value: &str) -> Result<(), String> {
    keyring::Entry::new("ai-executive-os", key)
        .and_then(|entry| entry.set_password(value))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn secret_get(key: &str) -> Result<String, String> {
    let entry = keyring::Entry::new("ai-executive-os", key).map_err(|e| e.to_string())?;
    entry.get_password().map_err(|e| e.to_string())
}

#[tauri::command]
fn secret_delete(key: &str) -> Result<(), String> {
    let entry = keyring::Entry::new("ai-executive-os", key).map_err(|e| e.to_string())?;
    entry
        .delete_credential()
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn workspace_dir(app: tauri::AppHandle) -> Result<String, String> {
    let dir = workspace_path(&app).map_err(|e| e.to_string())?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn fs_list(app: tauri::AppHandle, path: &str) -> Result<Vec<fs_scope::DirEntryInfo>, String> {
    let root = workspace_path(&app).map_err(|e| e.to_string())?;
    fs_scope::list_dir_in_scope(&root, path).map_err(|e| e.to_string())
}

#[tauri::command]
fn fs_read(app: tauri::AppHandle, path: &str) -> Result<String, String> {
    let root = workspace_path(&app).map_err(|e| e.to_string())?;
    fs_scope::read_file_in_scope(&root, path).map_err(|e| e.to_string())
}

#[tauri::command]
fn fs_write(app: tauri::AppHandle, path: &str, contents: &str) -> Result<(), String> {
    let root = workspace_path(&app).map_err(|e| e.to_string())?;
    fs_scope::write_file_in_scope(&root, path, contents).map_err(|e| e.to_string())
}

#[tauri::command]
fn fs_search(app: tauri::AppHandle, path: &str, query: &str) -> Result<Vec<String>, String> {
    let root = workspace_path(&app).map_err(|e| e.to_string())?;
    fs_scope::search_files_in_scope(&root, path, query).map_err(|e| e.to_string())
}

fn workspace_path(app: &tauri::AppHandle) -> Result<PathBuf, std::io::Error> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|_| std::io::Error::new(std::io::ErrorKind::NotFound, "app data dir"))?;
    let workspace = dir.join("workspace");
    fs::create_dir_all(&workspace)?;
    Ok(workspace)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            workspace_dir,
            fs_list,
            fs_read,
            fs_write,
            fs_search,
            fs_write_base64,
            secret_set,
            secret_get,
            secret_delete,
            mcp_list_tools,
            mcp_call_tool,
            sh_run,
            screen_capture,
            mouse_click,
            mouse_move,
            scroll,
            type_text,
            press_key
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
