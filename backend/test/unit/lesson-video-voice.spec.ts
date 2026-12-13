/** V1d: the voice of a video (standard / Ahenk Cep), the voices in the status answer, the five-second preview. AI service faked. */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { ApiError, ApiExceptionFilter } from '../../src/common/errors';
import { LessonVideosController } from '../../src/lesson-videos/lesson-videos.controller';
import { LessonVideosService } from '../../src/lesson-videos/lesson-videos.service';
import { verifyAudio } from '../../src/tts/signed-url';

const CONTRACT = JSON.parse(readFileSync(join(__dirname, '../../../ai-service/tests/contract/lesson_video_voices_response.json'), 'utf8'));
const SECRET = 's'.repeat(40);
const JOB = 'a1'.repeat(16);
const KEY = 'c'.repeat(64);
const USER = { id: 'u1', role: 'USER' } as any;

type Reply = { kind: 'response'; status: number; body: any } | { kind: 'timeout' } | { kind: 'unreachable' };

function make(replies: Record<string, Reply> = {}, overrides: Record<string, unknown> = {}) {
  const calls: { method: string; path: string; body?: any }[] = [];
  const ai = {
    call: async (method: string, path: string, opts: any) => {
      calls.push({ method, path, body: opts?.body });
      const key = Object.keys(replies).find((k) => `${method} ${path}`.startsWith(k));
      return (key ? replies[key] : { kind: 'response', status: 200, body: {} }) as Reply;
    },
  };
  const access = { requireMember: async (u: any, c: string) => { if (`${u.id}:${c}` !== 'u1:c1') throw new ApiError('NOT_FOUND', 'Course not found.'); } };
  const knowledge = { materials: async () => [{ id: 'pdf_a', kind: 'PDF', title: 'Notlar.pdf', version: 'v'.repeat(64), status: 'READY', row: { storageKey: 'documents/a/original.pdf' } }] };
  const config: any = { lessonVideoEnabled: true, ttsUrlSecret: SECRET, ttsPublicPrefix: '/api', aiServiceUrl: 'http://127.0.0.1:1', ragInternalApiToken: 'r'.repeat(20), ...overrides };
  return { svc: new LessonVideosService(ai as any, access as any, knowledge as any, config), calls };
}

const PAGES = [{ material_id: 'pdf_a', page: 1 }];
const accepted: Reply = { kind: 'response', status: 202, body: { job_id: JOB } };

describe('create: the chosen voice goes to the ai-service', () => {
  it('sends standard when nothing is chosen, and the chosen voice otherwise', async () => {
    const { svc, calls } = make({ 'POST /api/v1/lesson-videos': accepted });
    await svc.create(USER, 'c1', { pages: PAGES });
    await svc.create(USER, 'c1', { pages: PAGES, voice: 'ahenk-cep' });
    expect(calls.map((c) => c.body.voice)).toEqual(['standard', 'ahenk-cep']);
  });
  it('Ahenk not installed: 503 with a Turkish sentence and the reason', async () => {
    const { svc } = make({ 'POST /api/v1/lesson-videos': { kind: 'response', status: 503, body: { error: { code: 'UNAVAILABLE_AHENK_MISSING' } } } });
    await expect(svc.create(USER, 'c1', { pages: PAGES, voice: 'ahenk-cep' }))
      .rejects.toMatchObject({ code: 'AI_SERVICE_UNAVAILABLE', message: 'Ahenk Cep sesi bu kurulumda yüklü değil.', details: { reason: 'AHENK_MISSING' } });
  });
  it('other 503 reasons keep the old sentence', async () => {
    const { svc } = make({ 'POST /api/v1/lesson-videos': { kind: 'response', status: 503, body: { error: { code: 'UNAVAILABLE_FFMPEG_MISSING' } } } });
    await expect(svc.create(USER, 'c1', { pages: PAGES })).rejects.toMatchObject({ message: 'Video üretimi şu anda kullanılamıyor.', details: { reason: 'FFMPEG_MISSING' } });
  });
});

