# Alan sözleşmeleri

Backend ile arayüz arasında sonradan eklenen alanların sözleşmesi. Her bölümün bir sahibi vardır; yalnızca sahibi değiştirir.

## V1c · Sahne listesi

Sahibi: Ceren.

Anlatımlı ders videosunun altında gösterilecek sahne listesi: her sahnenin başlığı, kaynak sayfası ve videodaki yeri.

- Nereden gelir: `GET /courses/:courseId/lesson-videos/:jobId/chapters` (mevcut uç, yeni uç yok). Video `READY` olunca çağrılır.
- Örnek yanıt: [`ai-service/tests/contract/lesson_video_chapters_response.json`](../../ai-service/tests/contract/lesson_video_chapters_response.json).
  Arayüz yalnızca `response` bölümünü alır; `old_video.response` eski bir videonun yanıtıdır. Öteki bölümler testler içindir. Veriler uydurmadır.
- Tek yeni alan `title`. Öteki alanlar ve anlamları değişmedi.

### `chapters` (liste)

Sahneler videodaki sırayla gelir.

| Alan | Tip | Anlamı |
|---|---|---|
| `scene` | tam sayı | Videodaki sıra numarası, 1'den başlar (giriş kartı 1'dir). |
| `kind` | metin | `intro` (giriş kartı), `page` (kaynak sayfadan anlatım) ya da `closing` (kapanış kartı). |
| `title` **(yeni)** | metin ya da `null` | Bu sahnede okunan anlatım cümlesi (bir iki cümle olabilir), kısaltılmadan. Yalnızca `page` sahnesinde dolu. |
| `materialId` | metin ya da `null` | Kaynak materyal. Yalnızca `page` sahnesinde dolu. |
| `page` | tam sayı ya da `null` | Kaynak sayfa; sunumda slayt numarası. Yalnızca `page` sahnesinde dolu. |
| `label` | metin | Kaynağın adı ve sayfası: "Örnek ağlar notu · s.4". Girişte boş metin; kapanışta bütün kaynaklar. |
| `startMs`, `endMs` | tam sayı | Sahnenin videodaki yeri, milisaniye. Üretilen sesin gerçek uzunluğundan ölçülür, tahmin değildir. |
| `lineText` | metin ya da `null` | Sayfada vurgulanan satırın kendisi. `null`: bu sahnede satır vurgulanmadı. |

Bir sahnenin `endMs` değeri sonrakinin `startMs` değerine eşittir. Son sahne, iş yanıtındaki `result.durationMs` anında biter.

**Neden `label` değil de yeni alan?** `label` kaynağın adıdır; videodaki kaynak etiketinde ve `chapters.vtt` dosyasında da kullanılır.
Aynı sayfadan gelen sahnelerde `label` aynıdır, sahneleri birbirinden ayırmaz. Anlamını değiştirmek mevcut ekranı bozardı.

### Boş ve eksik durumlar

| Durum | Gelen |
|---|---|
| Bu özellikten önce üretilmiş video | `title` her sahnede `null`; öteki alanlar dolu. Başlık yerine `label` gösterilir. |
| Giriş ve kapanış kartı | `title`, `materialId`, `page` ve `lineText` `null`. Listeye alınmaz. |
| Video hazır değil, yok ya da başkasının | 404 `NOT_FOUND` |
| Video servisi (ai-service) kapalı ya da yanıt vermiyor | 503 `AI_SERVICE_UNAVAILABLE`, Türkçe `error.message`, `error.retryable: true` |

### Ekranın ihtiyaçları

- Listede yalnızca `kind === 'page'` sahneler bulunur (`src/lib/lesson-video.js` içindeki `pageChapters` bunu yapıyor).
- Satırda başlık (`title`, yoksa `label`), kaynak (`label`) ve başlangıç anı bulunur.
- Satıra tıklayınca video `startMs / 1000` saniyesine gider.
- Kaynak bağlantısı kaynak görüntüleyiciyi `materialId` ve `page` ile açar. PPTX materyalde konum `{kind: 'slide', slide: page}`,
  PDF'te `{kind: 'page', page}` olur (`chapterLocation` bunu yapıyor).
- `title` en çok 320 karakterdir. Yer darsa görünüşte kırpılabilir; tamamına ulaşılabilmelidir.
- `title` modelin cümlesidir: düz yazı gösterilir, alıntı bloğuna konmaz. `lineText` kaynaktan gelir, alıntı olabilir.
- Sahnenin yanında "doğrulandı" ya da "kaynakta bulundu" yazılmaz: bu uç doğrulama sonucu taşımaz (V1b).
- Yüzde, puan ya da tahmini süre alanı yoktur; arayüz de hesaplamaz. `title` içinde "%" ancak okunan cümlede varsa bulunur.

### Bilinen sınırlar

- Çok sayfalı videoda sayfa geneli cümlenin sayfası V1b'de düzeltilecek. O zamana kadar böyle bir sahnenin `page`, `materialId` ve `label`
  değerleri asıl dayandığı sayfayı değil, istenen ilk sayfayı gösterebilir. `lineText` bu sahnelerde `null`'dır, ama her `null` bu hata demek değildir.
- Doğrulama durumu ile çıkarılan sahnelerin listesi ve nedeni bu bölümde yoktur; V1b'de ayrıca yazılacak.
  Çıkarılan cümle sayısı bugünkü gibi iş yanıtındaki `result.dropped` alanındadır.
