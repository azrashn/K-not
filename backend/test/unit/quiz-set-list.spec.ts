import { quizSetList } from '../../src/learning/quiz-set-list';
import { MIXED_TITLE } from '../../src/learning/generation/quiz-builder';

const at = (t: string) => ({ outcome: 'CORRECT', createdAt: new Date(t) });
const row = (id: string, items: object[]) => ({ id, title: MIXED_TITLE, status: 'READY', requested: 2, createdAt: new Date('2026-01-01'), items });

describe('practice sets', () => {
  it('are named in order, newest first, and count only answers given after a restart', () => {
    const rows = [
      row('a', [{ quiz_id: 'q1' }]),
      row('b', [{ quiz_id: 'q2', restarted_at: '2026-02-02T00:00:00Z' }, { quiz_id: 'q3' }]),
      row('gone', [{ quiz_id: 'deleted' }]),
    ];
    const list = quizSetList(rows, new Map([['q1', at('2026-01-02')], ['q2', at('2026-01-02')], ['q3', undefined]]));
    expect(list.map((s) => [s.name, s.answered, s.total])).toEqual([['Karışık soru seti 2', 0, 2], ['Karışık soru seti 1', 1, 1]]);
  });
});
