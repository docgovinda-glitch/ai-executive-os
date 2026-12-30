import { describe, expect, it } from "vitest";
import {
  addMessage,
  createConversation,
  deleteConversation,
  getMessages,
  initSchema,
  listConversations,
  searchMessages,
  titleFromPrompt,
} from "../core/storage";
import type { DbPort } from "../core/types";

function memoryDb(): DbPort {
  const data = {
    conversations: [] as { id: number; title: string }[],
    messages: [] as {
      id: number;
      conversation_id: number;
      role: string;
      content: string;
    }[],
    seq: { conversations: 0, messages: 0 },
  };
  return {
    async execute(sql: string, params: unknown[] = []) {
      const s = sql.trim().toUpperCase();
      if (s.startsWith("CREATE")) return;
      if (s.startsWith("INSERT INTO CONVERSATIONS")) {
        data.seq.conversations += 1;
        data.conversations.push({ id: data.seq.conversations, title: String(params[0]) });
      } else if (s.startsWith("INSERT INTO MESSAGES")) {
        data.seq.messages += 1;
        data.messages.push({
          id: data.seq.messages,
          conversation_id: Number(params[0]),
          role: String(params[1]),
          content: String(params[2]),
        });
      } else if (s.startsWith("DELETE FROM MESSAGES")) {
        data.messages = data.messages.filter(
          (m) => m.conversation_id !== Number(params[0])
        );
      } else if (s.startsWith("DELETE FROM CONVERSATIONS")) {
        data.conversations = data.conversations.filter((c) => c.id !== Number(params[0]));
      }
    },
    async select<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      const s = sql.trim().toUpperCase();
      if (s.startsWith("SELECT ID FROM CONVERSATIONS")) {
        return [{ id: data.conversations[data.conversations.length - 1].id }] as T[];
      }
      if (s.startsWith("SELECT ID, TITLE")) {
        return [...data.conversations].reverse() as T[];
      }
      if (s.startsWith("SELECT M.CONVERSATION_ID")) {
        const params0 = String(params[0] ?? "").replace(/^%|%$/g, "").toLowerCase();
        const hits = data.messages
          .filter((m) => m.content.toLowerCase().includes(params0))
          .map((m) => ({
            conversation_id: m.conversation_id,
            title:
              data.conversations.find((c) => c.id === m.conversation_id)?.title ?? "",
            role: m.role,
            excerpt: m.content.slice(0, 200),
          }))
          .reverse()
          .slice(0, Number(params[1] ?? 50));
        return hits as T[];
      }
      if (s.startsWith("SELECT ID, CONVERSATION_ID")) {
        return data.messages
          .filter((m) => m.conversation_id === Number(params[0]))
          .map((m) => ({ ...m })) as T[];
      }
      return [];
    },
  };
}

describe("storage", () => {
  it("creates a conversation and round-trips messages", async () => {
    const db = memoryDb();
    await initSchema(db);
    const id = await createConversation(db, "Test chat");
    expect(id).toBe(1);
    await addMessage(db, id, "user", "hello");
    await addMessage(db, id, "assistant", "hi there");
    const msgs = await getMessages(db, id);
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(msgs[1].content).toBe("hi there");
  });

  it("lists conversations newest first", async () => {
    const db = memoryDb();
    await initSchema(db);
    await createConversation(db, "first");
    await createConversation(db, "second");
    const list = await listConversations(db);
    expect(list.map((c) => c.title)).toEqual(["second", "first"]);
  });

  it("deletes a conversation and its messages", async () => {
    const db = memoryDb();
    await initSchema(db);
    const id = await createConversation(db, "doomed");
    await addMessage(db, id, "user", "x");
    await deleteConversation(db, id);
    expect(await getMessages(db, id)).toHaveLength(0);
    expect(await listConversations(db)).toHaveLength(0);
  });

  it("truncates long titles", () => {
    const long = "a".repeat(100);
    expect(titleFromPrompt(long)).toHaveLength(60);
    expect(titleFromPrompt("short prompt")).toBe("short prompt");
    expect(titleFromPrompt("   ")).toBe("New conversation");
  });
});

describe("searchMessages", () => {
  it("finds matching messages with title and excerpt", async () => {
    const db = memoryDb();
    await initSchema(db);
    const id1 = await createConversation(db, "Q3 strategy");
    const id2 = await createConversation(db, "Board report");
    await addMessage(db, id1, "user", "What is our Q3 revenue target?");
    await addMessage(db, id2, "user", "Draft the board deck");
    const hits = await searchMessages(db, "board");
    expect(hits).toHaveLength(1);
    expect(hits[0].conversation_id).toBe(id2);
    expect(hits[0].title).toBe("Board report");
    expect(hits[0].excerpt).toContain("board deck");
  });

  it("is case-insensitive and skips empty queries", async () => {
    const db = memoryDb();
    await initSchema(db);
    const id = await createConversation(db, "notes");
    await addMessage(db, id, "assistant", "The Revenue number is 42M");
    expect(await searchMessages(db, "")).toEqual([]);
    expect((await searchMessages(db, "revenue")).length).toBeGreaterThanOrEqual(1);
  });
});
