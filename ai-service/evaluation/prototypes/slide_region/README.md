# Slayt bölgesi seçimi (prototip, Plan V1-0)

Anlatım cümlesinin kaynak slaytta **hangi bölgeye** dayandığını bulur, kutuyu yeniden okuyarak doğrular ve işaretli
görüntü üretir. Ürüne bağlı değildir: ürün modüllerini içe aktarır, hiçbirini değiştirmez. Bulgular:
`docs/video-slayt-secim-bulgu.md`.

## Çalıştırma (`ai-service` klasöründen)

```powershell
.venv\Scripts\python evaluation/prototypes/slide_region/slide_region.py
```

- `--ocr yok`: OCR kurulu olsa da kullanma (taranmış slaytın OCR'sız sonucunu görmek için).
- `--out KLASÖR`: çıktıyı başka yere yaz (varsayılan `output/`, depodaki örnek çıktının üzerine yazar).
- Testler: `.venv\Scripts\python -m pytest -q tests/evaluation/test_slide_region_prototype.py`

| Araç | Yoksa |
|---|---|
| Poppler (`pdftotext`, `pdftoppm`) | Her sahne `SAHNE_YOK`, nedeni yazılır; betik çökmez |
| Tesseract ya da RapidOCR (`pip install -r requirements-ocr.txt`) | Yalnızca taranmış slayt `SAHNE_YOK` olur |
| Docker + `knot-office-renderer` | Yalnızca slaytları yeniden üretirken gerekir |

Depodaki `output/` RapidOCR 3.10.1 ile üretildi. Tesseract yolu (TSV kutuları) yalnızca elle yazılmış TSV ile test edildi.

## Slaytlar

`make_slides.py` üretir (üçüncü taraf materyal yok): 1 metin ağırlıklı, 2 tablo + şekil, 3 görüntü olarak gömülü eğik ve
lekeli metin. `sample/slides.pdf`, ürünün kendi dönüştürme yoluyla (`visuals.source_pdf`) yazılmıştır.
Proje kuralı gereği bu PDF repoda yoktur; `make_slides.py` ile (Docker + `knot-office-renderer`) üretilir. `output/`
görüntüleri bu PDF'ten üretildi.
Cümleler `slide_region.py` içindeki `SCENES` listesinde elle yazılıdır; model çağrılmaz.

## Sonuçlar (`output/sonuc.json`)

| Sonuç | Anlamı |
|---|---|
| `BOLGE` | Bölgenin kendi metni cümleyi taşıyor ve kutu yeniden okununca aynı metin çıktı. Mavi vurgu; ince çerçeve PPTX şeklinin sınırı |
| `TAM_SAYFA_SATIR` | Sayfa cümleyi geçiriyor ama tek bir bölge seçilemedi. Turuncu satır işaretleri yaklaşıktır, kanıt değildir |
| `SAHNE_YOK` | Sahne gösterilmez; `neden` alanında açıklanır |

Puan, yüzde ya da güven değeri üretilmez. Kutular PDF noktasıdır (72 nokta = 1 inç, sol üst köşe başlangıç).
