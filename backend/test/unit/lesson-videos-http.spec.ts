/** The lesson-video routes over real HTTP (Nest + supertest), the service faked; and the Range relay with the real service. */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import request from 'supertest';
import { ApiExceptionFilter, notFound } from '../../src/common/errors';
import { LessonVideosController } from '../../src/lesson-videos/lesson-videos.controller';
import { LessonVideosService } from '../../src/lesson-videos/lesson-videos.service';
import { signLessonFile } from '../../src/lesson-videos/signed';

const SECRET = 's'.repeat(40);
const JOB = 'a1'.repeat(16);
const now = () => Math.floor(Date.now() / 1000);

async function boot(service: Partial<LessonVideosService>): Promise<INestApplication> {
  const mod = await Test.createTestingModule({ controllers: [LessonVideosController], providers: [{ provide: LessonVideosService, useValue: service }] }).compile();
  const app = mod.createNestApplication();
  app.use((req: any, _res: any, next: () => void) => { req.user = { id: 'u1', role: 'USER' }; next(); });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();
  return app;
}

describe('POST /courses/:id/lesson-videos', () => {
  let app: INestApplication;
  const create = jest.fn(async () => ({ jobId: JOB }));
  beforeAll(async () => { app = await boot({ create } as any); });
  afterAll(() => app.close());
  const post = (body: unknown) => request(app.getHttpServer()).post('/courses/c1/lesson-videos').send(body as any);

  it('answers 202 with the job id', async () => {
    const r = await post({ pages: [{ material_id: 'pdf_a', page: 4 }], question: 'TCP nedir?' }).expect(202);
    expect(r.body).toEqual({ jobId: JOB });
    expect(create).toHaveBeenCalledWith({ id: 'u1', role: 'USER' }, 'c1', expect.objectContaining({ lang: undefined }));
  });
  it('rejects bad input with 422 before anything is started', async () => {
    create.mockClear();
    const page = (n: number) => ({ material_id: 'pdf_a', page: n });
    await post({ pages: [] }).expect(422);
    await post({ pages: [page(1), page(2), page(3), page(4)] }).expect(422);                 // at most 3 pages
    await post({ pages: [page(1), page(1)] }).expect(422);                                    // no duplicates
    await post({ pages: [{ material_id: '../x', page: 1 }] }).expect(422);
    await post({ pages: [page(0)] }).expect(422);
    await post({ pages: [page(1)], lang: 'de' }).expect(422);
    await post({ pages: [page(1)], user_id: 'someone-else' }).expect(422);                    // the user always comes from the token
    await post({ pages: [page(1)], question: 'x'.repeat(501) }).expect(422);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('GET job, chapters, list', () => {
  let app: INestApplication;
  const get = jest.fn(async (_u: any, _c: string, id: string) => { if (id !== JOB) throw notFound('Video'); return { jobId: JOB, status: 'RUNNING' }; });
  beforeAll(async () => { app = await boot({ get, chapters: async () => ({ chapters: [] }), list: async () => ({ videos: [] }) } as any); });
  afterAll(() => app.close());
  it('404 for an unknown or foreign job, 200 for the own one', async () => {
    await request(app.getHttpServer()).get(`/courses/c1/lesson-videos/${'b2'.repeat(16)}`).expect(404);
    await request(app.getHttpServer()).get(`/courses/c1/lesson-videos/${JOB}`).expect(200, { jobId: JOB, status: 'RUNNING' });
    await request(app.getHttpServer()).get(`/courses/c1/lesson-videos/${JOB}/chapters`).expect(200);
    await request(app.getHttpServer()).get('/courses/c1/lesson-videos?material_id=pdf_a&page=4').expect(200, { videos: [] });
  });
});

describe('signed media route with the real service (Range relay)', () => {
  let app: INestApplication, upstream: Server;
  const seen: (string | undefined)[] = [];
  beforeAll(async () => {
    upstream = createServer((req, res) => {
      seen.push(req.headers.range);
      const body = Buffer.from('0123456789');
      if (req.headers.range === 'bytes=2-5') { res.writeHead(206, { 'Content-Range': 'bytes 2-5/10', 'Content-Length': '4' }); res.end(body.subarray(2, 6)); return; }
      res.writeHead(200, { 'Content-Length': '10' }); res.end(body);
    });
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
    const config: any = { lessonVideoEnabled: true, ttsUrlSecret: SECRET, ttsPublicPrefix: '/api', ragInternalApiToken: 'r'.repeat(20), aiServiceUrl: `http://127.0.0.1:${(upstream.address() as AddressInfo).port}` };
    app = await boot(new LessonVideosService({} as any, {} as any, {} as any, config));
  });
  afterAll(async () => { await app.close(); await new Promise<void>((r) => upstream.close(() => r())); });

  const url = (file: string, sigFile = file, exp = now() + 3600) => `/courses/c1/lesson-videos/${JOB}/${file}?exp=${exp}&sig=${signLessonFile(SECRET, JOB, sigFile, exp)}`;

  it('plays with a valid signature, supports Range (206), and refuses anything else with 404', async () => {
    const full = await request(app.getHttpServer()).get(url('file')).buffer(true).expect(200);
    expect(full.headers['content-type']).toBe('video/mp4');
    expect(full.headers['accept-ranges']).toBe('bytes');
    expect(full.headers['x-content-type-options']).toBe('nosniff');
    const part = await request(app.getHttpServer()).get(url('file')).set('Range', 'bytes=2-5').buffer(true).expect(206);
    expect(part.headers['content-range']).toBe('bytes 2-5/10');
    expect(part.body.toString()).toBe('2345');
    expect(seen).toContain('bytes=2-5');
    const vtt = await request(app.getHttpServer()).get(url('captions.vtt')).expect(200);
    expect(vtt.headers['content-type']).toMatch(/^text\/vtt/);
    await request(app.getHttpServer()).get(url('file', 'captions.vtt')).expect(404);               // signature of another file
    await request(app.getHttpServer()).get(`/courses/c1/lesson-videos/${JOB}/file`).expect(404);    // no signature
    await request(app.getHttpServer()).get(url('file', 'file', now() - 5)).expect(404);             // expired
    await request(app.getHttpServer()).get(`/courses/c1/lesson-videos/${JOB}/video.mp4`).expect(404);
  });
});
