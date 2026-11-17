import { existsSync } from 'node:fs';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '@m28/core/lib/errors.js';
import { storagePath, streamStored, streamStoredRange } from '@m28/core/lib/storage.js';
import { contentDisposition } from './multipart.js';
import { parseRange } from './range.js';

/**
 * A stored file with byte ranges (the video player seeks by asking for parts). `attachment`: saved by
 * the browser instead of played (a recording downloaded with Premium).
 */
export function sendRanged(
  request: FastifyRequest,
  reply: FastifyReply,
  file: { mime: string; sizeBytes: number; storageKey: string; originalName: string },
  disposition: 'inline' | 'attachment' = 'inline',
) {
  // A clear answer instead of a broken stream when the file is not on this server (e.g. restored
  // from a backup taken without videos — BACKUP_VIDEOS).
  if (!existsSync(storagePath(file.storageKey))) throw new AppError(404, 'file_missing', 'Video fayli serverda topilmadi.');
  const range = parseRange(request.headers.range, file.sizeBytes);
  reply.removeHeader('content-security-policy');
  reply
    .header('Accept-Ranges', 'bytes')
    .header('Content-Type', file.mime)
    .header('Content-Disposition', contentDisposition(disposition, file.originalName))
    .header('Cache-Control', 'private, no-store')
    .header('X-Content-Type-Options', 'nosniff');
  if (range === 'unsatisfiable') return reply.code(416).header('Content-Range', `bytes */${file.sizeBytes}`).send();
  if (range)
    return reply
      .code(206)
      .header('Content-Range', `bytes ${range.start}-${range.end}/${file.sizeBytes}`)
      .header('Content-Length', String(range.end - range.start + 1))
      .send(streamStoredRange(file.storageKey, range.start, range.end));
  return reply.header('Content-Length', String(file.sizeBytes)).send(streamStored(file.storageKey));
}
