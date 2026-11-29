import { afterEach, describe, expect, test, vi } from 'vitest'

const request = vi.fn()
vi.mock('../../src/api/client', () => ({ request: (...a) => request(...a) }))
const { clearSpeechCache, requestSpeech } = await import('../../src/api/tts')

afterEach(() => { clearSpeechCache(); request.mockReset() })

describe('E2E D6: one /api/tts request per text', () => {
  test('two callers asking for the same text at once share one request', async () => {
    let done
    request.mockReturnValue(new Promise((r) => { done = r }))
    const a = requestSpeech('Merhaba', 'tr'), b = requestSpeech('Merhaba', 'tr')
    done({ url: '/api/tts/audio/k.wav' })
    expect(await a).toEqual({ url: '/api/tts/audio/k.wav' })
    expect(await b).toEqual({ url: '/api/tts/audio/k.wav' })
    expect(request).toHaveBeenCalledTimes(1)
    // A replay shortly after reuses the signed address.
    await requestSpeech('Merhaba', 'tr')
    expect(request).toHaveBeenCalledTimes(1)
  })

  test('one caller giving up does not cancel the request for the other', async () => {
    let done
    request.mockReturnValue(new Promise((r) => { done = r }))
    const ctl = new AbortController()
    const first = requestSpeech('Selam', 'tr', ctl.signal), second = requestSpeech('Selam', 'tr')
    ctl.abort()
    await expect(first).rejects.toMatchObject({ name: 'AbortError' })
    done({ url: '/u.wav' })
    expect(await second).toEqual({ url: '/u.wav' })
    expect(request).toHaveBeenCalledTimes(1)
  })

  test('different texts or languages are separate requests', async () => {
    request.mockResolvedValue({ url: '/x.wav' })
    await Promise.all([requestSpeech('a', 'tr'), requestSpeech('a', 'en'), requestSpeech('b', 'tr')])
    expect(request).toHaveBeenCalledTimes(3)
  })
})
