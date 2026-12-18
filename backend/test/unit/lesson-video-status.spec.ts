/** V1a: real job state and failure (the stage it failed in, whether asking again can help) and the retry route. AI service faked. */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { ApiError, ApiExceptionFilter, notFound } from '../../src/common/errors';
import { LessonVideosController } from '../../src/lesson-videos/lesson-videos.controller';
import { FAILURE_TEXT, LessonVideosService } from '../../src/lesson-videos/lesson-videos.service';

const CONTRACT = JSON.parse(readFileSync(join(__dirname, '../../../ai-service/tests/contract/lesson_video_job_status_response.json'), 'utf8'));
const JOB = 'a1'.repeat(16);
const USER = { id: 'u1', role: 'USER' } as any;
const OTHER = { id: 'u2', role: 'USER' } as any;

type Reply = { kind: 'response'; status: number; body: any } | { kind: 'timeout' } | { kind: 'unreachable' };

function make(replies: Record<string, Reply> = {}, overrides: Record<string, unknown> = {}) {
  const calls: { method: string; path: string }[] = [];
  const ai = {
    call: async (method: string, path: string) => {
      calls.push({ method, path });
      const key = Object.keys(replies).find((k) => `${method} ${path}`.startsWith(k));
      return (key ? replies[key] : { kind: 'response', status: 200, body: {} }) as Reply;
    },
  };
  const members = new Set(['u1:c1', 'u2:c1']);
  const access = { requireMember: async (u: any, c: string) => { if (!members.has(`${u.id}:${c}`)) throw new ApiError('NOT_FOUND', 'Course not found.'); } };
  const config: any = { lessonVideoEnabled: true, ttsUrlSecret: 's'.repeat(40), ttsPublicPrefix: '/api', aiServiceUrl: 'http://127.0.0.1:1', ragInternalApiToken: 'r'.repeat(20), ...overrides };
  return { svc: new LessonVideosService(ai as any, access as any, {} as any, config), calls };
}

const job = (name: string) => ({ kind: 'response', status: 200, body: CONTRACT.cases[name].ai_service_job }) as Reply;
const failed = job('failed_retryable');

describe('job state (contract example)', () => {
  it.each(Object.keys(CONTRACT.cases))('%s: the backend answer is exactly the example', async (name) => {
    const { svc } = make({ 'GET /api/v1/lesson-videos/': job(name) });
    expect(await svc.get(USER, 'c1', JOB)).toEqual(CONTRACT.cases[name].response);
  });
  it('a failed stage or retryable flag on a job that is not FAILED is never passed on; an unknown stage is null', async () => {
    const stale = { ...CONTRACT.cases.running.ai_service_job, failed_stage: 'audio', retryable: true };
    expect(await make({ 'GET /api/v1/lesson-videos/': { kind: 'response', status: 200, body: stale } }).svc.get(USER, 'c1', JOB))
      .toMatchObject({ failedStage: null, retryable: false });
    const odd = { ...CONTRACT.cases.failed_retryable.ai_service_job, failed_stage: '../etc' };
    expect((await make({ 'GET /api/v1/lesson-videos/': { kind: 'response', status: 200, body: odd } }).svc.get(USER, 'c1', JOB)).failedStage).toBeNull();
  });
  it('every failure code the ai-service can send has a Turkish sentence', () => {
    for (const code of ['TIMEOUT', 'UNAVAILABLE', 'RATE_LIMIT', 'INVALID_OR_UNAVAILABLE_RESPONSE', 'TRUNCATED_OUTPUT', 'REQUEST_REJECTED', 'AUTH',
      'MODEL_UNAVAILABLE', 'NO_GROUNDED_NARRATION', 'NO_PAGE_TEXT', 'SOURCE_UNREADABLE', 'TTS_UNAVAILABLE', 'TTS_PROVIDER_FAILED',
      'FFMPEG_UNAVAILABLE', 'FFMPEG_FAILED', 'FFMPEG_TIMEOUT', 'RENDER_FAILED', 'AUDIO_FORMAT_MISMATCH', 'TOO_MANY_SCENES', 'RESTARTED', 'INTERNAL_ERROR']) {
      expect(FAILURE_TEXT[code]).toMatch(/[a-zçğıöşü]/);
    }
  });
  it('no percentage or time estimate in any state', () => {
    for (const name of Object.keys(CONTRACT.cases)) expect(JSON.stringify(CONTRACT.cases[name].response)).not.toMatch(/percent|eta|remaining|%/i);
  });
});

