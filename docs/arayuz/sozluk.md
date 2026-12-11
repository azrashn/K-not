# Arayüz sözlüğü

Arayüz metinlerinde tek terim kullanılır. Kod ve API adları (`quiz`, `quizzes`, `course`...) değişmez;
bu sözlük yalnız öğrencinin okuduğu metni bağlar.

| Terim | Anlamı | Kullanma |
|---|---|---|
| **Bugün** | Açılış sayfası (`#/`). | Ana Sayfa |
| **Dersler** | Ders listesi (`#/dersler`). | — |
| **Ders** | Öğrencinin kayıtlı olduğu ders; kendi kabuğu ve sekmeleri vardır. | — |
| **Materyal** | Derse yüklenen dosya (PDF, sunum, metin, video, bağlantı). | "kaynak" (dosya anlamında) |
| **Kaynak** | Yalnız bir cevabın dayandığı sayfa ya da an ("kaynakta bulundu", "kaynakta yok"). | Yüklenen dosya için |
| **Çalış** | Ders kabuğunun çalışma alanı sekmesi: materyali incele, sor, uygula. | Çalışma masası (menü adı olarak) |
| **Materyaller** | Ders kabuğunda dosya yönetimi sekmesi (yükle, yeniden dene, sil). | — |
| **Alıştırma** | Soru çözme etkinliği. | Quiz |
| **Sınav** | Geçmiş sınavdan üretilen yeni sınav. | — |
| **İlerleme** | Kapsam ve konu haritası (yalnız kaydedilmiş veri). | Başarı/öğrenme düzeyi |
| **Sonuçlarım** | Kayıtlı etkinlik ve cevap geçmişi (`#/sonuclar`). | Öğrenme Analizi, Analitik |
| **Asistan** | Çalış sekmesindeki soru-cevap alanı. | — |
| **Araçlar** | Çalış sekmesindeki ikincil işlemler. | — |

## Adresler (rota)

| Sekme | Adres |
|---|---|
| Çalış (varsayılan) | `#/dersler/:id` ya da `#/dersler/:id/calis` |
| Materyaller | `#/dersler/:id/materyaller` |
| Alıştırma | `#/dersler/:id/alistirma` |
| Sınav | `#/dersler/:id/sinav` |
| İlerleme | `#/dersler/:id/ilerleme` |
| Sonuçlarım | `#/sonuclar` |

Eski adresler silinmedi, yönlenir: `/ogrenme` ve `/calisma` → `/calis`; `/quiz` → `/alistirma`;
`/sinavlar` → `/sinav`; genel `#/quiz` ve `#/sinav` → son çalışılan dersin sekmesi (ders yoksa Dersler);
`#/analitik` ve `#/analiz` → `#/sonuclar`. `/videolar` ayrı sayfa olarak kalır.

## Sayfa başlığı

`document.title` ve h1 aynı adı taşır: ders kabuğunda h1 ders adıdır, sekme sayfaları kendi
başlıklarını h2 olarak çizer; `document.title` "Sekme · Ders adı — K-not" biçimindedir.
