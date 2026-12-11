import { cleanSelfCheck } from '../../src/knowledge/self-check';

const allowed = new Map([['pdf_net', { title: 'Chapter 3', kind: 'PDF' }]]);
const source = {
  source_id: 'a'.repeat(64),
  material_id: 'pdf_net',
  location: { page: 12 },
  quote: 'sets cwnd to 1 MSS',
};

describe('cleanSelfCheck: a claim not found in the sources', () => {
  test('keeps the closest source sentence, marked related only, and the label unchanged', () => {
    const out = cleanSelfCheck(
      {
        claims: [{ text: 'cwnd is halved', label: 'NOT_IN_SOURCE', sources: [source], related_only: true }],
      },
      allowed,
    );
    expect(out.claims[0]).toMatchObject({
      label: 'NOT_IN_SOURCE',
      related_only: true,
      sources: [{ material_id: 'pdf_net', title: 'Chapter 3', location: { page: 12 } }],
    });
    expect(out.summary).toMatchObject({ NOT_IN_SOURCE: 1, CONFLICTS: 0, total: 1 });
  });

  test('a source of a material the student may not read is dropped', () => {
    const out = cleanSelfCheck(
      { claims: [{ text: 'cwnd is halved', label: 'NOT_IN_SOURCE', sources: [{ ...source, material_id: 'pdf_other' }], related_only: true }] },
      allowed,
    );
    expect(out.claims[0].sources).toEqual([]);
    expect(out.claims[0].related_only).toBe(false);
    expect(out.claims[0].label).toBe('NOT_IN_SOURCE');
  });

  test('related_only is only ever true for a claim that was not found', () => {
    const out = cleanSelfCheck({ claims: [{ text: 'TCP is reliable', label: 'IN_SOURCE', sources: [source], related_only: true }] }, allowed);
    expect(out.claims[0].related_only).toBe(false);
  });
});
