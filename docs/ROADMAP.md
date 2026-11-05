# Aşamalı geliştirme

## REI 2.0 Rebirth — güncel beş faz, 5 Kasım 2026

1. **Faz 1 — uygulandı, kaynak ön sürümü.** Repo denetimi, yeni PySide6 çalışma
   alanı, Chat/Agents/Tasks, mevcut backend olayları ve temel otomatik kontroller.
   Gerçek hesap/cihaz kabul testi ayrıca gerekli. [Kapsam ve sınırlar](REBIRTH_PHASE1.md).
2. **Faz 2 — sırada.** Aynı orchestrator'da rol/delegasyon, merkezi izinli Windows
   UIA ve isteğe bağlı Playwright browser adaptörü; eylem sonrası yeniden gözlem.
3. **Faz 3 — sırada.** Mevcut el motoruna One Euro, profil/kalibrasyon ve gecikme/
   yanlış tıklama ölçümü. Mevcut iki el/21 landmark/hysteresis yeniden kullanılır.
4. **Faz 4 — sırada.** İsteğe bağlı seri JSON id/ACK/timeout/olay adaptörü ve
   donanımsız simülasyon. Fiziksel hareketler merkezi izin ve acil durdurmaya bağlı.
5. **Faz 5 — sırada.** RTX 3060 + **16 GB RAM** üzerinde ölçüm, oyun profili,
   Windows paketleme/güncelleme ve cihaz üstü uzun regresyon.

Pause ve gelecekteki modüller çalışıyormuş gibi gösterilmez. 2.0 kaynak ön sürümü
kurulu 1.2.0 Windows veya 1.1.0 Android paketini değiştirmez.
Aşağıdaki altı faz önceki 1.x planının tarihsel kaydıdır.

## Güncel altı faz — 4 Kasım 2026

İlk hedef: Windows 11, 8 GB RAM, RTX 3060 sınıfı laptop, oyunla eşzamanlı
kullanım. API/hibrit varsayılan tasarım; büyük yerel model zorunlu değil.
Özellik kodunun bulunması gerçek donanımda doğrulanması anlamına gelmez.

1. **Temel çalışan REI — mevcut ve genişletildi.** Qt metin arayüzü, sağlayıcı
   katmanı, araçlar, yapılandırma, DPAPI ve günlük zaten var. Bu turda deterministik
   Brave/GitHub/proje açma ve çekirdek dört seviye izni eklendi. Kabul: modelsiz
   örnek komut, reddedilen izin, kısmi hata, iptal ve sır içermeyen test sonuçları.
   Mevcut EXE'ye dağıtım ve gerçek pencere doğrulaması ayrıca yapılacak.
2. **Sesli REI — mevcut adaptörleri doğrula.** Türkçe/İngilizce, wake word,
   PTT, VAD/STT/TTS, mikrofon kapatma, sessiz mod ve araya girme. Kabul: fiziksel
   mikrofon/ses cihazıyla Türkçe örnek seti, yanlış uyanma ve kesme gecikmesi;
   isteğe bağlı model yükleme/boşaltma. Test edilmeden tamamlandı denmez.
3. **Computer Use — mevcut araçları sağlamlaştır.** Önce Win32/UIA ve uygulama
   API'leri, sonra izinli Brave Playwright/CDP adaptörü. Kabul: oturum izni,
   sayfa içeriğinde prompt injection denemeleri, işlem sonrası yeniden gözlem;
   riskli form gönderiminde somut onay ve çerez/şifre gizliliği.
4. **Agent Orchestration — mevcut kuyruğu genişlet.** Claude Code, Cursor,
   Codex, OpenCode için ayrı küçük adaptörler; Antigravity yalnızca desteklenen
   sözleşmeyle. Kabul: seçilmiş proje, izin reddi, paralel görev kimlikleri,
   zaman aşımı/iptal, yeniden açılışta belirsiz görevi tekrar çalıştırmama ve
   gerçek test raporu. CLI'nin açılması görevin bittiği anlamına gelmez.
5. **Hafıza ve MCP — mevcut altyapıyı birleştir.** Hafızayı incele/düzelt/sil,
   hassas veri varsayılanı, bağlam özeti, izinli araç keşfi. Kabul: veri silme,
   dış sunucu izin kapsamı ve kötü niyetli eklenti için ayrı süreç sınırı.
   Aynı süreçteki eklenti güvenlik izolasyonu olarak sunulmaz.
6. **Optimizasyon ve dağıtım.** Oyun sırasında animasyon/dinleme bütçesi,
   boşta CPU/RAM/GPU, model unload, istek token/maliyet kaydı, installer/update.
   Kabul: hedef donanımda ölçülen boşta/oyun/ses değerleri, imza/hash ve yükseltme
   kontrolleri. Mevcut yayın zinciri var; yeni kaynak değişikliği yeni EXE değildir.

Bağımlılıklar: ortak izin kapısı yeni yan etkili adaptörlerden önce; maliyet ve
gizlilik sınırı sağlayıcı fallback genişletilmeden önce; kaynak ölçümü yeni
ağır modellerden önce. Güçlü 32–64 GB masaüstü profili daha sonra eklenebilir.

## Tarihsel ilk yol haritası

Aşağıdaki eski donanım ve gelecek ifadeleri arşivdir; güncel hedef üstteki
altı faz ve [PROGRESS.md](PROGRESS.md) kaydıdır.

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
