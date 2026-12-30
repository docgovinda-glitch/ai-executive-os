/**
 * Synthetic training-data generator for fine-tuning a local model on the
 * AI Executive OS agent protocol. Produces chat samples in the exact JSON
 * tool-calling format the app's JSON-mode agent loop understands, plus
 * plain-answer samples, so a small model learns to be a reliable
 * executive assistant without any API costs.
 */

export interface DatasetSample {
  messages: { role: "system" | "user" | "assistant" | "tool"; content: string }[];
}

export interface DatasetOptions {
  /** Number of samples to generate. */
  count: number;
  /** Deterministic pseudo-random generator seed. */
  seed?: number;
}

interface TaskTemplate {
  user: (ctx: TaskContext) => string;
  tool: string;
  args: (ctx: TaskContext) => Record<string, unknown>;
  observation: (ctx: TaskContext) => string;
  final: (ctx: TaskContext) => string;
}

interface TaskContext {
  company: string;
  person: string;
  topic: string;
  file: string;
  query: string;
  date: string;
}

const COMPANIES = ["Acme Corp", "Northwind Ltd", "Globex Inc", "Initech", "Umbrella Group"];
const PEOPLE = ["the board", "Sarah from finance", "our investors", "the leadership team", "Mark"];
const TOPICS = ["Q3 revenue", "headcount plan", "product launch", "market expansion", "pricing changes"];
const FILES = ["notes.md", "report.md", "strategy.md", "quarterly.md", "briefing.md"];
const QUERIES = [
  "our competitor's latest funding round",
  "industry trends for 2027",
  "the new EU regulation",
  "market size estimates",
  "top rated CRM vendors",
];
const DATES = ["March 3", "April 15", "June 21", "September 9", "November 30"];

const TOOL_TEMPLATES: TaskTemplate[] = [
  {
    user: (c) => `Read ${c.file} and tell me what it says.`,
    tool: "fs_read",
    args: (c) => ({ path: c.file }),
    observation: () =>
      "Meeting notes: revenue up 12% QoQ; hiring paused in EMEA; product launch delayed to next quarter.",
    final: () =>
      "Here's what's in the file: revenue is up 12% quarter-over-quarter, EMEA hiring is paused, and the product launch moved to next quarter.",
  },
  {
    user: (c) => `Save a short briefing about ${c.topic} as ${c.file}.`,
    tool: "fs_write",
    args: (c) => ({
      path: c.file,
      contents: `# Briefing: ${c.topic}\n\n- Status: on track\n- Risks: low\n- Next step: review with the leadership team\n`,
    }),
    observation: () => "Wrote the file successfully.",
    final: (c) => `Saved the ${c.topic} briefing to ${c.file}. It covers status, risks, and next steps.`,
  },
  {
    user: (c) => `Search the workspace for anything mentioning ${c.company}.`,
    tool: "fs_search",
    args: (c) => ({ path: ".", query: c.company }),
    observation: () => "notes.md\nbriefing.md",
    final: () => "Two files mention the company: notes.md and briefing.md. Want me to read either one?",
  },
  {
    user: (c) => `Research ${c.query} and summarize what you find.`,
    tool: "web_search",
    args: (c) => ({ query: c.query }),
    observation: () =>
      "1. Industry report\n   https://example.com/report\n   Analysts expect steady growth through 2027.",
    final: () =>
      "The research points to steady growth expectations through 2027, with analysts highlighting consolidation among top players.",
  },
  {
    user: (c) => `What's on my schedule around ${c.date}?`,
    tool: "datetime",
    args: () => ({}),
    observation: (c) => `Current date and time: ${c.date}, 2027, 09:00`,
    final: () => "I don't see calendar data in the workspace, but I can draft a schedule for you if you tell me your priorities.",
  },
  {
    user: (c) => `Draft a one-paragraph update on ${c.topic} for ${c.person}.`,
    tool: "fs_list",
    args: () => ({ path: "." }),
    observation: () =>
      '[{"name":"notes.md","is_dir":false,"size":412},{"name":"goals.md","is_dir":false,"size":380}]',
    final: (c) =>
      `Draft update for ${c.person}: "${c.topic[0].toUpperCase()}${c.topic.slice(1)} is progressing to plan. Key metrics remain on track, risks are contained, and we'll share detailed numbers in the next review cycle." Let me know if you'd like it saved as a file.`,
  },
];

const PLAIN_TEMPLATES: ((c: TaskContext) => { user: string; final: string })[] = [
  (_c) => ({
    user: "Give me three sharp questions I should ask in the board meeting.",
    final:
      "1. Are we growing faster than the market or just with it? 2. Which single initiative, if we cut it, would hurt the least — and why haven't we? 3. What decision are we avoiding that we'll be forced to make next quarter anyway?",
  }),
  (_c) => ({
    user: `Summarize this in one sentence: revenue grew 12%, churn fell 2 points, hiring paused in EMEA, launch moved to Q4.`,
    final:
      "Growth is healthy and churn is improving, but the EMEA hiring pause and slipped launch suggest resources are tight ahead of Q4.",
  }),
  (c) => ({
    user: `Draft a two-line polite decline to a meeting request about ${c.topic}.`,
    final:
      "Thank you for the invitation. My calendar is full this week, but I'd welcome a short written summary and can follow up async.",
  }),
];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeContext(rand: () => number): TaskContext {
  const pick = <T>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];
  return {
    company: pick(COMPANIES),
    person: pick(PEOPLE),
    topic: pick(TOPICS),
    file: pick(FILES),
    query: pick(QUERIES),
    date: pick(DATES),
  };
}

export function toolCallResponse(
  thought: string,
  tool: string,
  args: Record<string, unknown>
): string {
  return JSON.stringify({ thought, tool, args, final: null });
}

export function finalResponse(answer: string): string {
  return JSON.stringify({ thought: "", tool: null, args: {}, final: answer });
}

export function generateDataset(options: DatasetOptions): DatasetSample[] {
  const rand = mulberry32(options.seed ?? 42);
  const samples: DatasetSample[] = [];
  for (let i = 0; i < options.count; i++) {
    const ctx = makeContext(rand);
    const useTool = rand() < 0.7;
    if (useTool) {
      const template = TOOL_TEMPLATES[Math.floor(rand() * TOOL_TEMPLATES.length)];
      samples.push({
        messages: [
          { role: "system", content: "You are AI Executive OS, a local-first executive assistant." },
          { role: "user", content: template.user(ctx) },
          { role: "assistant", content: toolCallResponse("I need a tool for this.", template.tool, template.args(ctx)) },
          { role: "tool", content: template.observation(ctx) },
          { role: "assistant", content: finalResponse(template.final(ctx)) },
        ],
      });
    } else {
      const template = PLAIN_TEMPLATES[Math.floor(rand() * PLAIN_TEMPLATES.length)];
      const { user, final } = template(ctx);
      samples.push({
        messages: [
          { role: "system", content: "You are AI Executive OS, a local-first executive assistant." },
          { role: "user", content: user },
          { role: "assistant", content: finalResponse(final) },
        ],
      });
    }
  }
  return samples;
}

export function datasetToJsonl(samples: DatasetSample[]): string {
  return samples.map((s) => JSON.stringify(s)).join("\n") + "\n";
}
