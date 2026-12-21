/** Lesson videos: signed URLs, ownership (404), limits (429), status shape, Range relay. AI service and DB are faked. */
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { ApiError } from '../../src/common/errors';
import { LessonVideosService, FAILURE_TEXT } from '../../src/lesson-videos/lesson-videos.service';
import { JOB_ID, lessonFilePath, signLessonFile, verifyLessonFile, LV_URL_TTL_SECONDS } from '../../src/lesson-videos/signed';

const SECRET = 's'.repeat(40);
const JOB = 'a1'.repeat(16);
const USER = { id: 'u1', role: 'USER' } as any;
const OTHER = { id: 'u2', role: 'USER' } as any;
const now = () => Math.floor(Date.now() / 1000);

describe('signed lesson video URLs', () => {
  it('verifies only the exact job, file, expiry and signature', () => {
    const exp = now() + 3600;
    const sig = signLessonFile(SECRET, JOB, 'file', exp);
    expect(verifyLessonFile(SECRET, JOB, 'file', String(exp), sig, now())).toBe(true);
    expect(verifyLessonFile(SECRET, JOB, 'captions.vtt', String(exp), sig, now())).toBe(false);          // other file
    expect(verifyLessonFile(SECRET, 'b2'.repeat(16), 'file', String(exp), sig, now())).toBe(false);       // other job
    expect(verifyLessonFile(SECRET, JOB, 'file', String(exp + 1), sig, now())).toBe(false);               // changed expiry
    expect(verifyLessonFile(SECRET, JOB, 'file', String(now() - 1), signLessonFile(SECRET, JOB, 'file', now() - 1), now())).toBe(false); // expired
    expect(verifyLessonFile(SECRET, JOB, 'file', String(now() + LV_URL_TTL_SECONDS + 7200), signLessonFile(SECRET, JOB, 'file', now() + LV_URL_TTL_SECONDS + 7200), now())).toBe(false);
    expect(verifyLessonFile('x'.repeat(40), JOB, 'file', String(exp), sig, now())).toBe(false);          // other secret
    expect(verifyLessonFile(SECRET, JOB, '../../etc/passwd', String(exp), sig, now())).toBe(false);
    expect(verifyLessonFile(SECRET, JOB, 'file', String(exp), 'zz', now())).toBe(false);
    expect(verifyLessonFile(SECRET, JOB, 'file', undefined, undefined, now())).toBe(false);
  });
  it('builds /api/courses/:c/lesson-videos/:job/:file?exp&sig', () => {
    expect(lessonFilePath('/api/', SECRET, 'c1', JOB, 'file', now())).toMatch(new RegExp(`^/api/courses/c1/lesson-videos/${JOB}/file\\?exp=\\d+&sig=[0-9a-f]{64}$`));
  });
  it('job ids are 32 hex characters', () => {
    expect(JOB_ID.test(JOB)).toBe(true);
    expect(JOB_ID.test('../x')).toBe(false);
  });
});

type Reply = { kind: 'response'; status: number; body: any } | { kind: 'timeout' } | { kind: 'unreachable' };

function make(overrides: Record<string, unknown> = {}, replies: Record<string, Reply> = {}) {
  const calls: { method: string; path: string; body?: any }[] = [];
  const ai = {
    call: async (method: string, path: string, opts: any) => {
      calls.push({ method, path, body: opts?.body });
      const key = Object.keys(replies).find((k) => `${method} ${path}`.startsWith(k));
      return (key ? replies[key] : { kind: 'response', status: 200, body: {} }) as Reply;
    },
  };
  const members = new Set(['u1:c1', 'u2:c1']);
  const access = { requireMember: async (u: any, c: string) => { if (!members.has(`${u.id}:${c}`)) throw new ApiError('NOT_FOUND', 'Course not found.'); } };
  const knowledge = {
    materials: async () => [
      { id: 'pdf_a', kind: 'PDF', title: 'Chapter_3.pdf', version: 'v'.repeat(64), status: 'READY', row: { storageKey: 'documents/a/original.pdf' } },
      { id: 'pdf_b', kind: 'PDF', title: 'Hazırlanıyor.pdf', version: 'w'.repeat(64), status: 'PROCESSING', row: { storageKey: 'documents/b/original.pdf' } },
      { id: 'file_t', kind: 'TXT', title: 'not.txt', version: 'x'.repeat(64), status: 'READY', row: { storageKey: 'materials/t/original.txt' } },
    ],
  };
  const config: any = { lessonVideoEnabled: true, ttsUrlSecret: SECRET, ttsPublicPrefix: '/api', aiServiceUrl: 'http://127.0.0.1:1', ragInternalApiToken: 'r'.repeat(20), ...overrides };
  return { svc: new LessonVideosService(ai as any, access as any, knowledge as any, config), calls };
}

