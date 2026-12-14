import { describe, expect, test } from 'vitest'
import { buildLines, topicOf, NO_TOPIC } from '../../src/components/TopicMetro'

const at = (topic, title, n = 1) => ({ id: `${topic}${n}`, course_id: 'c', topic, score: 1, created_at: `2026-01-0${n}`, source: { title } })

describe('topicOf', () => {
  test('a material name written as the topic is not shown as a topic', () => {
    expect(topicOf(at('Chapter_4', 'Chapter_4.pdf'))).toBe(NO_TOPIC)
    expect(topicOf(at('chapter 3', 'Chapter_3 (1).pdf'))).toBe(NO_TOPIC)
    expect(topicOf(at('', 'Chapter_6.pdf'))).toBe(NO_TOPIC)
    expect(topicOf({ topic: null })).toBe(NO_TOPIC)
  })
  test('a real topic is kept as written', () => {
    expect(topicOf(at('Congestion control', 'Chapter_3.pdf'))).toBe('Congestion control')
    expect(topicOf(at('Chapter_3 flow control', 'Chapter_3.pdf'))).toBe('Chapter_3 flow control')
  })
})

test('attempts without a topic form one "Konu çıkarılmadı" stop per line', () => {
  const lines = buildLines([at('Chapter_4', 'Chapter_4.pdf', 1), at('', 'Chapter_4.pdf', 2), at('TCP handshake', 'Chapter_4.pdf', 3)])
  expect(lines).toHaveLength(1)
  expect(lines[0].stops.map((s) => [s.topic, s.tries])).toEqual([[NO_TOPIC, 2], ['TCP handshake', 1]])
})
