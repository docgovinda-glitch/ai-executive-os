import { invoke } from "@tauri-apps/api/core";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import Database from "@tauri-apps/plugin-sql";
import type {
  ComputerPort,
  DbPort,
  FetchLike,
  FsPort,
  HttpPort,
  ShellOutput,
  ShellPort,
} from "./types";
import { DEFAULT_SETTINGS, type Settings } from "./types";

/**
 * Stream-capable fetch used for LLM calls. Uses the Tauri HTTP plugin (no
 * CORS restrictions) and preserves the response body for SSE streaming.
 */
export class TauriComputerPort implements ComputerPort {
  async captureScreen(name: string): Promise<{
    path: string;
    width: number;
    height: number;
    base64: string;
  }> {
    return invoke("screen_capture", { name });
  }
  async mouseClick(x: number, y: number, button: string, double: boolean) {
    await invoke<void>("mouse_click", { x, y, button, double });
  }
  async mouseMove(x: number, y: number) {
    await invoke<void>("mouse_move", { x, y });
  }
  async scroll(amountY: number) {
    await invoke<void>("scroll", { amountY });
  }
  async typeText(text: string) {
    await invoke<void>("type_text", { text });
  }
  async pressKey(key: string) {
    await invoke<void>("press_key", { key });
  }
}

export const providerFetch: FetchLike = async (url, init) => {
  const res = await tauriFetch(url, {
    method: init?.method ?? "GET",
    headers: init?.headers as Record<string, string> | undefined,
    body: init?.body,
  });
  return {
    ok: res.ok,
    status: res.status,
    text: () => res.text(),
    body: (res.body ?? undefined) as unknown as import("./types").StreamResponse,
  };
};

let dbSingleton: Promise<Database> | null = null;

export function getDb(): Promise<Database> {
  if (!dbSingleton) {
    dbSingleton = Database.load("sqlite:ai-executive-os.db");
  }
  return dbSingleton;
}

export class SqlitePort implements DbPort {
  constructor(private readonly db: Database) {}

  async execute(sql: string, params: unknown[] = []): Promise<void> {
    await this.db.execute(sql, params);
  }

  async select<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const result = (await this.db.select<T>(sql, params)) ?? [];
    return result as T[];
  }
}

export class TauriFsPort implements FsPort {
  async list(path: string) {
    return invoke<{ name: string; is_dir: boolean; size: number }[]>("fs_list", { path });
  }
  async read(path: string) {
    return invoke<string>("fs_read", { path });
  }
  async write(path: string, contents: string) {
    await invoke<void>("fs_write", { path, contents });
  }
  async writeBase64(path: string, base64Data: string) {
    await invoke<void>("fs_write_base64", { path, base64Data });
  }
  async search(path: string, query: string) {
    return invoke<string[]>("fs_search", { path, query });
  }
}

export class TauriHttpPort implements HttpPort {
  async fetch(url: string): Promise<string> {
    const res = await tauriFetch(url, { method: "GET" });
    return await res.text();
  }

  async request(
    url: string,
    init: { method: string; headers: Record<string, string>; body: string }
  ): Promise<string> {
    const res = await tauriFetch(url, init);
    return await res.text();
  }
}

export class TauriShellPort implements ShellPort {
  async run(command: string, timeoutSecs = 30): Promise<ShellOutput> {
    return invoke<ShellOutput>("sh_run", {
      command,
      timeoutSecs,
    });
  }
}

const SETTINGS_KEY = "ai-executive-os.settings";

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}
