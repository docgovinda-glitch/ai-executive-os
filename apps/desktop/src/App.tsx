import { useCallback, useEffect, useRef, useState } from "react";
import { runAgent, type AgentStep } from "./core/agent";
import { createProvider } from "./core/providers";
import { GOALS_TEMPLATE, ensureGoalsTemplate, loadGoals } from "./core/goals";
import { KNOWLEDGE_TEMPLATE, ensureKnowledgeTemplate, loadKnowledge } from "./core/knowledge";
import {
  DISTILL_SYSTEM_PROMPT,
  distillMessages,
  mergeKnowledge,
  parseSettings,
  settingsToJson,
} from "./core/distill";
import { allToolDefinitions } from "./core/tools";
import {
  addMessage,
  createConversation,
  deleteConversation,
  getMessages,
  initSchema,
  listConversations,
  searchMessages,
  titleFromPrompt,
} from "./core/storage";
import {
  SqlitePort,
  TauriComputerPort,
  TauriFsPort,
  TauriHttpPort,
  TauriShellPort,
  getDb,
  loadSettings,
  providerFetch,
  saveSettings,
} from "./core/tauri-adapter";
import { MODEL_PRESETS } from "./core/types";
import type {
  ChatMessage,
  CustomTool,
  Settings,
  StoredConversation,
} from "./core/types";
import "./App.css";

interface UiMessage {
  role: "user" | "assistant";
  content: string;
  steps: AgentStep[];
}

