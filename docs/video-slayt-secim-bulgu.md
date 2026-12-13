# Anlatımlı videoda slayt bölgesi seçimi: bulgu (Plan V1-0, 12 Aralık 2026)

**Sonuç:** Metin katmanı olan slaytta yalnızca ilgili satırı, tablo satırını ya da kutuyu göstermek mümkün; yeni paket gerekmez. Taranmış slaytta OCR şart ve video hattı bugün OCR kullanmıyor. Ürün kodu değişmedi. Prototip 3 slayt ve elle yazılmış 12 cümleyle denendi; gerçek ders slaytında ve model anlatımıyla **ölçülmedi**.

Yollar: `LV` = `ai-service/src/knot_rag/lesson_video`, `RAG` = `ai-service/src/knot_rag`.

## 1. Beş soru

**1. Bugün ne seçiliyor?** Sayfayı sistem seçmez, istek getirir: 1–3 sayfa (`LV/routes.py:40`); arayüz açık sayfayı ya da cevabın kanıt sayfalarını yollar (`src/lib/lesson-video.js:72`). Satırlar `pdftotext -bbox-layout` ile okunur (`LV/lines.py:93`). 3'ten az harf/rakamlı ya da 220 karakteri aşan satır atılır, ilk 45 satır kalır (`LV/lines.py:17-19,51-53,87`). Model her cümle için bir satır **numarası** verir, en çok 7 cümle (`LV/script.py:64-67`, `LV/config.py:59`). Cümle sayfanın tamamıyla karşılaştırılır (`LV/script.py:153-157`); vurgu, gösterilen satırın bir öncesi ile iki sonrası arasında cümleyle en çok ortak kökü olan **tek** satıra çizilir (`LV/script.py:125-141`).

**2. Yalnızca ilgili bölge öne çıkarılabilir mi?** Evet. Poppler blok, satır ve kelime kutusu verir; ürün bugün yalnızca satırı tutar (`LV/lines.py:73-86`). Metin için yeterli; ok, çizgi ve resim için kutu vermez. PPTX önce LibreOffice kabında PDF'e çevrilir (`RAG/visuals.py:51-67`), sonra aynı yoldan geçer. Dönüşüm: piksel = (nokta − kırpma başlangıcı) × dpi/72 (`LV/render.py:134-156`). PPTX'te şekil koordinatı `a:off`/`a:ext` alanındadır (EMU; ÷ 12700 = PDF noktası), ama `extract_file` yalnızca metni alır (`RAG/unified.py:260-263`). Örnek slaytta PPTX kutuları PDF'teki metni doğru çevreledi; gruplanmış ve döndürülmüş şekiller denenmedi. `python-pptx` yalnızca geliştirme bağımlılığıdır.

**3. Taranmış slaytta ne oluyor?** Video yalnızca metin katmanını okur (`LV/pipeline.py:52`). Sayfa boşsa atlanır, hiçbiri okunamazsa iş `NO_PAGE_TEXT` ile biter (`LV/pipeline.py:55-58`): "Bu sayfada okunabilir metin yok; anlatım çıkarılamadı." OCR açılsa da video değişmez, çünkü OCR yalnızca yükleme/indeksleme tarafındadır ve varsayılan kapalıdır (`ai-service/src/knot_ingest/config.py:34,39`; `RAG/unified.py:151-165`). Motorlar kutu üretir ama kod yalnızca metni alır (`ai-service/src/knot_ingest/ocr.py:64-67,95-99`). RapidOCR kutuları prototipte kullanılabildi; Tesseract bu makinede yok, gerçek çıktısı ölçülmedi.

**4. Cümle ile bölge zamanda nasıl eşleniyor?** Cümle altyazı parçalarına bölünür, her parça ayrı seslendirilir, süre ses dosyasından **ölçülür** (`LV/compose.py:121-131`). Parça arası 0,2 sn, sahne sonu 0,45 sn sessizlik vardır (`LV/compose.py:25-26`). Bir cümlenin tüm parçaları aynı görüntüyü kullanır (`LV/pipeline.py:81-85`), yani vurgu cümle boyunca sabittir. Sahne başına tek bölge için zamanlama değişmez. Kelime zamanı yoktur (`LV/compose.py:38-41`); kelime kelime vurgu bugün yapılamaz.

**5. Karşılıksız sahne nasıl dışarıda kalıyor?** `verify` cümleyi düşürür (`LV/script.py:178-191`); hiç cümle kalmazsa `NO_GROUNDED_NARRATION` ile video üretilmez (`LV/script.py:246-247`). Kullanıcı "N cümle kaynakla doğrulanamadığı için çıkarıldı." yazısını görür (`src/lib/lesson-video.js:44`); hangi cümle ve neden sorusunun cevabı kayıtta durur ama backend yalnızca sayıyı iletir (`backend/src/lesson-videos/lesson-videos.service.ts:124`). Satırı bulunamayan cümle vurgusuz gösterilir ve bu **söylenmez**.

