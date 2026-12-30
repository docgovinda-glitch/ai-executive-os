import type { ChatMessage, Settings } from "./types";
import { DEFAULT_SETTINGS } from "./types";

export interface DistillMessage {
  role: "user" | "assistant";
  content: string;
}

export const DISTILL_SYSTEM_PROMPT = [
  "You extract durable knowledge from a conversation with an executive.",
  "Output ONLY a markdown bullet list of new, durable facts worth remembering",
  "(preferences, decisions, company facts, standing instructions).",
  "Exclude anything transient, one-off, or already obvious.",
  "Exclude secrets and API keys. Keep each bullet under 25 words.",
  "If nothing is worth remembering, output nothing.",
].join(" ");

export function distillMessages(conversation: DistillMessage[]): ChatMessage[] {
  const transcript = conversation
    .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`)
    .join("\n\n")
    .slice(-16000);
  return [
    {
      role: "user",
      content: `Conversation transcript:\n\n${transcript}\n\nList the durable knowledge bullet points now.`,
    },
  ];
}

export function mergeKnowledge(existing: string, distilled: string): string {
  const bullets = distilled
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("- "))
    .map((l) => l.replace(/\s+/g, " "))
    .filter((l) => l.length > 2);
  if (bullets.length === 0) return existing;
  const existingLines = new Set(
    existing
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
  );
  const newBullets = bullets.filter((b) => !existingLines.has(b));
  if (newBullets.length === 0) return existing;
  const header = "## Learned from conversations";
  const base = existing.trimEnd();
  if (base.includes(header)) {
    return `${base}\n${newBullets.join("\n")}`;
  }
  return `${base}\n\n${header}\n${newBullets.join("\n")}`;
}

export function settingsToJson(settings: Settings): string {
  return JSON.stringify(settings, null, 2);
}

export function parseSettings(json: string): Settings | null {
  try {
    const parsed = JSON.parse(json) as Partial<Settings>;
    if (!parsed || typeof parsed !== "object") return null;
    const provider = parsed.provider;
    if (provider !== "openai" && provider !== "anthropic" && provider !== "ollama") {
      return null;
    }
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      provider,
      model: String(parsed.model ?? ""),
      apiKey: String(parsed.apiKey ?? ""),
      baseUrl: String(parsed.baseUrl ?? ""),
      maxSteps: Number(parsed.maxSteps) || DEFAULT_SETTINGS.maxSteps,
      customTools: Array.isArray(parsed.customTools)
        ? parsed.customTools.filter(
            (t): t is Settings["customTools"][number] =>
              Boolean(t) && typeof t.name === "string" && typeof t.urlTemplate === "string"
          )
        : [],
      shellEnabled: parsed.shellEnabled !== false,
      computerControlEnabled: parsed.computerControlEnabled === true,
      alwaysAllowTools: Array.isArray(parsed.alwaysAllowTools)
        ? parsed.alwaysAllowTools.filter((t): t is string => typeof t === "string")
        : [],
      mcpServers: Array.isArray(parsed.mcpServers)
        ? parsed.mcpServers.filter(
            (s): s is Settings["mcpServers"][number] =>
              Boolean(s) && typeof s.name === "string" && typeof s.command === "string"
          )
        : [],
      fallbackEnabled: parsed.fallbackEnabled === true,
      fallbackProvider:
        parsed.fallbackProvider === "openai" || parsed.fallbackProvider === "anthropic"
          ? parsed.fallbackProvider
          : "ollama",
      fallbackModel: String(parsed.fallbackModel ?? ""),
      fallbackBaseUrl: String(parsed.fallbackBaseUrl ?? ""),
    };
  } catch {
    return null;
  }
}
