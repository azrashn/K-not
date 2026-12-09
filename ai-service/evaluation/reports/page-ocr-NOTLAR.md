# Faz H: sayfa düzeyinde OCR, ölçüm notları (9 Aralık 2026)

Taban: `ozellik/arama-olcum-seti` (Faz C). OCR motoru: RapidOCR 3.10.1 (Apache-2.0, `requirements-ocr.txt`'te zaten vardı;
model wheel içinde, ~31 MB). Veri: bu makinedeki projenin kendi `data/storage` klasörü, 39 PDF, 1239 sayfa. Betikler:
`evaluation/scripts/page_ocr_scan.py` (okuma-yalnız), `page_ocr_reindex.py` (yalnızca Chroma KOPYASINDA çalışır).
Raporlarda sayfa metni yoktur; yalnızca sayılar, sınıf, karar ve skor.

## 1. Sayfa sınıfları (gerçek veri)

| | sayfa | pay |
|---|---|---|
| temiz | 1163 | %93,9 |
| seyrek (metin yok / çok az) | 51 | %4,1 |
| bozuk | 25 | %2,0 |

Bozuk sayfalar iki belgede: `Chapter_1` (15) ve `Chapter_3` (10), yani "transmiCed / applica8on" vakası. Seyrek sayfalar 18 belgeye dağılmış.
**Temiz sayfaların metni OCR açıkken ve kapalıyken birebir aynı** (39 belgenin tamamında `clean_pages_identical = true`;
ayrıca `tests/ingest/test_page_ocr.py` ile gerçek PDF fixture'larında ve sahte PDF'te kanıtlı; OCR'a temiz sayfa hiç gönderilmiyor).

## 2. OCR kararları (76 seyrek/bozuk sayfa)

| sınıf | karar | neden | sayfa |
|---|---|---|---|
| seyrek | OCR | metin katmanı yok | 2 |
| seyrek | OCR | OCR ≥20 karakter fazla içerik ekledi | 23 |
| seyrek | katman | OCR bir şey eklemedi | 26 |
| bozuk | OCR | OCR belgenin temiz sayfalarındaki kelimelerin belirgin daha fazlasını kapsıyor | 2 |
| bozuk | katman | skorlar yakın / OCR kelimeleri bölüyor | 23 |

Bozuk sayfaların çoğunda (23/25) mevcut bağ harfi onarımı zaten yeterli; RapidOCR "applicati on" gibi kelimeleri bölüyor
ve kapsama skoru düşüyor, bu yüzden metin katmanı korunuyor. Eşik (`INGEST_OCR_MARGIN=0.05`) bilinçli olarak
ihtiyatlı: berabere kalırsa metin katmanı kazanır. Sayfa başına kararlar `page-ocr-scan-2026-12-09.json` içinde.

## 3. Hit@k, önce / sonra (unified hattı, n=76, k=6, aynı oturumda)

OCR'dan etkilenen 9 PDF Chroma kopyasında yeniden indekslendi (Chapter_1/3/4/5, BST, Graphs Part-1 ×3, Balanced Trees Part-1).
Embedding e5-small, ADR-010 ayarları. Karşılaştırma: `retrieval-2026-12-09-ocr-before|after.{json,md}`.

| Grup | n | hit@1 | hit@3 | hit@k | MRR |
|---|---|---|---|---|---|
| tümü, önce | 76 | 0.559 | 0.647 | 0.706 | 0.613 |
| tümü, sonra | 76 | 0.574 | 0.662 | 0.721 | 0.626 |
| exact_term, önce → sonra | 14 | 0.786 → 0.857 | 0.929 → 1.000 | 0.929 → 1.000 | 0.857 → 0.917 |
| cross_lingual, paraphrase, video, no_answer | | değişmedi | | | |

Değişen sorular: e10 ilk sıraya girdi (yeni bulundu), x15 beşinci sıraya girdi (yeni bulundu), x19 ilk 6'dan çıktı, e01 2→3.
Net etki **+1 soru**. 76 soruluk setle bu istatistiksel olarak anlamlı değildir; yalnızca "OCR aramayı bozmadı, hafif iyileştirdi"
diyebiliriz. no_answer yanlış pozitifi aynı (0.625). Gecikme kıyası geçersizdir (makine yükü oynak; Faz C notu 4).

## 4. İşleme süresi (gerçek PDF'ler, RapidOCR, 150 dpi, CPU)

| belge | sayfa | OCR'a giden | OCR'sız | sayfa OCR'lı |
|---|---|---|---|---|
| Chapter_3 | 154 | 21 | 2,2 s | 45,0 s |
| Chapter_1 | 92 | 19 | 2,1 s | 43,4 s |
| BST Tree For Midterm | 33 | 5 | 0,3 s | 9,2 s |
| Chapter_4 | 103 | 2 | 2,0 s | 3,9 s |
| yalnızca temiz sayfalı belge | | 0 | aynı | aynı (OCR çağrılmaz) |

Maliyet ≈ OCR'a giden sayfa başına 2 s. Sınır `INGEST_OCR_MAX_PAGES` (varsayılan 40) sayfa/dosya.

## 5. Ölçülemeyenler

- **PPTX**: yerelde gerçek, görselden oluşan slayt içeren PPTX yok; yalnızca birim testi (sahte OCR ile) var. RapidOCR ile gerçek bir
  görüntü slaytı üzerinde ölçüm yapılmadı. Bu makinede LibreOffice de yok.
- **`rag` hattı (`knot_chunks_v1`)** yeniden indekslenmedi, yalnızca `unified` ölçüldü.
- Tesseract bu makinede kurulu değil; `INGEST_OCR_ENGINE=tesseract` yolu (mevcut, değişmeyen kod) bu çalıştırmada denenmedi.
  Ölçümler RapidOCR ile.
- Backend (NestJS) jest testleri bu makinede çalıştırılmadı (MySQL gerekiyor); `knowledge.service.ts` değişikliği tek satır (`text_source` kopyalama), tip denetimi mevcut Prisma-istemci hataları dışında temiz.

## 6. `indexing_version` önerisi (SÜRÜM DEĞİŞTİRİLMEDİ)

Öneri: **şimdi c2'ye geçme; `INGEST_OCR_PAGES` varsayılanı açılacağı gün c1→c2 yap.**
- OCR kapalıyken (varsayılan) çıkarılan metin, sayfa kaydı baytları ve chunk sınırları c1 ile aynı; yalnızca her chunk'a
  `x_text_source=layer` metadata'sı eklendi (metin/id/offset değişmedi). Bu yüzden kapalıyken c1 sözleşmesi bozulmuyor.
- OCR açıkken bir sayfanın metni (dolayısıyla sonraki sayfaların `char_start/char_end` offsetleri ve chunk sınırları) c1'in
  tanımından ayrışır: aynı PDF, bayrağa göre farklı chunk üretir. c1 "yalnızca PDF metin katmanı" anlamını koruyacaksa OCR'lı çıkarım c2 olmalı.
- Bayrak açılana kadar OCR'lı çıkan belgeler `text_source=ocr` ve `OCR_PAGES:` uyarısıyla ayırt edilir; bu yeterli izlenebilirlik sağlar.
- c2'ye geçişte: `supported_indexing_versions` ve config doğrulaması (şu an yalnızca c1 kabul ediyor) genişletilmeli, mevcut belgeler yeniden indekslenmeli.
- Not: pypdf sürümü gibi c1 sözleşmesine bağlı pin'ler (ADR-021) aynen kalır.

## 7. StudyRAG (yalnızca yaklaşım, bağımlılık eklenmedi)

PyPI `studyrag` 0.1.0 (25 Kasım 2026): lisans MIT (depoda LICENSE var), kaynağı tek kişilik bir örnek proje alt klasörü.
Yaklaşım: görüntü slaytlar, taranmış PDF ve not fotoğrafları için OCR aşaması, motor RapidOCR, sonuçlar önbellekte, indeks artımlı;
el yazısı ve karmaşık şemalar kapsam dışı. Bizim seçimimiz aynı motorla örtüşüyor; ek fark: biz yalnızca seyrek/bozuk sayfaları
OCR'lıyoruz ve bozuk sayfada metin katmanıyla karşılaştırıyoruz. Yayın sağlayıcı bilgisi (provenance yok, twine) nedeniyle paketi bağımlılık yapmıyoruz.
