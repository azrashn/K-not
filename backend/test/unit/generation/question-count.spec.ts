/** "5 istersem 5, 15 istersem 15 soru gelmeli". The sources here have enough sentences for every request. */
import { failure } from '../../../src/learning/quiz-failures';
import { runPlan } from '../../../src/learning/generation/generation-run';
import { planQuestions, quizItems } from '../../../src/learning/generation/question-plan';
import { RepeatGuard } from '../../../src/learning/generation/repeat-guard';
import { buildPool, sentenceSpans } from '../../../src/learning/generation/source-pool';
import { examTopics, outsideParts } from '../../../src/learning/generation/topic-planner';
import { SET_MAX_TRIES } from '../../../src/learning/generation/quiz-builder';

const u = { id: 'u', role: 'USER' } as any;
const material = { id: 'm', title: 'notlar', status: 'READY', kind: 'TXT', version: 'v1' };

/** `parts` pages of `sentences` different sentences each. */
const poolOf = (parts: number, sentences: number) =>
  buildPool([material], new Map([[material.id, Array.from({ length: parts }, (_, p) => ({
    id: `p${p}`,
    text: Array.from({ length: sentences }, (_, s) => `Sayfa ${p} için ${s} numaralı açıklayıcı cümle burada.`).join(' '),
  }))]]));

/** Behaves like the engine: a question rests on a sentence nobody used yet; without one it fails.
 *  `reject(n)` turns down the n-th draft, as a quality check would. */
function engine(reject: (draft: number) => boolean = () => false) {
  let drafts = 0;
  let made = 0;
  return {
    generate: jest.fn(async (_u: any, _c: any, req: any) => {
      const text: string = req.sources[0].text;
      const quizzes: any[] = [];
      const failures: any[] = [];
      req.items.forEach((item: any, slot: number) => {
        const quote = sentenceSpans(text).map(([a, b]) => text.slice(a, b).trim()).find((s) => !req.guard.isUsedQuote(s));
        if (!quote) return void failures.push(failure(slot, item.kind, 'DUPLICATE_QUOTE', 0));
        if (reject(drafts++)) return void failures.push(failure(slot, item.kind, 'ANSWER_LEAKED', 2));
        // A stem of its own: the repeat guard must not be what stops the set.
        req.guard.accept(`k${made}a k${made}b k${made}c?`, quote);
        quizzes.push({ id: `q${made++}`, slot });
      });
      return { quizzes, failures, stems: [] };
    }),
  };
}

const run = (count: number, pool: ReturnType<typeof poolOf>, generator: any) => {
  const plan = planQuestions(quizItems('MULTIPLE_CHOICE', count), examTopics([], pool));
  return runPlan(plan, { generator, user: u, course: 'c', guard: new RepeatGuard(), maxTries: SET_MAX_TRIES })
    .then((result) => ({ plan, result }));
};

describe('the asked number of questions', () => {
  test.each([5, 12, 15])('%i asked over three long pages: %i planned and written', async (count) => {
    const { plan, result } = await run(count, poolOf(3, 12), engine());
    expect(plan.slots).toHaveLength(count);
    expect(plan.note).toBeNull();
    expect(result.produced).toHaveLength(count);
  });

  test('long pages are only dug deeper when the request needs it', () => {
    const plan = planQuestions(quizItems('OPEN', 6), examTopics([], poolOf(3, 12)));
    const uses = plan.slots.map((s) => s.part.key);
    for (const key of new Set(uses)) expect(uses.filter((k) => k === key)).toHaveLength(2);
  });

  test('one request never carries more than two questions of a page', async () => {
    const generator = engine();
    await run(12, poolOf(2, 12), generator);
    for (const [, , req] of generator.generate.mock.calls) expect(req.items.length).toBeLessThanOrEqual(2);
  });

  test('rejected drafts are written again until the number is met', async () => {
    const { result } = await run(15, poolOf(5, 12), engine((n) => n % 2 === 0)); // every other draft is turned down
    expect(result.produced).toHaveLength(15);
  });

  test('a used-up page is not asked again', async () => {
    const generator = engine();
    const pool = buildPool([material], new Map([[material.id, [
      { id: 'short', text: 'Bu sayfada yalnız tek bir açıklayıcı cümle var.' },
      { id: 'long', text: poolOf(1, 12).parts[0].text },
    ]]]));
    const plan = planQuestions(quizItems('OPEN', 4), examTopics([], pool));
    const guard = new RepeatGuard({ quotes: ['Bu sayfada yalnız tek bir açıklayıcı cümle var.'] });
    const result = await runPlan(plan, { generator, user: u, course: 'c', guard, maxTries: SET_MAX_TRIES });
    expect(result.produced).toHaveLength(4);
    expect(generator.generate.mock.calls.filter(([, , r]: any[]) => r.sources[0].id === 'short')).toHaveLength(1);
  });

  test('a topic on one page: the rest comes from the other pages, under their own names', () => {
    const pool = poolOf(4, 12);
    const own = pool.parts.slice(2, 3);
    const plan = planQuestions(quizItems('MULTIPLE_CHOICE', 15), [{ label: 'kuyruk', parts: own }], true,
      outsideParts(pool, own));
    expect(plan.slots).toHaveLength(15);
    expect(plan.slots.slice(0, 6).every((s) => s.part.key === 'p2' && s.topic === 'kuyruk')).toBe(true);
    expect(plan.slots.slice(6).some((s) => s.topic === 'kuyruk' || s.part.key === 'p2')).toBe(false);
    expect(plan.slots[6].part.key).toBe('p1'); // the page next to the topic's
    expect(plan.note).toBe('Bu konu için kaynaklar yaklaşık 6 soruya yetiyor; kalan 9 soru dersin diğer bölümlerinden soruluyor.');
  });

  test('a topic that carries the request never leaves it, not even on a retry', () => {
    const pool = poolOf(4, 12);
    const own = pool.parts.slice(2, 3);
    const plan = planQuestions(quizItems('OPEN', 2), [{ label: 'kuyruk', parts: own }], true, outsideParts(pool, own));
    expect([...plan.slots, ...plan.spare].every((s) => s.part.key === 'p2')).toBe(true);
    expect(plan.note).toBeNull();
  });

  test('sources with too few sentences still say so instead of repeating', async () => {
    const { plan, result } = await run(15, poolOf(2, 2), engine());
    expect(plan.slots).toHaveLength(2);
    expect(plan.note).toBe('Kaynaklar yaklaşık 2 soruya yetiyor; 15 soru istendi.');
    expect(result.produced).toHaveLength(2);
  });
});
