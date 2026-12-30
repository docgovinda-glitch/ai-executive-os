import type { FsPort } from "./types";

export const GOALS_PATH = "goals.md";

export const GOALS_TEMPLATE = [
  "# Goals & Action Plans",
  "",
  "The assistant reviews this file in every conversation:",
  "tracks progress, updates statuses, and proactively suggests next steps.",
  "",
  "## Active goals",
  "",
  "- [ ] Goal: <what you want to achieve>",
  "  Plan: <first steps>",
  "  Status: not started",
  "",
  "## Completed",
  "",
].join("\n");

export function goalsBlock(content: string): string {
  const trimmed = content.trim();
  if (!trimmed) return "";
  return `The user's goals and action plans (review progress, update the file when things change, suggest next steps):\n${trimmed}`;
}

export async function loadGoals(fs: FsPort): Promise<string> {
  try {
    return await fs.read(GOALS_PATH);
  } catch {
    return "";
  }
}

export async function ensureGoalsTemplate(fs: FsPort): Promise<void> {
  try {
    await fs.read(GOALS_PATH);
  } catch {
    await fs.write(GOALS_PATH, GOALS_TEMPLATE);
  }
}
