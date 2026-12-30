import type { McpServerConfig } from "../core/types";

export function McpServersEditor({
  servers,
  onChange,
}: {
  servers: McpServerConfig[];
  onChange: (servers: McpServerConfig[]) => void;
}) {
  const update = (index: number, patch: Partial<McpServerConfig>) => {
    onChange(servers.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  };
  const add = () => {
    onChange([...servers, { name: "", command: "", args: [] }]);
  };
  const remove = (index: number) => onChange(servers.filter((_, i) => i !== index));
  return (
    <div className="custom-tools">
      <div className="custom-tools-header">
        <strong>MCP plugin servers</strong>
        <button type="button" className="btn small-btn" onClick={add}>
          + Add server
        </button>
      </div>
      <p className="muted small">
        Connect Model Context Protocol servers (e.g. npx -y @modelcontextprotocol/server-memory).
        Their tools appear to the agent automatically as mcp:server:tool.
      </p>
      {servers.map((server, i) => (
        <div key={i} className="custom-tool-row">
          <div className="custom-tool-grid">
            <input
              value={server.name}
              placeholder="name (e.g. memory)"
              onChange={(e) => update(i, { name: e.currentTarget.value })}
            />
            <input
              value={server.command}
              placeholder="command (e.g. npx)"
              onChange={(e) => update(i, { command: e.currentTarget.value })}
            />
            <input
              value={server.args.join(" ")}
              placeholder="arguments, space separated (e.g. -y @modelcontextprotocol/server-memory)"
              onChange={(e) =>
                update(i, { args: e.currentTarget.value.split(" ").filter(Boolean) })
              }
            />
          </div>
          <button type="button" className="btn small-btn" onClick={() => remove(i)}>
            Remove
          </button>
        </div>
      ))}
    </div>
  );
}
