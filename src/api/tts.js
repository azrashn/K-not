// Adım sesi: POST /api/tts { text, lang: 'tr' | 'en' } → { url }. Aynı metin sunucunun önbelleğinden döner.
// TTS_ENABLED yalnızca varsayılandır: StepBoard sunucudaki sesin kurulu olduğunu /api/tts/status ile öğrenir
// ve sesi o zaman açar (kurulu değilse tahta sessiz modda okuma süresiyle akar).
import { request } from './client'

export const TTS_ENABLED = false

// Aynı metin için aynı anda tek istek (E2E D6: her seslendirmede POST /api/tts iki kez gidiyordu).
// İstek paylaşılır; her çağıran yalnızca kendi beklemesini kendi sinyaliyle bırakabilir, paylaşılan istek
// başka bir bekleyen için sürer. Gelen adres kısa bir süre hatırlanır (imzalı adres süreli olduğu için).
const RECENT_MS = 60_000
const inflight = new Map()
const recent = new Map()

function abortError() {
  const e = new Error('aborted')
  e.name = 'AbortError'
  return e
}

function withSignal(promise, signal) {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(abortError())
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError())
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

/** POST /api/tts, shared between callers asking for the same text at the same time. Returns {url} or null. */
export function requestSpeech(text, lang = 'tr', signal, now = Date.now) {
  const key = `${lang}\n${text}`
  const hit = recent.get(key)
  if (hit && now() - hit.at < RECENT_MS) return withSignal(Promise.resolve(hit.result), signal)
  let shared = inflight.get(key)
  if (!shared) {
    shared = request('POST', '/tts', { body: { text, lang } })
      .then((result) => {
        if (result?.url) recent.set(key, { at: now(), result })
        return result
      })
      .finally(() => inflight.delete(key))
    inflight.set(key, shared)
  }
  return withSignal(shared, signal)
}

/** Tests only. */
export function clearSpeechCache() {
  inflight.clear()
  recent.clear()
}

export async function speak(text, lang = 'tr', signal) {
  const result = await requestSpeech(text, lang, signal)
  return result?.url || null
}

// Tahta için adım sesi getiren fonksiyon; ses kapalıysa null (ses düğmesi de çıkmaz).
export function stepAudioFetcher(lang = 'tr', say = speak, enabled = TTS_ENABLED) {
  if (!enabled) return null
  return async (_index, step) => {
    const url = await say((step.speech || step.board).trim(), lang)
    if (!url) throw new Error('Ses alınamadı')
    return url
  }
}
