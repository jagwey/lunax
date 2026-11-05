# REI 1.2.2

## Öne çıkanlar

- Aurora teması ile HUD ve ayarlar ekranında ortak görsel dil.
- Yenilenmiş REI reactor animasyonu ve daha net görev durumu göstergeleri.
- Native Windows fare girişi ve el kontrolü performans telemetrisi.
- Kazuha esintili rüzgâr, süzülme, dalış ve iniş maskot animasyonları.
- Küçük ekranlarda daha iyi HUD yerleşimi ve temel erişilebilir adlandırmalar.
- Görev hatalarında "yanıt alındı" yerine açık başarısızlık durumu.

## Doğrulama

Çekirdek test matrisi, Windows desktop UI smoke, pencere sürükleme smoke,
installer/EXE smoke, provenance ve SHA-256 asset doğrulamaları CI üzerinde
başarılıdır. Gerçek mikrofon, kamera, TTS, UAC, UI Automation ve uzun süreli
kullanıcı oturumu cihaz bazında ayrıca doğrulanmalıdır.

## Güvenlik

Bilgisayar erişimi oturum kapsamındadır. Windows UAC aşılmaz; silme, üzerine
yazma ve dışarıya gönderme gibi riskli eylemler hedefli onay gerektirir.
