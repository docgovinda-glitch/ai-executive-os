import type { CustomTool } from "../core/types";

export function CustomToolsEditor({
  tools,
  onChange,
}: {
  tools: CustomTool[];
  onChange: (tools: CustomTool[]) => void;
}) {
  const update = (index: number, patch: Partial<CustomTool>) => {
    onChange(tools.map((t, i) => (i === index ? { ...t, ...patch } : t)));
  };
  const add = () => {
    onChange([
      ...tools,
      {
        name: "",
        description: "",
        method: "GET",
        urlTemplate: "",
        headers: {},
        bodyTemplate: "",
      },
    ]);
  };
  const remove = (index: number) => onChange(tools.filter((_, i) => i !== index));
  return (
    <div className="custom-tools">
      <div className="custom-tools-header">
        <strong>Custom HTTP tools</strong>
        <button type="button" className="btn small-btn" onClick={add}>
          + Add tool
        </button>
      </div>
      <p className="muted small">
        Call any HTTP API as an agent tool. Use &#123;&#123;param&#125;&#125; placeholders in
        the URL or body; the agent fills them from its arguments.
      </p>
      {tools.map((tool, i) => (
        <div key={i} className="custom-tool-row">
          <div className="custom-tool-grid">
            <input
              value={tool.name}
              placeholder="name (e.g. stock_price)"
              onChange={(e) => update(i, { name: e.currentTarget.value })}
            />
            <select
              value={tool.method}
              onChange={(e) =>
                update(i, { method: e.currentTarget.value as CustomTool["method"] })
              }
            >
              <option value="GET">GET</option>
              <option value="POST">POST</option>
            </select>
            <input
              value={tool.description}
              placeholder="description for the agent"
              onChange={(e) => update(i, { description: e.currentTarget.value })}
            />
            <input
              value={tool.urlTemplate}
              placeholder="https://api.example.com/quote?symbol={{symbol}}"
              onChange={(e) => update(i, { urlTemplate: e.currentTarget.value })}
            />
            <input
              value={tool.bodyTemplate}
              placeholder='POST body template, e.g. {"q": "{{query}}"}'
              onChange={(e) => update(i, { bodyTemplate: e.currentTarget.value })}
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
