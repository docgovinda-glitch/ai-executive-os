use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[derive(Debug, thiserror::Error)]
pub enum ShellError {
    #[error("spawn failed: {0}")]
    Spawn(String),
    #[error("command timed out after {0}s")]
    Timeout(u64),
    #[error("io error: {0}")]
    Io(String),
}

#[derive(serde::Serialize)]
pub struct ShellOutput {
    pub exit_code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub timed_out: bool,
    pub duration_ms: u128,
}

const MAX_OUTPUT_BYTES: usize = 256 * 1024;

fn read_all_available(reader: &mut impl Read, buffer: &mut Vec<u8>) {
    let mut chunk = [0u8; 8192];
    loop {
        match reader.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                buffer.extend_from_slice(&chunk[..n]);
                if buffer.len() >= MAX_OUTPUT_BYTES {
                    buffer.truncate(MAX_OUTPUT_BYTES);
                    break;
                }
            }
            Err(_) => break,
        }
    }
}

/// Runs `command` with `sh -c` inside `dir`, capturing stdout/stderr.
/// Kills the process if it exceeds `timeout_secs`.
pub fn run_in_dir(
    dir: &Path,
    command: &str,
    timeout_secs: u64,
) -> Result<ShellOutput, ShellError> {
    if !dir.is_dir() {
        return Err(ShellError::Spawn(format!("not a directory: {}", dir.display())));
    }
    let start = Instant::now();
    let mut child = Command::new("sh")
        .arg("-c")
        .arg(command)
        .current_dir(dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| ShellError::Spawn(e.to_string()))?;

    let deadline = start + Duration::from_secs(timeout_secs);
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let mut stdout = Vec::new();
                let mut stderr = Vec::new();
                if let Some(mut out) = child.stdout.take() {
                    read_all_available(&mut out, &mut stdout);
                }
                if let Some(mut err) = child.stderr.take() {
                    read_all_available(&mut err, &mut stderr);
                }
                return Ok(ShellOutput {
                    exit_code: status.code(),
                    stdout: String::from_utf8_lossy(&stdout).to_string(),
                    stderr: String::from_utf8_lossy(&stderr).to_string(),
                    timed_out: false,
                    duration_ms: start.elapsed().as_millis(),
                });
            }
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(ShellError::Timeout(timeout_secs));
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(e) => return Err(ShellError::Io(e.to_string())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runs_simple_command() {
        let dir = std::env::temp_dir();
        let out = run_in_dir(&dir, "echo hello", 10).unwrap();
        assert_eq!(out.exit_code, Some(0));
        assert_eq!(out.stdout.trim(), "hello");
        assert!(!out.timed_out);
    }

    #[test]
    fn captures_failure_and_stderr() {
        let dir = std::env::temp_dir();
        let out = run_in_dir(&dir, "echo oops >&2; exit 3", 10).unwrap();
        assert_eq!(out.exit_code, Some(3));
        assert_eq!(out.stderr.trim(), "oops");
    }

    #[test]
    fn enforces_timeout() {
        let dir = std::env::temp_dir();
        let result = run_in_dir(&dir, "sleep 5", 1);
        assert!(matches!(result, Err(ShellError::Timeout(1))));
    }

    #[test]
    fn rejects_missing_directory() {
        let result = run_in_dir(Path::new("/nonexistent-dir-xyz"), "echo hi", 5);
        assert!(matches!(result, Err(ShellError::Spawn(_))));
    }
}
