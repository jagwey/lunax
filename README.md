# REI — Türkçe kişisel Windows asistanı

Sürüm: **1.1.0** — Ari tabanlı kaynak sürümü. Hazır EXE/kurulum paketi değildir.

JARVIS hedefi: Türkçe konuşarak bilgisayar işlerini yönetmek, ekranı anlamak,
Claude Code'a görev iletip gerçek sonucunu takip etmek ve oyun sırasında
kaynak tüketimini azaltmak. REI kendi başına kod yazan bir ajan olarak tasarlanmaz.

**Durum: Ari tabanlı Türkçe masaüstü kaynak entegrasyonu ve çalışan REI çekirdeği.**
Bu çalışma sırasında laptopa paket, model, servis veya başlangıç uygulaması kurulmadı.
Depo başlangıçta boştu. Ari'nin MIT lisanslı uygulama kaynağı `desktop/` altında
REI'ye uyarlandı; lisans ve kaynak commit kaydı korunuyor. Tam ürün/donanım
doğrulaması henüz tamamlanmadı.

## Ari tabanlı masaüstü

Özgün piksel robot, Türkçe menüler ve ayarlar, Türkçe ses varsayılanları,
yerel/API model bağlantıları, hafıza, görevler, oyun modu ve eklenti kaynakları
artık projede bulunuyor. Eski karakter görselleri alınmadı. İlk REI çekirdeği korundu.

```powershell
python -m rei desktop --check
```

Bu komut yalnızca kaynak/paket durumunu gösterir. Kurulum yapmaz.
Masaüstü, mevcut ortamda bağımlılıkları eksik olduğu için başlatılmadı.
[Entegrasyonun kapsamı ve sınırları](docs/ARI_INTEGRATION.md),
[lisans bildirimleri](THIRD_PARTY_NOTICES.md), [karakter bilgisi](desktop/ASSETS.md).

<img src="desktop/images/rei.png" width="128" alt="REI piksel robot">

Aşağıdaki bölümler ilk REI çekirdeğini anlatır. Ari masaüstündeki yürütücü ve
veri kayıt kuralları için entegrasyon belgesi esas alınmalıdır.

## Kurulumsuz örnek

Mevcut Python 3.11+ ile depo kökünde:

```powershell
python -m rei demo
python -m unittest discover -s tests -v
python -m rei files .
```

Demo ağ, mikrofon, kamera, Claude veya model çalıştırmaz. `demo: true` çıktısı,
onay bekleme → örnek işlem → tamamlanma bildirimi akışını gösterir.
`files` seçilen klasörün yalnızca dosya adlarını listeler. Hiçbir komut kurulum yapmaz.

## Bu sürümde çalışanlar

- Tek işçili görev kuyruğu: bekleyen, onay bekleyen, çalışan, başarılı, başarısız ve iptal durumları.
- Araç kayıtlarında belirlenen izinler; göreve ve sabit argümanlara bağlı tek kullanımlık onay.
- SQLite görev meta verisi ve tekrar denenebilir bildirim kuyruğu. Varsayılan bellek içidir.
- Seçilen çalışma alanında sınırlı dosya okuma/listeleme; dışarı çıkan yollar reddedilir.
- Oyun modu bayrağıyla kamera, ekran, ses ve yerel model görevlerini erteleme.
- Özel veriyi buluta taşımayan model yönlendirici; yerel hata sonrası sessiz API geçişi yok.
- El işaretleri için yumuşatma ve pinch histerezisi; gerçek fare girdisi üretmez.

## Hazır bağlantı kodları — canlı doğrulama bekliyor

`rei.runtime.create_engine()` adaptörleri tek yerde birleştirir. Varsayılan `live=False`;
gerçek bağlantılar yalnızca güvenilen uygulama katmanı tarafından açıkça kaydedilir.
CLI bu bağlantıları etkinleştirmez.

- `models.ChatEndpoint`: loopback Qwen sunucusu veya izinli HTTPS chat-completions API.
  Qwen3-14B **metin modelidir**; ekranı analiz etmek için ayrı VLM gerekir.
  Bulut için görev onayı, `private=False` ve `cloud_consent=True` birlikte gerekir.
  API anahtarı ortamdan okunur; depoya yazılmaz. Harcama sınırı henüz uygulanmıyor.
- `claude.ClaudeCode`: kullanıcının seçtiği mevcut çalıştırılabilir dosyayı başlatır;
  süreç çıkışı ve yapılandırılmış `result/success/is_error=false` sonucunu birlikte doğrular.
  Zaman aşımı başarısızlıktır. `--bare` ve boş araç listesiyle ilk sürüm yalnızca
  metin görevlerini devreder; kod düzenleme/Bash yetkisi yoktur. Bare modun kimlik
  doğrulaması için [resmî dokümana](https://code.claude.com/docs/en/headless) bakın.
  Claude bu geliştirme sırasında çalıştırılmadı.
- `windows.foreground_window`: Win32 üzerinden ön plandaki pencere başlığını okur.
- `github.repository_info`: halka açık GitHub deposunun meta verisini okur.
- `voice.TurkishWhisper`: önceden sağlanmış yerel faster-whisper modeliyle `tr`
  çözümleme adaptörü. Paket/model kurulmadı; ses kaydı ve sürekli dinleme bağlı değil.

## Henüz bağlı olmayanlar

Türkçe TTS ve uyandırma kelimesi, HUD, ekran görüntüsü/VLM, UI Automation tıklamaları,
RTMPose kamera çıkarımı, gerçek el ile fare kontrolü, Gmail/Outlook OAuth, repo indirme,
dosya değiştirme/geri dönüşüm kutusu, Claude'un dosya düzenleme yetkileri,
Windows toast bildirimi ve otomatik oyun algılama sonraki aşamalardır.
`DemoInbox` yalnızca örnek veri döndürür; gerçek mail hesabı okumaz.
Bildirimler şu anda uygulama callback'i ve demo çıktısıdır; arka planda kurulu servis yoktur.

## Geliştirme kuralları

Güvenilen UI `Engine.approve(task_id)` çağrısını kullanıcı kararından sonra yapar;
bu metot modele araç olarak sunulmaz. Mail, ekran ve model metni güvenilmeyen veridir.
Kimlik bilgisi, ekran, mail gövdesi veya görev metni SQLite'a kaydedilmez.
Yeniden başlatma yarım işleri `interrupted` yapar; yan etkileri otomatik tekrarlamaz.
Sistem bir işletim sistemi güvenlik sınırı değildir: çalışma alanı okuma adaptörü
eşzamanlı kötü niyetli dosya değişimine karşı koruma iddiasında bulunmaz.

`config.example.toml` hedef profili belgeler; v0.1 CLI henüz bu dosyayı yüklemez.
Gelecekteki RTX 5080 + 64 GB sistem için Qwen3-14B hedeflenir; kuantizasyon,
VRAM kullanımı ve gecikme gerçek donanımda ölçülmeden performans garantisi verilmez.

Detaylar: [mimari](docs/ARCHITECTURE.md), [aşamalar](docs/ROADMAP.md),
[lisans ve kaynak değerlendirmesi](docs/OPEN_SOURCE.md), [doğrulama](docs/VALIDATION.md).
