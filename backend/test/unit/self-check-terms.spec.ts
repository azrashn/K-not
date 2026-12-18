import { cleanTerms } from '../../src/knowledge/self-check';

describe('cleanTerms', () => {
  it('keeps short strings only, at most 16', () => {
    const many = Array.from({ length: 30 }, (_, i) => `terim${i}`);
    expect(cleanTerms({ terms: ['LIFO', '', 3, 'x'.repeat(41)] }).terms).toEqual(['LIFO']);
    expect(cleanTerms({ terms: many }).terms).toHaveLength(16);
    expect(cleanTerms(null).terms).toEqual([]);
  });
});
