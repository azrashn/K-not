import { expect, test } from 'vitest'
import { shownRanges } from '../../src/lib/watched-ranges'

test('second-long breaks are joined and slivers of a few seconds are not drawn', () => {
  expect(shownRanges([
    { start_ms: 506000, end_ms: 529000 }, { start_ms: 0, end_ms: 73000 }, { start_ms: 504000, end_ms: 505000 },
    { start_ms: 856000, end_ms: 860000 },
  ])).toEqual([{ start_ms: 0, end_ms: 73000 }, { start_ms: 504000, end_ms: 529000 }])
})
