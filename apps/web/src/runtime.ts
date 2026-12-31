import initSqlJs, { type Database } from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import type {
  ComputerPort,
  DbPort,
  FetchLike,
  FsPort,
  HttpPort,
  McpPort,
  McpServerConfig,
  McpTool,
  ShellOutput,
  ShellPort,
} from "../../desktop/src/core/types";
import { DEFAULT_SETTINGS, type Settings } from "../../desktop/src/core/types";

const UNSUPPORTED = (what: string) =>
  `${what} is not available in the web app. Install the desktop app for this feature.`;

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("ai-executive-os-web", 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
      if (!db.objectStoreNames.contains("files")) db.createObjectStore("files", { keyPath: "path" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return idb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      })
  );
}

const kvGet = (key: string) => tx<Blob | undefined>("kv", "readonly", (s) => s.get(key));
const kvSet = (key: string, value: unknown) =>
  tx<IDBValidKey>("kv", "readwrite", (s) => s.put(value as never, key));

class WebDb {
  constructor(readonly db: Database) {}
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  save() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      kvSet("db", new Blob([this.db.export()])).catch(() => undefined);
    }, 400);
  }
}

let sqlPromise: Promise<WebDb> | null = null;

export function getDb(): Promise<WebDb> {
  if (!sqlPromise) {
    sqlPromise = (async () => {
      const SQL = await initSqlJs({ locateFile: () => wasmUrl });
      const stored = await kvGet("db");
      if (stored) {
        const bytes = new Uint8Array(await stored.arrayBuffer());
        try {
          return new WebDb(new SQL.Database(bytes));
        } catch {
          /* corrupt snapshot — start fresh */
        }
      }
      return new WebDb(new SQL.Database());
    })();
  }
  return sqlPromise;
}

export class SqlitePort implements DbPort {
  constructor(private readonly web: WebDb) {}

  async execute(sql: string, params: unknown[] = []): Promise<void> {
    this.web.db.run(sql, params as never[]);
    this.web.save();
  }

  async select<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const stmt = this.web.db.prepare(sql);
    try {
      stmt.bind(params as never[]);
      const rows: T[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as T);
      return rows;
    } finally {
      stmt.free();
    }
  }
}

interface FileRecord {
  path: string;
  name: string;
  isDir: boolean;
  size: number;
  text: string | null;
  data: Uint8Array | null;
}

function normalize(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/").filter((p) => p && p !== ".");
  return parts.join("/");
}

async function ensureDirs(path: string) {
  const parts = path.split("/").filter(Boolean);
  for (let i = 1; i < parts.length; i++) {
    const dir = parts.slice(0, i).join("/");
    await tx("files", "readwrite", (s) =>
      s.put({ path: dir, name: parts[i - 1], isDir: true, size: 0, text: null, data: null } satisfies FileRecord)
    );
  }
}

export class TauriFsPort implements FsPort {
  async writeBase64(path: string, base64Data: string) {
    const bin = atob(base64Data);
    const data = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
    const norm = normalize(path);
    await ensureDirs(norm);
    await tx("files", "readwrite", (s) =>
      s.put({ path: norm, name: norm.split("/").pop()!, isDir: false, size: data.length, text: null, data } satisfies FileRecord)
    );
  }

