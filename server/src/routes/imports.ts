import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../config.js';
import { importKindEnum } from '@m28/core/db/schema.js';
import { badRequest } from '@m28/core/lib/errors.js';
import { readMultipart, sendDownload } from '../http/multipart.js';
import { idParam, paging, parse } from '@m28/core/lib/validate.js';
import { requireRole } from '../auth/session.js';
import * as imports from '@m28/core/services/imports.js';
import { previewRollback, rollbackImport } from '@m28/core/services/import-rollback.js';
import { credentialsPdf } from '@m28/core/services/pdf.js';

const kind = z.enum(importKindEnum.enumValues);

export async function importRoutes(app: FastifyInstance) {
  /** Upload a spreadsheet (or a PDF/photo for AI reading) and get a validation preview. */
  app.post('/api/admin/imports', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireRole(request, 'admin');
    const { fields, files } = await readMultipart(request, { maxFiles: 1, maxBytes: 10 * 1024 * 1024 });
    const file = files[0];
    if (!file) throw badRequest('Faylni tanlang', 'file_missing');
    const k = fields.kind ? parse(kind, fields.kind) : null;
    try {
      const job = await imports.startImport(me, { buffer: file.buffer, fileName: file.originalName, kind: k });
      reply.code(201);
      return { job };
    } catch (err) {
      if (err instanceof imports.KindRequiredError) {
        return reply.code(422).send({ error: { code: err.code, message: err.message, candidates: err.candidates } });
      }
      throw err;
    }
  });

  app.get('/api/admin/imports', async (request) => {
    const me = requireRole(request, 'admin');
    const q = parse(paging, request.query);
    return { items: await imports.listImports(me, q.limit, q.offset) };
  });

  app.get('/api/admin/imports/:id', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    return { job: await imports.getImport(me, id) };
  });

  app.post('/api/admin/imports/:id/commit', async (request, reply) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ reviewed: z.boolean().optional() }).default({}), request.body ?? {});
    const job = await imports.commitImport(me, id, 'web', { reviewed: body.reviewed });
    reply.code(202);
    return { job };
  });

  app.post('/api/admin/imports/:id/cancel', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    return { job: await imports.cancelImport(me, id) };
  });

  /** Rows of a waiting import at one spreadsheet row, and correcting / excluding one of them. */
  app.get('/api/admin/imports/:id/rows', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const q = parse(z.object({ row: z.string().regex(/^\d{1,6}$/), sheet: z.string().max(120).optional() }), request.query);
    return await imports.importRowsAt(me, id, q);
  });
  app.patch('/api/admin/imports/:id/rows/:index', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const { index } = parse(z.object({ index: z.coerce.number().int().min(0).max(100_000) }), request.params);
    const body = parse(
      z
        .object({ values: z.record(z.string().regex(/^[a-zA-Z]{1,40}$/), z.string().max(500)).optional(), excluded: z.boolean().optional() })
        .refine((b) => b.values !== undefined || b.excluded !== undefined, 'O‘zgarish yo‘q'),
      request.body,
    );
    return { job: await imports.editImportRow(me, id, index, body) };
  });

  /** Rollback of a committed import: what it would do (nothing changes), then the real thing. */
  app.get('/api/admin/imports/:id/rollback', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    return { preview: await previewRollback(me, id) };
  });
  app.post('/api/admin/imports/:id/rollback', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const report = await rollbackImport(me, id);
    return { report, job: await imports.getImport(me, id) };
  });

  app.get('/api/admin/imports/:id/issues.csv', async (request, reply) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    return sendDownload(reply, await imports.importIssuesCsv(me, id), 'text/csv; charset=utf-8', `import-xatolar-${id.slice(0, 8)}.csv`);
  });
  app.get('/api/admin/imports/:id/issues.xlsx', async (request, reply) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    return sendDownload(reply, await imports.importIssuesXlsx(me, id), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `import-xatolar-${id.slice(0, 8)}.xlsx`);
  });

  /** Login slips of accounts created by the import (one hour after commit; never stored on disk). */
  app.get('/api/admin/imports/:id/credentials.pdf', async (request, reply) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const rows = imports.importCredentials(me, id);
    return sendDownload(reply, await credentialsPdf(rows, env.PUBLIC_ORIGIN), 'application/pdf', `kirish-malumotlari-${id.slice(0, 8)}.pdf`);
  });
  app.get('/api/admin/imports/:id/credentials.csv', async (request, reply) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    return sendDownload(reply, imports.credentialsCsv(imports.importCredentials(me, id)), 'text/csv; charset=utf-8', `kirish-malumotlari-${id.slice(0, 8)}.csv`);
  });
  app.post('/api/admin/imports/:id/regenerate-passwords', { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const rows = await imports.regenerateImportPasswords(me, id);
    return { accounts: rows.length };
  });

  app.get('/api/admin/import-templates/:kind', async (request, reply) => {
    requireRole(request, 'admin');
    const p = parse(z.object({ kind }), request.params);
    return sendDownload(reply, await imports.templateXlsx(p.kind), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `shablon-${p.kind}.xlsx`);
  });
}
