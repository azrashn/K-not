# Alan sözleşmeleri

Backend ile arayüz arasında sonradan eklenen alanların sözleşmesi. Her bölümün bir sahibi vardır; yalnızca sahibi değiştirir.

## V1a · Video iş durumu ve hata

Sahibi: Esra.

Anlatımlı ders videosu hazırlanırken pencerede yalnızca sunucunun bildirdiği gerçek durum gösterilir: sırada, hazırlanıyor (adım adı), bitti, başarısız.
Başarısız işte hangi adımda ve neden durduğu söylenir; geçici bir hataysa aynı iş "Yeniden dene" ile yeniden kuyruğa alınır.
Süre, yüzde ya da kalan zaman tahmini yoktur.

- İş durumu: `GET /courses/:courseId/lesson-videos/:jobId` (mevcut uç).
- Yeniden deneme: `POST /courses/:courseId/lesson-videos/:jobId/retry` (**yeni uç**). Gövde yok.
- Örnek yanıtlar: [`ai-service/tests/contract/lesson_video_job_status_response.json`](../../ai-service/tests/contract/lesson_video_job_status_response.json).
  Arayüz her durum için `cases.<durum>.response` bölümünü alır; `ai_service_job` testler içindir. Veriler uydurmadır.
- Yeni alanlar: iş yanıtında `failedStage`, `retryable`. Öteki alanlar ve anlamları değişmedi.

### İş yanıtı

| Alan | Tip | Anlamı |
|---|---|---|
| `status` | metin | `QUEUED` (sırada), `RUNNING` (hazırlanıyor), `READY` (bitti) ya da `FAILED` (başarısız). |
| `stage` | metin | İşin şu anki adımı: `queued`, `script`, `verify`, `audio`, `video`, `ready`, `failed`. |
| `step`, `steps` | tam sayı | Sunucunun adım sayacı (`steps` = 4). Yüzde değildir; arayüz yüzdeye çevirmez. |
| `code` | metin ya da `null` | Başarısız işin hata kodu (aşağıda). Başarısız değilse `null`. |
| `message` | metin ya da `null` | Hata kodunun Türkçe açıklaması; öğrenciye olduğu gibi gösterilir. Başarısız değilse `null`. |
| `failedStage` **(yeni)** | metin ya da `null` | İşin başarısız olduğu adım: `queued`, `script`, `verify`, `audio` ya da `video`. Yalnızca `FAILED` işte dolu. |
| `retryable` **(yeni)** | mantıksal | `true`: hata kendiliğinden geçebilir, aynı iş yeniden denenebilir. Yalnızca `FAILED` işte `true` olabilir. |

### Adım adları

| `stage` / `failedStage` | Ekranda |
|---|---|
| `queued` | "Sırada" |
| `script` | "Anlatım yazılıyor" |
| `verify` | "Kaynakla doğrulanıyor" |
| `audio` | "Ses" |
| `video` | "Video" |

`src/lib/lesson-video.js` içindeki `STAGES` listesi aynı adları kullanıyor. Başarısız işte "Ses adımında durdu" gibi söylenir.

### Hata kodları

`message` her kod için hazırdır; bilinmeyen kodda "Video hazırlanamadı." gelir.

| Yeniden denenebilir (`retryable: true`) | Yeniden denenemez (`retryable: false`) |
|---|---|
| `TIMEOUT`, `UNAVAILABLE`, `RATE_LIMIT`, `INVALID_OR_UNAVAILABLE_RESPONSE`, `TTS_PROVIDER_FAILED`, `FFMPEG_TIMEOUT`, `RESTARTED`, `INTERNAL_ERROR` | `NO_GROUNDED_NARRATION`, `NO_PAGE_TEXT`, `SOURCE_UNREADABLE`, `MODEL_UNAVAILABLE`, `AUTH`, `TRUNCATED_OUTPUT`, `REQUEST_REJECTED`, `TTS_UNAVAILABLE`, `FFMPEG_UNAVAILABLE`, `FFMPEG_FAILED`, `RENDER_FAILED`, `AUDIO_FORMAT_MISMATCH`, `TOO_MANY_SCENES` |

- Sağdaki hatalar aynı istekle yine aynı biçimde biter: eksik araç, okunamayan sayfa ya da kaynağa dayanmayan anlatım. Bunlarda `message` ne yapılacağını söyler.
- Aynı iş en çok 3 kez yeniden denenir; sonra `retryable` `false` olur.

### Yeniden deneme (`POST …/:jobId/retry`)

- Yeni bir iş açılmaz: **aynı `jobId`** kendi isteğiyle yeniden kuyruğa girer. Saatlik video hakkından düşmez.
- Başarılı yanıt: `202 { "jobId": "…" }`. Ardından iş yanıtı `QUEUED` / `stage: "queued"` / `step: 0` olur, `code`, `message`, `failedStage` `null` olur.
  Arayüz aynı `jobId` ile durumu sormayı sürdürür.

| Durum | Yanıt |
|---|---|
| İş yeniden denenemez (`retryable: false`, bitmemiş iş ya da 3 deneme dolmuş) | 409 `NOT_RETRYABLE`, `error.retryable: false` |
| Kullanıcının hazırlanan başka bir videosu var | 429 `RATE_LIMITED`, `error.message`: "Hazırlanan bir videon var. O bitince yenisini isteyebilirsin." |
| İş yok, başkasının ya da başka dersin | 404 `NOT_FOUND` |
| Video servisi (ai-service) kapalı ya da yanıt vermiyor | 503 `AI_SERVICE_UNAVAILABLE`, Türkçe `error.message`, `error.retryable: true` |
| Anlatımlı video bu kurulumda kapalı | 503 `AI_SERVICE_UNAVAILABLE` |

### Boş ve eksik durumlar

| Durum | Gelen |
|---|---|
| Bu özellikten önce başarısız olmuş iş | `failedStage` `null`, `retryable` `false`. Adım söylenmez; yalnızca yeni istek yolu sunulur. |
| İş başarısız değil | `failedStage` `null`, `retryable` `false`. |
| Durum sorulurken video servisi kapalı | 503 `AI_SERVICE_UNAVAILABLE`, `error.retryable: true`. İş kaybolmadı; servis açılınca aynı `jobId` ile sorulur. |

### Ekranın ihtiyaçları

- `QUEUED`: "Sırada". `RUNNING`: `step/steps` ve adım adı (bugünkü `progressText`). Yüzde, çubuk doluluğu ya da kalan süre yok.
- `FAILED`: `message` ve varsa `failedStage` adımının adı. "Servise ulaşılamıyor" gibi genel bir metin yerine bunlar gösterilir.
- `retryable: true` ise "Yeniden dene" düğmesi `POST …/retry` çağırır ve aynı işi izler.
  `retryable: false` ise "Yeniden dene" gösterilmez; istenirse "Yeni video iste" bugünkü gibi yeni bir istek gönderir.
- 429 yanıtında `error.message` olduğu gibi gösterilir (`useLessonVideo` içindeki `messageOf` bunu yapıyor).
- Renk tek başına durum anlatmaz; başarısız durumun metni de olur.

### Bilinen sınırlar

- Adım, işin son kaydedilen adımıdır. Adım içindeki alt işler (ör. hangi sahnenin sesi) bildirilmez.
- Sunucu yeniden başlarken yarıda kalan iş bir kez kendiliğinden yeniden kuyruğa girer; ikincisinde `RESTARTED` ile başarısız olur.
- Ön yüz API istemcisinde (`src/api/endpoints.js`) yeni uç henüz yok; arayüz ekibi ekler.
