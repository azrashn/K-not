import { describe, expect, test } from 'vitest'
import { limitFor, sizeHint, uploadProblem } from '../../src/lib/upload-check'
import { DEFAULT_LIMITS } from '../../src/lib/limits'

const MB = 1024 * 1024
const file = (name, size) => ({ name, size })

describe('files are checked before they are sent', () => {
  test('an unsupported type is refused with the accepted types', () => {
    expect(uploadProblem(file('kurulum.exe', 10), 'document', DEFAULT_LIMITS)).toBe(
      '“kurulum.exe” yüklenmedi: bu dosya türü desteklenmiyor. PDF, PPTX, DOCX ya da TXT yükleyebilirsin.',
    )
    expect(uploadProblem(file('ders.pdf', 10), 'video', DEFAULT_LIMITS)).toMatch(/MP4 ya da WEBM/)
  })
  test('a file over its own limit is refused in Turkish with the limit', () => {
    expect(uploadProblem(file('kitap.pdf', 35 * MB), 'document', DEFAULT_LIMITS)).toBe(
      '“kitap.pdf” yüklenmedi: 35 MB, PDF için sınır 30 MB.',
    )
    expect(uploadProblem(file('sunum.pptx', 25 * MB), 'document', DEFAULT_LIMITS)).toMatch(/PPTX için sınır 20 MB/)
  })
  test('an empty file is refused and a file inside the limit passes', () => {
    expect(uploadProblem(file('bos.txt', 0), 'document', DEFAULT_LIMITS)).toMatch(/dosya boş/)
    expect(uploadProblem(file('Notlar.PDF', 25 * MB), 'document', DEFAULT_LIMITS)).toBeNull()
  })
  test('per-type limits from the server win over the general fields', () => {
    const limits = { ...DEFAULT_LIMITS, by_type: { pdf: 10 * MB, txt: 2 * MB } }
    expect(limitFor('pdf', limits)).toBe(10 * MB)
    expect(limitFor('pptx', limits)).toBe(DEFAULT_LIMITS.study_file_bytes)
    expect(uploadProblem(file('a.txt', 3 * MB), 'document', limits)).toMatch(/TXT için sınır 2 MB/)
  })
  test('the hint names the PDF limit too', () => {
    expect(sizeHint('document', DEFAULT_LIMITS)).toBe('PDF en fazla 30 MB · PPTX, Word ve TXT en fazla 20 MB')
    expect(sizeHint('video', DEFAULT_LIMITS)).toBe('MP4 / WebM · en fazla 100 MB')
  })
})
