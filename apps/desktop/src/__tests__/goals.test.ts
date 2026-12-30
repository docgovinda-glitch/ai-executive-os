import { describe, expect, it } from "vitest";
import { GOALS_PATH, GOALS_TEMPLATE, ensureGoalsTemplate, goalsBlock, loadGoals } from "../core/goals";
import type { FsPort } from "../core/types";

function memFs(initial: Record<string, string> = {}): FsPort & { files: Record<string, string> } {
  return {
    files: { ...initial },
    async list() {
      return [];
    },
    async read(path: string) {
      if (!(path in this.files)) throw new Error("File not found");
      return this.files[path];
    },
    async write(path: string, contents: string) {
      this.files[path] = contents;
    },
    async search() {
      return [];
    },
  };
}

describe("goals", () => {
  it("loads goals and returns empty for missing files", async () => {
    const fs = memFs({ [GOALS_PATH]: "- [ ] Launch product" });
    expect(await loadGoals(fs)).toBe("- [ ] Launch product");
    expect(await loadGoals(memFs())).toBe("");
  });

  it("creates the template only when missing", async () => {
    const fs = memFs();
    await ensureGoalsTemplate(fs);
    expect(fs.files[GOALS_PATH]).toBe(GOALS_TEMPLATE);
    fs.files[GOALS_PATH] = "custom";
    await ensureGoalsTemplate(fs);
    expect(fs.files[GOALS_PATH]).toBe("custom");
  });

  it("injects goals into the system prompt", () => {
    expect(goalsBlock("")).toBe("");
    const block = goalsBlock("- [ ] Launch Q3");
    expect(block).toContain("goals and action plans");
    expect(block).toContain("- [ ] Launch Q3");
  });
});
