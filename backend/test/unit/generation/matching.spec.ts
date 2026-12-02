import { stemOf, validMatching, validV2Question } from '../../../src/learning/quiz-generator';
import { RepeatGuard } from '../../../src/learning/generation/repeat-guard';

const TEXT = 'TCP uses a congestion window. Routers may set ECN bits. The sender halves its rate at a loss event. QUIC adopts error control.';
const QUOTES = ['TCP uses a congestion window.', 'Routers may set ECN bits.', 'The sender halves its rate at a loss event.', 'QUIC adopts error control.'];
const q = (over: Record<string, unknown> = {}) => ({
  kind: 'MATCHING', question: 'Match each sentence\'s blank with the term the source uses.',
  prompts: ['TCP uses a _____.', 'Routers may set _____ bits.', 'The sender halves its rate at a _____.', 'QUIC adopts _____.'],
  options: ['ECN', 'error control', 'congestion window', 'loss event'], expected: '2,0,3,1',
  quote: QUOTES[0], quotes: QUOTES, source_index: 1,
  quality: { pipeline_version: 'single-call-v1', deterministic_validation: true }, ...over,
});
const sources = [{ text: TEXT }];

describe('matching questions', () => {
  test('a well-formed matching question passes the server recheck', () => {
    expect(validMatching(q(), sources[0])).toBe(true);
    expect(validV2Question(q(), { kind: 'MATCHING' } as any, sources)).toBe(true);
  });

  test.each([
    ['a key that is not a permutation', { expected: '2,0,0,1' }],
    ['three prompts', { prompts: ['a _____', 'b _____', 'c _____'] }],
    ['a prompt without a blank', { prompts: ['TCP uses a window.', 'b _____', 'c _____', 'd _____'] }],
    ['a sentence not in the source', { quotes: [...QUOTES.slice(0, 3), 'QUIC was invented in 1990.'] }],
    ['two equal terms', { options: ['ECN', 'ecn', 'congestion window', 'loss event'] }],
  ])('%s is refused', (_name, over) => {
    expect(validMatching(q(over), sources[0])).toBe(false);
  });

  test('repeats are judged by the sentences, not by the instruction every matching question shares', () => {
    expect(stemOf(q())).toContain('Routers may set _____ bits.');
    const guard = new RepeatGuard();
    guard.accept(stemOf(q()), QUOTES);
    expect(QUOTES.every((s) => guard.isUsedQuote(s))).toBe(true);
    expect(guard.isRepeat(stemOf(q({ prompts: ['A _____ is x.', 'B _____ is y.', 'C _____ is z.', 'D _____ is w.'] })))).toBe(false);
  });
});
