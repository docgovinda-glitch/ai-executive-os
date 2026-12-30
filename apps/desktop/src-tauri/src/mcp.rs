use std::io::{BufRead, BufReader, Write};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

#[derive(Debug, thiserror::Error)]
pub enum McpError {
    #[error("spawn failed: {0}")]
    Spawn(String),
    #[error("protocol error: {0}")]
    Protocol(String),
    #[error("timeout waiting for server response")]
    Timeout,
    #[error("io error: {0}")]
    Io(String),
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
pub struct McpTool {
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(rename = "inputSchema", default)]
    pub input_schema: serde_json::Value,
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
pub struct McpServerConfig {
    pub name: String,
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
}

const PROTOCOL_VERSION: &str = "2024-11-05";
const LINE_TIMEOUT: Duration = Duration::from_secs(20);

struct ServerProcess {
    child: Child,
    stdin: std::process::ChildStdin,
    lines: mpsc::Receiver<Result<serde_json::Value, McpError>>,
}

impl ServerProcess {
    fn start(config: &McpServerConfig) -> Result<Self, McpError> {
        let mut child = Command::new(&config.command)
            .args(&config.args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| McpError::Spawn(e.to_string()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| McpError::Io("stdout unavailable".into()))?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| McpError::Io("stdin unavailable".into()))?;
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            loop {
                let mut line = String::new();
                match reader.read_line(&mut line) {
                    Ok(0) => {
                        let _ = tx.send(Err(McpError::Protocol("server closed stdout".into())));
                        break;
                    }
                    Ok(_) => {
                        if line.trim().is_empty() {
                            continue;
                        }
                        let parsed = serde_json::from_str(line.trim())
                            .map_err(|e| McpError::Protocol(format!("invalid JSON: {e}")));
                        if tx.send(parsed).is_err() {
                            break;
                        }
                    }
                    Err(e) => {
                        let _ = tx.send(Err(McpError::Io(e.to_string())));
                        break;
                    }
                }
            }
        });
        Ok(Self { child, stdin, lines: rx })
    }

    fn write(&mut self, payload: &serde_json::Value) -> Result<(), McpError> {
        let mut line = serde_json::to_string(payload)
            .map_err(|e| McpError::Protocol(e.to_string()))?;
        line.push('\n');
        self.stdin
            .write_all(line.as_bytes())
            .map_err(|e| McpError::Io(e.to_string()))?;
        self.stdin.flush().map_err(|e| McpError::Io(e.to_string()))
    }

    fn read(&mut self) -> Result<serde_json::Value, McpError> {
        match self.lines.recv_timeout(LINE_TIMEOUT) {
            Ok(result) => result,
            Err(mpsc::RecvTimeoutError::Timeout) => Err(McpError::Timeout),
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                Err(McpError::Protocol("server reader disconnected".into()))
            }
        }
    }
}

impl Drop for ServerProcess {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn request(server: &mut ServerProcess, id: i64, method: &str, params: serde_json::Value) -> Result<serde_json::Value, McpError> {
    server.write(
        &serde_json::json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params,
        }),
    )?;
    loop {
        let response = server.read()?;
        if response.get("id") != Some(&serde_json::json!(id)) {
            continue;
        }
        if let Some(err) = response.get("error") {
            return Err(McpError::Protocol(err.to_string()));
        }
        return Ok(response
            .get("result")
            .cloned()
            .ok_or_else(|| McpError::Protocol("missing result".into()))?);
    }
}

fn handshake(server: &mut ServerProcess) -> Result<(), McpError> {
    request(
        server,
        0,
        "initialize",
        serde_json::json!({
            "protocolVersion": PROTOCOL_VERSION,
            "capabilities": {},
            "clientInfo": { "name": "ai-executive-os", "version": "0.1.0" },
        }),
    )?;
    server.write(&serde_json::json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }))
}

/// Spawns the server, performs the MCP handshake, lists tools, and shuts down.
pub fn list_tools(config: &McpServerConfig) -> Result<Vec<McpTool>, McpError> {
    let mut server = ServerProcess::start(config)?;
    handshake(&mut server)?;
    let result = request(&mut server, 1, "tools/list", serde_json::json!({}))?;
    let tools = result
        .get("tools")
        .and_then(|t| t.as_array())
        .ok_or_else(|| McpError::Protocol("tools/list missing tools array".into()))?;
    let mut parsed = Vec::new();
    for tool in tools {
        parsed.push(serde_json::from_value(tool.clone()).map_err(|e| McpError::Protocol(e.to_string()))?);
    }
    Ok(parsed)
}

