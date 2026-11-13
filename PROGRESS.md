# Rei 3.0.0 durum

Kişisel asistan. Ayrıntılı sürüm notu [CHANGELOG.md](CHANGELOG.md) içindedir. Kaldırılan kurulum yolları [docs/REMOVED.md](docs/REMOVED.md) dosyasındadır.

## Bu sürümde yapılanlar

- Eski AionUi masaüstü kabuğu bırakıldı. `legacy-2.0.1` etiketi ve `legacy/aionui` dalı duruyor.
- Açık kaynak asistanın sunucusu ve panosu içeri alındı. Ürün adı Rei. Eski ad NOTICE, LICENSE ve native yeterlilik pinine kilitli `server/claude_sdk_engine.py` dosyasında kalır.
- Kamera açılışta açık. El modeli lite, 15 fps, CPU. `Ctrl+Shift+H` kamera, `Ctrl+Shift+M` kamera ve mikrofon.
- El hareketi: avuç veya "Rei" dinlemeyi açar. Yumruk iptal, sıkıştırma tıklama, işaret parmağı imleç. One Euro yumuşatma, baskın el, iki el pinch zoom, kaydırma sesi, daire geri al, 3 örnekli kNN kaydı, güven çubuğu ve ışık/mesafe kalibrasyon hesabı kodda.
- Cihaz köprüsü: arc reactor ve masa robotu sürücüleri, taklitler, durum hattı. Motorlar yalnızca "Rei dur" ve yumruk ya da E-stop ile durur. Firmware çizimleri `firmware/` altında, CI derlemez.
- Bu bilgisayar ve ADB telefon kontrolü. Onay sormak için `rei/config.json` içinde `confirm_actions`.
- Sahip yüzü: ArcFace buffalo_sc, şifreli gömme, ham kare yok. Tanıdık yüz Jagwey diye selamlanır. Tanınmayan yüz kabuk, telefon ve donanımı kilitler, reaktör amber yanar. Yüz 60 saniye yoksa dinleme durur.
- Ağ: localhost ve LAN, jeton. `REI_EXPOSE_PUBLIC=1` kapıyı açar.
- faster-whisper yolu CUDA int8 dener, olmazsa CPU int8. Boş dil Türkçe. İndirme hâlâ isteğe bağlı (model yüzlerce MB).
- Brifing cümlesi, "Rei, son PR" için `gh pr view`, telefon bildirim metni, düşük güç profili (`fps` 8, model `base`).

## Şu anki durum

Kaynak dalı `main`e alınmaya hazırlanıyor. Sürüm numarası 3.0.0. Desteklenen açılış Windows'ta `REI.bat`, geliştirmede `server` içinde `python main.py`.

## Sıradaki iş

- v3.1 arc reactor: ESP32-S3, WS2812B 24-35 LED, 5V 2-3A, 330 ohm, 1000 uF, seviye kaydırıcı, dağıtıcı kutu. Çizim `firmware/arc_reactor`.
- v3.2 masa robotu: ESP32-S3, 2x MG90S, PCA9685, GC9A01, ayrı servo beslemesi. Çizim `firmware/desk_robot`.
- openWakeWord ile eğitilmiş Rei modeli yok. Vosk küçük modeli `devices/models/vosk-small` altına konursa `rei/wake_spot.py` onu görür. Şu an uyandırma yerel metin eşleşmesi.
- Android eşleşme bu sürümde LAN adresini yapıştırır. Kamera ile QR okuma sonraki sürüm.
- Hostinger ve çok kiracılı compose dosyaları ağaçta duruyor çünkü içe aktarılan testler şekillerini kilitliyor. Kurulum yolu değiller. Bakınız [docs/REMOVED.md](docs/REMOVED.md).
- Dört parçalık test paketinin tamamı her değişiklikte bu makinede yeniden koşulmadı. CI yeşil olmadan sürüm etiketi itilmez.

## Bilinen sorunlar

- 8 GB RAM'de Whisper small ve ArcFace aynı anda ağır. Düşük güç profili fps ve modeli düşürür. Modeller ilk kullanımda indirilir.
- Bu CI makinesinde CUDA yok. Whisper kodu CUDA int8 dener, düşerse CPU.
- Yüz kaydı yaklaşık 20 kare ve bir göz kırpma ister. Düz fotoğraf kabul edilmez.
- `owner_only_mode` açık ve kayıt varsa, sahip görünmeden kabuk, telefon ve donanım kapalıdır. Kayıt yokken kilit yok.
- Inno kurulum sihirbazı ince bir bootstrap'tir. İlk çalıştırmada kaynakları kurar. Taşınabilir zip başlatıcıları içerir.
- `server/claude_sdk_engine.py` bayt pinini bozmamak için eski ürün adını taşır. Çalışma zamanı `REI_*` ortam değişkenlerini eski ada da bağlar.
