import { getDatabase, type ConversationRecord, type ChatMessageRecord, type MeetingRecord } from '@/core/storage/database';
import type { ChunkIndexRecord } from '@/core/ai/rag/retrieval';

export async function listConversations(): Promise<ConversationRecord[]> {
  return getDatabase().conversations.orderBy('updatedAt').reverse().toArray();
}

export async function getConversation(id: string): Promise<ConversationRecord | null> {
  return (await getDatabase().conversations.get(id)) ?? null;
}

export async function createConversation(documentIds: string[]): Promise<ConversationRecord> {
  const now = Date.now();
  const record: ConversationRecord = {
    id: crypto.randomUUID(),
    title: 'New conversation',
    documentIds,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
  await getDatabase().conversations.put(record);
  return record;
}

export async function appendMessage(conversationId: string, message: ChatMessageRecord): Promise<void> {
  const db = getDatabase();
  const conversation = await db.conversations.get(conversationId);
  if (!conversation) return;

  const messages = [...conversation.messages, message];

  // The first user message becomes the title, so the list is scannable.
  const title =
    conversation.messages.length === 0 && message.role === 'user'
      ? message.content.slice(0, 60).trim() || 'New conversation'
      : conversation.title;

  await db.conversations.update(conversationId, { messages, title, updatedAt: Date.now() });
}

export async function deleteConversation(id: string): Promise<void> {
  await getDatabase().conversations.delete(id);
}

export async function clearConversations(): Promise<number> {
  const db = getDatabase();
  const count = await db.conversations.count();
  await db.conversations.clear();
  return count;
}

/* ------------------------------------------------------------------- meetings */

export async function listMeetings(): Promise<MeetingRecord[]> {
  return getDatabase().meetings.orderBy('createdAt').reverse().toArray();
}

export async function saveMeeting(record: MeetingRecord): Promise<void> {
  await getDatabase().meetings.put(record);
}

export async function updateMeeting(id: string, patch: Partial<MeetingRecord>): Promise<void> {
  await getDatabase().meetings.update(id, patch);
}

export async function deleteMeeting(id: string): Promise<void> {
  await getDatabase().meetings.delete(id);
}

/* ------------------------------------------------------------------- indexing */

export async function getIndexes() {
  return getDatabase().ragIndexes.toArray();
}

export async function getIndex(documentId: string) {
  return (await getDatabase().ragIndexes.get(documentId)) ?? null;
}

export async function putIndex(record: ChunkIndexRecord): Promise<void> {
  await getDatabase().ragIndexes.put(record);
}

export async function deleteIndex(documentId: string): Promise<void> {
  await getDatabase().ragIndexes.delete(documentId);
}

export async function clearIndexes(): Promise<number> {
  const db = getDatabase();
  const count = await db.ragIndexes.count();
  await db.ragIndexes.clear();
  return count;
}
