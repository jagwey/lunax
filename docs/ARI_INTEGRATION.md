# Ari tabanlı REI masaüstü entegrasyonu

## Aktarılan kaynak

Ari'nin MIT lisanslı Python uygulaması `desktop/` altında geliştirme tabanı oldu.
İlk REI çekirdeği `rei/` altında korundu. 388 orijinal kaynak/veri dosyasının
commit ve SHA-256 kaydı `third_party/ari/source.json` içindedir. Yeni REI
dosyaları ve uyarlamalar bu kaydın üzerinde ayrıca tutulur.

Kaynak kapsamı: Qt arayüzü, STT/TTS sağlayıcıları, yerel/API model sağlayıcıları,
hafıza, dosya/web araçları, görev planlama/yürütme, denetim ve izin kontrolleri,
oyun modu, eklenti/MCP/Google bağlantı kodları ve upstream testler.
Kodun depoda olması bu sağlayıcıların yapılandırıldığı veya canlı doğrulandığı anlamına gelmez.

## REI uyarlamaları

- Sistem tepsisi, karakter menüsü ve ayar/yardım ekranlarındaki `_()` ile
  işaretlenmiş 574 sabit arayüz metninin Türkçe karşılığı eklendi. Sayı bir testle
  güncel kaynak üzerinden doğrulanır. Dinamik hata metinleri, sağlayıcı yanıtları
  ve arayüz dışındaki bazı bildirimler İngilizce kalabilir.
- Türkçe varsayılan dil; STT `tr-TR`, Edge sesleri Ahmet/Emel. Edge çevrimiçi
  bir sağlayıcıdır; tam çevrimdışı Türkçe ses kalite doğrulaması yapılmadı.
- Robot görseli eski karakterin bütün pozlarının yerini aldı. Maid/romantik
  varsayılan kişilik ve örnekler nötr Türkçe asistan kişiliğiyle değiştirildi.
- Segoe UI kullanılır; upstream font dağıtılmaz.
- REI uygulama/mutex kimliği ve `.rei_runtime` / `REI_APP_DATA_DIR` ayrıldı.
  Eski `%AppData%/Ari` otomatik okunmaz.
- Ari güncelleme kanalı kapalıdır. REI'nin kendi GitHub Releases güncelleyicisi
  yalnızca doğrulanmış boyut/SHA-256 ile kendi installer'ını kabul eder.
  Kod imzalama sertifikası henüz yapılandırılmamıştır.
- Qwen3-14B sunucu hedefi ayarlı; ön ısıtma ve ağırlığı dağıtılmayan yerel karar
  motoru varsayılan kapalıdır. Hiçbir model bu çalışma sırasında indirilmedi.
- Ari'nin gerçek `on_agent_complete` olayları kimlikli REI günlük/outbox kaydına
  dönüşür. `achieved is True` dışında başarı kaydı üretilmez. Tekrarlanan olaylar
  bildirim oluşturmaz. Oyun modunda bildirimler bekler. Tepside REI görev geçmişi açılır.

## Başlatma ve kurulum sınırı

Mevcut kaynak için kurulum yapmadan kontrol:

```powershell
python -m rei desktop --check
```

Bu komut paket kurmaz, masaüstünü başlatmaz, kamera/mikrofon açmaz.
`desktop/requirements-upstream.txt` upstream'in referans bağımlılık listesidir;
güncel Windows paket bağımlılıkları `windows/requirements-build.txt` içindedir.
Laptopa Python geliştirme paketleri veya büyük modeller kurulmaz.

Gelecekte ayrı Windows ortamı hazırlandığında `python -m rei desktop` kaynak
uygulamayı açar. Başlatıcı eksik temel paketlerde durur ve otomatik kurulum yapmaz.
Kaynak başlatma için checkout gerekir. EXE ve per-user installer ayrı Windows
runner'ında üretilir; gerçek paket testleri geçmeden yayımlanmaz.
GUI açıldıktan sonra upstream'den gelen Kur/İndir düğmeleri kullanıcı tercihiyle
kurulum başlatabilir; mevcut geliştirme sırasında bunlar çalıştırılmadı.

## İzinler ve veri

JARVIS paneli ve piksel robot aynı uygulamanın iki görünümüdür. MediaPipe/OpenCV
kamera işçisi yalnızca açık istekle çalışır; kareleri bellekte işler. El ile fare
kontrolü ayrıca açılır. F8 ve oyun modu kamerayı durdurur. `rei/hands.py` donanımdan
bağımsız hareket durum makinesidir; OS fare girdisini `ui/hand_camera.py` uygular.
`rei/local_intents.py` belirli Türkçe panel komutlarını model olmadan tanır.

Oturumluk tam erişim anahtarı AICommand araç dağıtımını açar; silme, üzerine
yazma ve mail gönderme için hedefli onay korunur. Windows hesabının yetkileri
geçerlidir. Trusted eklentiler ve legacy hızlı komutlar kendi kontrollerini kullanır.

Ari'nin görev yürütücüsü kendi izin, doğrulama, geçmiş ve hafıza kodunu kullanır.
İlk REI `Engine` sınıfı bütün Ari araçlarına otomatik uygulanmış bir güvenlik katmanı
değildir. Yeni köprü görev sonucunu ve meta veriyi aktarır; görev metnini REI
SQLite günlüğüne yazmaz. Ari'nin kendi konuşma hafızası ve denetim kayıtları ayrı
ayarlarına tabidir; tüm uygulama için "özel içerik hiç kaydedilmez" iddiası yoktur.

Claude Code adaptörü `rei/claude.py` içinde korunur. Henüz Ari'nin sesli araç
listesine bağlanmadı; dosya düzenleme yetkileri de açılmadı. Türkçe yönerge,
bağlantı yokken görev devredilmiş gibi davranılmamasını ister. UFO/RTMPose gibi
başka motorlar bu değişiklikte eklenmedi; lisans incelemesi entegrasyon sayılmaz.

## Doğrulama

Çekirdek ve yerelleştirme testleri kurulum gerektirmez. Qt önizlemesi için ayrı
GitHub Windows job'u yalnızca uzak runner'a GUI test paketleri kurar; kullanıcı
laptopuna paket kurmaz. Test model/API/mikrofon başlatmadan Türkçe tepsi menüsünü,
ayar sekmelerini, Türkçe ses seçimini ve robotun yüklenmesini kontrol eder.
Kaynak derleme kontrolü tüm aktarılan Python dosyalarını kapsar.
Upstream testlerin hepsinin geçtiği veya ses/otomasyonun canlı doğrulandığı iddia edilmez.
