import { SseParser } from "./sse";
import {
  type FetchLike,
  type FetchResponseLike,
  type LLMProvider,
  type LLMRequest,
  type NativeChatMessage,
  type NativeRequest,
  type NativeResult,
  type NativeToolCall,
  type Settings,
  type ToolDefinition,
  DEFAULT_BASE_URLS,
} from "./types";

async function readError(res: { status: number; text: () => Promise<string> }): Promise<never> {
  const body = await res.text().catch(() => "");
  throw new Error(`LLM request failed (${res.status}): ${body.slice(0, 500)}`);
}

const RETRY_ATTEMPTS = 2;

/**
 * Retries transient failures (network errors, 429, 5xx) once after a short
 * delay. Deterministic errors (4xx other than 429) fail immediately.
 */
export function withRetry(fetchLike: FetchLike): FetchLike {
  return async (url, init) => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= RETRY_ATTEMPTS; attempt++) {
      try {
        const res = await fetchLike(url, init);
        if (res.status === 429 || res.status >= 500) {
          lastError = new Error(`LLM request failed with status ${res.status}`);
          if (attempt < RETRY_ATTEMPTS) continue;
          return res;
        }
        return res;
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError;
  };
}

/**
 * Reads an SSE stream, invoking `onEvent` for each `data:` payload.
 * Falls back to a full-body read when the response has no streaming body.
 * Returns the complete raw text.
 */
async function consumeStream(
  res: FetchResponseLike,
  onEvent: (data: string) => void,
  onFallbackText?: (text: string) => void
): Promise<string> {
  if (!res.body?.getReader) {
    const text = await res.text();
    if (onFallbackText) onFallbackText(text);
    else onEvent(text);
    return text;
  }
  const reader = res.body.getReader();
  const parser = new SseParser();
  const decoder = new TextDecoder();
  let raw = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    raw += chunk;
    for (const event of parser.push(chunk)) {
      onEvent(event.data);
    }
  }
  return raw;
}

function toolBlock(request: LLMRequest): string {
  if (request.tools.length === 0) return "No tools are available.";
  const lines = request.tools.map(
    (t) => `- ${t.name}: ${t.description}\n  parameters: ${JSON.stringify(t.parameters)}`
  );
  return [
    "You can use tools. Respond with ONLY a single JSON object, no markdown fences:",
    `{ "thought": "<brief reasoning>", "tool": "<tool name or null>", "args": { ... }, "final": "<answer to the user, or null>" }`,
    "Rules: use a tool when it helps; set final when you can answer the user directly.",
    "Tools:",
    ...lines,
  ].join("\n");
}

export class OpenAIProvider implements LLMProvider {
  readonly name: string = "openai";
  protected readonly settings: Settings;
  protected readonly fetchLike: FetchLike;

  constructor(settings: Settings, fetchLike: FetchLike) {
    this.settings = settings;
    this.fetchLike = withRetry(fetchLike);
  }

  completeNative(request: NativeRequest): Promise<NativeResult> {
    return completeOpenAiNative(this.settings, this.fetchLike, request);
  }

