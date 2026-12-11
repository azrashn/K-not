# Zorluk seçimi: yerel modelle ölçüm

Model: `qwen3:4b-instruct` (yerel). Girdi: İngilizce ve Türkçe birer altı cümlelik ders metni, her tür ve düzey için 3 soru.
Küçük bir örneklem; oranlar kesin değil, yön gösterir.

Zorluk yalnızca soruyu yazan modele verilen bir yönlendirmedir. Hiçbir denetim sorunun zorluğunu ölçmez.
"Orta" isteme hiçbir şey eklemez; önceki davranışın aynısıdır.

## İlk kural (genel tarif)
"Neden/koşul ilişkisi sor" gibi genel bir tarifte kolay, orta ve zor soruların çoğu birbirinin aynısıydı.

## Kullanılan kural (soru kalıbı)
- Kolay: yalnız "ne / hangisi"; neden ya da nasıl sorulmaz.
- Zor: "neden olur" ya da "... olursa ne olur"; ad ve tanım sorulmaz.

| Kabul / red (çoktan seçmeli + kısa yanıt) | İngilizce | Türkçe |
|---|---|---|
| Kolay | 6 / 0 | 6 / 0 |
| Orta | 6 / 0 | 5 / 1 |
| Zor | 4 / 2 | 4 / 2 |

- Kısa yanıtta fark belirgin: kolayda "Which / Hangi ...", zorda "Why / What happens if / Neden ...".
- Zor çoktan seçmeli sorular daha sık reddediliyor (cevap kaynakta yok, tekrarlayan şık).
- Kısa slayt maddelerinden oluşan metinde fark küçük kalabilir: sorulacak neden–sonuç yoksa model uyduramaz,
  denetim de uydurmasına izin vermez.
- Doğru/yanlış türü bu kuralla yeniden ölçülmedi.
