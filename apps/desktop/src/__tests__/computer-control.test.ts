import { describe, expect, it, vi } from "vitest";
import { allToolDefinitions, COMPUTER_TOOLS, executeTool, type ToolPorts } from "../core/tools";

function ports(overrides: Partial<ToolPorts> = {}): ToolPorts {
  return {
    fs: {
      async list() {
        return [];
      },
      async read() {
        return "";
      },
      async write() {},
      async search() {
        return [];
      },
    },
    http: {
      async fetch() {
        return "";
      },
      async request() {
        return "";
      },
    },
    shell: {
      async run() {
        return { exit_code: 0, stdout: "", stderr: "", timed_out: false, duration_ms: 0 };
      },
    },
    clock: () => "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const computer = {
  captureScreen: vi.fn(async () => ({
    path: "/tmp/shot.png",
    width: 1920,
    height: 1080,
    base64: "aW1hZ2VkYXRh",
  })),
  mouseClick: vi.fn(async () => {}),
  mouseMove: vi.fn(async () => {}),
  scroll: vi.fn(async () => {}),
  typeText: vi.fn(async () => {}),
  pressKey: vi.fn(async () => {}),
};

describe("computer control tool gating", () => {
  it("hides computer tools by default", () => {
    const names = allToolDefinitions([], true, false).map((t) => t.name);
    expect(names).not.toContain("mouse_click");
  });

  it("shows computer tools when enabled", () => {
    const names = allToolDefinitions([], true, true).map((t) => t.name);
    for (const tool of COMPUTER_TOOLS) {
      expect(names).toContain(tool.name);
    }
  });
});

describe("computer control approval gate", () => {
  it("refuses actions when computer control is unavailable", async () => {
    const r = await executeTool("mouse_click", { x: 10, y: 20 }, ports());
    expect(r.ok).toBe(false);
    expect(r.output).toContain("not available");
  });

  it("executes only after user approval", async () => {
    const confirm = vi.fn(async () => true);
    const r = await executeTool(
      "mouse_click",
      { x: 100, y: 200, button: "right" },
      ports({ computer, confirm })
    );
    expect(confirm).toHaveBeenCalledWith("mouse_click", { x: 100, y: 200, button: "right" });
    expect(computer.mouseClick).toHaveBeenCalledWith(100, 200, "right", false);
    expect(r.ok).toBe(true);
  });

  it("blocks execution when the user declines", async () => {
    const confirm = vi.fn(async () => false);
    const r = await executeTool("type_text", { text: "hello" }, ports({ computer, confirm }));
    expect(computer.typeText).not.toHaveBeenCalled();
    expect(r.ok).toBe(false);
    expect(r.output).toContain("declined");
  });

  it("requires explicit approval (no confirm callback = blocked)", async () => {
    const r = await executeTool("type_text", { text: "x" }, ports({ computer }));
    expect(r.ok).toBe(false);
    expect(r.output).toContain("declined");
  });

  it("captures screenshots after approval", async () => {
    const r = await executeTool(
      "screen_capture",
      { name: "board" },
      ports({ computer, confirm: async () => true })
    );
    expect(r.ok).toBe(true);
    expect(r.output).toContain("/tmp/shot.png");
    expect(r.output).toContain("1920x1080");
  });

  it("presses keys and scrolls after approval", async () => {
    const ok = { confirm: async () => true } as Partial<ToolPorts>;
    await executeTool("press_key", { key: "enter" }, ports({ computer, ...ok }));
    expect(computer.pressKey).toHaveBeenCalledWith("enter");
    await executeTool("scroll", { amount_y: -3 }, ports({ computer, ...ok }));
    expect(computer.scroll).toHaveBeenCalledWith(-3);
  });
});

describe("vision flow", () => {
  it("screen_capture returns the image for the model", async () => {
    const r = await executeTool(
      "screen_capture",
      { name: "board" },
      ports({ computer, confirm: async () => true })
    );
    expect(r.image).toEqual({ base64: "aW1hZ2VkYXRh", mediaType: "image/png" });
    expect(r.output).toContain("attached");
  });
});
