import { inArray } from 'drizzle-orm';
import { db, type Tx } from '../db/index.js';
import { files, type FileKind } from '../db/schema.js';
import { deleteStored, type PreparedFile, prepareUpload, writeStored, type UploadInput } from '../lib/storage.js';
import type { StoredMime } from '../lib/filetype.js';

export type StoredFileRow = typeof files.$inferSelect;

/** File metadata that is safe to return to clients (never the storage key). */
export const publicFile = (f: Pick<StoredFileRow, 'id' | 'originalName' | 'mime' | 'sizeBytes' | 'pageCount' | 'createdAt'>) => ({
  id: f.id,
  name: f.originalName,
  mime: f.mime,
  size: f.sizeBytes,
  pageCount: f.pageCount,
  createdAt: f.createdAt,
});
export type PublicFile = ReturnType<typeof publicFile>;

export const fileColumns = {
  id: files.id,
  originalName: files.originalName,
  mime: files.mime,
  sizeBytes: files.sizeBytes,
  pageCount: files.pageCount,
  createdAt: files.createdAt,
};

/**
 * Validates every upload first, writes the bytes, then runs `fn` in one transaction together with
 * the new `files` rows. If anything fails, the written bytes are deleted again — no orphan files.
 */
export async function withStoredFiles<T>(ownerId: string, kind: FileKind, uploads: UploadInput[], allowed: StoredMime[], fn: (tx: Tx, rows: StoredFileRow[]) => Promise<T>): Promise<T> {
  return withPreparedFiles(
    ownerId,
    kind,
    uploads.map((u) => prepareUpload(u, allowed)),
    fn,
  );
}

/** Files already checked (lib/storage.ts prepare…): written to disk, recorded with `fn` in one transaction, or removed. */
export async function withPreparedFiles<T>(ownerId: string, kind: FileKind, prepared: PreparedFile[], fn: (tx: Tx, rows: StoredFileRow[]) => Promise<T>): Promise<T> {
  const keys: string[] = [];
  try {
    for (const p of prepared) keys.push(await writeStored(p));
    return await db.transaction(async (tx) => {
      const rows = prepared.length
        ? await tx
            .insert(files)
            .values(
              prepared.map((p, i) => ({
                kind,
                ownerId,
                originalName: p.originalName,
                mime: p.mime,
                sizeBytes: p.size,
                sha256: p.sha256,
                storageKey: keys[i]!,
                pageCount: p.pageCount,
              })),
            )
            .returning()
        : [];
      return fn(tx, rows);
    });
  } catch (err) {
    await Promise.all(keys.map(deleteStored));
    throw err;
  }
}

/** Deletes `files` rows inside a transaction; returns storage keys to remove from disk after commit. */
export async function deleteFileRows(tx: Tx, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await tx.delete(files).where(inArray(files.id, ids)).returning({ key: files.storageKey });
  return rows.map((r) => r.key);
}

export async function removeFromDisk(keys: string[]): Promise<void> {
  await Promise.all(keys.map(deleteStored));
}