  async complete(request: LLMRequest): Promise<string> {
    const base =
      this.settings.baseUrl || DEFAULT_BASE_URLS[this.settings.provider] || DEFAULT_BASE_URLS.openai;
    const streaming = Boolean(request.onDelta);
    const res = await this.fetchLike(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(this.settings.apiKey ? { Authorization: `Bearer ${this.settings.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: this.settings.model,
        temperature: request.temperature ?? 0.2,
        max_tokens: request.maxTokens ?? 2048,
        stream: streaming,
        messages: [
          { role: "system", content: `${request.system}\n\n${toolBlock(request)}` },
          ...request.messages.map((m) => ({ role: m.role, content: m.content })),
        ],
      }),
    });
    if (!res.ok) await readError(res);
    if (!streaming) {
      const data = JSON.parse(await res.text()) as {
        choices: { message: { content: string } }[];
      };
      return data.choices[0].message.content;
    }
    let full = "";
    await consumeStream(res, (data) => {
      if (data === "[DONE]") return;
      try {
        const parsed = JSON.parse(data) as {
          choices?: { delta?: { content?: string } }[];
        };
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) {
          full += delta;
          request.onDelta?.(delta);
        }
      } catch {
        /* ignore malformed keep-alive lines */
      }
    });
    return full;
  }
}

export class AnthropicProvider implements LLMProvider {
  readonly name: string = "anthropic";
  private readonly fetchLike: FetchLike;

  constructor(
    private settings: Settings,
    fetchLike: FetchLike
  ) {
    this.settings = settings;
    this.fetchLike = withRetry(fetchLike);
  }

  completeNative(request: NativeRequest): Promise<NativeResult> {
    return completeAnthropicNative(this.settings, this.fetchLike, request);
  }

  async complete(request: LLMRequest): Promise<string> {
    const base = this.settings.baseUrl || DEFAULT_BASE_URLS.anthropic;
    const streaming = Boolean(request.onDelta);
    const res = await this.fetchLike(`${base}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": this.settings.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: this.settings.model,
        max_tokens: request.maxTokens ?? 2048,
        temperature: request.temperature ?? 0.2,
        stream: streaming,
        system: `${request.system}\n\n${toolBlock(request)}`,
        messages: request.messages.map((m) => ({
          role: m.role === "assistant" ? "assistant" : "user",
          content: m.content,
        })),
      }),
    });
    if (!res.ok) await readError(res);
    if (!streaming) {
      const data = JSON.parse(await res.text()) as {
        content: { type: string; text?: string }[];
      };
      return data.content
        .filter((c) => c.type === "text")
        .map((c) => c.text)
        .join("");
    }
    let full = "";
    await consumeStream(res, (data) => {
      try {
        const parsed = JSON.parse(data) as {
          type?: string;
          delta?: { type?: string; text?: string };
        };
        const text =
          parsed.type === "content_block_delta" && parsed.delta?.type === "text_delta"
            ? parsed.delta.text
            : undefined;
        if (text) {
          full += text;
          request.onDelta?.(text);
        }
      } catch {
        /* ignore ping events and malformed lines */
      }
    });
    return full;
  }
}

export class OllamaProvider extends OpenAIProvider {
  override readonly name: string = "ollama";
  constructor(settings: Settings, fetchLike: FetchLike) {
    super({ ...settings, apiKey: settings.apiKey || "ollama" }, fetchLike);
  }
}

export function createProvider(settings: Settings, fetchLike: FetchLike): LLMProvider {
  switch (settings.provider) {
    case "anthropic":
      return new AnthropicProvider(settings, fetchLike);
    case "ollama":
      return new OllamaProvider(settings, fetchLike);
    default:
      return new OpenAIProvider(settings, fetchLike);
  }
}


function openAiTools(tools: ToolDefinition[]) {
  return tools.map((t) => ({
    type: "function",
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));
}

function anthropicTools(tools: ToolDefinition[]) {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.parameters,
  }));
}

function parseJsonArgs(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "string" || raw.trim() === "") return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function emptyFallbackIds(tools: ToolDefinition[]): Record<string, string> {
  return Object.fromEntries(tools.map((_, i) => [String(i), `call_${i}`]));
}

