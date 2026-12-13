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
