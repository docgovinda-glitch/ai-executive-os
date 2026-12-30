import { describe, expect, it } from "vitest";
import { KNOWLEDGE_PATH, KNOWLEDGE_TEMPLATE, ensureKnowledgeTemplate, knowledgeBlock, loadKnowledge } from "../core/knowledge";
import type { FsPort } from "../core/types";

function memFs(initial: Record<string, string> = {}): FsPort & { files: Record<string, string> } {
  return {
    files: { ...initial },
    async list() {
      return Object.keys(this.files).map((name) => ({ name, is_dir: false, size: this.files[name].length }));
    },
    async read(path: string) {
      if (!(path in this.files)) throw new Error(`File not found: ${path}`);
      return this.files[path];
    },
    async write(path: string, contents: string) {
      this.files[path] = contents;
    },
    async search(_path: string, query: string) {
      return Object.entries(this.files)
        .filter(([, c]) => c.toLowerCase().includes(query.toLowerCase()))
        .map(([p]) => p);
    },
  };
}

describe("knowledge", () => {
  it("returns empty block for empty knowledge", () => {
    expect(knowledgeBlock("")).toBe("");
    expect(knowledgeBlock("   ")).toBe("");
  });

  it("wraps content in a standing-instructions block", () => {
    const block = knowledgeBlock("I am the CEO of ACME");
    expect(block).toContain("knowledge base");
    expect(block).toContain("I am the CEO of ACME");
  });

  it("loads existing knowledge", async () => {
    const fs = memFs({ [KNOWLEDGE_PATH]: "my prefs" });
    expect(await loadKnowledge(fs)).toBe("my prefs");
  });

  it("returns empty string when knowledge is missing", async () => {
    expect(await loadKnowledge(memFs())).toBe("");
  });

  it("creates the template only when the file is missing", async () => {
    const fs = memFs();
    await ensureKnowledgeTemplate(fs);
    expect(fs.files[KNOWLEDGE_PATH]).toBe(KNOWLEDGE_TEMPLATE);
    fs.files[KNOWLEDGE_PATH] = "custom";
    await ensureKnowledgeTemplate(fs);
    expect(fs.files[KNOWLEDGE_PATH]).toBe("custom");
  });
});
