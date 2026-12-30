import type { DbPort, StoredConversation, StoredMessage } from "./types";

export const SCHEMA_SQL = [
  `CREATE TABLE IF NOT EXISTS conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id)`,
].join(";\n");

export async function initSchema(db: DbPort): Promise<void> {
  await db.execute(SCHEMA_SQL);
}

export async function createConversation(
  db: DbPort,
  title: string
): Promise<number> {
  await db.execute("INSERT INTO conversations (title) VALUES (?)", [title]);
  const rows = await db.select<{ id: number }>(
    "SELECT id FROM conversations ORDER BY id DESC LIMIT 1"
  );
  return rows[0].id;
}

export async function listConversations(
  db: DbPort
): Promise<StoredConversation[]> {
  return db.select<StoredConversation>(
    "SELECT id, title, created_at FROM conversations ORDER BY id DESC"
  );
}

export async function deleteConversation(db: DbPort, id: number): Promise<void> {
  await db.execute("DELETE FROM messages WHERE conversation_id = ?", [id]);
  await db.execute("DELETE FROM conversations WHERE id = ?", [id]);
}

export async function addMessage(
  db: DbPort,
  conversationId: number,
  role: StoredMessage["role"],
  content: string
): Promise<void> {
  await db.execute(
    "INSERT INTO messages (conversation_id, role, content) VALUES (?, ?, ?)",
    [conversationId, role, content]
  );
}

export async function getMessages(
  db: DbPort,
  conversationId: number
): Promise<StoredMessage[]> {
  return db.select<StoredMessage>(
    "SELECT id, conversation_id, role, content, created_at FROM messages WHERE conversation_id = ? ORDER BY id ASC",
    [conversationId]
  );
}

export interface MessageHit {
  conversation_id: number;
  title: string;
  role: string;
  excerpt: string;
}

export async function searchMessages(
  db: DbPort,
  query: string,
  limit = 50
): Promise<MessageHit[]> {
  const needle = `%${query.trim()}%`;
  if (query.trim() === "") return [];
  return db.select<MessageHit>(
    `SELECT m.conversation_id, c.title, m.role, substr(m.content, 1, 200) AS excerpt
     FROM messages m JOIN conversations c ON c.id = m.conversation_id
     WHERE m.content LIKE ? ESCAPE '\'
     ORDER BY m.id DESC LIMIT ?`,
    [needle, limit]
  );
}

export function titleFromPrompt(prompt: string): string {
  const trimmed = prompt.trim().replace(/\s+/g, " ");
  return trimmed.length > 60 ? `${trimmed.slice(0, 57)}...` : trimmed || "New conversation";
}
