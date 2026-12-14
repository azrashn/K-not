/** Ö3 "summary only": scope validation and the per-material summary whose quoted pages the search may use. AI faked. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { summaryOnlyIds } from '../../src/knowledge/context';
import { KnowledgeScope } from '../../src/knowledge/knowledge.controller';
import { KnowledgeService } from '../../src/knowledge/knowledge.service';

const CONTRACT = JSON.parse(readFileSync(join(__dirname, '../../../ai-service/tests/contract/summary_scope_example.json'), 'utf8'));
const USER = { id: 'u', role: 'USER' } as any;
const segs = [
  { id: 's1', text: 'Kuyruk ilk giren ilk çıkar yapısıdır. Ekleme sondan yapılır.', location: { kind: 'page', page: 1 } },
  { id: 's2', text: 'Dijkstra algoritmasında negatif kenar ağırlığı sorun yaratır.', location: { kind: 'page', page: 2 } },
];
const material = (version = 'v1') => ({ id: 'pdf_a', kind: 'PDF', title: 'Veri yapıları notu', version, status: 'READY', source_id: 'src', row: {} }) as any;
const verified = { kind: 'response', status: 200, body: { items: [
  { text: 'Kuyruk FIFO yapısıdır.', quote: 'ilk giren ilk çıkar yapısıdır', source_index: 1 },
  { text: 'Yine kuyruk.', quote: 'Ekleme sondan yapılır', source_index: 1 },
  { text: 'Dijkstra uyarısı.', quote: 'negatif kenar ağırlığı', source_index: 2 },
] } };

function service(reply: any) {
  const ai = { call: jest.fn().mockResolvedValue(reply) };
  const s = new KnowledgeService({} as any, {} as any, ai as any, {} as any, {} as any, {} as any);
  (s as any).segments = jest.fn().mockResolvedValue(segs);
  return { s, ai };
}

describe('summaryOnlyIds (scope)', () => {
  const scoped = [{ id: 'pdf_a' }, { id: 'file_b' }];
  it('none asked: nothing is read through a summary', () => {
    expect(summaryOnlyIds(scoped, { mode: 'course' })).toEqual([]);
    expect(summaryOnlyIds(scoped, undefined)).toEqual([]);
  });
  it('returns the asked materials once each', () => {
    expect(summaryOnlyIds(scoped, { mode: 'selected', material_ids: ['pdf_a', 'file_b'], summary_only_ids: ['pdf_a', 'pdf_a'] })).toEqual(['pdf_a']);
  });
  it('a material outside the searched ones ("hariç") cannot be "summary only"', () => {
    expect(() => summaryOnlyIds([{ id: 'file_b' }], { mode: 'selected', material_ids: ['file_b'], summary_only_ids: ['pdf_a'] }))
      .toThrow(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });
  it('cannot be combined with "watched only"', () => {
    expect(() => summaryOnlyIds(scoped, { mode: 'course', summary_only_ids: ['pdf_a'] }, true))
      .toThrow(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });
});

describe('KnowledgeScope DTO', () => {
  const errors = (plain: unknown) => validateSync(plainToInstance(KnowledgeScope, plain)).length;
  it('the contract example request scope is valid and its summary-only material is in the scope', () => {
    expect(errors(CONTRACT.request_scope)).toBe(0);
    const scoped = CONTRACT.request_scope.material_ids.map((id: string) => ({ id }));
    expect(summaryOnlyIds(scoped, CONTRACT.request_scope)).toEqual(CONTRACT.request_scope.summary_only_ids);
  });
  it('accepts material ids and refuses anything else, as for material_ids', () => {
    expect(errors({ mode: 'selected', material_ids: ['pdf_a'], summary_only_ids: ['pdf_a'] })).toBe(0);
    expect(errors({ mode: 'course' })).toBe(0);
    expect(errors({ mode: 'course', summary_only_ids: ['../x'] })).toBeGreaterThan(0);
    expect(errors({ mode: 'course', summary_only_ids: 'pdf_a' })).toBeGreaterThan(0);
    expect(errors({ mode: 'course', summary_only_ids: ['pdf_a', 'pdf_a'] })).toBeGreaterThan(0);
    expect(errors({ mode: 'course', summary_only_ids: Array.from({ length: 21 }, (_, i) => `pdf_${i}`) })).toBeGreaterThan(0);
  });
});

describe('summarySourceIds', () => {
  it('the pages the verified summary quotes, once each, with the same summary rule as "Özetle"', async () => {
    const { s, ai } = service(verified);
    expect(await s.summarySourceIds(USER, 'c', material())).toEqual(['s1', 's2']);
    expect(ai.call.mock.calls[0][1]).toBe('/api/v1/knowledge/summary');
    expect(ai.call.mock.calls[0][2].body.focus).toBe('summary');
  });
  it('a point whose quote is not in its page does not open that page', async () => {
    const { s } = service({ kind: 'response', status: 200, body: { items: [
      { text: 'Kuyruk ilk giren ilk çıkar.', quote: 'ilk giren ilk çıkar yapısıdır', source_index: 1 },
      { text: 'Yanlış sayfaya atıf yapan madde.', quote: 'ilk giren ilk çıkar yapısıdır', source_index: 2 },
    ] } });
    expect(await s.summarySourceIds(USER, 'c', material())).toEqual(['s1']);
  });
  it('kept in memory per material version: the next question makes no model call; a new version does', async () => {
    const { s, ai } = service(verified);
    await s.summarySourceIds(USER, 'c', material());
    await s.summarySourceIds(USER, 'c', material());
    expect(ai.call).toHaveBeenCalledTimes(1);
    await s.summarySourceIds(USER, 'c', material('v2'));
    expect(ai.call).toHaveBeenCalledTimes(2);
    await s.summarySourceIds(USER, 'other-course', material());
    expect(ai.call).toHaveBeenCalledTimes(3);
  });
  it('two questions at the same time make one summary', async () => {
    const { s, ai } = service(verified);
    const [a, b] = await Promise.all([s.summarySourceIds(USER, 'c', material()), s.summarySourceIds(USER, 'c', material())]);
    expect(a).toEqual(b);
    expect(ai.call).toHaveBeenCalledTimes(1);
  });
  it('no verifiable summary: a clear error naming the file, no guessed pages, and the next question tries again', async () => {
    const { s, ai } = service({ kind: 'response', status: 200, body: { items: [{ text: 'Uydurma bir özet maddesi.', quote: 'hiçbir yerde yok', source_index: 1 }] } });
    const e = await s.summarySourceIds(USER, 'c', material()).catch((x) => x);
    expect(e).toMatchObject({ code: 'GENERATION_FAILED', details: { material_id: 'pdf_a', reason: 'SUMMARY_FAILED' } });
    expect(e.message).toContain('“Veri yapıları notu” dosyasının özeti çıkarılamadı');
    expect(e.message).toContain('“tam metin” ya da “hariç”');
    await s.summarySourceIds(USER, 'c', material()).catch(() => null);
    expect(ai.call).toHaveBeenCalledTimes(2);                                     // failures are not cached
  });
  it.each([
    [{ kind: 'timeout' }, 'PROVIDER_TIMEOUT', true],
    [{ kind: 'unreachable' }, 'AI_SERVICE_UNAVAILABLE', true],
    [{ kind: 'response', status: 422, body: {} }, 'VALIDATION_ERROR', false],
  ])('model failure %j keeps its code and whether asking again can help', async (reply, code, retryable) => {
    const e = await service(reply).s.summarySourceIds(USER, 'c', material()).catch((x) => x);
    expect(e).toMatchObject({ code, retryable, details: { reason: 'SUMMARY_FAILED' } });
  });
  it('a file without text is refused before any model call', async () => {
    const { s, ai } = service(verified);
    (s as any).segments = jest.fn().mockResolvedValue([{ id: 's1', text: '  ', location: {} }]);
    await expect(s.summarySourceIds(USER, 'c', material())).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(ai.call).not.toHaveBeenCalled();
  });
});
