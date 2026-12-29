import { allToolDefinitions, executeTool, type ToolPorts } from "./tools";
import type { ChatMessage, CustomTool, LLMProvider } from "./types";

export interface AgentStep {
  thought: string;
  tool: string | null;
  args: Record<string, unknown>;
  observation: string | null;
}

export interface AgentRunResult {
  answer: string;
  steps: AgentStep[];
  error?: string;
}

export interface AgentCallbacks {
  onStep?: (step: AgentStep) => void;
  onDelta?: (text: string) => void;
  shouldStop?: () => boolean;
}

export const SYSTEM_PROMPT = [
  "You are AI Executive OS, a local-first executive assistant for a busy executive.",
  "You help plan, research, decide, and produce documents.",
  "The user's files live in a private workspace; use the fs tools to work with them, and save any document you produce as a file.",
  "Use the datetime tool before reasoning about dates or scheduling.",
  "For research, use web_search first, then http_fetch to read the most promising result in full.",
  "Use the shell tool for calculations, data processing, or anything the file tools cannot do.",
  "Be concise, professional, and decisive. When you have the answer, set the final field.",
].join(" ");

interface AgentResponse {
  thought: string;
  tool: string | null;
  args: Record<string, unknown>;
  final: string | null;
}

export function parseAgentResponse(raw: string): AgentResponse {
  const cleaned = stripFences(raw).trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    return { thought: "", tool: null, args: {}, final: cleaned || "(no response)" };
  }
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as Partial<AgentResponse>;
    return {
      thought: typeof parsed.thought === "string" ? parsed.thought : "",
      tool: typeof parsed.tool === "string" && parsed.tool !== "null" ? parsed.tool : null,
      args:
        parsed.args && typeof parsed.args === "object" && !Array.isArray(parsed.args)
          ? (parsed.args as Record<string, unknown>)
          : {},
      final: typeof parsed.final === "string" ? parsed.final : null,
    };
  } catch {
    return { thought: "", tool: null, args: {}, final: cleaned };
  }
}

function stripFences(text: string): string {
  const match = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  return match ? match[1] : text;
}

export async function runAgent(
  provider: LLMProvider,
  history: ChatMessage[],
  ports: ToolPorts,
  options: {
    maxSteps?: number;
    callbacks?: AgentCallbacks;
    customTools?: CustomTool[];
    shellEnabled?: boolean;
  } = {}
): Promise<AgentRunResult> {
  const maxSteps = options.maxSteps ?? 8;
  const callbacks = options.callbacks ?? {};
  const customTools = options.customTools ?? [];
  const tools = allToolDefinitions(customTools, options.shellEnabled ?? true);
  const steps: AgentStep[] = [];
  const messages: ChatMessage[] = [...history];

  for (let i = 0; i < maxSteps; i++) {
    if (callbacks.shouldStop?.()) {
      return { answer: "Stopped by user.", steps, error: "aborted" };
    }
    const raw = await provider.complete({
      messages,
      system: SYSTEM_PROMPT,
      tools,
      onDelta: callbacks.onDelta,
    });
    const parsed = parseAgentResponse(raw);

    if (parsed.final && parsed.final.trim()) {
      messages.push({ role: "assistant", content: raw });
      return { answer: parsed.final, steps };
    }

    const step: AgentStep = {
      thought: parsed.thought,
      tool: parsed.tool,
      args: parsed.args,
      observation: null,
    };
    if (parsed.tool) {
      const result = await executeTool(parsed.tool, parsed.args, ports, customTools);
      step.observation = result.ok ? result.output : `Tool error: ${result.output}`;
      messages.push({ role: "assistant", content: raw });
      messages.push({ role: "tool", content: step.observation });
    } else {
      messages.push({ role: "assistant", content: raw });
      return {
        answer: parsed.thought || raw,
        steps,
        error: "Model produced no final answer; returning last thought.",
      };
    }
    steps.push(step);
    callbacks.onStep?.(step);
  }

  return {
    answer: "I reached the maximum number of reasoning steps without a final answer. Please rephrase or continue.",
    steps,
    error: "max_steps",
  };
}
