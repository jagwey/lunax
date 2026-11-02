# Açık kaynak ve lisans incelemesi

Kontrol tarihi: **2 Kasım 2026**. Ari'nin MIT lisanslı uygulama kaynağı artık
`desktop/` altında kullanılıyor. Telif/lisans ve kaynak dosya hash kayıtları korunur.
MediaPipe 0.10.14 wheel'i ve beraberindeki küçük el modelleri ayrıca paketlenir;
Apache-2.0 bildirimi `third_party/mediapipe/` altında korunur. Ari'nin orijinal
karakter görselleri alınmadı.
"Seçim" donanım karşılaştırmasında kanıtlanmış üstünlük değil, ilk mimari tercihidir.
Kaynak değişirse yeniden kontrol gerekir; paket lisansı model/veri seti lisansı yerine geçmez.

## Microsoft UFO — Windows otomasyon yaklaşımı

[Kaynak](https://github.com/microsoft/UFO),
[MIT lisansı](https://github.com/microsoft/UFO/blob/eae3c0a8d168c47cb10df0652e293e092eda1078/LICENSE).
Kontrol sırasındaki HEAD: `eae3c0a8d168c47cb10df0652e293e092eda1078`.
Seçilen tasarım: uygulama API'si + UIA + Win32 ve görsel gözlemin birlikte kullanılması.
REI'ye şu an yalnızca ayrı gözlem/işlem portları ve Win32 başlık okuma eklendi;
UFO motoru çalıştırılmıyor. İleride kod alınırsa MIT telif/lisans bildirimi korunmalı;
alt bağımlılıklar ayrıca incelenmeli.

## Ari VoiceCommand — modüler ses/araç tasarımı

[Kaynak](https://github.com/DO0OG/Ari-VoiceCommand),
[MIT lisansı](https://github.com/DO0OG/Ari-VoiceCommand/blob/766807a68e6552000dc15df3abc0ed67830e3ddf/LICENSE).
HEAD: `766807a68e6552000dc15df3abc0ed67830e3ddf`.
Seçilen tasarım: STT/TTS, model ve araç sağlayıcılarını değiştirilebilir modüllerde tutmak.
REI artık Ari'nin Qt/ses/model/hafıza/görev uygulamasını temel alır. Türkçe
arayüz ve özgün robotla uyarlandı. Orijinal resimler, fontlar ve ağırlıklar alınmadı.
MIT bildirimi `third_party/ari/LICENSE` içinde korunur. Ayrıntı:
[Ari entegrasyonu](ARI_INTEGRATION.md).

## ARIA — lisans belirsiz; kod aktarımı engellendi

[Kaynak](https://github.com/SpandanNagale/ARIA),
[README lisans bölümü](https://github.com/SpandanNagale/ARIA#-license).
README lisans dosyasına yönlendiriyor; kökte LICENSE bulunamadı,
`main/LICENSE` isteği 404 döndü ve GitHub API `license: null` bildirdi.
Dolayısıyla açık kaynak ifadesi tek başına kodu yeniden kullanma izni sayılmadı.
Kod/ağırlık kopyalanmayacak. Uyandırma, STT, model ve HUD ayrımı yalnızca
gereksinim düzeyinde değerlendirildi; aynı özellikler özgün adaptörlerle hazırlanacak.

## RTMPose / MMPose — el takibi için ilk aday

[Kaynak](https://github.com/open-mmlab/mmpose/tree/main/projects/rtmpose),
[Apache-2.0 kod lisansı](https://github.com/open-mmlab/mmpose/blob/759b39c13fea6ba094afc1fa932f51dc1b11cbf9/LICENSE).
HEAD: `759b39c13fea6ba094afc1fa932f51dc1b11cbf9`.
MMPose el/whole-body modelleri sunar. Kamera adaptörü sonraki aşamada ayrı
worker/ONNX sağlayıcısı olabilir. Şu an model seçilmedi, çıkarım motoru yok;
REI yalnızca normalize koordinatlar üzerinde çalışan özgün filtreyi içerir.
Seçilen ağırlığın lisansı, eğitim verisi ve dağıtım koşulları ayrıca doğrulanmalı.
Kod aktarımında Apache lisansı, ilgili telif/NOTICE ve değişiklik bildirimleri korunmalı.

## YOLO / Ultralytics — varsayılan bağımlılık değil

[Kaynak](https://github.com/ultralytics/ultralytics),
[AGPL-3.0 lisans dosyası](https://github.com/ultralytics/ultralytics/blob/55989f76c1e85c192ba12cb3e533e3de842a2301/LICENSE).
HEAD: `55989f76c1e85c192ba12cb3e533e3de842a2301`.
Ultralytics için AGPL/ayrı ticari lisans yolu ve dağıtım yükümlülükleri
incelenmeden doğrudan REI bağımlılığı yapılmayacak. Ayrı süreç kullanmak bu
yükümlülükleri otomatik ortadan kaldırmaz. "YOLO" tek bir lisans değildir;
başka uygulama seçilirse kendi lisansı kontrol edilir. Genel insan-pose modeli,
tek başına ayrıntılı parmak keypoint takibi sağlıyor kabul edilmez.

## Mausely — performans ve etkileşim referansı

[Kaynak](https://github.com/mahdidigitalx-oss/mausely),
[MIT lisansı](https://github.com/mahdidigitalx-oss/mausely/blob/main/LICENSE).
MediaPipe + ONNX tabanlı yaklaşımı ve imleç etkileşimi referans alındı.
Kendi kodu alınmadı. REI yumuşatma/histerezisi özgün uyguladı; herhangi bir
gecikme karşılaştırması yapılmadı. MediaPipe modelleri/ONNX runtime lisansları
paketten ayrı kontrol edilmeden dağıtılmayacak.

## Ses ve modeller

- [faster-whisper MIT](https://github.com/SYSTRAN/faster-whisper/blob/master/LICENSE):
  isteğe bağlı, geç yüklenen Türkçe STT adaptörü yazıldı. Paket veya model kurulmadı;
  seçilecek model ve VAD ağırlıklarının lisansları ayrıca kayda alınmalı.
- [XTTS-v2 CPML](https://huggingface.co/coqui/XTTS-v2/blob/main/LICENSE.txt):
  model ve çıktıları için ticari olmayan kullanım koşulu var. Varsayılan TTS değil;
  ağırlıkları eklenmedi. Türkçe TTS sağlayıcısı/Windows sesi henüz seçilmedi.
- [Qwen3-14B resmî model kartı](https://huggingface.co/Qwen/Qwen3-14B):
  Apache-2.0, metin üretimi. Yerel chat-completions adaptörü hazırlanmış durumda;
  model ve Ollama kurulmadı. Kuantize sürüm seçildiğinde kaynağı ve lisansı ayrıca sabitlenmeli.
- [Claude Code CLI](https://code.claude.com/docs/en/headless),
  [seçenekler](https://code.claude.com/docs/en/cli-reference): dış ürün entegrasyonu;
  açık kaynak bileşen olarak paketlenmedi. Kullanıcının mevcut kurulumu, sağlayıcı
  koşulları ve yetkileri gerekir. API/SDK sözleşmesi canlı sürümde tekrar doğrulanmalı.

## Entegrasyon öncesi kontrol

Her yeni kod/model için kaynak URL, sabit commit/sürüm, lisans metni,
dosya hash'i, telif/NOTICE, model/veri seti koşulları ve dağıtım biçimi kaydedilir.
Lisans belirsizse aktarım yapılmaz. Şu an çekirdeğin üçüncü taraf çalışma zamanı
bağımlılığı yoktur; isteğe bağlı adapter'ın import edilmesi onu kurmaz.
