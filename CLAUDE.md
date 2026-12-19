# DESIGN SYSTEM — "Çalışma masası" (palet A1)

Web arayüzünün tek tasarım kaynağı. Renkler `src/index.css` (@theme) ve `src/product.css` (:root / :root[data-theme='dark']) içindeki token'larda tanımlıdır. Koda sabit hex yazma, token kullan.

## Tema
- Konsept: sakin çalışma masası; krem kâğıt, net 1px kenarlıklar. Süs yok, renk yalnızca anlam taşıdığında vardır. (Faz L ile sadeleştirildi: not defteri/pastel konsepti bırakıldı.)
- Açık mod: krem kâğıt (`--color-paper`). Koyu mod: "gece masası", yumuşak koyu; saf siyah kullanma.
- Zemin ve yüzeyler nötr (kâğıt, sheet, desk, line). Tek vurgu rengi: mavi `--color-accent` (#283f74 (Figma lacivert); koyu modda #b7c7fb, koyu zeminde AA için açıldı). Ana eylem düğmeleri, bağlantılar, odak halkası, seçili öğe ve aktif menü bunu kullanır.
- Renk yalnızca durum içindir: kaynakta bulundu `--color-siki`, doğrulanmadı `--color-gevesek`, kaynakta yok `--color-kopuk` (kırmızı bu durum dışında kullanılmaz). Belge üzerindeki kanıt işaretleyicisi (`--color-mark`) tek istisnadır.
- Ders, kaynak türü ve sayfa ayrımı renkle yapılmaz: ad, ikon ve rozet metniyle yapılır. `--tone-*`, `--src-*`, `--pdf-*`, `--metro-*` token'ları bilerek nötrdür; yeni pastel/renk ailesi ekleme.
- Renk tek başına anlam taşımaz: her durumun metni ya da ikonu da olur.
- Kontrast WCAG AA (metin 4.5:1) açık ve koyu modda. Yeni renk eklerken ikisinde de ölç.

## Tipografi
- Gövde ve arayüz: Geist (Inter yedek). Tek sans aile; başlıklar da Geist.
- Sayı, kod, damga ve rozet: JetBrains Mono.
- Newsreader (serif) yalnızca büyük sayfa başlığında (≥28 px) ve büyük sayılarda. Küçük metinde serif yok.
- Caveat ve Courier Prime kaldırıldı; el yazısı ve daktilo görünümü yeniden eklenmez.
- Ölçüler: gövde/okuma metni ≥16 px, satır aralığı ≥1.5 (büyük başlıklar hariç); arayüz metni ≥14 px; en küçük etiket 12 px (12 px altı yok). Üst etiketler büyük harf, letter-spacing ≤0.1em.
- Başlıklarda letter-spacing -0.03em.

## Bileşenler
- Kartlar net 1px kenarlıklı, ince hover (en fazla 2 px yükselme) ve belirgin hiyerarşili olmalı. Kartlar renkle değil başlık ve rozetle ayrışır.
- Damgalar (`.catalog-stamp`) yalnızca cevabın gerçek durumunu söyler: kaynakta bulundu, doğrulanmadı, kaynakta yok.
- Alıntı bloğu yalnızca kaynaktan gelen metinde kullanılır. Modelin kendi açıklaması düz yazıdır.

## Hareket
- Yalnızca `transform` ve `opacity`, en fazla 300 ms. `prefers-reduced-motion` açıkken tüm animasyonlar kapanır.

## Dürüst kanıt ilkesi
- Arayüz öğrenme düzeyi, başarı olasılığı ya da puan tahmin etmez. Hafta şeridi, metro haritası, damgalar ve sınav pulu yalnızca kaydedilmiş veriyi ya da öğrencinin girdiği değeri gösterir.

## Yasaklar
- Metin üzerinde gradient maskeleme, yapay parlama ve sürekli hareket eden süs. Aşırı yuvarlak hap butonlar.
