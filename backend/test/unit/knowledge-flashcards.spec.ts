/** Ö4: flashcards tied to the source (a card without a verifiable quote is never published) and the short
 *  explanation of the open page (the answer flow's short mode). AI faked. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { FlashcardRequest, QuickExplainRequest } from '../../src/knowledge/knowledge.controller';
import { KnowledgeService } from '../../src/knowledge/knowledge.service';
import { verifiedSummaryItems } from '../../src/knowledge/summary';

const C = JSON.parse(readFileSync(join(__dirname, '../../../ai-service/tests/contract/flashcards_example.json'), 'utf8'));
const USER = { id: 'u', role: 'USER' } as any;
const MATERIAL = C.flashcards.response.material;

function service(reply: any, segments = C.flashcards.segments) {
  const ai = { call: jest.fn().mockResolvedValue(reply) };
  const s = new KnowledgeService({} as any, {} as any, ai as any, {} as any, {} as any, {} as any);
  (s as any).preview = jest.fn().mockResolvedValue({ material: MATERIAL, segments });
  return { s, ai };
}
const ok = { kind: 'response', status: 200, body: C.flashcards.ai_service };

describe('verifiedSummaryItems: flashcards', () => {
  const picked = C.flashcards.segments;
  it('keeps a card only when its quote is in the page it cites', () => {
    const raw = { items: [
      { front: 'TCP kaybolan segmentlere ne yapar?', back: 'Yeniden gönderir.', quote: 'Kaybolan segmentler yeniden gönderilir.', source_index: 1 },
      { front: 'UDP sıralama garantisi verir mi?', back: 'Vermez.', quote: 'Kaybolan segmentler yeniden gönderilir.', source_index: 2 },
      { front: 'Sayfa yok mu?', back: 'Yok.', quote: 'TCP bağlantı yönelimlidir.', source_index: 9 },
      { front: 'Kısa', back: '', quote: 'TCP bağlantı yönelimlidir.', source_index: 1 },
    ] };
    expect(verifiedSummaryItems('flashcards', raw, picked)).toEqual([C.flashcards.response.items[0]]);
  });
  it('a summary point is not a card', () => {
    const raw = { items: [{ text: 'TCP güvenilir taşıma yapar.', quote: 'TCP bağlantı yönelimlidir.', source_index: 1 }] };
    expect(verifiedSummaryItems('flashcards', raw, picked)).toEqual([]);
  });
});

describe('flashcards', () => {
  it('the contract example: cards from the asked page only, answered exactly as the example', async () => {
    const { s, ai } = service(ok);
    expect(await s.flashcards(USER, 'c', MATERIAL.id, 4, 10)).toEqual(C.flashcards.response);
    const sent = ai.call.mock.calls[0][2].body;
    expect(sent).toMatchObject({ focus: 'flashcards', language: 'tr', count: 10 });
    expect(sent.evidence.map((e: any) => e.location.page)).toEqual([4]);
  });
  it('a slide number works like a page number', async () => {
    const slides = [{ id: 's7', text: 'Yönlendirici paketleri ağlar arasında iletir.', location: { kind: 'slide', slide: 7 } }];
    const { s, ai } = service({ kind: 'response', status: 200, body: { items: [
      { front: 'Yönlendirici ne yapar?', back: 'Paketleri ağlar arasında iletir.', quote: 'paketleri ağlar arasında iletir', source_index: 1 },
    ] } }, slides);
    const r = await s.flashcards(USER, 'c', MATERIAL.id, 7, 5);
    expect(r.items).toHaveLength(1);
    expect(ai.call.mock.calls[0][2].body.evidence[0].location).toEqual({ kind: 'slide', slide: 7 });
  });
  it('without a page: the pages "Özetle" reads', async () => {
    const { s, ai } = service(ok);
    ai.call.mockImplementation(async (_m: string, _p: string, o: any) => ({ kind: 'response', status: 200, body: { items: [
      { front: 'Bu sayfada ne anlatılıyor?', back: 'Sayfanın ilk cümlesi.', quote: o.body.evidence[0].text.slice(0, 20), source_index: 1 },
    ] } }));
    const r = await s.flashcards(USER, 'c', MATERIAL.id, null, 10);
    expect(r.page).toBeNull();
    expect(r.items).toHaveLength(1);
    expect(ai.call.mock.calls[0][2].body.evidence.map((e: any) => e.location.page).sort()).toEqual([4, 5]);
  });
  it('never more cards than asked', async () => {
    const r = await service(ok).s.flashcards(USER, 'c', MATERIAL.id, 4, 1);
    expect(r.items).toHaveLength(1);
    expect(r.dropped).toBe(2);
  });
  it('no card tied to the source: an error, not an empty or guessed deck', async () => {
    const { s } = service({ kind: 'response', status: 200, body: { items: [
      { front: 'Uydurma soru burada mı?', back: 'Evet.', quote: 'hiçbir sayfada yok', source_index: 1 },
    ] } });
    await expect(s.flashcards(USER, 'c', MATERIAL.id, 4, 10)).rejects.toMatchObject({ code: 'GENERATION_FAILED', message: 'Kartlar kaynak doğrulamasından geçmedi; yayınlanmadı.' });
  });
  it('a page without text is refused before any model call', async () => {
    const { s, ai } = service(ok);
    await expect(s.flashcards(USER, 'c', MATERIAL.id, 99, 10)).rejects.toMatchObject({ code: 'VALIDATION_ERROR', message: 'Bu materyalin 99. sayfasında kart çıkarılacak metin yok.' });
    expect(ai.call).not.toHaveBeenCalled();
  });
  it.each([
    [{ kind: 'timeout' }, 'PROVIDER_TIMEOUT'],
    [{ kind: 'unreachable' }, 'AI_SERVICE_UNAVAILABLE'],
    [{ kind: 'response', status: 503, body: {} }, 'AI_SERVICE_UNAVAILABLE'],
    [{ kind: 'response', status: 422, body: {} }, 'VALIDATION_ERROR'],
    [{ kind: 'response', status: 500, body: {} }, 'GENERATION_FAILED'],
  ])('model answer %j → %s', async (reply, code) => {
    await expect(service(reply).s.flashcards(USER, 'c', MATERIAL.id, 4, 10)).rejects.toMatchObject({ code });
  });
});

describe('quickExplain', () => {
  it('is the ordinary answer flow on the open page in short mode (contract example)', async () => {
    const s = new KnowledgeService({} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    const ask = jest.spyOn(s, 'ask').mockResolvedValue({ answer: 'kısa' } as any);
    expect(await s.quickExplain(USER, 'c', C.quick_explain.request)).toEqual({ answer: 'kısa' });
    expect(ask).toHaveBeenCalledWith(USER, 'c', C.quick_explain.ask_body);
  });
  it('without a viewport it still answers about the open material; a question of the student is kept', async () => {
    const s = new KnowledgeService({} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    const ask = jest.spyOn(s, 'ask').mockResolvedValue({} as any);
    await s.quickExplain(USER, 'c', { active_material_id: 'pdf_a', question: '  Bu grafik ne? ' });
    expect(ask.mock.calls[0][2]).toMatchObject({ question: 'Bu grafik ne?', reference_mode: 'auto', response_mode: 'short', scope: { mode: 'active' } });
  });
});

describe('request validation', () => {
  const errs = (cls: any, plain: unknown) => validateSync(plainToInstance(cls, plain)).length;
  it('flashcards: page and count are optional, count at most 10', () => {
    expect(errs(FlashcardRequest, C.flashcards.request)).toBe(0);
    expect(errs(FlashcardRequest, {})).toBe(0);
    expect(errs(FlashcardRequest, { count: 11 })).toBeGreaterThan(0);
    expect(errs(FlashcardRequest, { count: 0 })).toBeGreaterThan(0);
    expect(errs(FlashcardRequest, { page: 0 })).toBeGreaterThan(0);
  });
  it('quick explain: needs the open material', () => {
    expect(errs(QuickExplainRequest, C.quick_explain.request)).toBe(0);
    expect(errs(QuickExplainRequest, {})).toBeGreaterThan(0);
    expect(errs(QuickExplainRequest, { active_material_id: '../x' })).toBeGreaterThan(0);
    expect(errs(QuickExplainRequest, { active_material_id: 'pdf_a', question: '   ' })).toBeGreaterThan(0);
  });
});
