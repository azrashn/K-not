import { describe, expect, test } from 'vitest'
import { OCR_NOTE, fromImage, locationLabel } from '../../src/lib/source-label'

describe('locationLabel', () => {
  test('text-layer and unmarked locations are labelled exactly as before', () => {
    expect(locationLabel({ kind: 'page', page: 4 })).toBe('Sayfa 4')
    expect(locationLabel({ kind: 'page', page: 4, text_source: 'layer' })).toBe('Sayfa 4')
    expect(locationLabel({ kind: 'slide', slide: 2, section: 'speaker_notes' })).toBe('Slayt 2 · konuşmacı notu')
    expect(locationLabel({ kind: 'video', start_ms: 0, end_ms: 65000 })).toBe('0:00–1:05')
  })
  test('text read from an image says so', () => {
    expect(locationLabel({ kind: 'page', page: 4, text_source: 'ocr' })).toBe('Sayfa 4 · OCR')
    expect(locationLabel({ kind: 'slide', slide: 2, section: 'slide_text', text_source: 'ocr' })).toBe('Slayt 2 · OCR')
  })
  test('fromImage is true only for ocr and the note names the risk', () => {
    expect(fromImage({ text_source: 'ocr' })).toBe(true)
    expect(fromImage({ text_source: 'layer' })).toBe(false)
    expect(fromImage(undefined)).toBe(false)
    expect(OCR_NOTE).toBe('Bu metin görüntüden okundu, küçük hatalar olabilir.')
  })
})
