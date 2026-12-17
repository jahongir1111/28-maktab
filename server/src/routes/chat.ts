import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { badRequest } from '@m28/core/lib/errors.js';
import { MAX_UPLOAD_BYTES, streamStored } from '@m28/core/lib/storage.js';
import { idParam, parse } from '@m28/core/lib/validate.js';
import * as chat from '@m28/core/services/chat.js';
import * as moderation from '@m28/core/services/chat-moderation.js';
import * as privacy from '@m28/core/services/chat-privacy.js';
import * as profile from '@m28/core/services/chat-profile.js';
import * as requests from '@m28/core/services/chat-requests.js';
import * as security from '@m28/core/services/chat-security.js';
import { requireRole } from '../auth/session.js';
import { contentDisposition, readMultipart } from '../http/multipart.js';

/** A reported message's file for its reviewer (as GET /api/files/:id sends files). */
function sendReportFile(reply: FastifyReply, file: { mime: string; sizeBytes: number; originalName: string; storageKey: string }) {
  reply.removeHeader('content-security-policy');
  return reply
    .header('Content-Type', file.mime)
    .header('Content-Length', String(file.sizeBytes))
    .header('Content-Disposition', contentDisposition('inline', file.originalName))
    .header('Cache-Control', 'private, no-store')
    .header('X-Content-Type-Options', 'nosniff')
    .send(streamStored(file.storageKey));
}

/**
 * Chat (services/chat.ts): private conversations, groups and class chats inside a school — the administration,
 * teachers, parents and pupils, each by the service's rules on every request; the platform owner has no chat here
 * (only the moderation of reported messages). Older apps keep working: the list without `all=1` has private
 * conversations only, and the original routes keep their shapes.
 */
