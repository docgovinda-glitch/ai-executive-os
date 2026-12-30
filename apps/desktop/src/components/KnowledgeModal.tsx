import { useState } from "react";
import { KNOWLEDGE_TEMPLATE } from "../core/knowledge";

export function KnowledgeModal({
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
