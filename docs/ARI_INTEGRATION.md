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
- Ari güncelleme kanalı varsayılanda ve kontrol işlevinde kapatıldı; manuel
  manifest çağrısı da engellenir. REI için ayrı imzalı güncelleme hattı henüz yok.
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
tam temiz kurulum yolu bu sürümde doğrulanmış değildir. Mevcut laptopa kurulmadı.

Gelecekte ayrı Windows ortamı hazırlandığında `python -m rei desktop` kaynak
uygulamayı açar. Başlatıcı eksik temel paketlerde durur ve otomatik kurulum yapmaz.
Kaynak checkout gerekir; masaüstü dosyaları henüz bağımsız wheel/EXE olarak paketlenmez.
GUI açıldıktan sonra upstream'den gelen Kur/İndir düğmeleri kullanıcı tercihiyle
kurulum başlatabilir; mevcut geliştirme sırasında bunlar çalıştırılmadı.

## İzinler ve veri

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
