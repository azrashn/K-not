# Gemini seçeneği (isteğe bağlı dış sağlayıcı)

Varsayılan yereldir (Ollama). Gemini yalnızca `ai-service/.env` ile açılır. Anahtar yalnızca gitignore'lu `.env` içinde durur; sohbete, repoya, rapora, ekran görüntüsüne yazılmaz.

## Sonuç: yeni sağlayıcı gerekmedi
Mevcut `openai_compatible` sağlayıcısı Gemini'nin OpenAI uyumlu uç noktasıyla konuşacak biçimde yazılmış:

| Konu | Gemini belgesi | Bizim adaptör | Durum |
|---|---|---|---|
| Taban adres | `https://generativelanguage.googleapis.com/v1beta/openai/` | sondaki `/` atılır, `/chat/completions` eklenir | Test ediliyor (iki yazım da aynı adrese gider) |
| Kimlik | `Authorization: Bearer <anahtar>` | aynı | Test ediliyor |
| Yanıt | `choices[0].message.content`, `usage` | aynı alanlar; fazladan alanlar yok sayılır | Test ediliyor |
| Hata gövdesi liste olabilir | belgede yok | `_detail` listeyi çökmeden işler, anahtar mesajda yok | Test ediliyor |
| Çıktı sınırı düşünmeyle dolarsa | belgede yok | `finish_reason=length` → `ProviderTruncatedError` | Test ediliyor |
| Harcama politikası | — | 4 ayar yoksa `ExternalCallsNotApproved`; hepsi varsa `BudgetGuardProvider` | Test ediliyor |
| `response_format` `json_object` / `json_schema` | belgede **yazmıyor** | gönderiliyor; 400/422/500/501'de düz JSON'a bir kez geri düşer | **Doğrulanmadı** |
| `presence_penalty`, `frequency_penalty`, `top_p` | belgede **yazmıyor** | yalnızca istekte verilmişse gönderilir | **Doğrulanmadı** |
| `max_tokens` | belgede **yazmıyor** | gönderiliyor | **Doğrulanmadı** |

Testler: `ai-service/tests/unit/test_gemini_openai_endpoint.py` (sahte taşıma, ağ yok).

## Doğrulanamayan kısım (kullanıcıyla yapılacak)
Yukarıdaki üç "doğrulanmadı" satırı yalnızca gerçek bir çağrı gösterir. Bu çağrı, kullanıcı `.env`'yi doldurduktan sonra, kullanıcıyla birlikte tek bir kısa isteği çalıştırarak yapılır. Bir parametre reddedilirse hata mesajı (`provider rejected request (400): …`) hangisi olduğunu söyler; gerekirse küçük, testli bir düzeltme yapılır.

Not: Belgeye göre Gemini 3/4 modellerinde düşünme kapatılamıyor; düşünme belirteçlerinin `max_tokens`'tan düşüp düşmediği belgede yok. Cevap sık sık `length` ile kesilirse `LLM_MAX_OUTPUT_TOKENS` yükseltilir ya da `reasoning_effort` eklenir (ayrı küçük değişiklik).

## Açma adımları (kullanıcı yapar)
`ai-service/.env` içinde:
```
LLM_PROVIDER=openai_compatible
LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
LLM_MODEL=<Google'ın güncel model adı>
LLM_API_KEY=<yalnızca burada>
LLM_ALLOW_EXTERNAL=true
LLM_BUDGET_USD=<üst sınır>
LLM_PRICE_INPUT_PER_MTOK=<Google'ın güncel fiyat sayfasından>
LLM_PRICE_OUTPUT_PER_MTOK=<aynı>
```
Dördü birden yoksa servis başlamaz. Ders materyalinin Google'a gideceği ekip ve hoca tarafından bilinerek onaylanmalı. Ses (Piper) yerel kalır. `claim_check` ve "Beni kontrol et" dış model çıktısına da aynen uygulanır.

## Ölçüm tablosu (doldurulacak)
| | Yerel | Gemini |
|---|---|---|
| Cevap gecikmesi p50 / p95 | | |
| Kalite (grounding eval) | | |