/// Spawns the server, performs the handshake, and calls one tool.
/// Returns the concatenated text content of the tool result.
pub fn call_tool(
    config: &McpServerConfig,
    tool: &str,
    arguments: serde_json::Value,
) -> Result<String, McpError> {
    let mut server = ServerProcess::start(config)?;
    handshake(&mut server)?;
    let result = request(
        &mut server,
        1,
        "tools/call",
        serde_json::json!({ "name": tool, "arguments": arguments }),
    )?;
    if result.get("isError") == Some(&serde_json::json!(true)) {
        return Err(McpError::Protocol("tool reported an error".into()));
    }
    let content = result
        .get("content")
        .and_then(|c| c.as_array())
        .ok_or_else(|| McpError::Protocol("tools/call missing content".into()))?;
    let mut text = String::new();
    for block in content {
        if block.get("type") == Some(&serde_json::json!("text")) {
            if let Some(t) = block.get("text").and_then(|t| t.as_str()) {
                text.push_str(t);
                text.push('\n');
            }
        }
    }
    Ok(text.trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const MOCK_SERVER: &str = r#"
import json, sys

def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    msg = json.loads(line)
    method = msg.get("method")
    if method == "initialize":
        send({"jsonrpc": "2.0", "id": msg["id"], "result": {"protocolVersion": "2024-11-05", "capabilities": {"tools": {}}, "serverInfo": {"name": "mock", "version": "1.0"}}})
    elif method == "notifications/initialized":
        pass
    elif method == "tools/list":
        send({"jsonrpc": "2.0", "id": msg["id"], "result": {"tools": [
            {"name": "echo", "description": "Echo a message", "inputSchema": {"type": "object", "properties": {"message": {"type": "string"}}, "required": ["message"]}},
            {"name": "add", "description": "Add numbers", "inputSchema": {"type": "object", "properties": {"a": {"type": "number"}, "b": {"type": "number"}}}}
        ]}})
    elif method == "tools/call":
        name = msg["params"]["name"]
        if name == "echo":
            text = "echo: " + msg["params"]["arguments"]["message"]
            send({"jsonrpc": "2.0", "id": msg["id"], "result": {"content": [{"type": "text", "text": text}]}})
        elif name == "add":
            total = msg["params"]["arguments"]["a"] + msg["params"]["arguments"]["b"]
            send({"jsonrpc": "2.0", "id": msg["id"], "result": {"content": [{"type": "text", "text": str(total)}]}})
        else:
            send({"jsonrpc": "2.0", "id": msg["id"], "error": {"code": -32602, "message": "unknown tool"}})
    else:
        send({"jsonrpc": "2.0", "id": msg.get("id", 0), "error": {"code": -32601, "message": "unknown method"}})
"#;

    use std::sync::atomic::{AtomicUsize, Ordering};
    static TEST_SEQ: AtomicUsize = AtomicUsize::new(0);

    fn mock_config() -> (McpServerConfig, TempPathGuard) {
        let seq = TEST_SEQ.fetch_add(1, Ordering::SeqCst);
        let dir = std::env::temp_dir().join(format!("mcp-test-{}-{}", std::process::id(), seq));
        let _ = std::fs::create_dir_all(&dir);
        let script = dir.join("mock_server.py");
        std::fs::write(&script, MOCK_SERVER).unwrap();
        let config = McpServerConfig {
            name: "mock".into(),
            command: "python3".into(),
            args: vec![script.to_string_lossy().to_string()],
        };
        (config, TempPathGuard(dir))
    }

    struct TempPathGuard(std::path::PathBuf);
    impl Drop for TempPathGuard {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn lists_tools_from_real_server() {
        let (config, _guard) = mock_config();
        let tools = list_tools(&config).unwrap();
        let names: Vec<&str> = tools.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, vec!["echo", "add"]);
        assert_eq!(tools[0].description, "Echo a message");
    }

    #[test]
    fn calls_tools_with_arguments() {
        let (config, _guard) = mock_config();
        let out = call_tool(&config, "echo", serde_json::json!({"message": "hello"})).unwrap();
        assert_eq!(out, "echo: hello");
        let sum = call_tool(&config, "add", serde_json::json!({"a": 2, "b": 40})).unwrap();
        assert_eq!(sum, "42");
    }

    #[test]
    fn surfaces_unknown_tool_errors() {
        let (config, _guard) = mock_config();
        let err = call_tool(&config, "nope", serde_json::json!({})).unwrap_err();
        assert!(matches!(err, McpError::Protocol(_)));
    }

    #[test]
    fn reports_spawn_failures() {
        let config = McpServerConfig {
            name: "bad".into(),
            command: "/nonexistent-mcp-binary".into(),
            args: vec![],
        };
        assert!(matches!(list_tools(&config), Err(McpError::Spawn(_))));
    }

    #[test]
    fn times_out_on_silent_servers() {
        let config = McpServerConfig {
            name: "silent".into(),
            command: "sleep".into(),
            args: vec!["60".into()],
        };
        let _ = std::io::stdout().flush();
        let err = list_tools(&config).unwrap_err();
        assert!(matches!(err, McpError::Timeout { .. }) || matches!(err, McpError::Protocol(_)));
    }
}
