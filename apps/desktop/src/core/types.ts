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

export interface ImageData {
  base64: string;
  mediaType: string;
}

export interface ToolResult {
  ok: boolean;
  output: string;
  image?: ImageData;
}

export interface LLMRequest {
  messages: ChatMessage[];
  system: string;
  tools: ToolDefinition[];
  maxTokens?: number;
  temperature?: number;
  onDelta?: (text: string) => void;
}

export interface NativeToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface NativeResult {
  content: string;
  toolCalls: NativeToolCall[];
}

export interface NativeChatMessage {
  role: "user" | "assistant" | "tool";
  content: string;
  toolCalls?: NativeToolCall[];
  toolCallId?: string;
  images?: ImageData[];
}

export interface NativeRequest {
  messages: NativeChatMessage[];
  system: string;
  tools: ToolDefinition[];
  maxTokens?: number;
  temperature?: number;
}

export interface LLMProvider {
  readonly name: string;
  complete(request: LLMRequest): Promise<string>;
  completeNative?(request: NativeRequest): Promise<NativeResult>;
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
  customTools: CustomTool[];
  shellEnabled: boolean;
  computerControlEnabled: boolean;
  alwaysAllowTools: string[];
  mcpServers: McpServerConfig[];
  fallbackEnabled: boolean;
  fallbackProvider: "openai" | "anthropic" | "ollama";
  fallbackModel: string;
  fallbackBaseUrl: string;
}

export const DEFAULT_SETTINGS: Settings = {
  provider: "openai",
  model: "gpt-4o-mini",
  apiKey: "",
  baseUrl: "",
  maxSteps: 8,
  customTools: [],
  shellEnabled: true,
  computerControlEnabled: false,
  alwaysAllowTools: [],
  mcpServers: [],
  fallbackEnabled: false,
  fallbackProvider: "ollama",
  fallbackModel: "",
  fallbackBaseUrl: "",
};

export const MODEL_PRESETS: Record<Settings["provider"], string[]> = {
  openai: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"],
  anthropic: ["claude-sonnet-4-5", "claude-haiku-4-5"],
  ollama: ["aeos-executive", "llama3.1", "qwen2.5", "mistral"],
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
  request(
    url: string,
    init: { method: string; headers: Record<string, string>; body: string }
  ): Promise<string>;
}

export interface ShellOutput {
  exit_code: number | null;
  stdout: string;
  stderr: string;
  timed_out: boolean;
  duration_ms: number;
}

export interface ShellPort {
  run(command: string, timeoutSecs?: number): Promise<ShellOutput>;
}

export type Clock = () => string;

export interface McpServerConfig {
  name: string;
  command: string;
  args: string[];
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpPort {
  listTools(server: McpServerConfig): Promise<McpTool[]>;
  callTool(server: McpServerConfig, tool: string, args: Record<string, unknown>): Promise<string>;
}

export interface ComputerPort {
  captureScreen(name: string): Promise<{
    path: string;
    width: number;
    height: number;
    base64: string;
  }>;
  mouseClick(x: number, y: number, button: string, double: boolean): Promise<void>;
  mouseMove(x: number, y: number): Promise<void>;
  scroll(amountY: number): Promise<void>;
  typeText(text: string): Promise<void>;
  pressKey(key: string): Promise<void>;
}

export type Confirm = (tool: string, args: Record<string, unknown>) => Promise<boolean>;

export interface CustomTool {
  name: string;
  description: string;
  method: "GET" | "POST";
  urlTemplate: string;
  headers: Record<string, string>;
  bodyTemplate: string;
}

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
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
