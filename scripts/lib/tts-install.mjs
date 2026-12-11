// Yerel ses (Piper) kurulumunun saf kısımları: hangi ses dosyaları, nereye. Düzen ai-service/src/knot_rag/tts
// ile aynıdır: <TTS_VOICES_DIR>/<ses>.onnx + <ses>.onnx.json; Türkçe ve İngilizce için ayrı ses.
import path from 'node:path'

export const TR_VOICES = { dfki: 'tr_TR-dfki-medium', fahrettin: 'tr_TR-fahrettin-medium', fettah: 'tr_TR-fettah-medium' }
export const DEFAULT_TR = 'dfki'
export const DEFAULT_EN_VOICE = 'en_US-ryan-medium'
const BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/main'

/** tr_TR-dfki-medium → <base>/tr/tr_TR/dfki/medium/tr_TR-dfki-medium.onnx (+ .onnx.json) */
export function voiceFiles(voice, voicesDir) {
  const parts = String(voice).split('-')
  if (parts.length < 3 || !/^[a-z]{2}_[A-Z]{2}$/.test(parts[0]) || !parts.every((p) => /^[A-Za-z0-9_]+$/.test(p))) {
    throw new Error(`Beklenmeyen ses adı: ${voice}`)
  }
  const [locale, quality] = [parts[0], parts.at(-1)]
  const name = parts.slice(1, -1).join('-')
  const url = `${BASE}/${locale.split('_')[0]}/${locale}/${name}/${quality}/${voice}`
  return [
    { url: `${url}.onnx`, file: path.join(voicesDir, `${voice}.onnx`), minBytes: 5_000_000 },
    { url: `${url}.onnx.json`, file: path.join(voicesDir, `${voice}.onnx.json`), minBytes: 200 },
  ]
}

/** `--voice fettah` / `--voice=fettah` → Türkçe ses adı; bilinmeyen değer hata verir. */
export function parseVoiceArg(argv) {
  const i = argv.findIndex((a) => a === '--voice' || a.startsWith('--voice='))
  const key = i < 0 ? DEFAULT_TR : (argv[i].includes('=') ? argv[i].split('=')[1] : argv[i + 1]) || DEFAULT_TR
  if (!Object.hasOwn(TR_VOICES, key)) throw new Error(`Bilinmeyen ses "${key}". Seçenekler: ${Object.keys(TR_VOICES).join(', ')}`)
  return TR_VOICES[key]
}

/** Göreli TTS_VOICES_DIR, ai-service klasörüne göredir (servis orada çalışır). */
export function resolveVoicesDir(aiDir, configured) {
  const dir = (configured || '').trim() || './piper-voices'
  return path.isAbsolute(dir) ? dir : path.join(aiDir, dir)
}

// --- Ahenk Cep (daha doğal Türkçe ses, CPU) ---------------------------------------------------------------
// Ağırlıklar CC BY 4.0 (atıf: Ahenk Cep, https://github.com/ozguradmin/ahenk-turkish-tts). İndirilen her dosyanın
// sha256'sı burada sabittir; farklı bir içerik (ör. hesap ele geçirilirse) kabul edilmez.
export const AHENK_VOICE = 'ahenk-cep'
const AHENK_BASE = 'https://huggingface.co/ozgurguler/ahenk-cep-tr/resolve/main'
export const AHENK_FILES = [
  { name: 'student.pt', sha256: '020e2d31cb51847a9f06376febbb6ba9329ded7c3084a7fdd4f45adada3f23d3', minBytes: 20_000_000 },
  { name: 'decoder.pt', sha256: '5caeede49ce987a94e31fc8a58bed569e993c820fe6f1c9b301d6c489d3cbbd1', minBytes: 10_000_000 },
  { name: 'ahenk_cep.py', sha256: '01fb2b741b9991888305c9bd9fcadeba1f23025c7a92b738be379f6fcb36b332', minBytes: 1_000 },
]

/** `--engine ahenk` → 'ahenk'; verilmezse 'piper'; bilinmeyen değer hata verir. */
export function parseEngineArg(argv) {
  const i = argv.findIndex((a) => a === '--engine' || a.startsWith('--engine='))
  const key = i < 0 ? 'piper' : (argv[i].includes('=') ? argv[i].split('=')[1] : argv[i + 1]) || 'piper'
  if (key !== 'piper' && key !== 'ahenk') throw new Error(`Bilinmeyen motor "${key}". Seçenekler: piper, ahenk`)
  return key
}

export function ahenkFiles(modelsDir) {
  return AHENK_FILES.map((f) => ({ ...f, url: `${AHENK_BASE}/${f.name}`, file: path.join(modelsDir, f.name) }))
}

/** Göreli TTS_AHENK_DIR, ai-service klasörüne göredir. */
export function resolveAhenkDir(aiDir, configured) {
  const dir = (configured || '').trim() || './models/ahenk-cep'
  return path.isAbsolute(dir) ? dir : path.join(aiDir, dir)
}
