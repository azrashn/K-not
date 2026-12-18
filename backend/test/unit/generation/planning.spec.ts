import { buildPool } from '../../../src/learning/generation/source-pool';
import {
  examTopics, heading, mixedTopics, partLabel, quizTopic, rankParts, spreadOrder, TOPIC_NOT_IN_DOCUMENTS, TOPIC_NOT_IN_SOURCES,
} from '../../../src/learning/generation/topic-planner';
import { capacityNote, examItems, MIXED_ORDER, planQuestions, quizItems } from '../../../src/learning/generation/question-plan';
import { isDuplicateStem, quoteKey, RepeatGuard } from '../../../src/learning/generation/repeat-guard';
import { sameRoot } from '../../../src/learning/generation/roots';
import { buildExamProfile } from '../../../src/learning/exam-style';
import { NOTES, SEGMENTS, SLIDES } from './java-course';

const pool = buildPool([NOTES], SEGMENTS);
const ids = (parts: { key: string }[]) => parts.map((p) => p.key);

describe('quiz topic: the parts that are about it', () => {
  test('parts holding the topic word (by root) come first, the most hits first', () => {
    expect(ids(rankParts('kalıtım', pool.parts))).toEqual(['n2', 'n3']);
    expect(ids(rankParts('Çöp toplayıcı ve bellek', pool.parts))).toEqual(['n4']);
  });

  test('a part a search returned counts even without a shared word', () => {
    expect(ids(rankParts('garbage collection', pool.parts, ['n4']))).toEqual(['n4']);
  });

  test('Y1: a retrieved part without the topic word is left out when other parts name the topic', () => {
    const other = pool.parts.find((p) => p.key === 'n4')!;
    expect(ids(rankParts('kalıtım', pool.parts, [other.id]))).toEqual(['n2', 'n3']);
  });

  test('a topic only the transcript mentions: the hint to choose the video', () => {
    expect(() => quizTopic('Intelijayda derleicisi', { ...pool, transcriptsLeftOut: true })).toThrow(TOPIC_NOT_IN_DOCUMENTS);
    expect(() => quizTopic('Python listeleri', { ...pool, transcriptsLeftOut: false })).toThrow(TOPIC_NOT_IN_SOURCES);
  });

  test('the label is the topic as written', () => {
    expect(quizTopic('  final anahtar sözcüğü ', pool)).toMatchObject({ label: 'final anahtar sözcüğü' });
  });
});

describe('quiz without a topic: questions spread over the chosen sources', () => {
  test('every part is used once, whatever the starting point', () => {
    for (const n of [3, 5, 8, 12, 40, 154]) for (const start of [0, 1, n - 1])
      expect([...spreadOrder(n, start)].sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i));
  });

  test('the first questions come from far apart, not from the first pages', () => {
    const order = spreadOrder(100, 0).slice(0, 5);
    const gaps = order.slice(1).map((v, i) => Math.abs(v - order[i]));
    expect(Math.min(...gaps)).toBeGreaterThan(10);
  });

  test('a topic list holds every part of the pool; the starting point is the random one', () => {
    const all = examTopics([], pool).map((t) => t.label).sort();
    expect(mixedTopics(pool, () => 0).map((t) => t.label).sort()).toEqual(all);
    const a = mixedTopics(pool, () => 0).map((t) => t.label);
    const b = mixedTopics(pool, () => 0.99).map((t) => t.label);
    expect(a).not.toEqual(b);
  });

  test('a pool of two parts is returned as it is', () => {
    expect(mixedTopics({ ...pool, parts: pool.parts.slice(0, 2) }).length).toBeLessThanOrEqual(2);
  });
});