export async function chatRoutes(app: FastifyInstance) {
  // The sign-in session goes with the person: the private folder is open on the device where its password was typed.
  const member = (request: Parameters<typeof requireRole>[0]) => ({
    ...requireRole(request, 'admin', 'teacher', 'parent', 'student'),
    sessionId: request.sessionId ?? null,
    // The device — recorded for the private folder's security events only (the platform owner's «Xavfsizlik markazi»).
    ua: String(request.headers['user-agent'] ?? '').slice(0, 300) || null,
    ip: request.ip ?? null,
  });
  const uuid = z.string().uuid('Noto‘g‘ri identifikator');
  const userParam = z.object({ id: uuid, userId: uuid });

  // ---------------------------------------------------------------- lists, contacts, profile
  app.get('/api/chat/conversations', async (request) => {
    const me = member(request);
    const q = parse(z.object({ all: z.enum(['1', 'true']).optional() }), request.query);
    return chat.listConversations(me, { all: Boolean(q.all) });
  });
  app.get('/api/chat/unread', async (request) => ({ unread: await chat.unreadCount(member(request)) }));
  app.post('/api/chat/delivered', async (request) => {
    await chat.markDelivered(member(request));
    return { ok: true };
  });
  app.get('/api/chat/contacts', async (request) => {
    const me = member(request);
    const { q } = parse(z.object({ q: z.string().max(60).optional() }), request.query);
    return { items: await chat.chatContacts(me, q ?? null) };
  });
  app.get('/api/chat/search', async (request) => {
    const me = member(request);
    const q = parse(z.object({ q: z.string().max(80), conversationId: uuid.optional() }), request.query);
    return chat.searchMessages(me, q.q, q.conversationId ?? null);
  });
  app.get('/api/chat/profile', async (request) => profile.myChatProfile(member(request)));
  app.put('/api/chat/profile', { config: { rateLimit: { max: 30, timeWindow: '1 hour' } } }, async (request) => {
    const me = member(request);
    const body = parse(z.object({ username: z.string().max(40).nullable().optional(), bio: z.string().max(400).nullable().optional() }), request.body);
    return profile.updateChatProfile(me, body);
  });
  app.post('/api/chat/profile/avatar', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (request) => {
    const me = member(request);
    const { files } = await readMultipart(request, { maxFiles: 1, maxBytes: 11 * 1024 * 1024 });
    if (!files[0]) throw badRequest('Rasm tanlanmagan');
    return profile.setAvatar(me, files[0]);
  });
  app.delete('/api/chat/profile/avatar', async (request) => profile.removeAvatar(member(request)));
  app.get('/api/chat/users/:id', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    return profile.profileCard(me, id);
  });
  app.get('/api/chat/blocks', async (request) => chat.listBlocked(member(request)));
  app.put('/api/chat/blocks/:id', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    await chat.blockUser(me, id);
    return { ok: true };
  });
  app.delete('/api/chat/blocks/:id', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    await chat.unblockUser(me, id);
    return { ok: true };
  });

  // ---------------------------------------------------------------- the private folder («Maxfiy papka»: adults; never a pupil's chat)
  const pw = z.string().max(200);
  app.get('/api/chat/hidden', async (request) => privacy.privacyState(member(request)));
  app.post('/api/chat/hidden/password', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => {
    const me = member(request);
    const { password, confirm } = parse(z.object({ password: pw, confirm: pw }), request.body);
    return privacy.createPrivacyPassword(me, password, confirm);
  });
  app.post('/api/chat/hidden/unlock', { config: { rateLimit: { max: 20, timeWindow: '15 minutes' } } }, async (request) => {
    const me = member(request);
    const { password } = parse(z.object({ password: pw }), request.body);
    return privacy.openPrivacyFolder(me, password);
  });
  app.post('/api/chat/hidden/lock', async (request) => privacy.closePrivacyFolder(member(request)));
  app.post('/api/chat/hidden/password/change', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => {
    const me = member(request);
    const b = parse(z.object({ current: pw, password: pw, confirm: pw }), request.body);
    return privacy.changePrivacyPassword(me, b.current, b.password, b.confirm);
  });
  app.post('/api/chat/hidden/reset/code', { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } }, async (request) => privacy.sendPrivacyResetCode(member(request)));
  app.post('/api/chat/hidden/reset', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => {
    const me = member(request);
    const b = parse(z.object({ code: z.string().max(12).nullable().optional(), accountPassword: pw.nullable().optional(), password: pw, confirm: pw }), request.body);
    return privacy.resetPrivacyPassword(me, b);
  });
  // «Yangi maxfiy chat» — started from inside the open folder, straight into it.
  app.post('/api/chat/hidden/new', { config: { rateLimit: { max: 30, timeWindow: '1 hour' } } }, async (request) => {
    const me = member(request);
    const { userId } = parse(z.object({ userId: uuid }), request.body);
    return chat.startHiddenConversation(me, userId);
  });
  // After the 3rd wrong password, asked openly on that device: one front-camera photo — only after «Ruxsat beraman».
  app.post('/api/chat/hidden/security-photo', { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } }, async (request) => {
    const me = member(request);
    const { files } = await readMultipart(request, { maxFiles: 1, maxBytes: 3 * 1024 * 1024 });
    if (!files[0]) throw badRequest('Surat yo‘q');
    return security.saveSecurityPhoto(me, files[0]);
  });
  app.post('/api/chat/hidden/security-photo/decline', async (request) => security.declineSecurityPhoto(member(request)));
  // Chat privacy settings: «onlayn / oxirgi marta» for others, the folder's auto-lock.
  app.get('/api/chat/settings', async (request) => privacy.chatSettings(member(request).id));
  app.put('/api/chat/settings', async (request) => {
    const me = member(request);
    const b = parse(z.object({ lastSeen: z.enum(['all', 'nobody']).optional(), autoLockMin: z.coerce.number().int().optional() }), request.body);
    return privacy.updateChatSettings(me, b);
  });

  // ---------------------------------------------------------------- groups with other classes: a pupil asks, the administration decides
  const requestStatus = z.object({ status: z.enum(['pending', 'approved', 'rejected', 'cancelled', 'all']).optional() });
  app.post('/api/chat/group-requests', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (request) => {
    const me = member(request);
    const body = parse(z.object({ title: z.string().max(120), about: z.string().max(400).nullable().optional(), memberIds: z.array(uuid).min(1).max(chat.GROUP_MAX_MEMBERS) }), request.body);
    return requests.requestGroup(me, body);
  });
  app.get('/api/chat/group-requests', async (request) => {
    const me = member(request);
    const q = parse(requestStatus, request.query);
    return requests.listGroupRequests(me, q.status ?? 'all');
  });
  app.delete('/api/chat/group-requests/:id', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    return requests.cancelGroupRequest(me, id);
  });
  app.get('/api/admin/chat/group-requests', async (request) => {
    const me = requireRole(request, 'admin');
    const q = parse(requestStatus, request.query);
    return requests.listGroupRequests(me, q.status ?? 'pending');
  });
  app.post('/api/admin/chat/group-requests/:id/decide', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ approve: z.boolean(), reason: z.string().max(300).nullable().optional() }), request.body);
    return requests.decideGroupRequest(me, id, { approve: body.approve, reason: body.reason ?? null });
  });

  // ---------------------------------------------------------------- private conversations and groups
  app.post('/api/chat/conversations', { config: { rateLimit: { max: 60, timeWindow: '1 hour' } } }, async (request) => {
    const me = member(request);
    const { userId } = parse(z.object({ userId: uuid }), request.body);
    return chat.startConversation(me, userId);
  });
  app.post('/api/chat/groups', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (request) => {
    const me = member(request);
    const body = parse(z.object({ title: z.string().max(120), about: z.string().max(400).nullable().optional(), memberIds: z.array(uuid).min(1).max(chat.GROUP_MAX_MEMBERS) }), request.body);
    return chat.createGroup(me, body);
  });
  app.get('/api/chat/conversations/:id', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const q = parse(z.object({ before: z.string().datetime({ offset: true }).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }), request.query);
    return chat.getConversation(me, id, { before: q.before ?? null, limit: q.limit });
  });
  app.patch('/api/chat/conversations/:id', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const body = parse(
      z.object({ title: z.string().max(120).optional(), about: z.string().max(400).nullable().optional(), onlyAdmins: z.boolean().optional(), membersAdd: z.boolean().optional() }),
      request.body,
    );
    await chat.updateGroup(me, id, body);
    return { ok: true };
  });
  app.get('/api/chat/conversations/:id/members', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    return chat.listMembers(me, id);
  });
  app.post('/api/chat/conversations/:id/members', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const { userIds } = parse(z.object({ userIds: z.array(uuid).min(1).max(chat.GROUP_MAX_MEMBERS) }), request.body);
    return chat.addMembers(me, id, userIds);
  });
  app.delete('/api/chat/conversations/:id/members/:userId', async (request) => {
    const me = member(request);
    const { id, userId } = parse(userParam, request.params);
    await chat.removeMember(me, id, userId);
    return { ok: true };
  });
  app.put('/api/chat/conversations/:id/members/:userId/role', async (request) => {
    const me = member(request);
    const { id, userId } = parse(userParam, request.params);
    const { role } = parse(z.object({ role: z.enum(['admin', 'member']) }), request.body);
    await chat.setMemberRole(me, id, userId, role);
    return { ok: true };
  });
  // A group's photo and invite links (owner and administrators); joining by a link — every chat rule applies.
  app.post('/api/chat/conversations/:id/photo', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const { files } = await readMultipart(request, { maxFiles: 1, maxBytes: 11 * 1024 * 1024 });
    if (!files[0]) throw badRequest('Rasm tanlanmagan');
    return chat.setGroupPhoto(me, id, files[0]);
  });
  app.delete('/api/chat/conversations/:id/photo', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    return chat.setGroupPhoto(me, id, null);
  });
  app.get('/api/chat/conversations/:id/invites', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    return chat.listInvites(me, id);
  });
  app.post('/api/chat/conversations/:id/invites', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const { days } = parse(z.object({ days: z.coerce.number().int() }), request.body);
    return chat.createInvite(me, id, days);
  });
  app.delete('/api/chat/conversations/:id/invites/:inviteId', async (request) => {
    const me = member(request);
    const { id, inviteId } = parse(z.object({ id: uuid, inviteId: uuid }), request.params);
    await chat.revokeInvite(me, id, inviteId);
    return { ok: true };
  });
  const inviteToken = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, 'Havola noto‘g‘ri') });
  app.get('/api/chat/invites/:token', { config: { rateLimit: { max: 60, timeWindow: '1 hour' } } }, async (request) => {
    const me = member(request);
    const { token } = parse(inviteToken, request.params);
    return chat.previewInvite(me, token);
  });
  app.post('/api/chat/invites/:token/join', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (request) => {
    const me = member(request);
    const { token } = parse(inviteToken, request.params);
    return chat.joinByInvite(me, token);
  });
  app.put('/api/chat/conversations/:id/state', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ muted: z.boolean().optional(), pinned: z.boolean().optional(), archived: z.boolean().optional(), hidden: z.boolean().optional() }), request.body);
    await chat.setConversationState(me, id, body);
    return { ok: true };
  });
  app.put('/api/chat/conversations/:id/mute', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const { muted } = parse(z.object({ muted: z.boolean() }), request.body);
    await chat.setMuted(me, id, muted);
    return { ok: true };
  });
  app.put('/api/chat/conversations/:id/pin', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const { messageId } = parse(z.object({ messageId: uuid.nullable() }), request.body);
    await chat.pinMessage(me, id, messageId);
    return { ok: true };
  });
  app.post('/api/chat/conversations/:id/read', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    await chat.markRead(me, id);
    return { ok: true };
  });
  app.post('/api/chat/conversations/:id/typing', { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    await chat.typing(me, id);
    return { ok: true };
  });

  // ---------------------------------------------------------------- messages
  app.post('/api/chat/conversations/:id/messages', { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const { text, replyToId } = parse(z.object({ text: z.string().max(chat.CHAT_MAX_LENGTH * 2), replyToId: uuid.nullable().optional() }), request.body);
    return chat.sendMessage(me, id, text, { replyToId: replyToId ?? null });
  });
  app.post('/api/chat/conversations/:id/media', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const { fields, files } = await readMultipart(request, { maxFiles: 1, maxBytes: MAX_UPLOAD_BYTES + 1024 * 1024 });
    const f = parse(
      z.object({
        kind: z.enum(['image', 'file', 'voice', 'video', 'video_note']),
        caption: z
          .string()
          .max(chat.CHAT_MAX_LENGTH * 2)
          .optional(),
        replyToId: uuid.optional(),
        durationSec: z.coerce.number().min(0).max(3600).optional(),
      }),
      fields,
    );
    if (!files[0]) throw badRequest('Fayl tanlanmagan');
    return chat.sendMedia(me, id, files[0], { kind: f.kind, caption: f.caption ?? null, replyToId: f.replyToId ?? null, durationSec: f.durationSec ?? null });
  });
  app.patch('/api/chat/messages/:id', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const { text } = parse(z.object({ text: z.string().max(chat.CHAT_MAX_LENGTH * 2) }), request.body);
    await chat.editMessage(me, id, text);
    return { ok: true };
  });
  app.delete('/api/chat/messages/:id', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const q = parse(z.object({ for: z.enum(['me', 'all']).optional() }), request.query);
    await chat.deleteMessage(me, id, { forMe: q.for === 'me' });
    return { ok: true };
  });
  app.put('/api/chat/messages/:id/reaction', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const { emoji } = parse(z.object({ emoji: z.string().max(16).nullable() }), request.body);
    await chat.reactToMessage(me, id, emoji);
    return { ok: true };
  });
  app.post('/api/chat/messages/:id/forward', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const { conversationIds } = parse(z.object({ conversationIds: z.array(uuid).min(1).max(10) }), request.body);
    return chat.forwardMessage(me, id, conversationIds);
  });
  app.post('/api/chat/messages/:id/report', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const { reason } = parse(z.object({ reason: z.string().max(300).optional() }), request.body ?? {});
    await moderation.reportMessage(me, id, reason ?? null);
    return { ok: true };
  });

  // ---------------------------------------------------------------- moderation: the school's administration, the platform owner
  const reportQuery = z.object({ status: z.enum(['open', 'resolved', 'dismissed', 'all']).optional() });
  const resolveBody = z.object({ action: z.enum(['hide', 'ban', 'dismiss']), days: z.coerce.number().int().min(1).max(30).optional(), note: z.string().max(300).optional() });
  app.get('/api/admin/chat/reports', async (request) => {
    requireRole(request, 'admin');
    const q = parse(reportQuery, request.query);
    return moderation.schoolReports(q.status ?? 'open');
  });
  app.post('/api/admin/chat/reports/:id/resolve', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(resolveBody, request.body);
    await moderation.resolveSchoolReport(me, id, { action: body.action, days: body.days ?? null, note: body.note ?? null });
    return { ok: true };
  });
  app.get('/api/admin/chat/reports/:id/file', async (request, reply) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    return sendReportFile(reply, await moderation.schoolReportFile(me, id));
  });
  // ---------------------------------------------------------------- «Xavfsizlik markazi»: the private folder's security events (platform owner)
  app.get('/api/platform/security/chat-events', async (request) => {
    const me = requireRole(request, 'super_admin');
    const q = parse(z.object({ status: z.enum(['open', 'all']).optional() }), request.query);
    return security.listSecurityEvents(me, q.status ?? 'open');
  });
  // Pupils' private folders: whose chats with whom — never the words (platform owner only, every look audited).
  app.get('/api/platform/security/pupil-folders', async (request) => security.listPupilFolders(requireRole(request, 'super_admin')));
  app.get('/api/platform/security/chat-events/:id/photo', async (request, reply) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    return sendReportFile(reply, await security.securityPhotoFile(me, id));
  });
  app.post('/api/platform/security/chat-events/:id/review', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    return security.reviewSecurityEvent(me, id);
  });
  app.get('/api/platform/chat/reports', async (request) => {
    requireRole(request, 'super_admin');
    const q = parse(reportQuery, request.query);
    return moderation.platformReports(q.status ?? 'open');
  });
  app.get('/api/platform/chat/reports/:id/file', async (request, reply) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    return sendReportFile(reply, await moderation.platformReportFile(me, id));
  });
  app.post('/api/platform/chat/reports/:id/resolve', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    const body = parse(resolveBody, request.body);
    await moderation.resolvePlatformReport(me, id, { action: body.action, days: body.days ?? null, note: body.note ?? null });
    return { ok: true };
  });
}
