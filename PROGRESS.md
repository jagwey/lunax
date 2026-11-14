# Rei 3.0.1 durum

Kişisel asistan. Ayrıntılı sürüm notu [CHANGELOG.md](CHANGELOG.md) içindedir. Kaldırılan kurulum yolları [docs/REMOVED.md](docs/REMOVED.md) dosyasındadır.

## Bu sürümde yapılanlar

- Eski AionUi masaüstü kabuğu bırakıldı. `legacy-2.0.1` etiketi ve `legacy/aionui` dalı duruyor.
- Açık kaynak asistanın sunucusu ve panosu içeri alındı. Ürün adı Rei. Eski ad yalnızca NOTICE ve LICENSE kredi satırında.
- Kamera açılışta açık. El modeli lite, 15 fps, CPU. `Ctrl+Shift+H` kamera, `Ctrl+Shift+M` kamera ve mikrofon.
- El hareketi: avuç veya "Rei" dinlemeyi açar. Yumruk iptal, sıkıştırma tıklama, işaret parmağı imleç. One Euro yumuşatma, baskın el, iki el pinch zoom, kaydırma sesi, daire geri al, 3 örnekli kNN kaydı, güven çubuğu ve ışık/mesafe kalibrasyon hesabı kodda.
- Cihaz köprüsü: arc reactor ve masa robotu sürücüleri, taklitler, durum hattı. Motorlar yalnızca "Rei dur" ve yumruk ya da E-stop ile durur. Firmware çizimleri `firmware/` altında, CI derlemez.
- Bu bilgisayar ve ADB telefon kontrolü. Onay sormak için `rei/config.json` içinde `confirm_actions`.
- Sahip yüzü: ArcFace buffalo_sc, şifreli gömme, ham kare yok. Tanıdık yüz Jagwey diye selamlanır. Tanınmayan yüz kabuk, telefon ve donanımı kilitler, reaktör amber yanar. Yüz 60 saniye yoksa dinleme durur.
- Ağ: localhost ve LAN, jeton. `REI_EXPOSE_PUBLIC=1` kapıyı açar.
- faster-whisper yolu CUDA int8 dener, olmazsa CPU int8. Boş dil Türkçe. İndirme hâlâ isteğe bağlı (model yüzlerce MB).
- Brifing cümlesi, "Rei, son PR" için `gh pr view`, telefon bildirim metni, düşük güç profili (`fps` 8, model `base`).

## Şu anki durum

Sürüm numarası 3.0.1. Desteklenen açılış Windows'ta `REI.bat`, geliştirmede `server` içinde `python main.py`. Telefon uygulaması `com.jagwey.rei.companion`, eşleştirme panodaki QR ile yapılır.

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
- 3.0.1 kurulum EXE ve tasinabilir zip sunucu, pano, baslaticilar ve requirements tasir. EXE ayrica uv varsa onu calistirir. Android APK `com.jagwey.rei.companion` 3.0.1, imzasiz yayinlanir.

## 2026-11-14 — El algılama, hareketli Kazuha ve telefon bağlantısı

### Tamamlanan ve kurulan
- El modeli yüklenmiyordu: canlı sunucu `.mjs` dosyasını `text/plain` gönderiyordu. JavaScript ve WASM MIME türleri düzeltildi. Canlı `.mjs` cevabı artık `text/javascript`.
- El modelinin yüklenme hatası artık görünür. Varsayılan 20 FPS; hızlı döngüde bile seçilen FPS sınırı uygulanıyor. Gerçek el/poz testi henüz yapılmadı; kamera görüntüsü tek başına başarı sayılmaz.
- Web Kazuha 16–24 saniyede bir kısa yürüyüş yapar; azaltılmış hareket tercihini korur, panel açıkken görünmez. Önceki yüksek çözünürlüklü atlas, yavaş düşüş ve masaüstü zamanlama düzeltmeleri bu commit'e dahil.
- ADB artık Android SDK klasöründe de bulunuyor; eksik araç/zaman aşımı anlaşılır hata verir. Telefon komutları ana sunucu döngüsünü kilitlemez. Koyu temada QR beyaz zeminli.
- Android eşleştirme anahtarı web oturum kapısında reddediliyordu. Yalnızca izinli companion uçları için mevcut anahtar + yerel ağ kontrolü eklendi. Web paneli, dosyalar, token alma ve yüz sıfırlama bu istisnaya dahil değil.
- Kurulu `C:\Users\Osman\Rei` güncellendi ve yeniden açıldı. Yalnızca kurulumdaki `.env` için `REI_HOST=0.0.0.0` ayarlandı; özel ayarlar Git'e alınmadı. Genel panelin oturum koruması korunuyor.

### Doğrulama
- El hareketi sınıflandırma JS testi, maskot dinlenme/resim/menü testleri, 5 masaüstü hareket testi, cihaz test paketi ve 4 yeni ADB/companion kimlik testi geçti.
- `127.0.0.1` ve `192.168.0.21` üzerinde yetkili `/rei/state` HTTP 200. Canlı `/rei/phone` devices çağrısı artık HTTP 200 / ok=true.
- ADB cihaz listesi BOŞ. Telefonda kurulum veya gerçek uçtan uca bağlantı doğrulanmadı. Aynı bilgisayardan LAN adresini test etmek telefon üzerinden erişimi kanıtlamaz; mevcut ağ profili Public, güvenlik duvarı kontrolü gerekebilir.
- Canlı kamera ile gerçek el algılaması ve yürüyüşün görsel kabulü henüz yapılmadı. Tam depo test paketi çalıştırılmadı.

### Antigravity için sonraki somut işler
1. Telefon USB'de görünür olduğunda `adb devices -l`; yetkili cihazda `adb reverse tcp:7777 tcp:7777` ile USB bağlantısını doğrula. Wi-Fi için mevcut QR ile aynı ağdan dene; gerekirse yalnızca yerel alt ağ/7777 için güvenlik duvarı kuralı ekle. Token'ı loglama.
2. Kamera panelinde gerçek FPS ve model hatasına bak; avuç, işaret, pinch ve yumruk hareketlerini kullanıcıyla doğrula. Karanlık ışıkta ve iki el için test et. Sahip/yüz güvenlik kapılarını kaldırma.
3. Maskotun yürüyüşünü, sürüklemeyi ve panel açılmasını gerçek arayüzde test et. Tam ekran uygulamalarda/oyunda düşük güç veya gizlenme seçeneği ekle.
4. Jarvis için sonraki ürün işleri (henüz uygulanmadı): tek bağlantı sağlık ekranı + yeniden bağlan, telefon/PC görev devamlılığı, kullanıcının düzenleyebildiği kalıcı hafıza, sabah brifingi, bildirim önem filtreleri, görev iptali/geri alma ve işlem günlüğü. Önce bu turdaki gerçek cihaz kabulünü bitir.

Kaynak repo private `jagwey/rei`, dal `main`. Hesaplar, `.env`, token, data/, build/, output/, Android Gradle önbelleği commit'e alınmamalı. Yeni release/APK üretilmedi.