describe('exam topics (Azra: one topic "object" for a whole exam)', () => {
  test('past-exam terms the notes hold come first; terms they lack and question words are left out', () => {
    const topics = examTopics(['object', 'hangi', 'kalıtım', 'bellek'], pool);
    expect(topics.slice(0, 2).map((t) => t.label)).toEqual(['kalıtım', 'bellek']);
    expect(topics.map((t) => t.label)).not.toContain('object');
    expect(topics.map((t) => t.label)).not.toContain('hangi');
  });

  test('every part of the notes becomes reachable through some topic', () => {
    const topics = examTopics(['object'], pool);
    const reached = new Set(topics.flatMap((t) => t.parts.map((p) => p.key)));
    expect(reached).toEqual(new Set(['n1', 'n2', 'n3', 'n4', 'n5']));
    expect(topics.length).toBe(5);
    expect(new Set(topics.map((t) => t.label)).size).toBe(topics.length);
  });

  test('terms shared by more past exams come first', () => {
    const topics = examTopics(['kalıtım', 'bellek'], pool, { bellek: 2, 'kalıtım': 1 });
    expect(topics.slice(0, 2).map((t) => t.label)).toEqual(['bellek', 'kalıtım']);
  });

  test('a slide heading is its own topic', () => {
    const topics = examTopics([], buildPool([SLIDES], SEGMENTS));
    expect(topics).toEqual([expect.objectContaining({ label: 'Kapsülleme' })]);
  });

  test('labels: a heading, else the most frequent subject words, never a sentence', () => {
    expect(heading('Kapsülleme\nVeri gizlenir.')).toBe('Kapsülleme');
    expect(heading('Java bir dildir.')).toBeNull();
    expect(partLabel(pool.parts[2].text)).toBe('Final, sınıftan'); // final ×3, sınıf- ×2 (sınıftan, sınıflarda)
    expect(partLabel(pool.parts[3].text)).toMatch(/^Nesne|^Bellek/);
  });
});

describe('question plan', () => {
  const topics = examTopics(['object'], pool);

  test('Azra: 14 questions over notes that carry 6 are planned as 6 and the note says so', () => {
    const plan = planQuestions(quizItems('MULTIPLE_CHOICE', 10).concat(quizItems('OPEN', 4)), topics);
    expect(plan.slots).toHaveLength(6);
    expect(plan.requested).toBe(14);
    expect(plan.note).toBe('Kaynaklar yaklaşık 6 soruya yetiyor; 14 soru istendi.');
    const uses = new Map<string, number>();
    for (const s of plan.slots) uses.set(s.part.key, (uses.get(s.part.key) ?? 0) + 1);
    expect(uses.get('n4')).toBe(2); // the only part with capacity 2
    for (const [key, n] of uses) expect(n).toBeLessThanOrEqual(pool.parts.find((p) => p.key === key)!.capacity);
    expect(plan.spare).toEqual([]);
  });

  test('a matching question takes a part with six sentences and uses all of it', () => {
    const plan = planQuestions(quizItems('MATCHING', 3), topics);
    expect(plan.slots.map((s) => s.part.key)).toEqual(['n4']); // the only part with room for two questions
    expect(plan.slots[0].kind).toBe('MATCHING');
    expect(plan.note).toBe('Kaynaklar yaklaşık 1 soruya yetiyor; 3 soru istendi.');
    expect(plan.spare.map((s) => s.part.key)).not.toContain('n4');
  });

  test('every part is used once before any part is used twice', () => {
    const plan = planQuestions(quizItems('TRUE_FALSE', 5), topics);
    expect(new Set(plan.slots.map((s) => s.part.key)).size).toBe(5);
    expect(plan.note).toBeNull();
    expect(plan.spare.map((s) => s.part.key)).toEqual(['n4']);
  });

  test('a calculation goes to a part with numbers (not a lone year) when there is one', () => {
    const plan = planQuestions([{ kind: 'SHORT_ANSWER', variant: 'CALCULATION' }], topics);
    expect(plan.slots[0]).toMatchObject({ kind: 'SHORT_ANSWER', variant: 'CALCULATION' });
    expect(plan.slots[0].part.key).toBe('n5'); // n1 has only the year 1995
  });

  test('a quiz topic with fewer parts than questions says so for the topic', () => {
    const plan = planQuestions(quizItems('OPEN', 4), [quizTopic('kalıtım', pool)], true);
    expect(plan.slots.map((s) => s.part.key)).toEqual(['n2', 'n3']);
    expect(plan.note).toBe('Bu konu için kaynaklar yaklaşık 2 soruya yetiyor; 4 soru istendi. Konuyu boş bırakırsan bütün kaynaktan sorulur.');
  });

  test('the exam plan keeps the past exam mix of kinds', () => {
    const profile = buildExamProfile(['1. Hangisi doğrudur?', 'A) a', 'B) b', 'C) c', '2. Açıklayınız: kalıtım nedir?'].join('\n'));
    const plan = planQuestions(examItems(profile, 4), topics);
    expect(plan.slots.map((s) => s.kind).sort()).toEqual(['MULTIPLE_CHOICE', 'MULTIPLE_CHOICE', 'OPEN', 'OPEN']);
    const calculation = buildExamProfile(['1. Hızı hesaplayınız.', '2. Süreyi hesaplayınız.'].join('\n'));
    expect(planQuestions(examItems(calculation, 1), topics).slots[0])
      .toMatchObject({ kind: 'SHORT_ANSWER', variant: 'CALCULATION' });
  });

  test('capacity note only when fewer are planned', () => {
    expect(capacityNote(5, 5)).toBeNull();
    expect(capacityNote(3, 7)).toBe('Kaynaklar yaklaşık 3 soruya yetiyor; 7 soru istendi.');
  });
});

