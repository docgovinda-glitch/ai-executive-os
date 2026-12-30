import type { FsPort } from "./types";

export const KNOWLEDGE_PATH = "knowledge.md";

export const KNOWLEDGE_TEMPLATE = [
  "# Company Knowledge",
  "",
  "The assistant reads this file before every response. Keep it short and factual.",
  "",
  "## About me",
  "- Role:",
  "",
  "## Company",
  "- Name:",
  "- Industry:",
  "- Key products:",
  "",
  "## People & preferences",
  "- How I like reports (length, tone, format):",
  "",
  "## Standing instructions",
  "-",
].join("\n");

export function knowledgeBlock(content: string): string {
  const trimmed = content.trim();
  if (!trimmed) return "";
  return `The user's standing knowledge base (always apply):\n${trimmed}`;
}

export async function loadKnowledge(fs: FsPort): Promise<string> {
  try {
    return await fs.read(KNOWLEDGE_PATH);
  } catch {
    return "";
  }
}

export async function ensureKnowledgeTemplate(fs: FsPort): Promise<void> {
  try {
    await fs.read(KNOWLEDGE_PATH);
  } catch {
    await fs.write(KNOWLEDGE_PATH, KNOWLEDGE_TEMPLATE);
  }
}
