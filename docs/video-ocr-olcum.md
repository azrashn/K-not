# Videoda OCR: fotoğraflanmış slaytta ölçüm

**Sonuç:** Yönü düzeltilmiş 4 fotoğrafta 16 referans satırın 15'i aynen, 1'i farkla okundu; ama **2 yanlış cümleden 1'i sahne aldı** (tam sayfa + satır işareti). Bu sonuç main'deki eski doğrulamayla; ürün dalındaki doğrulama aynı yanlış cümleyi düşürüyor (aşağıda "Ürün doğrulamasıyla karşılaştırma").

## Yöntem
4 telefon fotoğrafı (slayt çıktısı, 90° yan, arka sayfadan ayna yazı sızıyor), WhatsApp ile aktarıldı (sıkıştırılmış, orijinalden düşük çözünürlük): dördü de **3840×5120 piksel, EXIF yön etiketi yok**. Fotoğraflar repoda değil; ders materyali oldukları için içerikleri kopyalanmadı.
Pillow ile PDF (uzun kenar A4, JPEG 95), 200 dpi OCR; RapidOCR 3.10.1 (PP-OCRv6 small, CPU), Poppler 25.07.0. Araç: `ozellik/video-slayt-secim-arastirma` dalındaki `slide_region.py` prototipi, değiştirilmeden; ürün dalındaki (`ozellik/video-slayt-bolge-baglama`) daha sıkı `region.py` **ölçülmedi**. Önceki bulgular: `docs/video-slayt-secim-bulgu.md` (bu dalda yok). 9 cümle (4 doğru, 2 yanlış, 3 kaynakta yok); model çağrılmadı.

## A. Yön
| Fotoğraf | Olduğu gibi: satır / referans aynen | 90° düzeltilmiş: satır / referans aynen |
|---|---|---|
| 1 (kaçış dizileri tablosu) | 17 / 4/5 | 20 / 5/5 |
| 2 (iki sütunlu karşılaştırma) | 32 / 5/5 | 34 / 5/5 |
| 3 (madde + kod kutuları) | 13 / 2/4 | 13 / 3/4 |
| 4 (formül) | 7 / 2/2 | 11 / 2/2 |

Yan haldeki metnin çoğu yine okundu, ama sayfa ve kutular yan kalıyor. **Ürün kendiliğinden döndürmez:** fotoğraflarda EXIF etiketi olmadığı için EXIF düzeltmesi işe yaramaz; `knot_ingest` / `knot_rag` kodunda 90° yön algılayan bir adım bulunamadı.

## B. Referans satırlar (düzeltilmiş yön)
16 satırın **15'i aynen** okundu ("Variable names" ve "Every variable has:" başında madde imi "•" ile), okunmayan yok. **1'i farklı:** `sum = number1 + number2;` → `sum=number1+number2;`.
Olduğu gibi okumada farklı olanlar: "Escape sequences." (başta fazladan "|"), "2.5 Memory Concept" ve `sum` satırı (bitişik).

Referans dışında görülen okuma sorunları:
- Fotoğraf 1'in simge sütunu (7 simge): 2'si doğru, 4'ü yanlış (`\t`→"It", `\a`→"la", `\\`→"11", `\'`→"1'"), 1'i okunmadı.
- Fotoğraf 2: iki sütunun birer satırı tek satırda birleşti (1 kez); sözcük arası boşluk kaybı görüldü.
- Fotoğraf 3: koyu kutulardaki soluk kod yorumlarının hiçbiri okunmadı.
- Fotoğraf 4: formülün kod satırı parçalandı, baştaki değişken kayboldu; daire içindeki 6 rakamın 3'ü okundu.

## C. Gürültü (ayna yazı ve süs)
Düzeltilmiş yönde **1 anlamsız satır** (fotoğraf 3: "CoigoU", ayna yazı bölgesinde). Olduğu gibi okumada da görüldü: "Co noii giel" (fotoğraf 3), "二" (fotoğraf 1).

## D. Bölge kararı (düzeltilmiş yön)
| # | Cümle | Tür | Sonuç | Neden |
|---|---|---|---|---|
| 1 | Horizontal tab moves the screen cursor to the next tab stop. | doğru | bölge | bölgenin kendi metni taşıyor |
| 1 | **Alert is used to print a backslash character.** | **YANLIŞ** | **tam sayfa** | tek bölge taşımıyor; sözcükler sayfanın ayrı yerlerinde |
| 1 | The backspace escape sequence deletes the previous character. | yok | sahne yok | "deletes", "previous" kaynakta yok |
| 2 | C++ was developed by Bjarne Stroustrup in 1979. | doğru | bölge | bölgenin kendi metni taşıyor |
| 2 | C contains 52 keywords. | YANLIŞ | sahne yok | kaynakta karşılığı yok |
| 2 | C++ was developed at Microsoft. | yok | sahne yok | "Microsoft" kaynakta yok |
| 3 | Variable names correspond to actual locations in the computer's memory. | doğru | tam sayfa | tek bölge taşımıyor (cümle farklı girintili satırlara yayılıyor) |
| 3 | Every variable has a fixed size of four bytes. | yok | sahne yok | "fixed, size, four, bytes" kaynakta yok |
| 4 | To develop a better understanding of the rules of operator precedence, consider the evaluation of a second-degree polynomial. | doğru | bölge (2 satır) | bölgenin kendi metni taşıyor |

