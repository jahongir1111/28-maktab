/**
 * Short-lived per-chat conversation state (multi-step actions such as "give homework" or
 * "submit an answer"). Kept in memory with a 20-minute TTL; correct for one server instance.
 */
import type { AttendanceStatus, Audience, ImportKind, Role } from '@m28/core/db/schema.js';
import type { Incoming } from './files.js';

export type Flow =
  | { kind: 'parent_link' }
  | { kind: 'hw'; step: 'topic' | 'title' | 'due' | 'desc'; assignmentId: string; topicId?: string | null; title?: string; dueDate?: string }
  | { kind: 'att'; assignmentId: string; students: { id: string; name: string; status: AttendanceStatus }[] }
  | { kind: 'grade'; assignmentId: string; students: { id: string; name: string }[]; studentIdx?: number }
  | { kind: 'ann'; step: 'title' | 'body' | 'confirm'; audience: Audience; classId?: string; title?: string; body?: string }
  | { kind: 'search' }
  | { kind: 'submit'; homeworkId: string; text: string; files: Incoming[]; lastGroup?: string }
  | { kind: 'review'; submissionId: string; action: 'review' | 'return'; value: number | null }
  | { kind: 'topic_add'; subjectId: string; gradeLevel: number }
  | { kind: 'material_add'; topicId: string }
  | { kind: 'cert_add'; step: 'file' | 'title' | 'issuer'; ownerId: string; file?: Incoming; title?: string }
  | { kind: 'cert_reject'; certificateId: string }
  | { kind: 'import'; importKind: ImportKind | null; pending?: Incoming }
  | { kind: 'ziyo'; conversationId: string | null }
  | { kind: 'library' }
  | { kind: 'payreq_reject'; requestId: string }
  | { kind: 'chat'; conversationId: string };

const TTL_MS = 20 * 60_000;
const store = new Map<string, { flow: Flow; at: number }>();
const key = (role: Role, chatId: number) => `${role}:${chatId}`;

export function getFlow(role: Role, chatId: number): Flow | null {
  const f = store.get(key(role, chatId));
  if (!f) return null;
  if (Date.now() - f.at > TTL_MS) {
    store.delete(key(role, chatId));
    return null;
  }
  return f.flow;
}

export function setFlow(role: Role, chatId: number, flow: Flow): void {
  store.set(key(role, chatId), { flow, at: Date.now() });
  if (store.size > 5000) {
    const now = Date.now();
    for (const [k, v] of store) if (now - v.at > TTL_MS) store.delete(k);
  }
}

export const clearFlow = (role: Role, chatId: number) => store.delete(key(role, chatId));

/** Runs the updates of one chat strictly one after another (webhook mode may deliver them in parallel). */
export class ChatQueue {
  private tails = new Map<string, Promise<void>>();
  async run(chatKey: string, fn: () => Promise<void>): Promise<void> {
    const prev = this.tails.get(chatKey) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => (release = r));
    const tail = prev.then(() => mine);
    this.tails.set(chatKey, tail);
    await prev;
    try {
      await fn();
    } finally {
      release();
      if (this.tails.get(chatKey) === tail) this.tails.delete(chatKey);
    }
  }
}
