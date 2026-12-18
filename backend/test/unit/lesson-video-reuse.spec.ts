/** V1f: asking again for a video the student already has gives it back (reused) instead of making it again. AI faked. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ApiError } from '../../src/common/errors';
import { LessonVideosService } from '../../src/lesson-videos/lesson-videos.service';

const C = JSON.parse(readFileSync(join(__dirname, '../../../ai-service/tests/contract/lesson_video_reuse_example.json'), 'utf8'));
const USER = { id: 'u1', role: 'USER' } as any;

function make(reply: any) {
  const ai = { call: jest.fn().mockResolvedValue(reply) };
  const access = { requireMember: async (u: any, c: string) => { if (`${u.id}:${c}` !== 'u1:c1') throw new ApiError('NOT_FOUND', 'Course not found.'); } };
  const knowledge = { materials: async () => [{ id: 'pdf_ornek-aglar', kind: 'PDF', title: 'Ağlar.pdf', version: 'v'.repeat(64), status: 'READY', row: { storageKey: 'documents/a/original.pdf' } }] };
  const config: any = { lessonVideoEnabled: true, ttsUrlSecret: 's'.repeat(40), ttsPublicPrefix: '/api' };
  return { svc: new LessonVideosService(ai as any, access as any, knowledge as any, config), ai };
}

describe('create: the same video again', () => {
  it('a video given back says reused (contract example)', async () => {
    const { svc } = make({ kind: 'response', status: 202, body: C.reused.ai_service });
    expect(await svc.create(USER, 'c1', C.request)).toEqual(C.reused.response);
  });
  it('a new video answers exactly as before, without the field', async () => {
    const { svc } = make({ kind: 'response', status: 202, body: C.new.ai_service });
    expect(await svc.create(USER, 'c1', C.request)).toEqual(C.new.response);
  });
  it('only a literal true counts', async () => {
    const { svc } = make({ kind: 'response', status: 202, body: { ...C.new.ai_service, reused: 'yes' } });
    expect(await svc.create(USER, 'c1', C.request)).toEqual(C.new.response);
  });
});
