import { describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { quietClientAborts } from '../logging.js';

/** A client that leaves mid-answer is not logged as a server error; real errors still are. */
describe('server log', () => {
  it('logs «premature close» (client went away) at debug level, other errors at error level', async () => {
    const lines: { level: number; msg?: string; clientAbort?: boolean }[] = [];
    const app = Fastify({
      logger: { level: 'debug', hooks: { logMethod: quietClientAborts }, stream: { write: (l: string) => void lines.push(JSON.parse(l)) } },
    });
    app.log.error(new Error('premature close'));
    app.log.error({ err: new Error('premature close') }, 'stream failed');
    app.log.error(new Error('database is down'));
    await app.close();
    expect(lines.filter((l) => l.level === 50).map((l) => l.msg)).toEqual(['database is down']);
    expect(lines.filter((l) => l.clientAbort)).toHaveLength(2);
    expect(lines.filter((l) => l.clientAbort).every((l) => l.level === 20)).toBe(true);
  });
});
