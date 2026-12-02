import { expect, test } from 'vitest'
import { joinWrappedLines } from '../../src/lib/quiz-text'

test('a PDF line break inside a sentence becomes a space, the prefix line stays', () => {
  const q = 'Kaynakta kullanılan kavramla tamamla:\n_____ α = n / m olarak tanımlanır; burada n eleman sayısı, m\ntablo boyutudur.'
  expect(joinWrappedLines(q)).toBe(
    'Kaynakta kullanılan kavramla tamamla:\n_____ α = n / m olarak tanımlanır; burada n eleman sayısı, m tablo boyutudur.',
  )
  expect(joinWrappedLines('Birinci cümle.\nİkinci cümle.')).toBe('Birinci cümle.\nİkinci cümle.')
  expect(joinWrappedLines(null)).toBeNull()
})