const record = (extra: Record<string, unknown> = {}) => ({ id: JOB, user_id: 'u1', course_id: 'c1', status: 'RUNNING', stage: 'audio', step: 3, steps: 4, code: null, cached: false, created_at: 1700000000, result: null, ...extra });
const ready = record({ status: 'READY', stage: 'ready', step: 4, result: { duration_ms: 42000, beats: 5, dropped: 2, lang: 'tr', voice_lang: 'tr', pages: [{ material_id: 'pdf_a', page: 4, label: 'Chapter_3 · s.4' }], marks: [{ material_id: 'pdf_a', page: 4, start_ms: 2500 }] } });

describe('LessonVideosService', () => {
  it('is off by default and says why, without calling the ai-service', async () => {
    const { svc, calls } = make({ lessonVideoEnabled: false });
    expect(await svc.status(USER, 'c1')).toEqual({ available: false, reasons: ['DISABLED'] });
    await expect(svc.create(USER, 'c1', { pages: [{ material_id: 'pdf_a', page: 1 }] })).rejects.toMatchObject({ code: 'AI_SERVICE_UNAVAILABLE' });
    expect(calls).toHaveLength(0);
  });
  it('needs the URL secret even when switched on', async () => {
    expect((await make({ ttsUrlSecret: null }).svc.status(USER, 'c1')).reasons).toEqual(['URL_SECRET_MISSING']);
  });
  it('only members: a stranger gets the same 404 as for a missing course', async () => {
    const { svc } = make();
    await expect(svc.create({ id: 'u9' } as any, 'c1', { pages: [{ material_id: 'pdf_a', page: 1 }] })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('sends storage details and a label built from the title; unknown, unfinished or non-PDF/PPTX material is 404', async () => {
    const { svc, calls } = make({}, { 'POST /api/v1/lesson-videos': { kind: 'response', status: 202, body: { job_id: JOB } } });
    expect(await svc.create(USER, 'c1', { pages: [{ material_id: 'pdf_a', page: 4 }], question: ' TCP nedir? ' })).toEqual({ jobId: JOB });
    expect(calls[0].body).toMatchObject({ user_id: 'u1', course_id: 'c1', question: 'TCP nedir?', pages: [{ material_id: 'pdf_a', page: 4, label: 'Chapter_3 · s.4', storage_key: 'documents/a/original.pdf' }] });
    expect((calls[0].body as { lang?: string }).lang).toBeUndefined(); // the AI service takes it from the question
    for (const id of ['pdf_b', 'file_t', 'pdf_zz']) await expect(svc.create(USER, 'c1', { pages: [{ material_id: id, page: 1 }] })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('maps the ai-service quota answers to 429 with a student-readable message', async () => {
    for (const [code, text] of [['ACTIVE_JOB_EXISTS', /Hazırlanan bir videon var/], ['HOURLY_LIMIT', /video hakkın doldu/]] as const) {
      const { svc } = make({}, { 'POST /api/v1/lesson-videos': { kind: 'response', status: 429, body: { error: { code } } } });
      const e: any = await svc.create(USER, 'c1', { pages: [{ material_id: 'pdf_a', page: 1 }] }).catch((x) => x);
      expect(e).toBeInstanceOf(ApiError);
      expect(e.code).toBe('RATE_LIMITED');
      expect(e.getStatus()).toBe(429);
      expect(e.message).toMatch(text);
    }
  });
  it('limits the request rate per user itself (429), other users unaffected', async () => {
    const { svc } = make({}, { 'POST /api/v1/lesson-videos': { kind: 'response', status: 202, body: { job_id: JOB } } });
    for (let i = 0; i < 10; i++) await svc.create(USER, 'c1', { pages: [{ material_id: 'pdf_a', page: 1 }] });
    await expect(svc.create(USER, 'c1', { pages: [{ material_id: 'pdf_a', page: 1 }] })).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    await expect(svc.create(OTHER, 'c1', { pages: [{ material_id: 'pdf_a', page: 1 }] })).resolves.toEqual({ jobId: JOB });
  });
  it('maps unavailable / unreachable / timeout', async () => {
    const run = (r: Reply) => make({}, { 'POST /api/v1/lesson-videos': r }).svc.create(USER, 'c1', { pages: [{ material_id: 'pdf_a', page: 1 }] }).catch((e) => e.code);
    expect(await run({ kind: 'response', status: 503, body: { error: { code: 'UNAVAILABLE_FFMPEG_MISSING' } } })).toBe('AI_SERVICE_UNAVAILABLE');
    expect(await run({ kind: 'unreachable' })).toBe('AI_SERVICE_UNAVAILABLE');
    expect(await run({ kind: 'timeout' })).toBe('PROVIDER_TIMEOUT');
  });

  it("somebody else's job and a job of another course read as 404, an invalid id too", async () => {
    const replies = { 'GET /api/v1/lesson-videos/': { kind: 'response', status: 200, body: record() } } as Record<string, Reply>;
    const { svc } = make({}, replies);
    await expect(svc.get(OTHER, 'c1', JOB)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await svc.get(USER, 'c1', JOB)).status).toBe('RUNNING');
    const elsewhere = make({}, { 'GET /api/v1/lesson-videos/': { kind: 'response', status: 200, body: record({ course_id: 'c2' }) } }).svc;
    await expect(elsewhere.get(USER, 'c1', JOB)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(svc.get(USER, 'c1', '../../etc')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const gone = make({}, { 'GET /api/v1/lesson-videos/': { kind: 'response', status: 404, body: null } }).svc;
    await expect(gone.get(USER, 'c1', JOB)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('status transitions: QUEUED/RUNNING show the step, never URLs; READY adds signed URLs and the result; FAILED explains', async () => {
    const view = async (rec: any) => make({}, { 'GET /api/v1/lesson-videos/': { kind: 'response', status: 200, body: rec } }).svc.get(USER, 'c1', JOB);
    const queued: any = await view(record({ status: 'QUEUED', stage: 'queued', step: 0 }));
    expect(queued).toMatchObject({ status: 'QUEUED', step: 0, steps: 4, urls: null, result: null });
    const running: any = await view(record());
    expect(running).toMatchObject({ status: 'RUNNING', stage: 'audio', step: 3, urls: null });
    expect(JSON.stringify(running)).not.toMatch(/percent|eta|remaining/i);   // no percentage or time estimate
    const done: any = await view(ready);
    expect(done.status).toBe('READY');
    expect(done.result).toMatchObject({ durationMs: 42000, beats: 5, dropped: 2 });
    expect(done.urls.file).toMatch(/\/api\/courses\/c1\/lesson-videos\/[a-f0-9]{32}\/file\?exp=\d+&sig=[0-9a-f]{64}$/);
    expect(done.urls.captions).toContain('/captions.vtt?');
    const failed: any = await view(record({ status: 'FAILED', code: 'NO_GROUNDED_NARRATION' }));
    expect(failed).toMatchObject({ status: 'FAILED', code: 'NO_GROUNDED_NARRATION', message: 'Bu sayfa için kaynağa dayalı bir anlatım çıkarılamadı.', urls: null });
    expect((await view(record({ status: 'FAILED', code: 'WHATEVER' }))).message).toBe('Video hazırlanamadı.');
    expect(FAILURE_TEXT.NO_GROUNDED_NARRATION).toBe('Bu sayfa için kaynağa dayalı bir anlatım çıkarılamadı.');
  });
  it('chapters: only for the owner and only when ready, camelCased', async () => {
    const chapters = [{ scene: 2, kind: 'page', material_id: 'pdf_a', page: 4, label: 'Chapter_3 · s.4', start_ms: 2500, end_ms: 9000, line_text: 'Transport layer services' }];
    const replies = { ['GET /api/v1/lesson-videos/' + JOB + '/chapters']: { kind: 'response', status: 200, body: chapters }, ['GET /api/v1/lesson-videos/' + JOB]: { kind: 'response', status: 200, body: ready } } as Record<string, Reply>;
    const { svc } = make({}, replies);
    expect((await svc.chapters(USER, 'c1', JOB)).chapters[0]).toEqual({ scene: 2, kind: 'page', materialId: 'pdf_a', page: 4, label: 'Chapter_3 · s.4', title: null, startMs: 2500, endMs: 9000, lineText: 'Transport layer services', supportLabel: null, supportReason: null, region: null });
    await expect(svc.chapters(OTHER, 'c1', JOB)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const notReady = make({}, { 'GET /api/v1/lesson-videos/': { kind: 'response', status: 200, body: record() } }).svc;
    await expect(notReady.chapters(USER, 'c1', JOB)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('list: this user only, finished only, filtered by the recorded page', async () => {
    const jobs = [ready, record({ id: 'c3'.repeat(16), status: 'READY', result: { marks: [{ material_id: 'pdf_zz', page: 1, start_ms: 0 }] } }), record({ id: 'd4'.repeat(16), user_id: 'u2', status: 'READY' }), record({ id: 'e5'.repeat(16) })];
    const { svc } = make({}, { 'GET /api/v1/lesson-videos?': { kind: 'response', status: 200, body: { jobs } } });
    expect((await svc.list(USER, 'c1')).videos).toHaveLength(2);
    const hit = (await svc.list(USER, 'c1', 'pdf_a', 4)).videos;
    expect(hit).toHaveLength(1);
    expect(hit[0].jobId).toBe(JOB);
    expect((await svc.list(USER, 'c1', 'pdf_a', 5)).videos).toHaveLength(0);
  });
});

describe('file relay (Range)', () => {
  let server: Server;
  let url = '';
  const seen: { path?: string; range?: string; auth?: string }[] = [];
  beforeAll(async () => {
    server = createServer((req, res) => {
      seen.push({ path: req.url, range: req.headers.range, auth: req.headers.authorization });
      const body = Buffer.from('0123456789');
      if (req.headers.range === 'bytes=2-5') { res.writeHead(206, { 'Content-Range': 'bytes 2-5/10', 'Content-Length': '4', 'Content-Type': 'video/mp4' }); res.end(body.subarray(2, 6)); return; }
      res.writeHead(200, { 'Content-Length': '10', 'Content-Type': 'video/mp4' }); res.end(body);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('relays 200 and 206 with the Range header, and refuses bad signatures without calling the ai-service', async () => {
    const { svc } = make({ aiServiceUrl: url });
    const exp = String(now() + 3600), sig = signLessonFile(SECRET, JOB, 'file', Number(exp));
    const full = await svc.file(JOB, 'file', exp, sig, undefined, 'ip1');
    expect(full?.status).toBe(200);
    const part = await svc.file(JOB, 'file', exp, sig, 'bytes=2-5', 'ip1');
    expect(part?.status).toBe(206);
    expect(part?.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(await part!.text()).toBe('2345');
    expect(seen.at(-1)).toMatchObject({ path: `/api/v1/lesson-videos/${JOB}/file`, range: 'bytes=2-5', auth: `Bearer ${'r'.repeat(20)}` });
    const before = seen.length;
    expect(await svc.file(JOB, 'file', exp, 'f'.repeat(64), undefined, 'ip1')).toBeNull();
    expect(await svc.file(JOB, 'file', exp, sig, 'bytes=0-9,20-30', 'ip1')).not.toBeNull();   // a multi-range header is not forwarded
    expect(seen.at(-1)!.range).toBeUndefined();
    expect(seen.length).toBe(before + 1);
    expect(await make({ lessonVideoEnabled: false, aiServiceUrl: url }).svc.file(JOB, 'file', exp, sig, undefined, 'ip2')).toBeNull();
  });
});
