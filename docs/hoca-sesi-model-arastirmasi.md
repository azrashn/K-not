# Hoca sesi: daha gerçekçi Türkçe TTS araştırması

Tarih: 2026-12-11. Kapsam: çevrimdışı, CPU'da çalışan, lisansı uygun açık Türkçe TTS. Bu rapor **masa başı araştırmadır**: hiçbir yeni ağırlık indirilmedi, ses örneği üretilmedi (aşağıdaki "Neden durdum" bölümüne bakın). Hız ve kalite rakamları ilgili projelerin kendi beyanıdır, bu makinede ölçülmedi.

## Önemli bulgu: bugünkü ses lisans riski taşıyor
Mevcut varsayılan `tr_TR-dfki-medium` (Piper) sesinin eğitim verisi DFKI/MaryTTS veri kümesidir. İkincil kaynaklar (ssdnodes karşılaştırması) bu sesin **CC BY-NC-SA 4.0** (ticari olmayan) olduğunu söylüyor. Birincil kaynak (Hugging Face `rhasspy/piper-voices` ses kartı) okunamadı; depo düzeyindeki "MIT" etiketi tek tek seslere uymaz. Ticari ya da halka açık kullanımdan önce kart doğrulanmalı. `fettah`, `fgl` seslerinin lisansı da doğrulanmadı.

## Adaylar
| Model | Boyut | CPU hızı (proje beyanı) | Kod / ağırlık lisansı | Not |
|---|---|---|---|---|
| Piper dfki (şimdiki) | ~63 MB | gerçek zamandan hızlı | MIT (Piper) / ses: büyük olasılıkla CC BY-NC-SA | Robotik tını; lisans riski |
| **Ahenk Cep** (`ozgurguler/ahenk-cep-tr`) | 8,6M param, 34 MB | RTF ≈ 0,20 (2 çekirdek) | Apache-2.0 / **CC BY 4.0** (atıf şart) | TR-Zor WER %2,32, UTMOS 3,44; torch + `ema-lightning` gerekir; topluluk projesi, tek sentetik ses |
| EMA Lightning (`canberkkkkkk/ema-lightning`) | küçük | RTF ≈ 0,13 | Apache-2.0 (kart okunmadı) | Ahenk Cep'in tabanı; UTMOS 3,36 |
| Pocket TTS Turkish 8L (`OrionCAF/...`) | ~105M param | Apple M5'te ~8× gerçek zaman; x86 ölçülmemiş | CC-BY-4.0, **erişim kapılı (HF girişi)** | Ön doğrulama; "ses klonlama izinsiz yok" kuralı |
| Ahenk (büyük, VoxCPM2 LoRA) | 2B | A100'de bile RTF 2,28 | CC BY 4.0 | En doğal ama **GPU şart**, CPU'ya uygun değil |
| Kokoro-82M | 82M | iyi | Apache-2.0 | **Resmi Türkçe yok**; topluluk ince ayarı (Kikiri) verisi CC BY-SA |
| XTTS v2 | ~1,8 GB | CPU'da yavaş | Coqui Public Model License (ticari değil) | Elenir |
| MMS-TTS (tur) | 36M | hızlı | CC BY-NC | Elenir (ticari değil) |
| F5-TTS-Turkish, Chatterbox, Orpheus | 0,5–3B | GPU gerekir | değişken | CPU hedefi için uygun değil |

## Öneri
1. **Birinci tercih: Ahenk Cep.** CPU'da gerçek zamandan ~5× hızlı, 34 MB, ağırlık CC BY 4.0 (ticari kullanıma izin verir, atıf ister), kod Apache-2.0, Türkçe için özel eğitilmiş. Piper dfki'den belirgin biçimde daha doğal beklenir; ancak Gemini sesli asistan düzeyinde değildir (UTMOS 3,4; bulutta çalışan nöral sesler daha yüksek). Gemini'ye gerçekten yakın ses yalnızca GPU'lu modellerle (Ahenk büyük, Trendyol-TTS) mümkün; bu K-not'un "çevrimdışı, CPU" hedefine uymuyor.
2. **Geri dönüş: Piper'da kalmak** (tarayıcı sesine düşme zaten var). Lisans kartı doğrulanana kadar dfki'nin ticari kullanımı belirsiz.
3. Şartlar (Ahenk Cep): çıktı "yapay zekâ sesi" olarak etiketlenmeli (arayüzde zaten "hoca sesi"), model kartındaki veri atıfları (Alania Turkish Synthetic Speech / Domain Text, CC BY 4.0) README'ye yazılmalı. Soru tonlaması "mı" olmayan sorularda zayıf; sayılar normalleştirici (`trnorm`) ister.

## Bağlama planı (onay gelirse)
- `ai-service/src/knot_rag/tts/` altında Piper ile aynı arayüzü (`synthesize(text, voice) -> (wav_bytes, duration_ms)`) veren ikinci bir motor (`ahenk_voice.py`); `TTS_ENGINE=piper|ahenk` ile seçilir, `/tts/status` ve imzalı ses adresi sözleşmesi değişmez, önbellek anahtarına motor adı girer.
- `requirements-tts-ahenk.txt` (torch CPU, `ema-lightning` sabit sürüm) ve `scripts/install-tts.mjs --engine ahenk`; ağırlıklar `ai-service/models/` altına iner (commit edilmez). README "Board teacher voice" bölümüne atıf notu.
- Python 3.14 (bu makinede) için torch/`ema-lightning` tekerleği henüz doğrulanmadı; gerekirse ayrı sanal ortam.

## Uygulama (kullanıcı onayı sonrası)
Ahenk Cep kartı (`license: cc-by-4.0`, kod Apache-2.0) ve dosyalar doğrulandı: `student.pt`/`decoder.pt` `torch.load(weights_only=True)` ile yüklenir, sha256 değerleri betikte sabittir. Python 3.14 + torch 2.15 CPU üzerinde bu makinede ölçüldü: 7,4 sn'lik cümle ilk çağrıda 11,8 sn (ısınma), sonra RTF ≈ 0,06 (gerçek zamandan ~16 kat hızlı), 48 kHz. Örnek: `docs/ses-ornekleri/ahenk-cep-ornek.wav`. Piper ile yan yana dinleme yapılmadı (bu makinede Piper kurulu değil); kalite yargısı kullanıcının kulağına bırakıldı. `TTS_VOICE_TR=ahenk-cep` ile seçilir, `npm run tts:install -- --engine ahenk` ile kurulur.

## Neden durdum (onaydan önce)
Ahenk Cep'i denemek; (a) topluluk hesabından `.pt` ağırlıkları indirmeyi (torch pickle yüklemek keyfi kod çalıştırabilir), (b) `git+https://github.com/ozguradmin/...` paketini kurmayı gerektirir. Hiçbirini kart ve lisans metnini kendim doğrulamadan indirmeyeceğim; görev tanımı da bu durumda kullanıcıya sormamı istiyor.

## Kaynaklar
- Awesome-Turkish-Speech-Models: https://github.com/ali0zdas/Awesome-Turkish-Speech-Models
- Ahenk: https://github.com/ozguradmin/ahenk-turkish-tts
- Pocket TTS Turkish: https://huggingface.co/OrionCAF/pocket-tts-turkish-8l
- Kokoro: https://huggingface.co/hexgrad/Kokoro-82M
- Piper sesleri: https://huggingface.co/rhasspy/piper-voices
- Lisans karşılaştırması (ikincil): https://www.ssdnodes.com/learn/open-source-turkish-tts-models-compared
