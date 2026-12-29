export type Role = "user" | "assistant" | "tool";

export interface ChatMessage {
  role: Role;
  content: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolResult {
  ok: boolean;
  output: string;
}

export interface LLMRequest {
  messages: ChatMessage[];
  system: string;
  tools: ToolDefinition[];
  maxTokens?: number;
  temperature?: number;
  onDelta?: (text: string) => void;
}

export interface LLMProvider {
  readonly name: string;
  complete(request: LLMRequest): Promise<string>;
}

export interface StreamResponse {
  getReader(): {
    read(): Promise<{ done: boolean; value?: Uint8Array }>;
  };
}

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  text: () => Promise<string>;
  body?: StreamResponse;
}

export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string }
) => Promise<FetchResponseLike>;

export interface Settings {
  provider: "openai" | "anthropic" | "ollama";
  model: string;
  apiKey: string;
  baseUrl: string;
  maxSteps: number;
}

export const DEFAULT_SETTINGS: Settings = {
  provider: "openai",
  model: "gpt-4o-mini",
  apiKey: "",
  baseUrl: "",
  maxSteps: 8,
};

export const DEFAULT_BASE_URLS: Record<Settings["provider"], string> = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  ollama: "http://localhost:11434/v1",
};

export interface FsPort {
  list(path: string): Promise<{ name: string; is_dir: boolean; size: number }[]>;
  read(path: string): Promise<string>;
  write(path: string, contents: string): Promise<void>;
  search(path: string, query: string): Promise<string[]>;
}

export interface HttpPort {
  fetch(url: string): Promise<string>;
}

export interface DbPort {
  execute(sql: string, params?: unknown[]): Promise<void>;
  select<T>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface StoredMessage {
  id?: number;
  conversation_id: number;
  role: Role;
  content: string;
  created_at?: string;
}

export interface StoredConversation {
  id?: number;
  title: string;
  created_at?: string;
}