export async function completeOpenAiNative(
  settings: Settings,
  fetchLike: FetchLike,
  request: NativeRequest
): Promise<NativeResult> {
  const base =
    settings.baseUrl || DEFAULT_BASE_URLS[settings.provider] || DEFAULT_BASE_URLS.openai;
  const wireMessages: unknown[] = [
    { role: "system", content: request.system },
    ...request.messages.map((m: NativeChatMessage) => {
      if (m.role === "assistant") {
        return {
          role: "assistant",
          content: m.content || null,
          ...(m.toolCalls?.length
            ? {
                tool_calls: m.toolCalls.map((c) => ({
                  id: c.id,
                  type: "function",
                  function: { name: c.name, arguments: JSON.stringify(c.args) },
                })),
              }
            : {}),
        };
      }
      if (m.role === "tool") {
        return { role: "tool", tool_call_id: m.toolCallId ?? "", content: m.content };
      }
      if (m.images?.length) {
        return {
          role: "user",
          content: [
            { type: "text", text: m.content },
            ...m.images.map((img) => ({
              type: "image_url",
              image_url: { url: `data:${img.mediaType};base64,${img.base64}` },
            })),
          ],
        };
      }
      return { role: "user", content: m.content };
    }),
  ];
  const res = await fetchLike(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(settings.apiKey ? { Authorization: `Bearer ${settings.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: settings.model,
      temperature: request.temperature ?? 0.2,
      max_tokens: request.maxTokens ?? 2048,
      messages: wireMessages,
      tools: openAiTools(request.tools),
      tool_choice: "auto",
    }),
  });
  if (!res.ok) await readError(res);
  const data = JSON.parse(await res.text()) as {
    choices: {
      message: {
        content: string | null;
        tool_calls?: { id: string; function: { name: string; arguments: string } }[];
      };
    }[];
  };
  const message = data.choices[0]?.message;
  return {
    content: message?.content ?? "",
    toolCalls: (message?.tool_calls ?? []).map((c) => ({
      id: c.id,
      name: c.function.name,
      args: parseJsonArgs(c.function.arguments),
    })),
  };
}

export async function completeAnthropicNative(
  settings: Settings,
  fetchLike: FetchLike,
  request: NativeRequest
): Promise<NativeResult> {
  const base = settings.baseUrl || DEFAULT_BASE_URLS.anthropic;
  const wireMessages: unknown[] = [];
  for (const m of request.messages) {
    if (m.role === "user") {
      const blocks: unknown[] = [];
      for (const img of m.images ?? []) {
        blocks.push({
          type: "image",
          source: { type: "base64", media_type: img.mediaType, data: img.base64 },
        });
      }
      blocks.push({ type: "text", text: m.content });
      wireMessages.push({ role: "user", content: blocks });
    } else if (m.role === "assistant") {
      const blocks: unknown[] = [];
      if (m.content) blocks.push({ type: "text", text: m.content });
      for (const c of m.toolCalls ?? []) {
        blocks.push({ type: "tool_use", id: c.id, name: c.name, input: c.args });
      }
      wireMessages.push({ role: "assistant", content: blocks });
    } else {
      const previous = wireMessages[wireMessages.length - 1];
      const toolResult = { type: "tool_result", tool_use_id: m.toolCallId ?? "", content: m.content };
      if (
        previous &&
        typeof previous === "object" &&
        (previous as { role: string }).role === "user"
      ) {
        (previous as { content: unknown[] }).content.push(toolResult);
      } else {
        wireMessages.push({ role: "user", content: [toolResult] });
      }
    }
  }
  const res = await fetchLike(`${base}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": settings.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: settings.model,
      max_tokens: request.maxTokens ?? 2048,
      temperature: request.temperature ?? 0.2,
      system: request.system,
      messages: wireMessages,
      tools: anthropicTools(request.tools),
    }),
  });
  if (!res.ok) await readError(res);
  const data = JSON.parse(await res.text()) as {
    content: { type: string; text?: string; id?: string; name?: string; input?: unknown }[];
  };
  const toolCalls: NativeToolCall[] = [];
  let content = "";
  const fallbackIds = emptyFallbackIds(request.tools);
  for (const block of data.content) {
    if (block.type === "text" && block.text) content += block.text;
    if (block.type === "tool_use") {
      toolCalls.push({
        id: block.id ?? "",
        name: block.name ?? "",
        args:
          block.input && typeof block.input === "object"
            ? (block.input as Record<string, unknown>)
            : {},
      });
    }
  }
  void fallbackIds;
  return { content, toolCalls };
}
