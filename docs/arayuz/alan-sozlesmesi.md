# Alan sözleşmeleri

Backend ile arayüz arasında sonradan eklenen alanların sözleşmesi. Her bölümün bir sahibi vardır; yalnızca sahibi değiştirir.

## Ö1 · Cümle bazlı destek

Sahibi: Ceren. `sentence_` öneki Ö1'e ayrılmıştır.

Cevaptaki her cümlenin kaynakla sözcük düzeyinde karşılaştırma sonucu. Bu bir **doğruluk kanıtı değildir**:
cümlenin sözcükleri, sayıları ve olumlu/olumsuz yönü, atıf yaptığı kaynak metinde aranır.

- Örnek yanıt: [`ai-service/tests/contract/explain_sentences_response.json`](../../ai-service/tests/contract/explain_sentences_response.json)
  (`response` bölümü; yanıtın bu sözleşmeyle ilgisiz öteki alanları örnekte yoktur).
- Nereden gelir: `POST /courses/:courseId/knowledge/answers` yanıtı. Kayıtlı sohbette
  (`GET /courses/:courseId/knowledge/conversations/:id`) aynı alanlar `messages[].payload` içindedir.
- Mevcut alanlar (`answer`, `claims`, `support_summary`, ...) değişmedi.

### `sentence_support` (liste)

Cümleler cevaptaki sırayla gelir.

| Alan | Tip | Anlamı |
|---|---|---|
| `start`, `end` | tam sayı | Cümlenin `answer` içindeki yeri; `end` dahil değildir. Unicode **kod noktası** (ADR-016), UTF-16 birimi değil. Sondaki `[1][2]` ve adım numarası (`1. `) aralığın dışındadır. |
| `text` | metin | Cümlenin kendisi. `answer`'ın `[start, end)` dilimiyle birebir aynıdır. |
| `label` | metin | Aşağıdaki beş etiketten biri. |
| `reason` | metin | Etiketin nedeni (aşağıda). |
| `sources` | tam sayı listesi | Cümlenin ait olduğu iddianın atıf numaraları; `evidence[].n` ile eşleşir. |
| `source_refs` | liste | Yalnızca `SUPPORTED` cümlede dolu, öteki etiketlerde `[]`. |

`source_refs` öğesi: `n` (kaynak numarası), `id` (segment kimliği, `evidence[].id`), `material_id`, `kind`
(`PDF`, `PPTX`, `VIDEO`, `TXT`), `location`. Konum: `{kind: "page", page}`, `{kind: "slide", slide, section}`,
`{kind: "video", start_ms, end_ms}` ya da `{kind: "text", section}`; ek alanlar bulunabilir.
Birden çok kaynak varsa cümle, atıf yapılan kaynaklardan **birinin** tek bir cümlesinde/maddesinde geçiyor; hangisi olduğu ayrıca belirtilmez.

JavaScript'te `answer.slice(start, end)` kullanmayın; `𝑛` gibi karakterlerde kayar. Doğrusu:
`Array.from(answer).slice(start, end).join('')` (`src/lib/answer.js` içindeki `cpSlice` de kod noktasıyla keser).

### Etiketler

| `label` | Ne demek | "Bulundu" sayılır mı | Altı çizilir mi |
|---|---|---|---|
| `SUPPORTED` | Cümlenin sözcükleri ve sayıları, atıf yapılan kaynakların tek bir cümlesinde/maddesinde geçiyor. | **Evet** | Hayır |
| `ANCHORED` | **Yalnızca terim eşleşti, cümle doğrulanmadı.** Cevap ile kaynak farklı dilde; yalnızca kısaltmalar, parantez içindeki özgün terimler ve sayılar arandı. Cümlenin söylediği şey yanlış olabilir. | Hayır | Hayır |
| `PARTIAL` | Bir bölümü geçiyor, bir bölümü geçmiyor ya da karşılaştırma yapılamadı; `reason` söyler. | Hayır | Hayır |
| `UNSUPPORTED` | Cümlenin çoğu kaynakta yok ya da olumlu/olumsuz yönü kaynağınkine ters. | Hayır | **Evet** |
| `UNCHECKED` | Cevap ile kaynak farklı dilde ve karşılaştırılacak kısaltma ya da özgün terim yok. Hiçbir sonuç çıkarılamaz. | Hayır | Hayır |

| `reason` | Hangi etiketle | Anlamı |
|---|---|---|
| `WORDS_FOUND_IN_SOURCE` | `SUPPORTED` | Sözcükler kaynakta geçiyor. |
| `TERMS_FOUND_TRANSLATED` | `ANCHORED` | Yalnızca terimler geçiyor. |
| `TERMS_NOT_IN_SOURCE` | `PARTIAL` | Bazı terimler kaynakta yok. |
| `NUMBER_NOT_IN_SOURCE` | `PARTIAL` | Cümledeki bir sayı kaynakta yok. |
| `WRONG_SOURCE_CITED` | `PARTIAL` | Atıf yapılan kaynakta yok, aynı cevabın başka bir kaynağında var. |
| `WORDS_IN_SEPARATE_SENTENCES` | `PARTIAL` | Sözcükler kaynakta var ama tek bir cümlede ya da maddede değil. |
| `TOO_SHORT_TO_CHECK` | `PARTIAL` | Karşılaştırılamayacak kadar kısa. |
| `LOW_COVERAGE` | `UNSUPPORTED` | Sözcüklerin çoğu kaynakta yok. |
| `NEGATION_MISMATCH` | `UNSUPPORTED` | Olumlu/olumsuz yönü kaynağınkine ters. |
| `DIFFERENT_LANGUAGE` | `UNCHECKED` | Dil farklı, karşılaştırılamadı. |

Tanınmayan bir `label` ya da `reason` gelirse cümle işaretsiz, düz metin olarak gösterilir.

### `sentence_support_summary` (nesne)

Yalnızca sayım. Yüzde, oran ya da puan yoktur; arayüz de hesaplamaz.

| Alan | Anlamı |
|---|---|
| `total` | Listedeki cümle sayısı. |
| `found` | `SUPPORTED` cümle sayısı. |
| `not_compared` | Karşılaştırılamayan cümleler: `ANCHORED`, `UNCHECKED` ve `TOO_SHORT_TO_CHECK` nedenli `PARTIAL`. |

`total - found - not_compared`, kısmen geçen ya da kaynakta bulunamayan cümlelerin sayısıdır; tamamına "bulunamadı" denmez.

### Boş ve eksik durumlar

