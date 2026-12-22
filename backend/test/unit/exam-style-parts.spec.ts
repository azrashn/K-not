import { buildExamProfile } from '../../src/learning/exam-style';

describe('an exam whose numbers stand alone and whose parts carry points', () => {
  it('counts each scored part as one written question', () => {
    const profile = buildExamProfile([
      'MIDTERM', '', '1)', 'a) (5 pts) How many sockets are used by the server?', 'Justify your answer.',
      'b) (5 pts) What protocols will be used to retrieve a Web document?', '2)',
      'a) Consider a 1 Mbits/sec connection with a 12 msec delay.', 'i. (9 pts) How much time is required?',
    ].join('\n'));
    expect(profile.question_count).toBe(3);
    expect(profile.formats.MULTIPLE_CHOICE).toBe(0);
  });
});