## 2. Prototip sonuçları

Kural: bölgenin **kendi** metni cümleyi taşımalı ve kutu yeniden okununca aynı metin çıkmalı. Yoksa tam sayfa + satır işareti; sayfa da desteklemiyorsa sahne yok. Puan üretilmez. Görüntüler: `ai-service/evaluation/prototypes/slide_region/output/`. Bunların üretildiği `sample/slides.pdf` proje kuralı gereği repoda yoktur; `make_slides.py` ile (Docker + `knot-office-renderer`) üretilir.

| Slayt | Bölge doğrulandı | Tam sayfaya düştü | Sahne yok |
|---|---|---|---|
| (a) Metin | a1 tek satır; a2 iki satıra bölünen madde | a3 aynı bilgi iki yerde; a4 iki ayrı madde | a5 kaynakta yok |
| (b) Tablo + şekil | b1 tablo satırı + başlık; b2 şekil kutusu | b3 iki satırı karıştıran **yanlış** cümle | b4 doğru cümle, "numaralı / üzerinden" tabloda yok |
| (c) Taranmış, RapidOCR | c2 eğik satır | c1 cümlede iki ek sözcük | c3 kaynakta yok |
| (c) OCR'sız | – | – | üçü de; neden yazılıyor |

Aynı cümleler ürünün `verify` adımında: a2'de iki satırdan yalnızca ikincisi vurgulandı. b1 düştü, çünkü "25" hücresi kısa satır diye atılıyor. "DNS, TCP taşıma protokolü ile web sayfası gönderir" (yanlış) `SUPPORTED` geçti ve vurgusuz gösterilecekti.

## 3. Hata türleri

| Hata | Örnek | Önlem |
|---|---|---|
| Tablo satırları karışıyor | b3: sözcüklerin hepsi sayfada, bilgi yanlış | Tablolu sayfada bölge bulunamazsa sahneyi gösterme (karar 2) |
| Eksik sözcük özne olabiliyor | "DNS … 80" HTTP satırında geçti: `claim_check` bir eksiğe izin veriyor | Prototipte düzeltildi: eksik sözcük sayfada başka yerdeyse bölge reddedilir |
| Aynı metin iki yerde | a3: madde ve özet | Seçme, ikisini de işaretle |
| Eşleşme belirsiz / ek sözcük | b4, c1 | Tam sayfa ya da sahne yok; eşiği gevşetme |
| Çok sütunlu metin | Yan yana satırlar tablo sanılabilir | Satırları blok dışına taşırma; tablo için en az 3 sütun (2 sütunlu tablo kaçar) |
| OCR kutusu kayık | Eğik taramada kutu satırdan yüksek | Kutuyu kırpıp yeniden oku; tutmazsa tam sayfa |
| Şekil içinde metin yok | Ok, grafik, fotoğraf | Bölge seçilemez; tam sayfa. Görüntü yorumu yapılmaz |
| Ölçek uyuşmuyor | 90° döndürülmüş PDF: Poppler sayfa enini/boyunu çevirmiyor, ürün sayfayı kırpıyor | Görüntü boyutu = sayfa × dpi/72 denetimi |
| Vurgu metni soluklaştırıyor | b1, b2: koyu zeminde beyaz yazı | Dolgu yerine yalnızca çerçeve |

## 4. Ürüne bağlama önerisi (onaydan sonra)

1. `LV/lines.py`: blok numarasını ve kısa tablo hücrelerini tut. `LV/script.py`: tek satır yerine doğrulanmış bölge. `LV/render.py`: birden çok kutu, çerçeve, ölçek denetimi. `LV/pipeline.py`: bölgeyi sahneye ve `meta`ya ekle.
2. `lesson-videos.service.ts:137-140`: yeni, isteğe bağlı `region` alanı; mevcut alanlar aynı kalır. Tablo ya da migration gerekmez.
3. OCR'lı sayfa ayrı bir adım olsun: sayfa başına süre ekler, metin "görüntüden okundu" diye işaretlenmelidir.

**Esra'nın alanı:** ses ve altyazı değişmez. İki küçük dokunuş gerekir: `LV/compose.py:132-135` bölüm kaydına `region` alanı; `LV/store.py:23` `PIPELINE_VERSION` artışı (yoksa eski videolar önbellekten döner).

## 5. Açık kararlar

1. **Öğrenci hangi sayfaların/bölümlerin anlatılacağını seçebilsin mi?** (arayüz ekibiyle) API bugün 1–3 sayfa alıyor; sayfa seçimi yalnızca ekran işidir. Sayfa içi bölüm seçimi yeni bir istek alanı ister. Öneri: önce sayfa seçimi.
2. Bölge bulunamayan **tablo** cümlesi tam sayfayla gösterilsin mi, düşsün mü? Öneri: düşsün; b3 gibi yanlış cümle başka türlü elenmiyor.
3. Taranmış slayt için videoda OCR açılsın mı? Önce gerçek taranmış slaytta ölçüm gerekir.
