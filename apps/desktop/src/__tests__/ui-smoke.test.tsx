// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string) => {
    if (cmd === "fs_list") return [];
    if (cmd === "fs_read") return "";
    if (cmd === "fs_search") return [];
    if (cmd === "sh_run") return { exit_code: 0, stdout: "", stderr: "", timed_out: false, duration_ms: 0 };
    return "";
  }),
}));

vi.mock("@tauri-apps/plugin-http", () => ({
  fetch: vi.fn(async () => ({ ok: true, status: 200, text: async () => "" })),
}));

const selectMock = vi.fn(async () => []);
const executeMock = vi.fn(async () => ({ rowsAffected: 0 }));
vi.mock("@tauri-apps/plugin-sql", () => ({
  default: {
    load: vi.fn(async () => ({ select: selectMock, execute: executeMock, close: vi.fn() })),
  },
}));

const App = (await import("../App")).default;

async function renderApp() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  await act(async () => {
    createRoot(container).render(<App />);
  });
  return container;
}

beforeEach(() => {
  localStorage.clear();
  window.HTMLElement.prototype.scrollIntoView = () => {};
});

describe("App UI smoke", () => {
  it("renders the main layout: sidebar, header, composer, skills", async () => {
    const root = await renderApp();
    const text = root.textContent ?? "";
    expect(text).toContain("AI Executive OS");
    expect(text).toContain("New chat");
    expect(text).toContain("tools ready");
    expect(text).toContain("Your executive assistant");
    expect(text).toContain("Meeting prep");
    expect(text).toContain("Market research");
    expect(root.querySelector(".composer textarea")).toBeTruthy();
    expect(root.querySelector(".composer button.btn.primary")).toBeTruthy();
  });

  it("opens the settings modal with provider and model fields", async () => {
    const root = await renderApp();
    const settingsBtn = [...root.querySelectorAll("button")].find(
      (b) => b.textContent === "⚙ Settings"
    );
    expect(settingsBtn).toBeTruthy();
    await act(async () => {
      settingsBtn!.click();
    });
    const modal = root.querySelector(".modal");
    expect(modal).toBeTruthy();
    expect(modal!.textContent).toContain("Provider");
    expect(modal!.querySelector("select")).toBeTruthy();
    expect(modal!.textContent).toContain("Custom HTTP tools");
    expect(modal!.textContent).toContain("shell tool");
  });

  it("opens the knowledge modal and shows the editor", async () => {
    const root = await renderApp();
    const kbBtn = [...root.querySelectorAll("button")].find(
      (b) => b.textContent === "📘 Knowledge"
    );
    expect(kbBtn).toBeTruthy();
    await act(async () => {
      kbBtn!.click();
    });
    const modal = root.querySelector(".knowledge-modal");
    expect(modal).toBeTruthy();
    expect(modal!.textContent).toContain("Company knowledge");
    expect(modal!.querySelector("textarea")).toBeTruthy();
  });

  it("typing in the composer enables the send button", async () => {
    const root = await renderApp();
    const textarea = root.querySelector(".composer textarea") as HTMLTextAreaElement;
    const send = [...root.querySelectorAll("button")].find(
      (b) => b.textContent === "Send"
    ) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value"
      )!.set!;
      setter.call(textarea, "hello");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(send.disabled).toBe(false);
  });

  it("skill chips prefill the composer", async () => {
    const root = await renderApp();
    const chip = [...root.querySelectorAll<HTMLButtonElement>("button.chip")].find(
      (b) => b.textContent === "Email draft"
    );
    await act(async () => {
      chip!.click();
    });
    const textarea = root.querySelector(".composer textarea") as HTMLTextAreaElement;
    expect(textaext_value(textarea)).toContain("Draft a concise, professional email");
  },
  { timeout: 10000 });

  it("shows export as disabled without a conversation", async () => {
    const root = await renderApp();
    const exportBtn = [...root.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Export")
    );
    expect(exportBtn).toBeTruthy();
    expect((exportBtn as HTMLButtonElement).disabled).toBe(true);
  });
});

function textaext_value(el: HTMLTextAreaElement): string {
  return el.value;
}

describe("file drop", () => {
  it("saves dropped files to uploads and prefills the composer", async () => {
    const root = await renderApp();
    const chat = root.querySelector(".chat") as HTMLElement;
    const file = new File(["hello world"], "notes.txt", { type: "text/plain" });
    const dropEvent = new Event("drop", { bubbles: true }) as DragEvent;
    Object.defineProperty(dropEvent, "dataTransfer", {
      value: { files: [file] },
    });
    await act(async () => {
      chat.dispatchEvent(dropEvent);
    });
    const textarea = root.querySelector(".composer textarea") as HTMLTextAreaElement;
    expect(textarea.value).toContain("uploads/notes.txt");
  });
});