  async list(path: string) {
    const dir = normalize(path);
    const all = await tx<FileRecord[]>("files", "readonly", (s) => s.getAll());
    const prefix = dir ? dir + "/" : "";
    const seen = new Set<string>();
    const entries: { name: string; is_dir: boolean; size: number }[] = [];
    for (const rec of all) {
      if (!rec.path.startsWith(prefix) || rec.path === dir) continue;
      const rest = rec.path.slice(prefix.length);
      const slash = rest.indexOf("/");
      if (slash === -1) {
        entries.push({ name: rec.name, is_dir: rec.isDir, size: rec.size });
      } else {
        const name = rest.slice(0, slash);
        if (!seen.has(name)) {
          seen.add(name);
          entries.push({ name, is_dir: true, size: 0 });
        }
      }
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    return entries;
  }

  async read(path: string) {
    const rec = await tx<FileRecord | undefined>("files", "readonly", (s) => s.get(normalize(path)));
    if (!rec) throw new Error(`No such file: ${path}`);
    if (rec.isDir) throw new Error(`Is a directory: ${path}`);
    if (rec.text === null) throw new Error(`Binary file: ${path}`);
    return rec.text;
  }

  async write(path: string, contents: string) {
    const norm = normalize(path);
    await ensureDirs(norm);
    await tx("files", "readwrite", (s) =>
      s.put({
        path: norm,
        name: norm.split("/").pop()!,
        isDir: false,
        size: contents.length,
        text: contents,
        data: null,
      } satisfies FileRecord)
    );
  }

  async search(path: string, query: string) {
    const dir = normalize(path);
    const prefix = dir ? dir + "/" : "";
    const needle = query.toLowerCase();
    const all = await tx<FileRecord[]>("files", "readonly", (s) => s.getAll());
    return all
      .filter((r) => !r.isDir && r.path.startsWith(prefix) && r.text !== null && r.text.toLowerCase().includes(needle))
      .map((r) => r.path)
      .sort();
  }
}

export class TauriHttpPort implements HttpPort {
  async fetch(url: string): Promise<string> {
    const res = await fetch(url, { method: "GET" });
    return await res.text();
  }

  async request(
    url: string,
    init: { method: string; headers: Record<string, string>; body: string }
  ): Promise<string> {
    const res = await fetch(url, init);
    return await res.text();
  }
}

export class TauriShellPort implements ShellPort {
  async run(): Promise<ShellOutput> {
    throw new Error(UNSUPPORTED("Shell commands"));
  }
}

export class TauriMcpPort implements McpPort {
  async listTools(_server: McpServerConfig): Promise<McpTool[]> {
    throw new Error(UNSUPPORTED("MCP servers"));
  }
  async callTool(): Promise<string> {
    throw new Error(UNSUPPORTED("MCP servers"));
  }
}

export class TauriComputerPort implements ComputerPort {
  async captureScreen(): Promise<{ path: string; width: number; height: number; base64: string }> {
    throw new Error(UNSUPPORTED("Screen capture"));
  }
  async mouseClick(): Promise<void> {
    throw new Error(UNSUPPORTED("Computer control"));
  }
  async mouseMove(): Promise<void> {
    throw new Error(UNSUPPORTED("Computer control"));
  }
  async scroll(): Promise<void> {
    throw new Error(UNSUPPORTED("Computer control"));
  }
  async typeText(): Promise<void> {
    throw new Error(UNSUPPORTED("Computer control"));
  }
  async pressKey(): Promise<void> {
    throw new Error(UNSUPPORTED("Computer control"));
  }
}

export const providerFetch: FetchLike = async (url, init) => {
  const res = await fetch(url, {
    method: init?.method ?? "GET",
    headers: init?.headers as Record<string, string> | undefined,
    body: init?.body,
  });
  return {
    ok: res.ok,
    status: res.status,
    text: () => res.text(),
    body: (res.body ?? undefined) as unknown as import("../../desktop/src/core/types").StreamResponse,
  };
};

const SETTINGS_KEY = "ai-executive-os.settings";
const WEB_API_KEY = "ai-executive-os.web.api_key";

export async function loadSettings(): Promise<Settings> {
  let stored: Partial<Settings> = {};
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) stored = JSON.parse(raw) as Partial<Settings>;
  } catch {
    /* fall through to defaults */
  }
  return { ...DEFAULT_SETTINGS, ...stored, apiKey: localStorage.getItem(WEB_API_KEY) ?? "" };
}

export async function saveSettings(settings: Settings): Promise<void> {
  const { apiKey, ...rest } = settings;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...rest, apiKey: "" }));
  if (apiKey) localStorage.setItem(WEB_API_KEY, apiKey);
  else localStorage.removeItem(WEB_API_KEY);
}
