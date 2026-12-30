import { useEffect, useState } from "react";
import { TauriFsPort } from "../core/tauri-adapter";

export function FilesModal({ onClose }: { onClose: () => void }) {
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
