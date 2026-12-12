/** V1c: the scene list reaches the browser, old videos still open, a stopped ai-service is a Turkish 503.
 *  Real SQL, login and HTTP; the AI answer is the contract sample that the AI service's pytest checks
 *  against its real output (ai-service/tests/lesson_video/test_scene_list.py). */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Harness } from '../support/harness';

const fixture = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../ai-service/tests/contract/lesson_video_chapters_response.json'), 'utf8'),
);
const JOB = 'a1'.repeat(16);
const JOB_PATH = `/api/v1/lesson-videos/${JOB}`;
const h = new Harness();
beforeAll(async () => { await h.start({ lessonVideoEnabled: true, ttsUrlSecret: 't'.repeat(40), ttsPublicPrefix: '/api' }); });
afterAll(() => h.stop());
beforeEach(async () => {
  await h.reset();
  h.ai.on('GET', JOB_PATH, () => ({
    status: 200,
    body: {
      id: JOB, user_id: h.world.users.ayse, course_id: h.world.courses.vy, status: 'READY', stage: 'ready', step: 4, steps: 4,
      code: null, cached: false, created_at: 1700000000, result: { duration_ms: fixture.duration_ms, beats: 3, dropped: 0, lang: 'tr' },
    },
  }));
});

const serve = (chapters: unknown) => h.ai.on('GET', `${JOB_PATH}/chapters`, () => ({ status: 200, body: chapters }));
const get = async (who: 'ayse' | 'mehmet' = 'ayse') =>
  h.http().get(`/courses/${h.world.courses.vy}/lesson-videos/${JOB}/chapters`).set(await h.as(who));

test('the scene list reaches the browser exactly as documented', async () => {
  serve(fixture.ai_service_chapters);
  const r = await get();
  expect(r.status).toBe(200);
  expect(r.body).toEqual(fixture.response);
  expect(JSON.stringify(r.body)).not.toContain('%');
  expect((await get('mehmet')).status).toBe(404); // another student of the same course
});

test('a video made before the title existed opens: title is null, the rest is unchanged', async () => {
  serve(fixture.old_video.ai_service_chapters);
  const r = await get();
  expect(r.status).toBe(200);
  expect(r.body).toEqual(fixture.old_video.response);
  const withoutTitle = (body: any) => body.chapters.map(({ title, ...rest }: any) => rest);
  expect(withoutTitle(r.body)).toEqual(withoutTitle(fixture.response));
});

const expectUnavailable = (r: any) => {
  expect(r.status).toBe(503);
  expect(r.body.error).toMatchObject({ code: 'AI_SERVICE_UNAVAILABLE', retryable: true });
  expect(r.body.error.message).toMatch(/^Video servisine ulaşılamadı/);
  expect(r.body.error.message).not.toContain(JOB);
};

test('ai-service down: a Turkish 503', async () => {
  h.ai.on('GET', '/api/v1/lesson-videos', () => 'drop');
  expectUnavailable(await get());
});

test('ai-service stopping between the two calls: also a Turkish 503, not "video not found"', async () => {
  h.ai.on('GET', `${JOB_PATH}/chapters`, () => 'drop');
  expectUnavailable(await get());
  expect(h.ai.calls('GET', `${JOB_PATH}/chapters`)).toHaveLength(1);
});

test('a list the ai-service does not have stays a 404', async () => {
  h.ai.on('GET', `${JOB_PATH}/chapters`, () => ({ status: 404, body: { detail: 'Not ready.' } }));
  expect((await get()).status).toBe(404);
});
