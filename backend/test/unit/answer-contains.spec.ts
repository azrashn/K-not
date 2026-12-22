import { matchAnswer } from '../../src/learning/answer-match';

describe('a key written inside a longer answer', () => {
  const key = 'this limit is equal to this function';
  it('is correct', () => {
    expect(matchAnswer(key, 'For every value of x, the limit is equal to this function (the derivative).')).toBe('CONTAINS');
  });
  it('is not correct when negated or only partly there', () => {
    expect(matchAnswer(key, 'It is not true that the limit is equal to this function')).toBeNull();
    expect(matchAnswer(key, 'the limit is a function')).toBeNull();
    expect(matchAnswer('a queue', 'it is not a queue')).toBeNull();
  });
});
