import type { AgentStep } from "../core/agent";

export interface UiMessage {
  role: "user" | "assistant";
  content: string;
  steps: AgentStep[];
}

export function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function MessageBubble({
  message,
  live = false,
}: {
  message: UiMessage;
  live?: boolean;
}) {
  return (
    <div className={`bubble ${message.role}`}>
      <div className="bubble-role">{message.role === "user" ? "You" : "Assistant"}</div>
      <div className="bubble-content">{message.content}</div>
      {message.steps.length > 0 && (
        <details className="steps" open={live}>
          <summary>Tool activity ({message.steps.length})</summary>
          {message.steps.map((s, i) => (
            <div key={i} className="step">
              <span className="step-tool">{s.tool}</span>
              {s.thought && <span className="step-thought">{s.thought}</span>}
              {s.observation != null && (
                <pre className="step-obs">{truncate(s.observation, 400)}</pre>
              )}
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