function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const [knowledge, setKnowledge] = useState("");
  const [goalsOpen, setGoalsOpen] = useState(false);
  const [goals, setGoals] = useState("");
  const [conversations, setConversations] = useState<StoredConversation[]>([]);
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [liveSteps, setLiveSteps] = useState<AgentStep[]>([]);
  const [liveDraft, setLiveDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<{
    tool: string;
    args: Record<string, unknown>;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const [distillDraft, setDistillDraft] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Awaited<ReturnType<typeof searchMessages>> | null>(null);
  const [filesOpen, setFilesOpen] = useState(false);
  const [suggestDistill, setSuggestDistill] = useState(false);
  const stopRef = useRef(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    (async () => {
      try {
        const db = new SqlitePort(await getDb());
        await initSchema(db);
        setConversations(await listConversations(db));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
      try {
        const fs = new TauriFsPort();
        await ensureKnowledgeTemplate(fs);
        setKnowledge(await loadKnowledge(fs));
        await ensureGoalsTemplate(fs);
        setGoals(await loadGoals(fs));
      } catch {
        /* knowledge and goals are optional */
      }
    })();
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, liveSteps, liveDraft]);

  const openConversation = useCallback(async (id: number) => {
    const db = new SqlitePort(await getDb());
    const rows = await getMessages(db, id);
    setCurrentId(id);
    setError(null);
    const ui: UiMessage[] = [];
    let pendingSteps: AgentStep[] = [];
    for (const row of rows) {
      if (row.role === "user") {
        pendingSteps = [];
        ui.push({ role: "user", content: row.content, steps: [] });
      } else if (row.role === "assistant") {
        ui.push({ role: "assistant", content: row.content, steps: pendingSteps });
        pendingSteps = [];
      } else {
        pendingSteps.push({
          thought: "",
          tool: "tool",
          args: {},
          observation: row.content,
        });
      }
    }
    setMessages(ui);
  }, []);

  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      const files = Array.from(e.dataTransfer.files).slice(0, 8);
      if (files.length === 0 || busy) return;
      const fs = new TauriFsPort();
      const saved: string[] = [];
      for (const file of files) {
        const safe = file.name.replace(/[^\w.@ -]/g, "_").slice(0, 120) || "file";
        const target = `uploads/${safe}`;
        try {
          if (file.size <= 4 * 1024 * 1024 && file.type.startsWith("text/")) {
            await fs.write(target, await file.text());
          } else {
            const bytes = new Uint8Array(await file.arrayBuffer());
            let binary = "";
            const chunk = 0x8000;
            for (let i = 0; i < bytes.length; i += chunk) {
              binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
            }
            const b64 = btoa(binary);
            await fs.writeBase64(target, b64);
          }
          saved.push(target);
        } catch (err) {
          setError(`Could not save ${file.name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      if (saved.length > 0) {
        setInput((prev) =>
          prev
            ? `${prev}\n\nI've uploaded: ${saved.join(", ")}.`
            : `I've uploaded: ${saved.join(", ")}.`
        );
      }
    },
    [busy]
  );

  const newConversation = useCallback(() => {
    setCurrentId(null);
    setMessages([]);
    setError(null);
  }, []);

  const removeConversation = useCallback(
    async (id: number) => {
      const db = new SqlitePort(await getDb());
      await deleteConversation(db, id);
      setConversations(await listConversations(db));
      if (currentId === id) newConversation();
    },
    [currentId, newConversation]
  );

  const send = useCallback(async () => {
    const prompt = input.trim();
    if (!prompt || busy) return;
    setInput("");
    setBusy(true);
    stopRef.current = false;
    setLiveSteps([]);
    setLiveDraft("");
    setError(null);

    let conversationId = currentId;
    const db = new SqlitePort(await getDb());
    try {
      if (conversationId === null) {
        conversationId = await createConversation(db, titleFromPrompt(prompt));
        setCurrentId(conversationId);
        setConversations(await listConversations(db));
      }
      await addMessage(db, conversationId, "user", prompt);
      const history: ChatMessage[] = [
        ...messages.map((m) => ({ role: m.role, content: m.content }) as ChatMessage),
        { role: "user", content: prompt },
      ];

      const provider = createProvider(settings, providerFetch);
      const result = await runAgent(
        provider,
        history,
        {
          fs: new TauriFsPort(),
          http: new TauriHttpPort(),
          shell: new TauriShellPort(),
          clock: () => new Date().toISOString(),
          ...(settings.computerControlEnabled
            ? { computer: new TauriComputerPort() }
            : {}),
          confirm: settings.alwaysAllowTools.length > 0
            ? (tool: string, args: Record<string, unknown>) =>
                settings.alwaysAllowTools.includes(tool)
                  ? Promise.resolve(true)
                  : confirmAction(tool, args)
            : confirmAction,
          createCustomTool,
        },
        {
          maxSteps: settings.maxSteps,
          customTools: settings.customTools,
          shellEnabled: settings.shellEnabled,
          computerControlEnabled: settings.computerControlEnabled,
          knowledge,
          goals,
          callbacks: {
            onStep: (s) => setLiveSteps((prev) => [...prev, s]),
            onDelta: (t) => setLiveDraft((prev) => prev + t),
            shouldStop: () => stopRef.current,
          },
        }
      );

      await addMessage(db, conversationId, "assistant", result.answer);
      for (const step of result.steps) {
        await addMessage(db, conversationId, "tool", step.observation ?? "");
      }
      setMessages((prev) => [...prev, { role: "user", content: prompt, steps: [] }]);
      setMessages((prev) => {
        const next: UiMessage[] = [
          ...prev,
          { role: "assistant", content: result.answer, steps: result.steps },
        ];
        if (next.filter((m) => m.role === "user").length >= 5) setSuggestDistill(true);
        return next;
      });
      if (result.error && result.error !== "aborted") setError(result.error);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      setMessages((prev) => [...prev, { role: "user", content: prompt, steps: [] }]);
    } finally {
      setLiveSteps([]);
      setLiveDraft("");
      setBusy(false);
    }
  }, [input, busy, currentId, messages, settings]);

  const toolCount = allToolDefinitions(
    settings.customTools,
    settings.shellEnabled,
    settings.computerControlEnabled
  ).length;

  const distillConversation = useCallback(async () => {
    if (currentId === null || busy) return;
    setBusy(true);
    stopRef.current = false;
    setError(null);
    setLiveDraft("");
    try {
      const db = new SqlitePort(await getDb());
      const rows = await getMessages(db, currentId);
      const conversation = rows
        .filter((r) => r.role === "user" || r.role === "assistant")
        .map((r) => ({
          role: r.role === "user" ? ("user" as const) : ("assistant" as const),
          content: r.content,
        }));
      if (conversation.length === 0) return;
      const provider = createProvider(settings, providerFetch);
      const distilled = await provider.complete({
        system: DISTILL_SYSTEM_PROMPT,
        tools: [],
        messages: distillMessages(conversation),
      });
      setDistillDraft(distilled.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [currentId, busy, settings]);

  const saveDistilled = useCallback(async () => {
    if (distillDraft === null) return;
    const merged = mergeKnowledge(knowledge, distillDraft);
    if (merged !== knowledge) {
      await new TauriFsPort().write("knowledge.md", merged);
      setKnowledge(merged);
    }
    setDistillDraft(null);
  }, [distillDraft, knowledge]);

  const runSearch = useCallback(async () => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
    try {
      const db = new SqlitePort(await getDb());
      setSearchResults(await searchMessages(db, q));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [searchQuery]);

  const confirmAction = useCallback((tool: string, args: Record<string, unknown>) => {
    return new Promise<boolean>((resolve) => {
      setPendingAction({ tool, args, resolve });
    });
  }, []);

  const createCustomTool = useCallback(
    async (tool: CustomTool) => {
      const next = {
        ...settings,
        customTools: [...settings.customTools.filter((t) => t.name !== tool.name), tool],
      };
      setSettings(next);
      saveSettings(next);
    },
    [settings]
  );

  const exportConversation = useCallback(async () => {
    if (currentId === null) return;
    const db = new SqlitePort(await getDb());
    const conv = conversations.find((c) => c.id === currentId);
    const rows = await getMessages(db, currentId);
    const md = [
      `# ${conv?.title ?? "Conversation"}`,
      "",
      ...rows.map((r) => `**${r.role === "user" ? "You" : r.role}**: ${r.content}`),
      "",
    ].join("\n");
    const slug = (conv?.title ?? "conversation")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40);
    await new TauriFsPort().write(`exports/${slug}-${currentId}.md`, md);
    setError(null);
  }, [currentId, conversations]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-header">
          <h1>AI Executive OS</h1>
          <button className="btn primary" onClick={newConversation}>
            + New chat
          </button>
          <form
            className="search-form"
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch();
            }}
          >
            <input
              value={searchQuery}
              placeholder="Search all conversations…"
              onChange={(e) => {
                setSearchQuery(e.currentTarget.value);
                if (!e.currentTarget.value.trim()) setSearchResults(null);
              }}
            />
          </form>
        </div>
        {searchResults && (
          <div className="search-results">
            <div className="search-results-header">
              <span>
                {searchResults.length === 0
                  ? "No matches"
                  : `${searchResults.length} match${searchResults.length === 1 ? "" : "es"}`}
              </span>
              <button
                className="btn small-btn"
                onClick={() => {
                  setSearchResults(null);
                  setSearchQuery("");
                }}
              >
                Clear
              </button>
            </div>
            {searchResults.map((hit, i) => (
              <button
                key={i}
                className="search-hit"
                onClick={() => {
                  void openConversation(hit.conversation_id);
                  setSearchResults(null);
                  setSearchQuery("");
                }}
              >
                <span className="search-hit-title">{hit.title}</span>
                <span className="search-hit-excerpt">{hit.excerpt}</span>
              </button>
            ))}
          </div>
        )}
        <ul className="conversation-list">
          {conversations.map((c) => (
            <li
              key={c.id}
              className={c.id === currentId ? "active" : ""}
              onClick={() => c.id && openConversation(c.id)}
            >
              <span className="conv-title">{c.title}</span>
              <button
                className="btn icon"
                title="Delete conversation"
                onClick={(e) => {
                  e.stopPropagation();
                  c.id && removeConversation(c.id);
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        <div className="sidebar-footer">
          <button className="btn" onClick={() => setFilesOpen(true)}>
            📁 Files
          </button>
          <button className="btn" onClick={() => setGoalsOpen(true)}>
            🎯 Goals
          </button>
          <button className="btn" onClick={() => setKnowledgeOpen(true)}>
            📘 Knowledge
          </button>
          <button className="btn" onClick={() => setSettingsOpen(true)}>
            ⚙ Settings
          </button>
        </div>
      </aside>

      <main
        className="chat"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          void handleDrop(e);
        }}
      >
        <header className="chat-header">
          <span>
            {settings.provider} · {settings.model || "(no model)"}
          </span>
          <span className="header-actions">
            <span className="muted">{toolCount} tools ready · local-first</span>
            <button
              className="btn small-btn"
              disabled={currentId === null}
              onClick={exportConversation}
              title="Export this conversation as Markdown into the workspace"
            >
              ⬇ Export
            </button>
            <button
              className="btn small-btn"
              disabled={currentId === null || busy}
              onClick={distillConversation}
              title="Extract durable knowledge from this conversation into the knowledge base"
            >
              ✨ Distill
            </button>
          </span>
        </header>

        <div className="message-list">
          {messages.length === 0 && (
            <div className="empty-state">
              <h2>Your executive assistant</h2>
              <p>
                Ask me to research, draft documents, or organize files in your
                workspace. Everything stays on this device.
              </p>
              <div className="skill-chips">
                {EXECUTIVE_SKILLS.map((skill) => (
                  <button key={skill.label} className="btn chip" onClick={() => setInput(skill.prompt)}>
                    {skill.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <MessageBubble key={i} message={m} />
          ))}
          {liveSteps.length > 0 && (
            <MessageBubble
              message={{ role: "assistant", content: "Working…", steps: liveSteps }}
              live
            />
          )}
          {liveDraft && (
            <div className="bubble assistant">
              <div className="bubble-role">Assistant · streaming</div>
              <div className="bubble-content">{liveDraft}</div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {error && <div className="error-banner">{error}</div>}

        {suggestDistill && !busy && currentId !== null && distillDraft === null && (
          <div className="suggest-banner">
            <span>That's a substantive conversation. Save its durable points to your knowledge base?</span>
            <div className="composer-actions">
              <button
                className="btn small-btn"
                onClick={() => {
                  void distillConversation();
                  setSuggestDistill(false);
                }}
              >
                ✨ Distill now
              </button>
              <button className="btn small-btn" onClick={() => setSuggestDistill(false)}>
                Dismiss
              </button>
            </div>
          </div>
        )}

        <footer className="composer">
          <textarea
            value={input}
            placeholder="Ask anything… (Enter to send, Shift+Enter for newline)"
            onChange={(e) => setInput(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            rows={3}
          />
          <div className="composer-actions">
            {busy && (
              <button
                className="btn"
                onClick={() => {
                  stopRef.current = true;
                }}
              >
                Stop
              </button>
            )}
            <button className="btn primary" disabled={busy || !input.trim()} onClick={send}>
              Send
            </button>
          </div>
        </footer>
      </main>

      {filesOpen && <FilesModal onClose={() => setFilesOpen(false)} />}
      {goalsOpen && (
        <KnowledgeModal
          value={goals}
          title="Goals & action plans"
          hint="The assistant reviews these goals every conversation: tracks progress, updates statuses, and suggests next steps."
          template={GOALS_TEMPLATE}
          onClose={() => setGoalsOpen(false)}
          onSave={async (value) => {
            await new TauriFsPort().write("goals.md", value);
            setGoals(value);
            setGoalsOpen(false);
          }}
        />
      )}
      {distillDraft !== null && (
        <div className="modal-backdrop" onClick={() => setDistillDraft(null)}>
          <div className="modal confirm-modal" onClick={(e) => e.stopPropagation()}>
            <h2>Add to knowledge base?</h2>
            <p className="muted small">
              The assistant extracted these durable points from this conversation.
              Review, then save (duplicates are skipped).
            </p>
            <pre className="confirm-detail">{distillDraft || "(nothing worth remembering)"}</pre>
            <div className="modal-actions">
              <button className="btn" onClick={() => setDistillDraft(null)}>
                Discard
              </button>
              <button className="btn primary" onClick={saveDistilled}>
                Save to knowledge
              </button>
            </div>
          </div>
        </div>
      )}
      {pendingAction && (
        <div className="modal-backdrop">
          <div className="modal confirm-modal">
            <h2>Approve computer action</h2>
            <p>The assistant wants to control your computer:</p>
            <pre className="confirm-detail">
              {JSON.stringify({ tool: pendingAction.tool, args: pendingAction.args }, null, 2)}
            </pre>
            <p className="muted small">
              Approve only if you understand what this action will do on your screen.
            </p>
            <div className="modal-actions">
              <button
                className="btn"
                onClick={() => {
                  pendingAction.resolve(false);
                  setPendingAction(null);
                }}
              >
                Decline
              </button>
              <button
                className="btn"
                onClick={() => {
                  const next = {
                    ...settings,
                    alwaysAllowTools: [...settings.alwaysAllowTools, pendingAction.tool],
                  };
                  setSettings(next);
                  saveSettings(next);
                  pendingAction.resolve(true);
                  setPendingAction(null);
                }}
              >
                Always allow {pendingAction.tool}
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  pendingAction.resolve(true);
                  setPendingAction(null);
                }}
              >
                Approve once
              </button>
            </div>
          </div>
        </div>
      )}
      {knowledgeOpen && (
        <KnowledgeModal
          value={knowledge}
          onClose={() => setKnowledgeOpen(false)}
          onSave={async (value) => {
            await new TauriFsPort().write("knowledge.md", value);
            setKnowledge(value);
            setKnowledgeOpen(false);
          }}
        />
      )}
      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onClose={() => setSettingsOpen(false)}
          onSave={(s) => {
            setSettings(s);
            saveSettings(s);
            setSettingsOpen(false);
          }}
        />
      )}
    </div>
  );
}

const EXECUTIVE_SKILLS = [
  { label: "Meeting prep", prompt: "Help me prepare for an upcoming meeting: create an agenda, a pre-read summary, and 5 sharp questions I should ask." },
  { label: "Weekly report", prompt: "Draft my weekly executive report: progress, risks, decisions needed, and next week's priorities. Save it as a markdown file in the workspace." },
  { label: "Email draft", prompt: "Draft a concise, professional email for me. Ask me for the recipient, topic, and tone if I have not given them." },
  { label: "Market research", prompt: "Research a market or competitor for me: search the web, summarize the key findings, and save a briefing document in the workspace." },
];

function MessageBubble({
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

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function FilesModal({ onClose }: { onClose: () => void }) {
  const [entries, setEntries] = useState<{ name: string; is_dir: boolean; size: number }[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        setEntries(await new TauriFsPort().list("."));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal knowledge-modal" onClick={(e) => e.stopPropagation()}>
        <h2>Workspace files</h2>
        <p className="muted small">
          Everything the assistant has created lives here: documents, exports,
          screenshots, uploads, and your knowledge base.
        </p>
        {error && <div className="error-banner">{error}</div>}
        <div className="file-list">
          {entries.length === 0 && !error && <p className="muted">Workspace is empty.</p>}
          {entries.map((entry) => (
            <div key={entry.name} className="file-row">
              <span>{entry.is_dir ? "📁" : "📄"}</span>
              <span className="file-name">{entry.name}</span>
              <span className="muted small">
                {entry.is_dir ? "" : `${Math.max(1, Math.round(entry.size / 1024))} KB`}
              </span>
            </div>
          ))}
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function KnowledgeModal({
  value,
  onClose,
  onSave,
  title = "Company knowledge",
  hint = "The assistant reads this before every response. Keep it short and factual — your role, company facts, report preferences, standing instructions.",
  template = KNOWLEDGE_TEMPLATE,
}: {
  value: string;
  onClose: () => void;
  onSave: (value: string) => void;
  title?: string;
  hint?: string;
  template?: string;
}) {
  const [draft, setDraft] = useState(value);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal knowledge-modal" onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        <p className="muted small">{hint}</p>
        <textarea
          className="knowledge-textarea"
          value={draft}
          onChange={(e) => setDraft(e.currentTarget.value)}
          rows={16}
        />
        <div className="modal-actions">
          <button className="btn" onClick={() => setDraft(template)}>
            Reset template
          </button>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => onSave(draft)}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

function CustomToolsEditor({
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

function SettingsModal({
  settings,
  onClose,
  onSave,
}: {
  settings: Settings;
  onClose: () => void;
  onSave: (s: Settings) => void;
}) {
  const [draft, setDraft] = useState<Settings>(settings);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Settings</h2>
        <label>
          Provider
          <select
            value={draft.provider}
            onChange={(e) =>
              setDraft({ ...draft, provider: e.currentTarget.value as Settings["provider"] })
            }
          >
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="ollama">Ollama (local)</option>
          </select>
        </label>
        <label>
          Model
          <input
            value={draft.model}
            list="model-presets"
            placeholder="gpt-4o-mini"
            onChange={(e) => setDraft({ ...draft, model: e.currentTarget.value })}
          />
          <datalist id="model-presets">
            {MODEL_PRESETS[draft.provider].map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>
        {draft.provider !== "ollama" && (
          <label>
            API key
            <input
              type="password"
              value={draft.apiKey}
              placeholder="sk-…"
              onChange={(e) => setDraft({ ...draft, apiKey: e.currentTarget.value })}
            />
          </label>
        )}
        <label>
          Base URL (optional override)
          <input
            value={draft.baseUrl}
            placeholder="https://api.openai.com/v1"
            onChange={(e) => setDraft({ ...draft, baseUrl: e.currentTarget.value })}
          />
        </label>
        <label>
          Max reasoning steps
          <input
            type="number"
            min={1}
            max={32}
            value={draft.maxSteps}
            onChange={(e) =>
              setDraft({ ...draft, maxSteps: Number(e.currentTarget.value) || 8 })
            }
          />
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={draft.shellEnabled}
            onChange={(e) => setDraft({ ...draft, shellEnabled: e.currentTarget.checked })}
          />
          Enable shell tool (runs commands inside the workspace, 30s timeout)
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={draft.computerControlEnabled}
            onChange={(e) =>
              setDraft({ ...draft, computerControlEnabled: e.currentTarget.checked })
            }
          />
          Enable computer control (mouse, keyboard, screenshots — every action requires
          your approval)
        </label>
        <CustomToolsEditor
          tools={draft.customTools}
          onChange={(tools) => setDraft({ ...draft, customTools: tools })}
        />
        <p className="muted small">
          Settings and keys are stored locally on this device only.
        </p>
        <div className="custom-tools-header">
          <strong>Backup</strong>
          <div className="modal-actions" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn small-btn"
              onClick={() => {
                void navigator.clipboard?.writeText(settingsToJson(draft));
              }}
            >
              Copy JSON
            </button>
            <label className="btn small-btn" style={{ position: "relative" }}>
              Import JSON
              <input
                type="file"
                accept="application/json"
                style={{ position: "absolute", inset: 0, opacity: 0 }}
                onChange={async (e) => {
                  const file = e.currentTarget.files?.[0];
                  if (!file) return;
                  const parsed = parseSettings(await file.text());
                  if (parsed) setDraft(parsed);
                  else alert("Invalid settings file");
                  e.currentTarget.value = "";
                }}
              />
            </label>
          </div>
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => onSave(draft)}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

export default App;
