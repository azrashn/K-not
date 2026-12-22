import { boardSteps } from '../../src/board/steps';

const evidence = [{ source: 'a', n: 1, text: 'A tangent line touches the circle at exactly one point.' }];

it('keeps the answer language on the board when the model wrote no board text', () => {
  const answer = 'Teğet çembere tek noktada değer. [1]\n\nÇemberi kesmez, yalnızca dokunur. [1]';
  const board = boardSteps(true, evidence, { steps_status: 'FAILED' }, answer);
  expect(board.steps.map(s => s.speech)).toEqual(['Teğet çembere tek noktada değer.', 'Çemberi kesmez, yalnızca dokunur.']);
  expect(boardSteps(true, evidence, undefined, 'Kaynak göstermeyen cümle.').steps[0].speech).toBe(evidence[0].text);
});
