# REI ilerleme kaydı

Her oturumda önce bu dosyayı oku. Ayrıntılı eski sürüm geçmişi `../progres.md`;
başka yerel çalışmalar kullanıcıya aittir ve topluca commit edilmemelidir.

## 2026-11-05 — Ana dal, yerel klasör ve kapalı kaynak dağıtımı

Kullanıcı kaynakları kapattı; bundan sonra geliştirme `main` dalında ve
`C:\Users\Osman\OneDrive\Desktop\Projects プロジェクト\Y.U.R.E.İ` klasöründedir.
Klasörün eski web-shooter `.git` kaydı geri alınabilir şekilde
`C:\Users\Osman\Documents\Codex\repo-metadata-backups\YUREI-old-web-shooter-git-20261105-222225`
konumunda korundu; eski iptal edilmiş uygulamanın dosyaları geri getirilmedi.
`jagwey/rei` GitHub deposu private yapıldı ve API üzerinden doğrulandı.
Herkese açık `jagwey/rei-releases` yalnızca dağıtım belgeleri ve ikili paketler içindir.
Faz 1 dalı main'e fast-forward alındı; diğer remote dallar korunur.
Güncelleme ve installer adresleri yeni dağıtım deposuna yönlendirildi.
Yeni geliştirme lisansı, eski MIT ve üçüncü taraf bildirimleri ayrıldı.
Kaynak arşivi hazırlayan publish akışı binary-only hazırlık akışına çevrildi;
yerel yayıncı yalnızca installer/portable/doğrulama/özet dosyalarını kabul eder.
Dağıtım ve sonraki sürümler için ayrıntılar: [DISTRIBUTION.md](DISTRIBUTION.md).
Alpha.2 ikili dosyaları aynıdır; yeni güncelleme adresi sonraki build'e girecektir.
117 çekirdek testi (1 atlandı), eski UI smoke ve 7 çalışma alanı kontrolü geçti.
Yayıncı planı kaynak ZIP'ini dışarıda bıraktı. Dağıtım transferi `42094645390`
başarılı; public sürümde yalnızca installer, portable, verification ve SHA256SUMS
bulunur ve dört dosyanın özetleri yerelle eşleşti. Tek kullanımlık transfer
bağlantısı GitHub Secret'ından, transfer workflow'u public ana daldan kaldırıldı.
[Herkese açık alpha.2](https://github.com/jagwey/rei-releases/releases/tag/v2.0.0-alpha.2)
yayımlandı; önceki kaynak arşivleri sadece private depoda kaldı.

## 2026-11-05 — REI 2.0 Rebirth Faz 1

Alpha.2 Windows paketi: build sürümü 2.0.0 / kanal alpha, kaynak
`beda3697cffdcaa5f9c42b8032bd1738ab4968c4`. [Windows build](https://github.com/jagwey/rei/actions/runs/42088184992)
başarılı: 116 kaynak testi (1 atlandı), 7 Qt kontrolü; gerçek portable ve kurulu
EXE açılış/kapanış, MediaPipe ve maskot kontrolleri, installer, updater ile yeniden
açılış ve uninstall geçti. İki GUI raporunda error_count=0. Core CI
`42088150262` başarılı. Kararlı/latest korunur; gerçek hesap/cihaz kabulü ayrı kalır.
Yeni paketler [alpha.2](https://github.com/jagwey/rei/releases/tag/v2.0.0-alpha.2)
sayfasındadır. Aşağıdaki alpha.1 kaynak kaydı tarihsel durumdur.

Doğru `jagwey/rei` kaynağı temiz ayrı checkout'a alındı:
`C:\Users\Osman\Documents\Codex\rei-rebirth`, dal `feat/rei-2-rebirth`.
Başlangıç `fc0fb666b6c0e2125e0908eb83ad4d414ac44f18`.
Eski yanlış remote'lu veya silinmiş yerel proje klasörleri değiştirilmedi.

Yeni varsayılan PySide6 çalışma alanı gerçek sohbet, CLI ajan başlatma/stream/
iptal, plan/adım/araç/onay olayları ve metadata görev geçmişine bağlıdır.
Sohbet içeriği yeni geçmişe yazılmaz; kesilen işler tekrar yürütülmez.
Merkezi izinler ve mevcut kullanıcı ayarları korunur. Kamera stop UI'da beklemez.
CLI kısa çıktısının tamponda beklemesi ve erken iptal durumu düzeltildi.

Kontroller: 116 çekirdek test (1 atlandı), 7 yeni Qt/entegrasyon kontrolü,
71 mevcut sağlayıcı testi ve eski masaüstü UI smoke kontrolü geçti.
Ek `test_main_startup.py` kontrolünde 3 hata mevcut; değişmemiş başlangıç commit'i
ile aynı üç hata doğrulandı. Ayrıntı Faz 1 kaydında; tam açılış kabulü yapılmadı.
Qt testleri gerçek olay döngüsü/QThread ve yerel Python CLI alt sürecini kullanır;
model ve hesap çağrıları fixture'dır. Önizleme `docs/assets/rei-workspace-2.png`.

Araştırma, yeniden kullanım, gelecek faz sınırları: [REBIRTH_PHASE1.md](REBIRTH_PHASE1.md).
Yeni runtime bağımlılığı yok. Yeni ekran tam İngilizceye çevrilmedi; pause,
çok ajanlı delegasyon, One Euro ve fiziksel Robot Studio tamamlanmadı.
Gerçek model/hesap, kamera, mikrofon, Android, robot ve RTX3060/16GB ölçümü
yapılmadı. Bu kaynak alpha yeni EXE/APK içermez; kararlı paketler korunur.

Yayımlandı: kaynak `3b301a2a1c2fdda1b23a11b5b13c8e1da1ad5007` feature dalına gönderildi.
[GitHub CI](https://github.com/jagwey/rei/actions/runs/42086176914) beş grubun
tamamında başarılı. [v2.0.0-alpha.1](https://github.com/jagwey/rei/releases/tag/v2.0.0-alpha.1)
kaynak ön sürümü; arşiv, SHA256SUMS ve doğrulama kaydı yüklendi, GitHub asset
özetleri yerel hash'lerle eşleştirildi. Latest/kararlı sürüme çevrilmedi.
Sonraki geliştirme Faz 2; paket/cihaz kabulü henüz yapılmadı.

## 2026-11-04 — REI 1.2.0 / Android 1.1.0 geliştirmesi

Kullanıcı hesap bağlamalarını sonraya bıraktı; bağlantı yerleri hazırlanacak.
Kapsamlı son kullanıcı testlerini kendisi/ucuz araçlarla yapacak. Bu turda
yalnızca derleme, mevcut temel kapılar ve kısa yerel arayüz kontrolleri yapılır.

Eklenen kaynak:
- Yönetim merkezi: ajan/proje kaydı, görev listesi/çıktı/iptal, hesap ve telefon
  paneli, kullanım sınırları, hafıza/beceri erişimi, kaynak ölçümü, acil durdurma.
- Codex/Claude/Cursor/OpenCode CLI adaptörleri; 2 paralel iş, en fazla 8 bekleyen,
  zaman aşımı ve Windows alt süreç ağacı iptali. Codex/Claude düzenleme ayrı Git
  worktree'de; ana projeye otomatik birleştirme yok. Cursor/OpenCode öneri/plan
  kipinde. Ajan sürecinin bitmesi gerçek test başarısı olarak sunulmaz.
- Windows UIA gözlemi ve snapshot/node ile Invoke/Value/Focus; Brave'de ayrı
  profil, sekme/denetim/metin gözlemi, benzersiz locator ve hedef URL kontrolü.
  Çerez/şifre okuma ve keyfi JavaScript aracı yok.
- Model çağrılarında SQLite meta veri sayacı, ihtiyatlı token rezervasyonu,
  ayarlanabilir günlük token/USD sınırı ve kullanıcı fiyat kaydı. Fiyatı bilinmeyen
  model USD sınırı açıkken durur. CLI kullanım faturası bu sayaca dahil değildir.
- Kaynak ölçümü CSV, mevcut oyun modunda kamera durdurma ve boşta yerel Ollama
  modelini unload isteği. GPU değeri yalnızca isteğe bağlı nvidia-smi ölçümünde var.
- Hesap bileşenleri Windows paketine dahili alınır; eski REI-connections eklentisi
  dosyası korunarak mükerrer köprü çalıştırması engellenir. Hesaplar bağlanmadı.
- İsteğe bağlı Telegram/Discord /rei komut dinleme: özel/izinli gönderici,
  kanal sınırı, yeniden çalıştırmayan cursor; yeni ayarlar varsayılan kapalı.
- Android: isteğe bağlı pinlenmiş TLS kablosuz bağlantı ve kullanıcı tarafından
  açılan erişilebilirlik ajanı. Ekran gözlemi/snapshot, uygulama açma, geri/ana ekran,
  dokunma/metin/kaydırma; değişiklikler telefonda ayrıca onaylanır. Android kilitleri
  aşılmaz, SMS/özel veritabanı/root erişimi eklenmedi. İzinler kapalı başlar.
- Yeni kurulum API-first OpenRouter free profili; mevcut ayarlar değiştirilmez.
  Yerel model indirilmez, ücretli servis veya abonelik açılmaz.

Temel kontroller: Python derlemesi; 112 mevcut çekirdek testi (1 atlandı);
Qt ana ekran ve yönetim paneli oluşturma; yerel sahte istemciyle bütçe/meta veri
kontrolü başarılı. İlk Android 1.1.0 derlemesi başarılı; son kaynakla tekrar
derlenerek paketlenecek. Hesap ve donanım uçtan uca testleri yapılmadı.

Kaynak commitleri: `ba1de0f`, SDK/kurulum düzeltmesi `d34a239`, Android onay
yenilemesi `20785ab`, arka plan kontrolü `8c8063c`, CLI keşfi `dcf078d`, Android
ağ izni/planlama hata yönetimi `112ff12`. Windows installer kaynağı
`dcf078d4ca46cdd5318e0576f5ca1386b42485a0`;
derleme [41884332312](https://github.com/jagwey/rei/actions/runs/41884332312) başarılı.
Core ve Android kaynak akışları bu commitlerde başarılı. Android son sürümde
JobScheduler ile yaklaşık 15 dakikalık arka plan bildirim kontrolü de eklendi;
kesintisiz/anlık teslim garantisi yoktur. Son APK yeniden derlendi.

Windows paket derleme/açılış kontrolü ve Core/Android kaynak akışları başarılı.
Android 1.1.0 bağlı telefona veriyi silmeden güncelleme olarak yüklendi; sürüm
doğrulandı. Release'ler: [Windows 1.2.0](https://github.com/jagwey/rei/releases/tag/v1.2.0)
ve [Android 1.1.0](https://github.com/jagwey/rei/releases/tag/android-v1.1.0).
Son kullanıcı testi tamamlandı denmez; gerçek hesap bağlantıları bu turda yapılmadı.

Yayın [41886027073](https://github.com/jagwey/rei/actions/runs/41886027073) başarılı;
Windows latest `v1.2.0`, Android `android-v1.1.0`, ikisi de taslak/önizleme değil.
İndirilen installer ve APK SHA-256 değerleri release metadata ile doğrulandı.
Yerel PC kurulumu açık REI.exe dosyasına erişim engeliyle (Inno exit 5) geri
alındı; **bilgisayarda hâlâ 1.1.14**, telefonda **1.1.0** var. Eski REI tamamen
kapatılıp indirilen 1.2.0 installer çalıştırılmalı. Hesap ayarları değiştirilmedi.
[Son test devir kılavuzu](TEST_HANDOFF.md) hazır; gerçek kullanım doğrulaması bekleniyor.

## Önceki kayıt — PROJECT REI / Faz 1

Başlangıç: `main`, `1b50b5b`; Windows 1.1.14 ve Android 1.0.0 zaten yayımlı.
Mevcut Ari/PySide6 sağlayıcı, araç, ses, hafıza, MCP ve görev altyapısı korundu.
Yeni framework veya model indirilmedi. Referans incelemesi:
[OPEN_SOURCE_REFERENCES.md](OPEN_SOURCE_REFERENCES.md).

Uygulanan:
- Tam eşleşen Türkçe çok adımlı yerel akış: Brave + GitHub profili + REI klasörü.
  HUD'a bağlı; API/LLM çağrısı yok. CLI `quick` önizleme ve açık `--execute`.
- Hedefler işlemden önce doğrulanır; genel shell yok. Kısmi hata ve iptal ayrı
  sonuçtur; süreç açılması içerik doğrulaması olarak raporlanmaz.
- Çekirdekte SAFE/MONITOR/ASK/BLOCK; eski tek kullanımlık onay korunur.
- Güncel mimari, altı fazlı yol haritası ve güvenlik sınırları yazıldı.

Doğrulama:
- `py -3.13 -m unittest discover -s tests -q`: 112 test, başarılı; 1 platform testi atlandı.
- `python -m rei demo`: onay öncesi bekleme, onay sonrası başarı ve tek bildirim.
- `python -m rei quick ... --project .`: bu bilgisayardaki Brave, GitHub sahibi
  ve Unicode proje yolu doğru önizlendi; uygulama başlatılmadı.
- `scripts/desktop_ui_smoke.py`: başarılı; erişim kapalıyken açma çağrısı yok,
  erişim açıkken tam komut yerel yola gidiyor ve model işçisi başlamıyor.
  Kamera/ses cihazı kullanılmadı, gerçek uygulama başlatma mock edildi.
- Secret store 14 (1 atlandı), model router 3, provider 71 test başarılı.
  Toplam 200 birim test çalıştı, 2 atlandı. Provider davranış testleri gerçek
  istemci oluşturmuyor; timeout testi yalnızca kendi yerel HTTP sunucusunu kullanır.
- Eski provider beklentileri korunan ham araç protokolü ve temizlenen duygu
  etiketlerine uyarlandı. Sır testi sabit anahtar sayısı yerine tüm API anahtarı
  alanlarının şifreli depoda olmasını denetliyor. Bu gruplar CI'a eklendi.
- Aynı çekirdek ve Qt kontrolleri GitHub `Core tests` akışında, sağlayıcı/şifre
  testleri de bu akışın masaüstü işinde çalışır. [Çalıştırmalar](https://github.com/jagwey/rei/actions/workflows/test.yml).

Sınırlar: Bu kaynak güncellemesidir; kurulu EXE/APK değişmedi. Gerçek Brave
sayfası/Explorer açılışı bu turda gözlemlenmedi. 8 GB RAM/RTX 3060, ses ve oyun
performansı ölçülmedi. Faz 1'in temeli çalışır; şartnamenin tümü tamamlanmadı.

Sıradaki işler: ortak masaüstü politika adaptörü, izole kodlama ajanı yaşam
döngüsü ve onaylı Brave locator adaptörü. Fiyat/bütçe kaydı olmadan maliyet
kontrolü tamamlandı denmez. Ajan entegrasyonları ve donanım özellikleri için
[ROADMAP.md](ROADMAP.md) kabul ölçütlerini uygula.

## 2026-11-06 — Platform rebuild checkpoint

Branch `feat/rei-platform-rebuild`, base `920ba48`; no main merge or release.
Implemented bounded task graphs with six executor roles, node-specific approval,
existing runtime/CLI adapters, workspace task controls, observed-target computer
panel, One Euro hand profiles and bounded frame relay, robot simulation/studio,
MCP schema and permission checks, explicit provider fallback opt-in, session
microphone mute and opt-in DPAPI chat storage. SQLite transcript handle leak and
optional plugin startup failure fixed during verification.

Executed: root 164 tests OK (3 skips); desktop security/MCP/provider/retry/startup
104 tests OK; workspace Qt integration 8 tests OK (includes real task graph with
fixture executor and per-node approval). No account/model/camera/hardware use in
those checks. Voice/secret store 42 tests OK (1 skip); hands/relay 34 OK; companion
bridge 10 OK. Real DPAPI, isolated Brave observation and native UIA fixture pass.
Code commit `324a9db`. Local portable package at
`C:\Users\Osman\Documents\Codex\rei-platform-final\REI\REI.exe` passes model,
mascot and GUI startup/shutdown probes. A OneDrive output lock was avoided with
that new output directory. Legacy MediaPipe model loading fails from the Unicode
project path; use the ASCII portable directory. No installed app or APK changed.
See PLATFORM_VALIDATION.md for evidence and incomplete acceptance. Physical
firmware/camera/microphone, Notepad and real model/coding account tests remain
unverified. No main merge, GitHub push or release publication performed.

### GitHub delivery request

The user subsequently authorized uploading the repository. GitHub metadata
confirmed `jagwey/rei` is private. Delivery targets only
`feat/rei-platform-rebuild`; main and releases remain unchanged. This delivery
commit skips hosted CI; the local validation results above remain the evidence.
