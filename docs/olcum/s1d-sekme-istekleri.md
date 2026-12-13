# S1d: sekme geçişlerinde liste istekleri (yalnızca ölçüm, kod değişmedi)

Tarih: 13 Aralık 2026. Taban: main `b109e8b`.

## Yöntem
`App` gerçek bileşenleriyle, `fetch` yer tutucusuyla (`tests/frontend/fake-api.js`) bir ders açıldı ve sekmeler sırayla gezildi; her geçişten 600 ms sonra yapılan istekler sayıldı. Yanıtlar boş listeydi: istek *sayıları* gerçektir, yanıt boyutu ve gerçek gecikme ölçülmedi. Gerçek tarayıcı ve sunucu kullanılmadı. Ölçüm testi commit edilmedi.

## Sekme geçişi başına istekler
| Geçiş | İstekler (sayı) | Değerlendirme |
|---|---|---|
| İlk açılış (Çalış) | `GET /courses/:id` **2**, `knowledge/materials` 1, `conversations` 1, `lesson-videos/status` 1, `/limits` 1, `/tts/status` 1 | `courses/:id` ikinci kez: **gereksiz** (kabuk zaten çekti) |
| Çalış → Materyaller | `GET /courses/:id` 1, `/documents` 1 | `courses/:id`: **gereksiz**. `/documents`: beklenen (PDF kayıtları, başka veri) |
| → Alıştırma | `GET /courses` 1, `knowledge/materials` 1, `quizzes` 1, `exam-styles` 1 | `GET /courses` (tüm ders listesi): **gereksiz**; ders `courseId` ile zaten belli. Diğerleri beklenen |
| → Sınav | `exam-styles` 1, `exams` 1 | beklenen (`exam-styles` Alıştırma'da da çekilmişti) |
| → Beni kontrol et | `POST self-check/prepare` 1 | beklenen (liste değil) |
| → İlerleme | `coverage` 1 | beklenen |
| → Çalış (geri) | `courses/:id` 1, `knowledge/materials` 1, `conversations` 1, `lesson-videos/status` 1, `/limits` 1 | `courses/:id`, `/limits`: **gereksiz**. Diğerleri beklenen (tazelik) |
| → Materyaller (2. kez) | `courses/:id` 1, `/documents` 1 | `courses/:id` gereksiz; `/documents` beklenen |
| → Alıştırma (2. kez) | `GET /courses` 1, `knowledge/materials` 1, `quizzes` 1, `exam-styles` 1 | `GET /courses` gereksiz |

`TabContent` bir `switch`: her sekme geçişinde bileşen yeniden bağlanıyor, durum korunmuyor; bu yüzden her dönüş yeni istek demek.

## Bulgular ve öneriler
1. **`GET /courses/:id` sekme başına tekrar çekiliyor, oysa `CourseShell` zaten tutuyor.** Kaynak: `CourseShell.jsx:93` (kabuk), `CourseDetail.jsx:37` (Materyaller), `workspace/useMaterials.js` `refresh` (Çalış; ders + materyal birlikte). İlk açılışta Çalış'ta 2 kez. Öneri: kabuğun `course` verisini `ShellContext` ile alt sekmelere vermek. Etki: Materyaller ve Çalış geçişinde istek başına 1 eksilir (tahmin, ölçülmedi).
2. **Alıştırma her açılışta tüm ders listesini çekiyor** (`CourseQuiz.jsx:60`); liste yalnız ders seçicisini dolduruyor (`:313`). Öneri: seçici açılınca ya da `courseId` yoksa çekmek. Etki: her Alıştırma geçişinde 1 istek eksilir.
3. **`/limits` Çalış'a her dönüşte çekiliyor** (`lib/limits.js:15`); oturum boyunca sabit bir veri. Öneri: bir kez saklamak. Etki: Çalış'a dönüşte 1 istek eksilir.
4. **`exam-styles` Alıştırma ve Sınav'da ayrı çekiliyor.** İki ayrı ekran olduğundan makul; paylaşılırsa 1 istek eksilir, düşük öncelik.

## Beklenen (değişmemeli)
- `knowledge/materials`, `documents`, `quizzes`, `exams`, `coverage`: sekme açılışında taze veri; sunucuda S1b bunları ucuzlatıyor.
- İşlenen materyal varken yoklama (`useMaterials` 5 sn, `useCourseDocuments` 3 sn): yalnız işlenen materyal varken çalışıyor ve sekme kapanınca temizleniyor.

## Ölçülmeyenler
Yanıt boyutları, gerçek gecikme, tarayıcı önbelleği. Sayılar bu yerleşim ve boş liste yanıtlarıyla geçerli.