**En önemli bulgu:** iki satırı karıştıran yanlış cümle reddedilmedi. Slayt, satır işaretleriyle gösteriliyor; işaretlenen satırlar Backslash, tek tırnak ve çift tırnak (Alert satırı işaretli değil). İlgili satırlar doğru okunmuştu; yani hata okumadan değil, sayfa düzeyindeki cümle denetimi ile tam sayfa yedeğinden geliyor. Metin katmanlı aynı slaytla karşılaştırma ölçülmedi.

## Ürün doğrulamasıyla karşılaştırma
Ölçüm main üzerinde yapıldı; main'de #115'teki kural (her iddia cümlesi kaynakta tek bir cümleye dayanmalı) henüz yok. Aynı tablonun satırları metin olarak ürün dalındaki (`ozellik/video-slayt-bolge-baglama`) doğrulamaya verildi:
- "Alert is used to print a backslash character." `WORDS_IN_SEPARATE_SENTENCES` ile düşüyor; sahne almıyor.
- Doğru cümle "Horizontal tab moves the screen cursor to the next tab stop." de aynı nedenle düşüyor: kaynakta "Horizontal tab." ve "Move the screen cursor…" ayrı cümleler. Bu, metin katmanlı sayfada da geçerli olan, #115'te bildirilmiş bir sınır.
Bu karşılaştırma OCR çıktısıyla değil, satırların elle yazılmış metniyle yapıldı. Bu fotoğrafta OCR satırları aynen okuduğu için girdi aynı; ama ürün kodu ile OCR birlikte çalıştırılarak ölçülmedi.

## E. Kutu yeri (gözle bakıldı)
- Fotoğraf 1 ve 2: kutu doğru satırı çevreliyor. Sayfa hafif eğik, kutu düz; satır kutunun içinde kalıyor.
- Fotoğraf 4: iki satır doğru çevrelenmiş; kutunun alt kenarı bir sonraki kısa satırın ("+ c:") ortasından geçiyor.
- Fotoğraf 3 (bölge yok): iki satır işaretlendi, cümlenin son sözcüğü "memory" satırı işaretsiz kaldı.

## F. Süre
Makine: Intel i7-1255U (10 çekirdek, 12 iş parçacığı), 64 GB RAM, Windows 11; başka uygulamalar açıktı, süre kontrolü sırasında pildeydi. Modeller yüklendikten sonra, fotoğraf başına 3 ölçüm (saniye):

| Fotoğraf | 1 | 2 | 3 | 4 |
|---|---|---|---|---|
| OCR | 5,5–6,2 | 8,8–10,9 | 7,7–8,3 | 7,1–7,5 |
| Sayfa görüntüsü (`pdftoppm`, PNG) | 9,1–9,9 | 12,5–13,1 | 17,0–17,1 | 18,7–19,0 |

`pdftoppm` tek başına (1 ölçüm): fotoğraf 1'de PNG 8,7 sn, PPM 0,3 sn; fotoğraf 4'te 12,2 ve 0,3 sn. Prototipte bir cümlenin kararı 12–53 sn sürdü (her cümlede sayfa yeniden okunuyor; bölge bulunursa kutu da yeniden okunuyor).

## Videoda OCR açılırsa gerekenler
1. İki sütunlu tablo: prototip bunu tablo saymadığı için iki satırı karıştıran cümleye tam sayfa verdi. Ürün dalında bu cümle bölge aşamasına gelmeden doğrulamada düşüyor; ama iki sütunlu tablo üründe de tablo sayılmıyor (en az 3 sütun kuralı), yani tablolu sayfadaki "bölge yoksa çıkar" kuralı burada işlemiyor. OCR açılırsa ya da açılmasa da, iki sütunlu tablolar ayrıca ele alınmalı ve ürün koduyla ölçülmeli.
2. 90° yön algılama ve düzeltme.
3. Sayfa başına OCR sonucunu bir kez üretip saklamak; görüntüyü PNG yerine hızlı biçimde üretmek.
4. İki sütunlu tabloda sütunları ayırmak.
5. Girintili, satıra bölünen maddeleri birleştirmek.
6. Kod, simge ve formül içeren cümlelerde OCR metnine güvenmemek.
7. Gürültü süzme: bu 4 fotoğrafta sorun küçüktü (1 satır).

**Ölçülmedi:** orijinal çözünürlükte fotoğraf, tarayıcı çıktısı, Türkçe slayt, Tesseract, ürün `region.py`, yükleme akışının tamamı. Açma kararı Fatih'in.