describe('status: the voices', () => {
  it('the contract example: the backend answer is exactly the example', async () => {
    const r = await make({ 'GET /api/v1/lesson-videos/status': { kind: 'response', status: 200, body: CONTRACT.status.ai_service } }).svc.status(USER, 'c1');
    expect(r).toEqual(CONTRACT.status.response);
  });
  it('the contract preview example: same duration and voice, a signed URL for the same key', async () => {
    const r = await make({ 'POST /api/v1/lesson-videos/voice-preview': { kind: 'response', status: 200, body: CONTRACT.preview.ai_service } })
      .svc.voicePreview(USER, 'c1', CONTRACT.preview.request.voice, CONTRACT.preview.request.lang);
    expect({ durationMs: r.durationMs, voice: r.voice }).toEqual({ durationMs: CONTRACT.preview.response.durationMs, voice: CONTRACT.preview.response.voice });
    expect(r.url.startsWith(CONTRACT.preview.response.url.split('?')[0] + '?exp=')).toBe(true);
  });
  it('passes the known voices with only their known fields; the old fields are unchanged', async () => {
    const body = {
      available: true, reasons: [], limits: { max_pages: 3 },
      voices: [
        { id: 'standard', available: true, langs: ['tr', 'en'], credit: null, extra: 'dropped' },
        { id: 'ahenk-cep', available: false, langs: ['tr', 'xx'], credit: 'Ahenk Cep, Ahenk, CC BY 4.0' },
        { id: 'someone-else', available: true },
        null,
      ],
    };
    const r = await make({ 'GET /api/v1/lesson-videos/status': { kind: 'response', status: 200, body } }).svc.status(USER, 'c1');
    expect(r).toEqual({
      available: true, reasons: [], limits: { max_pages: 3 },
      voices: [
        { id: 'standard', available: true, langs: ['tr', 'en'], credit: null },
        { id: 'ahenk-cep', available: false, langs: ['tr'], credit: 'Ahenk Cep, Ahenk, CC BY 4.0' },
      ],
    });
  });
  it('an ai-service without voices (older) gives an empty list', async () => {
    const r = await make({ 'GET /api/v1/lesson-videos/status': { kind: 'response', status: 200, body: { available: true, reasons: [] } } }).svc.status(USER, 'c1');
    expect(r.voices).toEqual([]);
  });
});

