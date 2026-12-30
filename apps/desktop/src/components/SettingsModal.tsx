import { useState } from "react";
import { parseSettings, settingsToJson } from "../core/distill";
import { MODEL_PRESETS } from "../core/types";
import type { Settings } from "../core/types";
import { CustomToolsEditor } from "./CustomToolsEditor";
import { McpServersEditor } from "./McpServersEditor";

export function SettingsModal({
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
        <McpServersEditor
          servers={draft.mcpServers}
          onChange={(servers) => setDraft({ ...draft, mcpServers: servers })}
        />
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={draft.fallbackEnabled}
            onChange={(e) => setDraft({ ...draft, fallbackEnabled: e.currentTarget.checked })}
          />
          Enable fallback model (used automatically when the primary provider fails)
        </label>
        {draft.fallbackEnabled && (
          <>
            <label>
              Fallback provider
              <select
                value={draft.fallbackProvider}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    fallbackProvider: e.currentTarget.value as Settings["fallbackProvider"],
                  })
                }
              >
                <option value="ollama">Ollama (local)</option>
                <option value="openai">OpenAI</option>
                <option value="anthropic">Anthropic</option>
              </select>
            </label>
            <label>
              Fallback model
              <input
                value={draft.fallbackModel}
                list="model-presets"
                placeholder="llama3.1"
                onChange={(e) => setDraft({ ...draft, fallbackModel: e.currentTarget.value })}
              />
            </label>
          </>
        )}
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