describe('quiz items', () => {
  test('one kind, 1 to 15 questions', () => {
    expect(quizItems('CLOZE', 3)).toEqual([{ kind: 'CLOZE' }, { kind: 'CLOZE' }, { kind: 'CLOZE' }]);
    for (const bad of [0, 16, 2.5, NaN]) expect(() => quizItems('OPEN', bad)).toThrow('1 ile 15');
  });

  test('"Karışık" takes the kinds in turn', () => {
    expect(quizItems('MIXED', 7).map((i) => i.kind)).toEqual([...MIXED_ORDER, ...MIXED_ORDER.slice(0, 2)]);
  });

  test('an unknown kind is refused', () => expect(() => quizItems('ESSAY' as any, 2)).toThrow('Bilinmeyen'));
});

describe('repeat guard (Azra: "açalım/açmak", "sürecinde/sürecinin")', () => {
  test.each([['açalım', 'açmak'], ['sürecinde', 'sürecinin'], ['bellek', 'belleği'], ['kuyruk', 'kuyruğu'], ['ağaç', 'ağacı']])(
    '%s and %s share a root', (a, b) => expect(sameRoot(a, b) && sameRoot(b, a)).toBe(true),
  );
  test.each([['dizi', 'dizin'], ['açık', 'açmak'], ['veri', 'verim'], ['açalım', 'açı']])(
    '%s and %s are different words', (a, b) => expect(sameRoot(a, b)).toBe(false),
  );

  test('stems that differ only in suffixes are repeats', () => {
    expect(isDuplicateStem('Java dosyasını nasıl açalım?', ['Java dosyasını açmak için ne yapılır?'])).toBe(true);
    expect(isDuplicateStem('Derleme sürecinde hangi araç kullanılır?', ['Derleme sürecinin hangi aracı kullanılır?'])).toBe(true);
    expect(isDuplicateStem('Derleme sürecinde hangi araç kullanılır?', ['Çöp toplayıcı belleği ne zaman boşaltır?'])).toBe(false);
  });

  test('a used sentence is recognised whatever its case, spacing or final period', () => {
    const guard = new RepeatGuard({ quotes: ['Bytecode, JVM üzerinde çalışır.'] });
    expect(guard.isUsedQuote('  bytecode, jvm üzerinde   çalışır')).toBe(true);
    expect(guard.isUsedQuote('JVM bytecode çalıştırır.')).toBe(false);
    expect(quoteKey('Kalıtım VARDIR.')).toBe('kalitim vardir');
  });

  test('accepted questions are remembered and sent within the request limits', () => {
    const guard = new RepeatGuard();
    for (let i = 0; i < 70; i++) guard.accept(`Soru ${i} hakkında ne söylenir?`, `Kaynak cümlesi numara ${i}.`);
    expect(guard.avoidStems()).toHaveLength(10);
    expect(guard.avoidStems().at(-1)).toBe('Soru 69 hakkında ne söylenir?');
    expect(guard.avoidQuotes()).toHaveLength(60);
    guard.accept('Kalıtım nedir?', 'Kaynak cümlesi numara 69.'); // the same sentence is not stored twice
    expect(guard.avoidQuotes()).toHaveLength(60);
    expect(guard.isRepeat('Kalıtım nedir ve ne işe yarar?')).toBe(true);
  });
});
