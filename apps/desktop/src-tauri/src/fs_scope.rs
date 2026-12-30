use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, thiserror::Error)]
pub enum FsScopeError {
    #[error("path escapes the workspace directory")]
    PathEscape,
    #[error("path is not valid UTF-8")]
    InvalidUtf8,
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

/// Resolves `relative` inside `root`, refusing any path that escapes the root
/// (including via `..` segments or symlinks).
pub fn resolve_in_scope(root: &Path, relative: &str) -> Result<PathBuf, FsScopeError> {
    let rel = Path::new(relative);
    if rel.is_absolute() {
        return Err(FsScopeError::PathEscape);
    }
    let canonical_root = root.canonicalize().map_err(|_| FsScopeError::PathEscape)?;
    let joined = canonical_root.join(rel);
    if joined.exists() {
        let resolved = joined.canonicalize().map_err(|_| FsScopeError::PathEscape)?;
        if resolved.starts_with(&canonical_root) {
            return Ok(resolved);
        }
        return Err(FsScopeError::PathEscape);
    }
    let parent = joined
        .parent()
        .ok_or(FsScopeError::PathEscape)?
        .canonicalize()
        .map_err(|_| FsScopeError::PathEscape)?;
    if !parent.starts_with(&canonical_root) {
        return Err(FsScopeError::PathEscape);
    }
    Ok(parent.join(joined.file_name().ok_or(FsScopeError::PathEscape)?))
}

#[derive(serde::Serialize)]
pub struct DirEntryInfo {
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
}

pub fn list_dir_in_scope(root: &Path, relative: &str) -> Result<Vec<DirEntryInfo>, FsScopeError> {
    let dir = resolve_in_scope(root, relative)?;
    let mut entries = Vec::new();
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let is_dir = entry.file_type()?.is_dir();
        let size = if is_dir {
            0
        } else {
            entry.metadata().map(|m| m.len()).unwrap_or(0)
        };
        entries.push(DirEntryInfo {
            name: entry
                .file_name()
                .to_str()
                .ok_or(FsScopeError::InvalidUtf8)?
                .to_string(),
            is_dir,
            size,
        });
    }
    entries.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(entries)
}

pub fn read_file_in_scope(root: &Path, relative: &str) -> Result<String, FsScopeError> {
    let path = resolve_in_scope(root, relative)?;
    Ok(fs::read_to_string(path)?)
}

pub fn write_file_in_scope(
    root: &Path,
    relative: &str,
    contents: &str,
) -> Result<(), FsScopeError> {
    let path = resolve_in_scope(root, relative)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, contents)?;
    Ok(())
}

pub fn search_files_in_scope(
    root: &Path,
    relative: &str,
    query: &str,
) -> Result<Vec<String>, FsScopeError> {
    let start = resolve_in_scope(root, relative)?;
    let needle = query.to_lowercase();
    let mut hits = Vec::new();
    fn walk(
        dir: &Path,
        root: &Path,
        needle: &str,
        hits: &mut Vec<String>,
    ) -> Result<(), FsScopeError> {
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let path = entry.path();
            if path.is_dir() {
                walk(&path, root, needle, hits)?;
            } else if let Ok(contents) = fs::read_to_string(&path) {
                if contents.to_lowercase().contains(needle) {
                    if let Ok(rel) = path.strip_prefix(root) {
                        hits.push(rel.to_string_lossy().to_string());
                    }
                }
            }
        }
        Ok(())
    }
    walk(&start, root, &needle, &mut hits)?;
    hits.sort();
    Ok(hits)
}

#[cfg(test)]
mod tests {
    use super::*;

    use std::sync::atomic::{AtomicUsize, Ordering};

    static TEST_SEQ: AtomicUsize = AtomicUsize::new(0);

    fn setup() -> (PathBuf, PathBuf) {
        let seq = TEST_SEQ.fetch_add(1, Ordering::SeqCst);
        let root = std::env::temp_dir().join(format!("aeos-test-{}-{}", std::process::id(), seq));
        let sub = root.join("notes");
        fs::create_dir_all(&sub).unwrap();
        fs::write(sub.join("a.txt"), "Hello World").unwrap();
        fs::write(root.join("b.md"), "meeting notes").unwrap();
        (root, sub)
    }

    #[test]
    fn resolve_accepts_relative_paths() {
        let (root, _) = setup();
        assert!(resolve_in_scope(&root, "notes/a.txt").is_ok());
        assert!(resolve_in_scope(&root, "notes/../b.md").is_ok());
    }

    #[test]
    fn resolve_rejects_escapes() {
        let (root, _) = setup();
        assert!(resolve_in_scope(&root, "../../etc/passwd").is_err());
        assert!(resolve_in_scope(&root, "/etc/passwd").is_err());
    }

    #[test]
    fn resolve_rejects_symlink_escape() {
        let (root, _) = setup();
        let outside = std::env::temp_dir().join(format!("aeos-out-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&outside);
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("secret.txt"), "secret").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, root.join("evil")).unwrap();
        assert!(resolve_in_scope(&root, "evil/secret.txt").is_err());
        let _ = std::fs::remove_dir_all(&outside);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn list_read_write_search() {
        let (root, _) = setup();
        let names: Vec<String> = list_dir_in_scope(&root, "notes")
            .unwrap()
            .into_iter()
            .map(|e| e.name)
            .collect();
        assert_eq!(names, vec!["a.txt"]);
        assert_eq!(read_file_in_scope(&root, "notes/a.txt").unwrap(), "Hello World");
        write_file_in_scope(&root, "notes/c.txt", "target found").unwrap();
        assert!(read_file_in_scope(&root, "notes/c.txt")
            .unwrap()
            .contains("target"));
        let hits = search_files_in_scope(&root, ".", "target found").unwrap();
        assert_eq!(hits, vec!["notes/c.txt"]);
        let _ = std::fs::remove_dir_all(&root);
    }
}
