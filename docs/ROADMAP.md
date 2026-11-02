# Aşamalı geliştirme

Güncelleme: Ari'nin kaynak uygulaması Türkçe arayüz ve yeni robotla `desktop/`
altına entegre edildi. Aşağıdaki ilk planın GUI/STT/TTS/oyun bağlantı kodlarının
bir bölümü artık Ari'den geliyor; gerçek cihaz doğrulaması hâlâ gereklidir.
[Güncel kapsam](ARI_INTEGRATION.md).

## 0 — Tamamlanan çekirdek

Kurulumsuz demo, görev/onay sistemi, SQLite meta veri/outbox, dosya okuma,
adaptör kayıt noktası, model taşıması ve yönlendirme kuralları, Claude sonuç denetimi,
el filtresi ve ağ/donanım gerektirmeyen testler.

## 1 — Gerçek cihaz bağlantıları

Yalnızca kullanıcı gelecekte kurulum istediğinde ayrı ortam hazırlanır.
Türkçe STT modeli ve TTS sesi seçilip lisans/kalite kontrol edilir. UIA ağaç okuma,
pencere odağı ve ekran gözlemi eklenir. Kabul: Türkçe örneklerde STT ölçümü,
her işlem sonrası durum doğrulama ve kayıt göstergesi; izinsiz ekran aktarımı olmaması.

## 2 — Claude işçisi ve dosya işleri

SDK izin callback'i, seçilmiş izole proje, sınırlı Read/Edit araçları,
asenkron görev kuyruğu, süreç iptali ve Windows toast eklenir.
Kabul: gerçek görev, hata, izin reddi, zaman aşımı ve uygulama yeniden başlatma
senaryolarında yanlış başarı bildirimi olmaması. Sonra güvenilir repo klonlama
(hiçbir kurulum scriptini çalıştırmadan) ve geri dönüşüm kutusu adaptörü.

## 3 — Mail ve hibrit model

Gmail/Graph için salt okunur minimum OAuth kapsamı, Windows Credential Manager,
güvenilmeyen mesaj işaretleme ve özel içerik filtresi. Sağlayıcı başına harcama
bütçesi ve API zaman aşımı. Kabul: kimlik bilgilerinin depoda/logda bulunmaması,
özel veri için izin olmadan ağ isteği çıkmaması. Mail gönderme ayrı aşama.

## 4 — Eller, oyun ve HUD

RTMPose el modeli için ağırlık/veri seti lisansını ayrı doğrula; kamera ONNX worker'ı
ve mevcut el filtresine bağla. Kaybolan elde imleç hareketini durdur, güven puanı
eşiği ve acil kapatma tuşu ekle. Oyun algılama, gerçek model boşaltma ve HUD.
Kabul: ölçülmüş gecikme/CPU/GPU kullanımı, uzun kullanımda yanlış tıklama oranı,
oyun açıkken kamera/model worker'larının durması. YOLO seçeneği lisans kararı
alınmadan veya gerçek hand-keypoint modeli belirlenmeden eklenmez.

## 5 — RTX 5080 donanım ölçümü

Qwen3-14B için seçilmiş kuantizasyon, bağlam uzunluğu ve VRAM ölçümü; STT ile
eşzamanlı çalışma, oyun FPS etkisi, Türkçe araç seçimi doğruluğu ve bulut maliyeti.
Ölçüm olmadan "en hızlı/en iyi" veya belirli FPS/RAM taahhüdü yoktur.
