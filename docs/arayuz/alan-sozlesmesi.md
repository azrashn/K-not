# Alan sözleşmeleri

Backend ile arayüz arasında sonradan eklenen alanların sözleşmesi. Her bölümün bir sahibi vardır; yalnızca sahibi değiştirir.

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

- **Tablolu sayfada** (en az 3 sütun, 3 satır) bölgesi denetlenemeyen cümle videoya **girmez**; `TABLE_REGION_NOT_FOUND` nedeniyle `dropped` sayısına eklenir.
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
- İki sütunlu tablo tablo sayılmaz; üç sütunlu düz metin tablo sanılabilir.