| Durum | Gelen |
|---|---|
| Bu özellikten önce kaydedilmiş mesaj | İki alan da **yok** |
| Model cevabı olmayan yanıt (`SOURCE_EXCERPTS`, `NO_EVIDENCE`, `GUIDANCE`, `CLARIFICATION`, `MODE_NOT_SATISFIED`, ...) | İki alan da **yok** |
| Kaynağı kaldırılmış mesaj (`SOURCE_REMOVED`) | İki alan da **yok** |
| Cevapta cümle sayılacak metin yok (ör. yalnızca kod bloğu) | `[]` ve `{total: 0, found: 0, not_compared: 0}` |

Alan yoksa ya da liste boşsa cevap bugünkü gibi gösterilir; özet satırı çizilmez. Kod bloklarının (```` ``` ````) içi cümle sayılmaz.

### Ekranın ihtiyaçları

- Yalnızca `UNSUPPORTED` cümlenin altı çizilir. Renk: uyarı token'ı `--color-gevesek`; sabit hex yok. Kırmızı (`--color-kopuk`) kullanılmaz.
- Cümlenin yanında küçük "kaynakta bulunamadı" notu bulunur; renk tek başına anlam taşımaz.
- Ekran okuyucu için işarette `aria-label="kaynakta bulunamadı"` bulunur; cümlenin kendi metni de okunmaya devam etmelidir.
- Cevabın altında özet satırı: "5 cümleden 3'ü kaynakta bulundu." `not_compared > 0` ise devamı: "1 cümle karşılaştırılamadı."
  Bu ikinci bilgi atlanmamalı: kaynağı İngilizce olan Türkçe cevapta `found` çoğu zaman 0'dır ve bu, cevabın yanlış olduğunu göstermez.
- `ANCHORED` için "bulundu", "doğrulandı" ya da benzeri bir ifade kullanılmaz.
- Alıntı bloğu yalnızca kaynaktan gelen metin içindir. Buradaki cümleler modelin cümleleridir; `SUPPORTED` olsa da düz yazı kalır.
- Cevap `RichText` ile kod ve formül biçimlendirmesinden geçer. Konumlar ham `answer` içindir; işaretleme biçimlendirmeden önceki metne göre yapılmalıdır.
- `WORDS_IN_SEPARATE_SENTENCES` nedenli cümlenin altı çizilmez ve "bulundu" sayılmaz.
- Bugünkü `ClaimSupport` bileşeni (iddia bazlı `claims[].support` alanını gösterir) bu nedeni tanımıyor; tanınmayan neden kuralına göre işaretsiz gösterilmelidir.

### Bilinen sınırlar

- Kaynağın tek bir cümlesi iki konuyu birden anlatıyorsa, konuları karıştıran bir cümle yine `SUPPORTED` olabilir.
- Noktalamasız metinde (ör. video dökümü) cümle sınırı bulunamaz; "tek cümle" satırlara göre belirlenir ve birkaç cümlelik bir parça olabilir.
- İki kaynak cümlesine yayılan doğru ifadeler de `PARTIAL` olur.
- Madde, tek konu adlandıran başlığının sözcüklerini koşullu olarak kullanabilir; "tek madde" bu durumda başlığı da kapsar.
- Hiçbir kaynakta geçmeyen tek bir sözcük, başka ifade sayılıp `SUPPORTED` içinde kalabilir.
- `ANCHORED` uydurma bir cümlede de çıkabilir; tek bir kısaltmanın kaynakta geçmesi yeter.
- Bu yüzden ekranda "doğrulandı" denmez; "kaynakta bulundu" yalnızca sözcüklerin bulunduğunu söyler.

## V1b/V1c · Sahne listesi ve doğrulama

Sahibi: Ceren.

Anlatımlı ders videosunun altında gösterilecek sahne listesi: her sahnenin başlığı, kaynak sayfası, doğrulama sonucu ve videodaki yeri.
Kaynaktaki tek bir sayfanın taşımadığı cümle videoya girmez; kaç cümlenin çıkarıldığı söylenir.

- Sahneler: `GET /courses/:courseId/lesson-videos/:jobId/chapters` (mevcut uç, yeni uç yok). Video `READY` olunca çağrılır.
- Çıkarılan cümle sayıları: `GET /courses/:courseId/lesson-videos/:jobId` yanıtındaki `result`.
- Örnek yanıt: [`ai-service/tests/contract/lesson_video_chapters_response.json`](../../ai-service/tests/contract/lesson_video_chapters_response.json).
  Arayüz sahneler için `response`, sayılar için `job_result.response` bölümünü alır; `old_video.response` eski bir videonun yanıtıdır. Öteki bölümler testler içindir. Veriler uydurmadır.
- Yeni alanlar: sahnede `title`, `supportLabel`, `supportReason`, `region`; iş yanıtında `result.droppedReasons`. Öteki alanlar ve anlamları değişmedi.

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
| `lineText` | metin ya da `null` | Anlatımın işaret ettiği kaynak satırın kendisi. `null`: satır seçilmedi. Videoda çerçevelenen alan `region` alanındadır. |
| `supportLabel` **(yeni)** | metin ya da `null` | Cümlenin `page` sayfasıyla karşılaştırma sonucu: `SUPPORTED` ya da `ANCHORED`. Yalnızca `page` sahnesinde dolu. |
| `supportReason` **(yeni)** | metin ya da `null` | Etiketin nedeni: `WORDS_FOUND_IN_SOURCE` ya da `TERMS_FOUND_TRANSLATED`. Yalnızca `page` sahnesinde dolu. |
| `region` **(yeni)** | nesne ya da `null` | Sayfanın videoda çerçevelenen yeri (aşağıda). Yalnızca `page` sahnesinde dolu. |

Bir sahnenin `endMs` değeri sonrakinin `startMs` değerine eşittir. Son sahne, iş yanıtındaki `result.durationMs` anında biter.

### Doğrulama etiketi

| `supportLabel` | Anlamı | Ekranda |
|---|---|---|
| `SUPPORTED` | Cümlenin sözcükleri, sayıları ve olumsuzluğu bu sayfada bulundu. | "Kaynakta bulundu" |
| `ANCHORED` | Cümle ile sayfa farklı dilde; **yalnızca terim eşleşti** (kısaltma ya da parantez içindeki özgün terim). Cümlenin tamamı karşılaştırılmadı. | "Yalnızca terim eşleşti" |
| `null` | Eski video ya da giriş/kapanış kartı: sonuç kaydedilmemiş. | Etiket gösterilmez |

- **Yalnızca `SUPPORTED` "kaynakta bulundu" sayılır.** Bu bir sözcük karşılaştırmasıdır, doğruluk kanıtı değildir; hiçbir sahnede "doğrulandı" denmez.
- Cümle her sayfayla ayrı ayrı karşılaştırılır; `page`, `materialId` ve `label` onu tek başına taşıyan sayfadır.
- Farklı dildeki cümle gerekirse sayfanın diline çevrilip karşılaştırılır. O zaman `SUPPORTED` çevirinin sonucudur; okunan cümle özgün hâlidir.

### Slayt bölgesi (`region`)

```json
{ "kind": "REGION", "boxes": [[47.0, 97.0, 603.0, 123.0]], "reason": null }
```

- `kind`: `REGION` (cümleyi tek başına taşıyan yer bulundu ve kutu yeniden okunarak denetlendi) ya da `FULL_PAGE` (böyle bir yer gösterilemedi; sayfa gösterilir).
- `boxes`: videoda çerçevelenen dikdörtgenler, `[x0, y0, x1, y1]`, PDF noktası (sol üst köşeden), 2 ondalık. Tablo satırında başlık ve satır iki ayrı kutudur.
  `FULL_PAGE` sahnesinde anlatımın işaret ettiği satır ya da eşit iki yer bulunur; hiçbiri yoksa `[]`.
- `reason`: `REGION` için `null`. `FULL_PAGE` için:

| `reason` | Anlamı |
|---|---|
| `NO_CARRYING_REGION` | Hiçbir satır, komşu satır grubu ya da tablo satırı cümleyi tek başına taşımıyor. |
| `AMBIGUOUS_REGION` | Aynı bilgi birden çok yerde; hepsi çerçevelenir. |
| `REREAD_MISMATCH` | Kutu yeniden okununca aynı metin çıkmadı. |
| `REREAD_FAILED` | Kutu yeniden okunamadı. |
| `SCALE_MISMATCH` | Sayfa görüntüsünün ölçüsü koordinatlarla uyuşmuyor (ör. döndürülmüş sayfa); çerçeve çizilmez, `boxes` boştur. |

- **Tablolu sayfada** (en az 3 sütun ve 3 satır; ya da aşağıdaki iki sütun koşulları) bölgesi denetlenemeyen cümle videoya **girmez**; `TABLE_REGION_NOT_FOUND` nedeniyle `dropped` sayısına eklenir.
  Bu neden `region.reason` içinde görünmez. Ölçek uyuşmazlığı ayrıdır: metin denetlenmiş ama çizilemiyorsa sahne `SCALE_MISMATCH` ile gösterilir.
- **OCR kapalı.** Bölge yalnızca sayfanın metin katmanından bulunur; taranmış sayfada ve şekil/görsel içinde bölge seçilmez.
- `region` doğruluk kanıtı değildir: sözcüklerin sayfanın neresinde bulunduğunu gösterir. Puan ya da güven değeri yoktur.

### Çıkarılan cümleler (iş yanıtı, `result`)

| Alan | Tip | Anlamı |
|---|---|---|
| `dropped` | tam sayı | Kaynakla doğrulanamadığı için çıkarılan cümle sayısı. Anlamı değişmedi; uzunluktan elenenleri **saymaz**. |
| `droppedReasons` **(yeni)** | nesne ya da `null` | Neden → cümle sayısı. Hiç elenen yoksa `{}`; eski videoda `null`. |

`droppedReasons` iki ayrı grup taşır:

| Grup | Nedenler | Ekranda |
|---|---|---|
| Doğrulama (toplamı `dropped`) | `WORDS_IN_SEPARATE_SENTENCES`, `TERMS_NOT_IN_SOURCE`, `NUMBER_NOT_IN_SOURCE`, `LOW_COVERAGE`, `NEGATION_MISMATCH`, `TOO_SHORT_TO_CHECK`, `DIFFERENT_LANGUAGE`, `TABLE_REGION_NOT_FOUND` | "N cümle kaynakla doğrulanamadığı için çıkarıldı." N = `dropped` |
| Uzunluk (`dropped` içinde değil) | `SENTENCE_TOO_SHORT` (8 karakterden kısa), `SENTENCE_TOO_LONG` (320 karakterden uzun) | "M cümle uzunluk sınırı dışında kaldığı için kullanılmadı." M = bu iki nedenin toplamı |

- `TOO_SHORT_TO_CHECK` bir doğrulama kararıdır: cümlede karşılaştırmaya yetecek kadar sözcük yok. `SENTENCE_TOO_SHORT` ile karıştırılmaz.
- `WORDS_IN_SEPARATE_SENTENCES`: sözcükler kaynakta var, ama tek bir cümlede ya da tek bir sayfada değil.
- `TABLE_REGION_NOT_FOUND`: cümle sayfada bulundu, ama tablolu sayfada tek bir bölgede denetlenemedi.
- Cümle bir satıra işaret ediyorsa neden o sayfaya göredir; `TERMS_NOT_IN_SOURCE` sözcüğün başka bir sayfada bulunmadığı anlamına gelmez.
- Çıkarılan cümlenin metni gönderilmez: doğrulanmamış model metnidir.

**Neden `label` değil de yeni alan?** `label` kaynağın adıdır; videodaki kaynak etiketinde ve `chapters.vtt` dosyasında da kullanılır.
Aynı sayfadan gelen sahnelerde `label` aynıdır, sahneleri birbirinden ayırmaz. Anlamını değiştirmek mevcut ekranı bozardı.

### Boş ve eksik durumlar

| Durum | Gelen |
|---|---|
| Bu özellikten önce üretilmiş video | `title`, `supportLabel` ve `supportReason` her sahnede `null`, `droppedReasons` `null`; öteki alanlar dolu. Başlık yerine `label` gösterilir, etiket gösterilmez. |
| `title` dolu, etiketler `null` | V1b'den önce üretilmiş video. Etiket gösterilmez. |
| Bölge seçiminden önce üretilmiş video | `region` her sahnede `null`; öteki alanlar dolu. |
| Giriş ve kapanış kartı | `title`, `materialId`, `page`, `lineText`, `supportLabel`, `supportReason` ve `region` `null`. Listeye alınmaz. |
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
- Sahnenin yanında etiket yukarıdaki tabloya göre yazılır; renk tek başına kullanılmaz. Bilinmeyen bir etiket gelirse "kaynakta bulundu" yazılmaz.
- `dropped` 0 ise doğrulama satırı, M 0 ise uzunluk satırı gösterilmez. İki sayı toplanıp tek cümlede söylenmez.
- Yüzde, puan ya da tahmini süre alanı yoktur; arayüz de hesaplamaz. `title` içinde "%" ancak okunan cümlede varsa bulunur.

### Bilinen sınırlar

- V1b'den önce üretilmiş çok sayfalı videolarda sayfa geneli cümlenin `page`, `materialId` ve `label` değerleri asıl dayandığı sayfayı değil,
  istenen ilk sayfayı gösterebilir. Yeni videolarda düzeltildi; aynı istek yeniden yapılırsa video yeniden üretilir.
- Aynı terim birden çok sayfada geçiyorsa `ANCHORED` sahne bunların ilkine bağlanır.
- Kapanış kartı bir sayfaya bağlı değildir ve etiket taşımaz; cümlesi kaynakta bulunamazsa hazır bir kapanış okunur.
- Bölge seçimi gerçek ders slaytı ve model anlatımıyla ölçülmedi.
- Bilgisi ayrı hücrelere bölünmüş tablo satırı, bölge aramasından önceki sözcük karşılaştırmasında elenebilir (`WORDS_IN_SEPARATE_SENTENCES` ya da `NUMBER_NOT_IN_SOURCE`).
- İki sütunlu düzen yalnızca şu koşulların **hepsi** sağlanınca tablo sayılır: aynı yükseklikte tam 2 hücreli en az 3 ardışık satır; sol hücrelerin başlangıç x'leri birbirine, sağ hücrelerinki birbirine en çok 6 pt uzakta; ve ya tüm sol hücreler en çok 4 sözcük ya da ilk satır başlıktır (her hücre en çok 3 sözcük). İki sütunlu düz metin (gazete düzeni) tablo sayılmaz.
- Başlıksız ve sol hücreleri uzun iki sütunlu tablo tablo sayılmaz; üç sütunlu düz metin tablo sanılabilir.

## V1a · Video iş durumu ve hata

Sahibi: Esra.

Anlatımlı ders videosu hazırlanırken pencerede yalnızca sunucunun bildirdiği gerçek durum gösterilir: sırada, hazırlanıyor (adım adı), bitti, başarısız.
Başarısız işte hangi adımda ve neden durduğu söylenir; geçici bir hataysa aynı iş "Yeniden dene" ile yeniden kuyruğa alınır.
Süre, yüzde ya da kalan zaman tahmini yoktur.

- İş durumu: `GET /courses/:courseId/lesson-videos/:jobId` (mevcut uç).
- Yeniden deneme: `POST /courses/:courseId/lesson-videos/:jobId/retry` (**yeni uç**). Gövde yok.
- Örnek yanıtlar: [`ai-service/tests/contract/lesson_video_job_status_response.json`](../../ai-service/tests/contract/lesson_video_job_status_response.json).
  Arayüz her durum için `cases.<durum>.response` bölümünü alır; `ai_service_job` testler içindir. Veriler uydurmadır.
- Yeni alanlar: iş yanıtında `failedStage`, `retryable`; önceki videolar listesinde `available`, `reason`. Öteki alanlar ve anlamları değişmedi.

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

### Önceki videolar listesi (`GET /courses/:courseId/lesson-videos`)

Boş liste iki ayrı şey olabilir: hiç video yok ya da liste okunamadı. Yanıta iki alan eklendi; `videos` aynı kaldı.

| Alan | Tip | Anlamı |
|---|---|---|
| `videos` | liste | Değişmedi. |
| `available` **(yeni)** | mantıksal | `true`: liste okundu; `videos` boşsa gerçekten video yok. `false`: liste okunamadı; `videos` boş gelir ama bu "video yok" demek değildir. |
| `reason` **(yeni)** | metin ya da `null` | `available: false` olduğunda neden: `DISABLED` (bu kurulumda kapalı), `URL_SECRET_MISSING` (sunucu ayarı eksik), `AI_SERVICE_UNREACHABLE` (video servisine ulaşılamadı). Aksi hâlde `null`. |

Bu üç kodun Türkçe metni ön yüzde zaten var (`src/lib/lesson-video.js` içindeki `REASON_TEXT`).

### Ekranın ihtiyaçları

- `QUEUED`: "Sırada". `RUNNING`: `step/steps` ve adım adı (bugünkü `progressText`). Yüzde, çubuk doluluğu ya da kalan süre yok.
- `FAILED`: `message` ve varsa `failedStage` adımının adı. "Servise ulaşılamıyor" gibi genel bir metin yerine bunlar gösterilir.
- `retryable: true` ise "Yeniden dene" düğmesi `POST …/retry` çağırır ve aynı işi izler.
  `retryable: false` ise "Yeniden dene" gösterilmez; istenirse "Yeni video iste" bugünkü gibi yeni bir istek gönderir.
- 429 yanıtında `error.message` olduğu gibi gösterilir (`useLessonVideo` içindeki `messageOf` bunu yapıyor).
- Renk tek başına durum anlatmaz; başarısız durumun metni de olur.
- Önceki videolar listesinde `available: false` ise "Önceki videon yok" denmez; `REASON_TEXT[reason]` gösterilir.

### Bilinen sınırlar

- Adım, işin son kaydedilen adımıdır. Adım içindeki alt işler (ör. hangi sahnenin sesi) bildirilmez.
- Sunucu yeniden başlarken yarıda kalan iş bir kez kendiliğinden yeniden kuyruğa girer; ikincisinde `RESTARTED` ile başarısız olur.
- Ön yüz API istemcisinde (`src/api/endpoints.js`) yeni uç henüz yok; arayüz ekibi ekler.

## Ö2 · "Bu kaynağı neden buldum"

Sahibi: Esra.

Cevabın altında katlanır bir tablo: her kaynak için aramanın kelime ve anlam sıralamasında kaçıncı olduğu ve sorudaki hangi kelimeleri içerdiği.
Puan gösterilmez; yalnızca aramanın kaydettiği sıra numaraları ve kelimeler.

- Uç: soru-cevap yanıtı (mevcut uç, yeni uç yok). Alan, yanıttaki `evidence` listesinin her öğesindedir. Kayıtlı sohbet geçmişinde de aynen saklanır.
- Örnek yanıt: [`ai-service/tests/contract/why_found_evidence.json`](../../ai-service/tests/contract/why_found_evidence.json).
  Arayüz `evidence` bölümünü alır; `input` testler içindir. Veriler uydurmadır.
- Yeni alan: kaynakta `why_found`. Öteki alanlar ve anlamları değişmedi.

### `why_found` (nesne ya da `null`)

```json
{ "keyword_rank": 1, "semantic_rank": 2, "candidates": 4, "shared_terms": ["TCP", "kaybolan", "segmentleri"] }
```

| Alan | Tip | Anlamı |
|---|---|---|
| `keyword_rank` | tam sayı | Adaylar arasında, sorunun kelimelerinden kaçını içerdiğine göre sırası. 1 en çok. |
| `semantic_rank` | tam sayı ya da `null` | Anlam benzerliği ölçülen adaylar arasında sırası. 1 en yakın. `null`: bu kaynak yalnızca kelime aramasıyla bulundu, benzerliği ölçülmedi. |
| `candidates` | tam sayı | İki sıranın sayıldığı aday sayısı. |
| `shared_terms` | metin listesi | Sorunun, kaynakta geçen kelimeleri; öğrencinin yazdığı biçimde, soru sırasıyla, en çok 6. Boş olabilir (aşağıda). |

- Eşit olanlar aynı sırayı paylaşır, sonraki sıra atlanır: 1, 2, 2, 4.
- Kelimeler kökünden eşlenir: soruda "segmentleri" yazıyorsa kaynakta "segment" geçmesi yeter. Gösterilen kelime sorudakidir, kaynaktaki değil.
- **Bu sıralar cevaptaki kaynak sırası değildir.** Cevaptaki sıra; açık sayfa, video anı, yeniden sıralama, tekrar eden metin ve materyal çeşitliliğiyle de belirlenir.
  Bu yüzden 2. sıradaki kaynakta `keyword_rank: 3` görmek normaldir.
- Sıra bir doğruluk ya da güven ölçüsü değildir: kaynağın aramada nasıl öne çıktığını gösterir.

### `null` olduğu durumlar

| Durum | Gelen |
|---|---|
| Kaynağı arama bulmadı; öğrenci seçti ya da açık sayfa/video anı olarak geldi ve soruyla kelime ortaklığı yok | `why_found: null` |
| Bu özellikten önce kaydedilmiş sohbet mesajı | Alan hiç yok |
| Kaynak bulunamadı (boş cevap) | `evidence` boş |

Açık sayfa ya da öğrencinin seçtiği kaynak soruyla kelime paylaşıyorsa arama onu da bulmuş olur; o zaman `why_found` doludur.

### Ekranın ihtiyaçları

- Cevabın altında "Neden bu kaynak?" bağlantısı, varsayılan kapalı; klavyeyle açılır.
- Hiçbir kaynakta `why_found` yoksa ya da hepsi `null` ise bağlantı ve panel **hiç gösterilmez** (boş tablo yok).
  Bazı kaynaklarda `null` ise o satır "Arama bulmadı; sen seçtin ya da açık sayfaydı" gibi söylenir.
- Satır önerisi: kaynak adı · "Kelime: 1. / 4" · "Anlam: 2. / 4" (`semantic_rank` `null` ise "Anlam: ölçülmedi") · ortak kelimeler.
- `shared_terms` boşsa "Ortak kelime: yok" yazılır. Bu, eşleşmenin açık sayfanın metninden geldiği durumdur (aşağıda).
- Kaynaktaki `rank_score`, `similarity`, `rerank` gibi ham puanlar gösterilmez; yüzde hesaplanmaz.

### Bilinen sınırlar

- Soru "burada", "bu sayfa" gibi açık sayfaya işaret ediyorsa arama, sorunun yanına açık sayfanın metnini de ekler.
  O zaman `keyword_rank` bu metnin kelimelerini de sayar; `shared_terms` ise yalnızca sorunun kelimelerini gösterir.
- Aday sayısı aramanın bulduğu, ders ve materyal kapsamındaki parçalardır; konu kelimesi içermeyen parçalar aday sayılmaz.
- Backend `evidence` öğelerini olduğu gibi geçirir; bu yüzden backend kodunda değişiklik yoktur.

## V1d · Ses seçimi ve önizleme

Sahibi: Esra.

Öğrenci video istemeden önce sesi seçer: kurulumun **standart** sesi ya da **Ahenk Cep** (yerel, Türkçe kadın sesi).
Seçmeden önce her sesin yaklaşık 5 saniyelik örneğini dinleyebilir. Okunuş sözlüğü yalnızca koddan güncellenir; kullanıcı düzenlemez.

- Ses listesi: `GET /courses/:courseId/lesson-videos/status?lang=tr` yanıtındaki **yeni** `voices` alanı.
- Video isteği: `POST /courses/:courseId/lesson-videos` gövdesinde **yeni**, isteğe bağlı `voice` alanı.
- Önizleme: `POST /courses/:courseId/lesson-videos/voice-preview` (**yeni uç**).
- Örnek yanıtlar: [`ai-service/tests/contract/lesson_video_voices_response.json`](../../ai-service/tests/contract/lesson_video_voices_response.json).
  Arayüz `response` bölümlerini alır; `ai_service` testler içindir. Veriler uydurmadır.
- Öteki alanlar ve anlamları değişmedi; `voice` gönderilmezse eskisi gibi standart ses kullanılır.

### `voices` (liste)

| Alan | Tip | Anlamı |
|---|---|---|
| `id` | metin | `standard` ya da `ahenk-cep`. İstek ve önizlemede bu değer gönderilir. |
| `available` | mantıksal | Bu kurulumda ve bu dilde şu an seçilebilir mi. `ahenk-cep` İngilizcede hep `false`. |
| `langs` | metin listesi | Sesin okuduğu diller. `ahenk-cep`: yalnızca `tr`. |
| `credit` | metin ya da `null` | Gösterilmesi gereken lisans notu. `ahenk-cep` için "Ahenk Cep, Ahenk, CC BY 4.0". |

### Ses seçimi (`voice`)

- `standard`: kurulumun ayarlı sesi (bugünkü davranış).
- `ahenk-cep`: Türkçe cümleleri Ahenk Cep okur; İngilizce cümleleri yine Piper'ın İngilizce sesi okur. Dış servis çağrılmaz.
- **Başka ses, başka video:** ses önbellek anahtarına girer; aynı sayfa başka sesle istenince video yeniden üretilir, eskisi verilmez.
- Hangi sesin okuduğu ai-service'te videonun kaydında (`meta.voice`) tutulur; backend iş yanıtında henüz göstermez. Ekran, istekte seçilen sesi kendisi hatırlar.

| Durum | Yanıt |
|---|---|
| `voice` bilinmeyen bir değer | 422 `VALIDATION_ERROR` |
| `ahenk-cep` seçildi ama bu kurulumda yüklü değil | 503 `AI_SERVICE_UNAVAILABLE`, `error.message`: "Ahenk Cep sesi bu kurulumda yüklü değil.", `error.details.reason`: `AHENK_MISSING` |

### Önizleme (`POST …/voice-preview`)

Gövde: `{ "voice": "standard" | "ahenk-cep", "lang": "tr" | "en" }` (`lang` verilmezse `tr`).

```json
{ "url": "/api/tts/audio/<anahtar>.wav?exp=…&sig=…", "durationMs": 4800, "voice": { "provider": "piper", "voice": "ahenk-cep" } }
```

- `url`: imzalı, 24 saat geçerli ses bağlantısı; tahta sesinin kullandığı `/api/tts/audio` yoluyla aynı. `<audio src>` ile çalınır.
- `durationMs`: örneğin gerçek uzunluğu (ölçülür). Örnek cümle sabittir; aynı ses ikinci kez sentezlenmez, önbellekten gelir.
- Kullanıcı başına dakikada en çok 20 önizleme.

| Durum | Yanıt |
|---|---|
| `ahenk-cep` ile `lang: "en"` | 422 `VALIDATION_ERROR`, "Bu ses yalnızca Türkçe okuyor." |
| `ahenk-cep` yüklü değil | 503, "Ahenk Cep sesi bu kurulumda yüklü değil." (`reason: AHENK_MISSING`) |
| Standart ses hazır değil (ör. Piper yok) | 503, "Ses örneği şu anda hazırlanamıyor." (`reason`: durum ucundaki `reasons` kodlarıyla aynı) |
| Video servisi kapalı | 503 `AI_SERVICE_UNAVAILABLE`, `error.retryable: true` |

### Ekranın ihtiyaçları

- Video penceresinde ses seçimi; `available: false` olan ses seçilemez ve nedeni söylenir. Varsayılan `standard`.
- Her sesin yanında "Dinle" (önizleme). Ses sentetiktir: "Yapay zekâ sesi" olarak etiketlenir.
- `credit` doluysa sesin yanında ya da altında gösterilir.
- Ses değişince yeni video istenir; arayüz eski videoyu "aynı video" diye göstermez.

### Bilinen sınırlar

- Ahenk Cep kurulumda ayrıca yüklenir (`npm run tts:install -- --engine ahenk`); yüklü değilse yalnızca standart ses seçilebilir.
- Ahenk Cep ile ilk video daha yavaş başlar: model ilk cümlede belleğe yüklenir.
- Düzeltme: 22050 Hz dışındaki sesler (Ahenk Cep 48000 Hz, Gemini 24000 Hz) giriş kartının sessizliğiyle birleşemiyor ve `AUDIO_FORMAT_MISMATCH` ile video üretilemiyordu. Sessizlik artık sesin biçiminde yazılıyor; Piper'la üretilen videolar bayt bayt aynı kaldı.

## Ö3 · Kaynak başına bağlam: tam metin / yalnız özet / hariç

Sahibi: Esra.

Öğrenci soru sormadan önce her dosya için bir seçim yapar: **tam metin** (dosyanın tamamı aranır), **yalnız özet** (yalnızca dosyanın doğrulanmış özetinin alıntı yaptığı sayfalar aranır) ya da **hariç** (dosyaya bakılmaz).
Seçim oturumluktur: tarayıcıda tutulur, sunucuda saklanmaz (yeni tablo yok).

- Uç: soru-cevap isteği (mevcut uç, yeni uç yok). İstekteki `scope` nesnesine **yeni**, isteğe bağlı `summary_only_ids` alanı.
- Yanıtta: `retrieval.searched` öğelerine **yeni** `mode` alanı.
- Örnek: [`ai-service/tests/contract/summary_scope_example.json`](../../ai-service/tests/contract/summary_scope_example.json).
  Arayüz `request_scope`, `retrieval_searched` ve `summary_failed_error` bölümlerini kullanır; `search_body` testler içindir. Veriler uydurmadır.
- Öteki alanlar ve anlamları değişmedi; `summary_only_ids` gönderilmezse her şey eskisi gibidir.

### İstek (`scope`)

```json
{ "mode": "selected", "material_ids": ["pdf_a", "file_b", "video_c"], "summary_only_ids": ["file_b"] }
```

| Seçim | Nasıl gönderilir |
|---|---|
| tam metin | `material_ids` içinde, `summary_only_ids` içinde değil |
| yalnız özet | hem `material_ids` hem `summary_only_ids` içinde |
| hariç | `material_ids` içinde değil |

- `summary_only_ids`: en çok 20 dosya kimliği; her biri aranan dosyalardan biri olmalı (`mode: "course"` ise dersin hazır dosyalarından biri).
- Hiç dosya seçili değilse (`material_ids` boş) mevcut kural geçerli: 422 "Arama için en az bir kaynak seçin." Ekran bu durumda soru kutusunu kapatır ve bu cümleyi gösterir.
- "Yalnızca izlediklerim" (`watched_only`) ile birlikte kullanılamaz.

### "Yalnız özet" nasıl çalışır

1. Dosyanın özeti, "Özetle" özelliğiyle aynı yoldan yapay zekâya çıkarttırılır. Her özet maddesi dosyadan birebir alıntıyla denetlenir; alıntısı tutmayan madde atılır.
2. Arama o dosyada **yalnızca bu alıntıların geçtiği sayfalara** bakar. Öteki dosyalar seçimlerine göre aranır.
3. Özet sunucunun hafızasında dosya sürümü başına tutulur (6 saat): o dosyayla ilk soruda özet hazırlanırken 30 sn – 2 dk beklenebilir, sonrakiler beklemez. Dosya değişirse ya da sunucu yeniden başlarsa özet bir kez daha üretilir.
4. **Tahmin yok:** özet çıkarılamazsa "önemli sayfaları sayarak seçme" yedeğine geçilmez; soru açık bir hatayla biter (aşağıda).

### Yanıt (`retrieval.searched`)

| Alan | Tip | Anlamı |
|---|---|---|
| `id`, `kind`, `title` | metin | Değişmedi. |
| `mode` **(yeni)** | metin | `FULL` (tam metin) ya da `SUMMARY_ONLY` (yalnız özet). "Hariç" dosyalar listede yoktur. |

"3 / 7 kaynak kullanıyor" satırı: 3 = `retrieval.searched` uzunluğu, 7 = dersin dosya sayısı. Ekran bunu kendi seçiminden de hesaplayabilir.

### Hatalar

| Durum | Yanıt |
|---|---|
| Özet doğrulamadan geçmedi | 502 `GENERATION_FAILED`, `retryable: true` |
| Model zamanında yanıt vermedi | 504 `PROVIDER_TIMEOUT`, `retryable: true` |
| Model servisine ulaşılamadı | 503 `AI_SERVICE_UNAVAILABLE`, `retryable: true` |
| Dosyada özetlenecek metin yok / model doğrulanabilir özet çıkaramadı | 422 `VALIDATION_ERROR`, `retryable: false` |
| `summary_only_ids` aranmayan bir dosyayı gösteriyor ya da `watched_only` ile birlikte | 422 `VALIDATION_ERROR` |

Özet hatalarının hepsinde `error.details` = `{ "material_id": "…", "reason": "SUMMARY_FAILED" }` ve `error.message` dosyanın adını ve ne yapılacağını söyler:
"“Örnek slayt” dosyasının özeti çıkarılamadı: … Bu dosya için “tam metin” ya da “hariç” seçebilirsin." Hata olduğunda arama yapılmaz, cevap üretilmez.

### Ekranın ihtiyaçları

- Her dosya kartında tek ikon, üç durum: tam metin · yalnız özet · hariç. Liste başında "tümünü seç". Seçim tarayıcıda tutulur.
- Hiç dosya seçili değilse soru kutusu kapalı ve nedeni yazılı.
- "Yalnız özet" ilk soruda bekleme yaratabilir: bekleme göstergesi süre ya da yüzde tahmin etmez.
- `SUMMARY_FAILED` hatasında `material_id` olan dosyanın kartı işaretlenir ve mesaj olduğu gibi gösterilir.

### Bilinen sınırlar

- "Özetle" özelliği gibi, yapay zekâ özeti dosyanın tamamından değil, en çok 10 sayfasından yazar (bu sayfaları "Özetle" kendisi seçer). "Yalnız özet" bu özetin alıntıladığı sayfalarla sınırlıdır.
- Özet sayfası da soruyla en az bir konu kelimesi paylaşmalıdır; paylaşmıyorsa o dosyadan kanıt gelmez.
- Öğrencinin açık sayfası ya da elle seçtiği kaynak, dosyası "yalnız özet" olsa bile kullanılır (öğrencinin açık seçimi).
- Seçim sunucuda saklanmaz; kalıcı olması istenirse yeni tablo gerekir (planda: dur ve sor).

## V1e · Altyazı dosyası ve aç/kapat

Sahibi: Esra.

Anlatımlı videonun altyazısı yalnızca WebVTT dosyasından gelir ve oynatıcıda açılıp kapatılır. Altyazı metni artık videonun karelerine basılmaz:
aynı cümle ekranın altında bir kez metin, bir kez şerit olarak iki kez görünmez.

- Uç: değişmedi. İş yanıtındaki `urls.captions` (imzalı `captions.vtt` bağlantısı) zaten vardı; `<track kind="captions">` ile kullanılır.
- Yeni alan yok. Değişen: video karelerinin alt bandında artık yazı yok.
- Örnek: `ai-service/tests/lesson_video/test_captions_track.py` içindeki zaman çizelgesi; altyazı biçimi aşağıda.

### `captions.vtt`

```
WEBVTT

1
00:00:02.500 --> 00:00:06.120
Taşıma katmanı uygulamalar arasında veri taşır,

2
00:00:06.320 --> 00:00:09.840
bağlantıyı yönetir ve kaybolan segmentleri yeniden gönderir.
```

- Her ipucu bir seslendirme parçasıdır: en çok 90 karakter, ekranda en çok iki satır. Uzun cümle virgül, bağlaç ya da boşlukta bölünür; parçalar sırayla birleşince cümlenin kendisi olur.
- Zamanlar ölçülür: her ipucu kendi ses parçasının başladığı ve bittiği andır (tahmin değil). Giriş kartında ipucu yoktur.
- Metinde `<`, `>`, `&` kaçırılır; `-->` metne giremez.

### Video karesi

- Alttaki 150 piksellik bant boş kalır (yüzey rengi, üstünde ince çizgi). Tarayıcı altyazıyı bu banda yazar; sayfa içeriğinin üstünü örtmez.
- Altyazı kapalıyken bant boş görünür; yazı yoktur.

### Eski videolar

- `PIPELINE_VERSION` `lv4` → `lv5`. Önbellek anahtarı değiştiği için yazısı kareye basılmış eski videolar yeniden istenince verilmez, yeniden üretilir.
- Daha önce hazırlanmış videolar saklama süresi dolana kadar (14 gün) listede durur; onlarda yazı karede kalır. Altyazı aynı anda açıksa o eski videolarda metin iki kez görünebilir.

### Ekranın ihtiyaçları

- Oynatıcıda altyazı aç/kapat düğmesi (tarayıcının kendi CC düğmesi de olur). Varsayılan: açık.
- Seçim oturum içinde hatırlanabilir (tarayıcıda); sunucuda saklanmaz.
- `urls` yalnızca hazır (`READY`) videoda doludur; video hazır değilse düğme gösterilmez.

### Bilinen sınırlar

- İndirilen `.mp4` dosyasının içinde altyazı yoktur; altyazı ayrı `captions.vtt` dosyasıdır.

## Ö4 · Flashcard ve hızlı açıklama

Sahibi: Esra.

İki tek tıklık iş: **"Bu sayfadan flashcard"** (en çok 10 soru-cevap kartı) ve **"Bu sayfayı kısaca anlat"** (soru-cevabın kısa modu).
Her kart kaynağa bağlıdır: kartın cevabını taşıyan cümle sayfadan birebir alıntılanır ve sunucu bu alıntıyı sayfada arar. Bulamazsa kart yayımlanmaz.

- Yeni uçlar: `POST /courses/:courseId/knowledge/materials/:materialId/flashcards` ve `POST /courses/:courseId/knowledge/answers/quick`.
- Örnek: [`ai-service/tests/contract/flashcards_example.json`](../../ai-service/tests/contract/flashcards_example.json).
  Arayüz `flashcards.request`, `flashcards.response` ve `quick_explain.request` bölümlerini kullanır; öbürleri testler içindir. Veriler uydurmadır.
- Mevcut uçlar ve alanlar değişmedi ("Özetle" aynen çalışır). Yeni tablo yok; kartlar saklanmaz, her istekte üretilir.

### Flashcard isteği

Gövde (ikisi de isteğe bağlı): `{ "page": 4, "count": 10 }`

| Alan | Anlamı |
|---|---|
| `page` | PDF sayfası ya da slayt numarası. Verilmezse kartlar "Özetle"nin okuduğu sayfalardan (en çok 10) çıkar. |
| `count` | İstenen kart sayısı, 1–10 (varsayılan 10). Bu bir üst sınırdır: doğrulamadan geçen kart sayısı daha az olabilir. |

### Flashcard yanıtı

| Alan | Tip | Anlamı |
|---|---|---|
| `material` | nesne | `id`, `kind`, `title`, `source_id` ("Özetle" yanıtıyla aynı). |
| `page` | tam sayı ya da `null` | İstenen sayfa; `null`: sayfa verilmedi. |
| `status` | metin | Her zaman `SOURCE_VERIFIED`. |
| `method` | metin | Her zaman `model`. Sayarak seçme yedeği yoktur. |
| `items` | liste | Kartlar: `front` (soru), `back` (cevap), `quote` (sayfadan birebir alıntı), `source` (`id`, `location`: sayfa/slayt). |
| `dropped` | tam sayı | Modelin önerip doğrulamadan geçemediği kart sayısı (ör. alıntısı sayfada yok). |

- Kartın `source.location` alanı ile kaynak sayfası açılabilir ve `quote` vurgulanabilir (Ö1'deki gibi).
- Aynı soru iki kez gelirse bir kart sayılır.

| Durum | Yanıt |
|---|---|
| Sayfada metin yok | 422 `VALIDATION_ERROR`, "Bu materyalin 4. sayfasında kart çıkarılacak metin yok." (model çağrılmaz) |
| Hiçbir kart doğrulamadan geçmedi | 502 `GENERATION_FAILED`, "Kartlar kaynak doğrulamasından geçmedi; yayınlanmadı." |
| Model kaynağa bağlı kart yazamadı | 422 `VALIDATION_ERROR`, "Bu sayfadan kaynağa bağlı kart çıkarılamadı. Başka bir sayfa deneyin." |
| Model zamanında yanıt vermedi | 504 `PROVIDER_TIMEOUT`, `retryable: true` |
| Yerel model kapalı | 503 `AI_SERVICE_UNAVAILABLE`, `retryable: true` |
| Çok sık istek | 429 `RATE_LIMITED` (soru-cevap ve "Özetle" ile aynı sınır) |

### Hızlı açıklama

Gövde: `{ "active_material_id": "pdf_…", "viewport": { "kind": "page", "page": 4 }, "question": "…" }` (`viewport` ve `question` isteğe bağlı).

- Soru-cevap ucuna (`POST …/knowledge/answers`) şu istekle gider: açık dosya kapsamı (`scope.mode: "active"`), açık sayfa (`viewport` varsa `reference_mode: "viewport"`), **kısa mod** (`response_mode: "short"`).
  `question` yoksa soru "Bu sayfayı kısaca anlat." olur.
- Yanıt, soru-cevap yanıtının kendisidir (aynı alanlar, aynı kaynak kartları, Ö2'deki `why_found` dahil). Hatalar da aynıdır.
- Kısa mod cevabı birkaç cümle tutar (yaklaşık 70 kelimeye kadar). Okuma ya da dinleme süresi tahmin edilmez; "1 dakika" ekranda bir başlık olarak kalabilir, sunucu süre vaat etmez.

### Ekranın ihtiyaçları

- Sayfa görünümünde iki düğme: "Bu sayfadan flashcard" ve "Kısaca anlat". Klavyeyle erişilir.
- Kart: ön yüz soru, çevirince cevap; altta "Kaynak: s.4" bağlantısı ve alıntı. Kart sayısı `items.length`; `dropped > 0` ise "N kart kaynağa bağlanamadığı için gösterilmedi" denebilir.
- Hatalarda `error.message` olduğu gibi gösterilir. Boş deste gösterilmez.
- Bekleme göstergesi süre ya da yüzde tahmin etmez.

### Bilinen sınırlar

- Kartlar saklanmaz; aynı sayfa için yeniden istenince model yeniden yazar, kartlar değişebilir.
- Video için sayfa yoktur: `page` verilmeden istenirse dökümün "Özetle"nin seçtiği bölümlerinden kart çıkar.

## V1f · Önceki videolar

Sahibi: Esra.

Öğrenci daha önce istediği bir videoyu yeniden isteyince (aynı sayfalar, aynı soru, aynı dil, aynı ses) video yeniden üretilmez: elindeki video verilir.
Önbellekte hazır bir video hiçbir iş gerektirmediği için video hakkından da düşmez. Yeni tablo yok; mevcut iş kaydı kullanılır.

- Uç: değişmedi (`POST /courses/:courseId/lesson-videos`). Yanıta, yalnızca video yeniden verildiğinde, **yeni** `reused: true` alanı eklenir.
- Önceki videolar listesi: `GET /courses/:courseId/lesson-videos?material_id=…&page=…` (değişmedi; V1a'da `available`, `reason` eklendi).
- Örnek: [`ai-service/tests/contract/lesson_video_reuse_example.json`](../../ai-service/tests/contract/lesson_video_reuse_example.json).

### Video isteğinin yanıtı

| Durum | Yanıt |
|---|---|
| Yeni video hazırlanmaya başladı | 202 `{ "jobId": "…" }` (önceki gibi) |
| Aynı video öğrencide hazır | 202 `{ "jobId": "<eski iş>", "reused": true }`; iş yanıtı hemen `READY` |
| Aynı video öğrenci için hâlâ hazırlanıyor | 202 `{ "jobId": "<aynı iş>", "reused": true }`; "Hazırlanan bir videon var" hatası verilmez |
| Aynı video başka bir öğrenci için hazırlanmış ve önbellekte | 202 `{ "jobId": "<yeni iş>" }`; iş hemen `READY`, `cached: true`; hak düşmez |

- "Aynı video" = aynı önbellek anahtarı: sayfalar (dosya sürümüyle), soru, dil, model ve ses. Ses değişirse (V1d) başka videodur, yeniden üretilir.
- Başarısız olmuş video yeniden verilmez; yeni istek yeni iş açar (geçici hatada V1a'daki "Yeniden dene" de kullanılabilir).
- Saklama süresi dolup dosyaları silinmiş video yeniden verilmez; yeniden üretilir.
- Kullanıcı başına sınırlar (aynı anda bir video, saatte en çok altı yeni video) yalnızca yeni iş gerektiren isteklere uygulanır.

### Ekranın ihtiyaçları

- `reused: true` gelirse "Bu video daha önce hazırlanmıştı" denebilir ve doğrudan oynatılır; bekleme gösterilmez (`READY`) ya da süren iş izlenir.
- Sayfa görünümünde "Önceki videolar" listesi (mevcut liste ucu) yeni video istemeden önce gösterilebilir.
- Videoda öğrenme düzeyi, tahmini izleme süresi ya da başarı etiketi yoktur; yalnızca kayıtlı izleme ilerlemesi gösterilir.

### Bilinen sınırlar

- Aynı soru farklı yazılırsa ("TCP nedir?" / "TCP ne?") başka videodur; anlam benzerliğine göre eşleştirme yapılmaz.