describe('LessonVideosService.retry', () => {
  it('queues the same failed job again and answers with the same id', async () => {
    const { svc, calls } = make({ 'GET /api/v1/lesson-videos/': failed, 'POST /api/v1/lesson-videos/': { kind: 'response', status: 202, body: { job_id: JOB, status: 'QUEUED' } } });
    expect(await svc.retry(USER, 'c1', JOB)).toEqual(CONTRACT.retry.response);
    expect(calls.at(-1)).toEqual({ method: 'POST', path: `/api/v1/lesson-videos/${JOB}/retry` });
  });
  it("somebody else's job, a job of another course and an invalid id are 404 and nothing is retried", async () => {
    const { svc, calls } = make({ 'GET /api/v1/lesson-videos/': failed });
    await expect(svc.retry(OTHER, 'c1', JOB)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(svc.retry({ id: 'u9' } as any, 'c1', JOB)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(svc.retry(USER, 'c1', '../../etc')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const elsewhere = make({ 'GET /api/v1/lesson-videos/': { kind: 'response', status: 200, body: { ...CONTRACT.cases.failed_retryable.ai_service_job, course_id: 'c2' } } });
    await expect(elsewhere.svc.retry(USER, 'c1', JOB)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect([...calls, ...elsewhere.calls].some((c) => c.method === 'POST')).toBe(false);
  });
  it('a failure that would repeat, a running job and a job without the flag are 409 NOT_RETRYABLE without calling the ai-service', async () => {
    for (const name of ['failed_not_retryable', 'running', 'failed_before_v1a', 'queued']) {
      const { svc, calls } = make({ 'GET /api/v1/lesson-videos/': job(name) });
      await expect(svc.retry(USER, 'c1', JOB)).rejects.toMatchObject({ code: 'NOT_RETRYABLE', retryable: false });
      expect(calls.some((c) => c.method === 'POST')).toBe(false);
    }
  });
  it('maps the ai-service answers: 409, 429 with the quota sentence, 404, unreachable, timeout, odd answer', async () => {
    const run = (r: Reply) => make({ 'GET /api/v1/lesson-videos/': failed, 'POST /api/v1/lesson-videos/': r }).svc.retry(USER, 'c1', JOB).catch((e) => e);
    expect(await run({ kind: 'response', status: 409, body: { error: { code: 'NOT_RETRYABLE' } } })).toMatchObject({ code: 'NOT_RETRYABLE' });
    expect(await run({ kind: 'response', status: 429, body: { error: { code: 'ACTIVE_JOB_EXISTS' } } }))
      .toMatchObject({ code: 'RATE_LIMITED', message: 'Hazırlanan bir videon var. O bitince yenisini isteyebilirsin.' });
    expect(await run({ kind: 'response', status: 404, body: null })).toMatchObject({ code: 'NOT_FOUND' });
    expect(await run({ kind: 'unreachable' })).toMatchObject({ code: 'AI_SERVICE_UNAVAILABLE', retryable: true });
    expect(await run({ kind: 'timeout' })).toMatchObject({ code: 'PROVIDER_TIMEOUT' });
    expect(await run({ kind: 'response', status: 202, body: { job_id: 'b2'.repeat(16) } })).toMatchObject({ code: 'AI_SERVICE_UNAVAILABLE' });
  });
  it('ai-service down while reading the job: 503 with a Turkish message, retryable', async () => {
    await expect(make({ 'GET /api/v1/lesson-videos/': { kind: 'unreachable' } }).svc.retry(USER, 'c1', JOB))
      .rejects.toMatchObject({ code: 'AI_SERVICE_UNAVAILABLE', message: 'Video servisine ulaşılamadı.', retryable: true });
  });
  it('switched off: refused without calling the ai-service', async () => {
    const { svc, calls } = make({}, { lessonVideoEnabled: false });
    await expect(svc.retry(USER, 'c1', JOB)).rejects.toMatchObject({ code: 'AI_SERVICE_UNAVAILABLE' });
    expect(calls).toHaveLength(0);
  });
});

describe('LessonVideosService.list: "service down" is not "no videos"', () => {
  it('a readable list says available true; the video list itself is unchanged', async () => {
    const jobs = [{ ...CONTRACT.cases.failed_retryable.ai_service_job, status: 'READY', result: {} }];
    const r = await make({ 'GET /api/v1/lesson-videos?': { kind: 'response', status: 200, body: { jobs } } }).svc.list(USER, 'c1');
    expect(r).toMatchObject({ available: true, reason: null });
    expect(r.videos).toHaveLength(1);
    expect((await make({ 'GET /api/v1/lesson-videos?': { kind: 'response', status: 200, body: { jobs: [] } } }).svc.list(USER, 'c1')))
      .toEqual({ videos: [], available: true, reason: null });
  });
  it('video service unreachable, timing out or answering oddly: empty list with available false and the reason', async () => {
    for (const reply of [{ kind: 'unreachable' }, { kind: 'timeout' }, { kind: 'response', status: 500, body: null }, { kind: 'response', status: 200, body: {} }] as Reply[]) {
      expect(await make({ 'GET /api/v1/lesson-videos?': reply }).svc.list(USER, 'c1')).toEqual({ videos: [], available: false, reason: 'AI_SERVICE_UNREACHABLE' });
    }
  });
  it('switched off or missing the URL secret: says which, without calling the ai-service', async () => {
    const off = make({}, { lessonVideoEnabled: false });
    expect(await off.svc.list(USER, 'c1')).toEqual({ videos: [], available: false, reason: 'DISABLED' });
    const noSecret = make({}, { ttsUrlSecret: null });
    expect(await noSecret.svc.list(USER, 'c1')).toEqual({ videos: [], available: false, reason: 'URL_SECRET_MISSING' });
    expect([...off.calls, ...noSecret.calls]).toHaveLength(0);
  });
  it('a stranger still gets 404, not an empty list', async () => {
    await expect(make().svc.list({ id: 'u9' } as any, 'c1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('POST /courses/:id/lesson-videos/:jobId/retry', () => {
  let app: INestApplication;
  const retry = jest.fn(async (_u: any, _c: string, id: string) => {
    if (id !== JOB) throw notFound('Video');
    return { jobId: JOB };
  });
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ controllers: [LessonVideosController], providers: [{ provide: LessonVideosService, useValue: { retry } }] }).compile();
    app = mod.createNestApplication();
    app.use((req: any, _res: any, next: () => void) => { req.user = { id: 'u1', role: 'USER' }; next(); });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
  });
  afterAll(() => app.close());

  it('202 with the same job id for the owner; 404 otherwise', async () => {
    await request(app.getHttpServer()).post(`/courses/c1/lesson-videos/${JOB}/retry`).expect(202, CONTRACT.retry.response);
    expect(retry).toHaveBeenCalledWith({ id: 'u1', role: 'USER' }, 'c1', JOB);
    await request(app.getHttpServer()).post(`/courses/c1/lesson-videos/${'b2'.repeat(16)}/retry`).expect(404);
  });
  it('the refusal is the standard error envelope with retryable false', async () => {
    retry.mockRejectedValueOnce(new ApiError('NOT_RETRYABLE', 'Bu video aynı istekle yeniden denenemez.'));
    const r = await request(app.getHttpServer()).post(`/courses/c1/lesson-videos/${JOB}/retry`).expect(409);
    expect(r.body.error).toMatchObject({ code: 'NOT_RETRYABLE', message: 'Bu video aynı istekle yeniden denenemez.', retryable: false });
  });
});
