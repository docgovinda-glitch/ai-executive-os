use std::fs;
use std::io::BufWriter;
use std::path::Path;

#[derive(Debug, thiserror::Error)]
pub enum ComputerError {
    #[error("screen capture failed: {0}")]
    Capture(String),
    #[error("input simulation failed: {0}")]
    Input(String),
    #[error("unknown key name: {0}")]
    UnknownKey(String),
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

#[derive(serde::Serialize)]
pub struct CaptureResult {
    pub path: String,
    pub width: u32,
    pub height: u32,
}

/// Captures the primary monitor and writes a PNG under `workspace_dir/screenshots/`.
pub fn capture_screen(workspace_dir: &Path, name: &str) -> Result<CaptureResult, ComputerError> {
    let screen = screenshots::Screen::all()
        .map_err(|e| ComputerError::Capture(e.to_string()))?
        .into_iter()
        .next()
        .ok_or_else(|| ComputerError::Capture("no monitor found".into()))?;
    let image = screen
        .capture_image_of_monitor()
        .map_err(|e| ComputerError::Capture(e.to_string()))?;
    let width = image.width();
    let height = image.height();

    let dir = workspace_dir.join("screenshots");
    fs::create_dir_all(&dir)?;
    let safe_name = if name.is_empty() { "shot".to_string() } else { name.to_string() };
    let path = dir.join(format!("{}.png", safe_name));

    let file = fs::File::create(&path)?;
    let mut encoder = png::Encoder::new(BufWriter::new(file), width, height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder
        .write_header()
        .map_err(|e| ComputerError::Capture(e.to_string()))?;
    writer
        .write_image_data(image.as_raw())
        .map_err(|e| ComputerError::Capture(e.to_string()))?;

    Ok(CaptureResult {
        path: path.to_string_lossy().to_string(),
        width,
        height,
    })
}

pub fn mouse_move(x: i32, y: i32) -> Result<(), ComputerError> {
    let mut enigo = make_enigo()?;
    enigo
        .mouse_move_to(x, y)
        .map_err(|e| ComputerError::Input(e.to_string()))
}

pub fn mouse_click(x: i32, y: i32, button: &str, double: bool) -> Result<(), ComputerError> {
    let mut enigo = make_enigo()?;
    if x >= 0 && y >= 0 {
        enigo
            .mouse_move_to(x, y)
            .map_err(|e| ComputerError::Input(e.to_string()))?;
    }
    let button = parse_button(button)?;
    let clicks = if double { 2 } else { 1 };
    for _ in 0..clicks {
        enigo
            .mouse_click(button)
            .map_err(|e| ComputerError::Input(e.to_string()))?;
    }
    Ok(())
}

pub fn scroll(amount_y: i32) -> Result<(), ComputerError> {
    let mut enigo = make_enigo()?;
    enigo
        .mouse_scroll_y(amount_y)
        .map_err(|e| ComputerError::Input(e.to_string()))?;
    Ok(())
}

pub fn type_text(text: &str) -> Result<(), ComputerError> {
    let mut enigo = make_enigo()?;
    enigo
        .key_sequence(text)
        .map_err(|e| ComputerError::Input(e.to_string()))
}

pub fn press_key(key: &str) -> Result<(), ComputerError> {
    let key_binding = parse_key(key)?;
    let mut enigo = make_enigo()?;
    enigo
        .key_click(key_binding)
        .map_err(|e| ComputerError::Input(e.to_string()))
}

fn make_enigo() -> Result<enigo::Enigo, ComputerError> {
    enigo::Enigo::new(&enigo::Settings::default())
        .map_err(|e| ComputerError::Input(e.to_string()))
}

fn parse_button(button: &str) -> Result<enigo::MouseButton, ComputerError> {
    match button.to_lowercase().as_str() {
        "left" | "" => Ok(enigo::MouseButton::Left),
        "right" => Ok(enigo::MouseButton::Right),
        "middle" => Ok(enigo::MouseButton::Middle),
        other => Err(ComputerError::Input(format!("unknown button: {other}"))),
    }
}

/// Maps friendly key names to enigo keys. Supports "ctrl+a"-style combos.
fn parse_key(name: &str) -> Result<enigo::Key, ComputerError> {
    let lower = name.trim().to_lowercase();
    let key = match lower.as_str() {
        "enter" | "return" => enigo::Key::Return,
        "tab" => enigo::Key::Tab,
        "esc" | "escape" => enigo::Key::Escape,
        "backspace" => enigo::Key::Backspace,
        "delete" | "del" => enigo::Key::Delete,
        "space" => enigo::Key::Space,
        "up" => enigo::Key::UpArrow,
        "down" => enigo::Key::DownArrow,
        "left" => enigo::Key::LeftArrow,
        "right" => enigo::Key::RightArrow,
        "home" => enigo::Key::Home,
        "end" => enigo::Key::End,
        "pageup" => enigo::Key::PageUp,
        "pagedown" => enigo::Key::PageDown,
        "f1" => enigo::Key::F1,
        "f2" => enigo::Key::F2,
        "f3" => enigo::Key::F3,
        "f4" => enigo::Key::F4,
        "f5" => enigo::Key::F5,
        "f6" => enigo::Key::F6,
        "f7" => enigo::Key::F7,
        "f8" => enigo::Key::F8,
        "f9" => enigo::Key::F9,
        "f10" => enigo::Key::F10,
        "f11" => enigo::Key::F11,
        "f12" => enigo::Key::F12,
        single if single.len() == 1 => {
            return Ok(enigo::Key::Layout(single.chars().next().unwrap()));
        }
        other => return Err(ComputerError::UnknownKey(other.to_string())),
    };
    Ok(key)
}