describe('voicePreview', () => {
  const ok: Reply = { kind: 'response', status: 200, body: { key: KEY, duration_ms: 4800, voice: { provider: 'piper', voice: 'ahenk-cep' } } };

  it('answers a signed audio URL that the board voice route accepts', async () => {
    const { svc, calls } = make({ 'POST /api/v1/lesson-videos/voice-preview': ok });
    const r = await svc.voicePreview(USER, 'c1', 'ahenk-cep', 'tr');
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/api/v1/lesson-videos/voice-preview', body: { voice: 'ahenk-cep', lang: 'tr' } });
    expect(r.durationMs).toBe(4800);
    expect(r.voice).toEqual({ provider: 'piper', voice: 'ahenk-cep' });
    const m = r.url.match(new RegExp(`^/api/tts/audio/(${KEY})\\.wav\\?exp=(\\d+)&sig=([0-9a-f]{64})$`));
    expect(m).not.toBeNull();
    expect(verifyAudio(SECRET, m![1], m![2], m![3], Math.floor(Date.now() / 1000))).toBe(true);
  });
  it('maps refusals: Ahenk missing, Turkish only, voice not ready, unreachable, timeout, odd answer', async () => {
    const run = (r: Reply) => make({ 'POST /api/v1/lesson-videos/voice-preview': r }).svc.voicePreview(USER, 'c1', 'ahenk-cep', 'en').catch((e) => e);
    expect(await run({ kind: 'response', status: 503, body: { error: { code: 'UNAVAILABLE_AHENK_MISSING' } } }))
      .toMatchObject({ code: 'AI_SERVICE_UNAVAILABLE', message: 'Ahenk Cep sesi bu kurulumda yüklü değil.' });
    expect(await run({ kind: 'response', status: 422, body: { error: { code: 'VOICE_NOT_FOR_LANG' } } }))
      .toMatchObject({ code: 'VALIDATION_ERROR', message: 'Bu ses yalnızca Türkçe okuyor.' });
    expect(await run({ kind: 'response', status: 503, body: { error: { code: 'UNAVAILABLE_PIPER_MISSING' } } }))
      .toMatchObject({ code: 'AI_SERVICE_UNAVAILABLE', message: 'Ses örneği şu anda hazırlanamıyor.', details: { reason: 'PIPER_MISSING' } });
    expect(await run({ kind: 'unreachable' })).toMatchObject({ code: 'AI_SERVICE_UNAVAILABLE' });
    expect(await run({ kind: 'timeout' })).toMatchObject({ code: 'PROVIDER_TIMEOUT' });
    expect(await run({ kind: 'response', status: 200, body: { key: '../x' } })).toMatchObject({ code: 'AI_SERVICE_UNAVAILABLE' });
  });
  it('only members; switched off without calling the ai-service; limited per user', async () => {
    const { svc, calls } = make({ 'POST /api/v1/lesson-videos/voice-preview': ok });
    await expect(svc.voicePreview({ id: 'u9' } as any, 'c1', 'standard', 'tr')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const off = make({}, { lessonVideoEnabled: false });
    await expect(off.svc.voicePreview(USER, 'c1', 'standard', 'tr')).rejects.toMatchObject({ code: 'AI_SERVICE_UNAVAILABLE' });
    expect(off.calls).toHaveLength(0);
    for (let i = 0; i < 20; i++) await svc.voicePreview(USER, 'c1', 'standard', 'tr');
    await expect(svc.voicePreview(USER, 'c1', 'standard', 'tr')).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    expect(calls).toHaveLength(20);
  });
});

describe('HTTP: voice field and preview route', () => {
  let app: INestApplication;
  const create = jest.fn(async () => ({ jobId: JOB }));
  const voicePreview = jest.fn(async () => ({ url: '/api/tts/audio/x.wav', durationMs: 4800, voice: null }));
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ controllers: [LessonVideosController], providers: [{ provide: LessonVideosService, useValue: { create, voicePreview } }] }).compile();
    app = mod.createNestApplication();
    app.use((req: any, _res: any, next: () => void) => { req.user = { id: 'u1', role: 'USER' }; next(); });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
  });
  afterAll(() => app.close());

  it('create accepts the two voices and refuses any other with 422', async () => {
    const post = (body: unknown) => request(app.getHttpServer()).post('/courses/c1/lesson-videos').send(body as any);
    await post({ pages: PAGES, voice: 'ahenk-cep' }).expect(202);
    expect(create).toHaveBeenLastCalledWith({ id: 'u1', role: 'USER' }, 'c1', expect.objectContaining({ voice: 'ahenk-cep' }));
    await post({ pages: PAGES }).expect(202);
    create.mockClear();
    await post({ pages: PAGES, voice: 'gemini' }).expect(422);
    expect(create).not.toHaveBeenCalled();
  });
  it('preview: 200 with the url; Turkish by default; bad voice or language is 422', async () => {
    const post = (body: unknown) => request(app.getHttpServer()).post('/courses/c1/lesson-videos/voice-preview').send(body as any);
    await post({ voice: 'ahenk-cep' }).expect(200, { url: '/api/tts/audio/x.wav', durationMs: 4800, voice: null });
    expect(voicePreview).toHaveBeenLastCalledWith({ id: 'u1', role: 'USER' }, 'c1', 'ahenk-cep', 'tr');
    voicePreview.mockClear();
    await post({}).expect(422);
    await post({ voice: 'someone' }).expect(422);
    await post({ voice: 'standard', lang: 'de' }).expect(422);
    expect(voicePreview).not.toHaveBeenCalled();
  });
});
