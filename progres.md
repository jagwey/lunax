# REI — Devralma ve ilerleme kaydı

Son güncelleme: 5 Kasım 2026. Kullanıcı: Jagwey. Depo: https://github.com/jagwey/rei

## 1.2.4 — doğrulama düzeltmesi

- Desktop UI smoke testi genişletilmiş mascot atlasıyla uyumlu hale getirildi.
- 1.2.3 hibrit performans temeli ve test kapsamı korunur.

## 1.2.3 — hibrit performans temeli

- Python/PySide6 ana uygulaması korunur; MediaPipe/OpenCV ve Windows SendInput
  native-backed sınırları kullanılır.
- El performansı rolling window ile güncel gecikmeyi raporlar.
- Negatif sanal masaüstü koordinatları için SendInput normalizasyonu test edilir.
- Yeni DLL, ABI ve PyInstaller riski eklenmeden önce gerçek cihaz profili gereklidir.

## 5 Kasım 2026 — 1.2.2 inceleme düzeltmeleri

- README sürüm/release bağlantıları 1.2.2 ile hizalandı; eski geliştirme sürümü
  ifadeleri güncel ürün metniyle ayrıştırıldı.
- HUD 1280×720 sınıfı ekranlarda daha düşük minimum pencere boyutuyla açılabilir
  hale getirildi; komut alanı, günlük, görev durumu ve ana kontroller için erişilebilir
  adlar eklendi.
- AI görevleri artık hata oluştuğunda tamamlanmış gibi görünmüyor. İstek,
  plan, politika, yürütme, doğrulama ve kayıt adımları Türkçe durum etiketleriyle
  gösteriliyor; başarısızlık ayrı durum olarak korunuyor.
- Yerel çekirdek testleri ve Python derleme kontrolü tekrar geçti. Qt/ses smoke
  doğrulaması bu geliştirme makinesinde eksik PySide6 ve ses bağımlılıkları nedeniyle
  çalıştırılamadı; CI Windows runner doğrulaması gereklidir.

## Kullanıcının istediği ürün

Windows 11 üzerinde Türkçe kişisel bilgisayar asistanı. Kullanıcı kod yazdırmak
yerine günlük dosya/uygulama/mail/GitHub işlerini yürütmek, Claude Code'a görev
devretmek ve tamamlanınca bildirim almak istiyor. El kontrolü, oyun modu ve
gelecekte Qwen3-14B/API hibrit kullanım hedefleniyor. Nötr piksel robot karakter
kullanılır; Ari'nin orijinal karakteri ve maid/romantik kişiliği istenmiyor.

## Kaynak ve mevcut mimari

- `desktop/`: Ari VoiceCommand'un MIT lisanslı gerçek uygulama kaynağı;
  kaynak commit `766807a68e6552000dc15df3abc0ed67830e3ddf`.
- `rei/`: önce yazılan bağımsız görev, izin, dosya, Claude ve model çekirdeği.
- `desktop/ui/rei_bridge.py`: Ari görev sonuçlarını REI günlüğüne ve bildirime bağlar.
- `rei/updates.py`: yalnızca jagwey/rei GitHub Releases için sürüm/asset doğrulama,
  boyut ve SHA-256 kontrolü, indirme ve updater başlatma.
- `rei/update_helper.py`: ayrı küçük EXE; ana süreç kapanınca hash'i yeniden
  kontrol eder, per-user kurulum dosyasını çalıştırır ve REI'yi yeniden başlatır.
- `desktop/core/update_checker_rei.py`: Qt güncelleme kontrolü, boşta/oyun denetimi.
  Eski `core/update_checker.py` upstream referansıdır; canlı uygulama onu kullanmaz.
- `windows/`: PyInstaller + Inno Setup build ve gerçek paket smoke kontrolleri.
- `desktop/ui/jarvis_window.py`: JARVIS tarzı native kontrol paneli, robot/panel
  geçişi, kamera paneli ve oturumluk tam erişim anahtarı. Varsayılan panel görünümüdür.
- `desktop/ui/hand_camera.py` + `rei/hands.py`: MediaPipe 0.10.14/OpenCV ile yerel
  iki el/21 nokta takibi, tık/sürükleme/sağ tık/kaydırma/duraklatma. Kamera ve
  fare girdisi varsayılan kapalı. F8 global acil durdur; oyun modu kamerayı kapatır.
- `rei/computer_access.py`: AICommand araç dispatch'inde oturumluk erişim kapısı;
  silme, e-posta, mevcut dosya üzerine yazma gibi işlemlerde hedefli onay.
  Bu bir OS sandbox'ı değildir; trusted plugin/legacy hızlı komut yolları ayrı
  izin mantıklarını korur. Windows hesabının yetkileri aşılmaz.
- `third_party/ari/`: MIT lisansı, orijinal dosya SHA kayıtları ve değiştirilen dosyalar.

## Sürümler

- **v1.1.0 yayımlandı:** kaynak kod sürümü; EXE içermez. Türkçe arayüz ve robot
  uzak Windows GUI testinde doğrulandı. Kaynakta 37 test, yerelde 36 başarılı,
  symlink yetkisi gerektiren 1 atlama; seçilen 13 upstream testi ayrıca geçti.
- **v1.1.1 yayımlandı:** EXE, Türkçe per-user installer, GitHub otomatik
  güncelleme, JARVIS paneli, ayrıntılı el/kamera kontrolü ve bu devralma belgesi.
  Kullanıcı bu ek kapsamı ilk binary build sürerken açıkça istedi.
  [Release](https://github.com/jagwey/rei/releases/tag/v1.1.1), başarılı build
  `41527779984`. Son installer yerelde kuruldu: version/build commit, gerçek el
  inference ve GUI smoke başarılı (8.36 sn, 7 heartbeat, 0 hata, temiz çıkış).
  GitHub latest API digest'i yerel installer SHA-256 ile eşleşti; updater'ın
  gerçek yayımlanmış sürümü bulma ve kurulum dosyasını doğrulama yolu da geçti.
- **v1.1.2 paket hazır:** şehir arka planlı, camgöbeği HUD ana ekranı.
  [Doğrulama](https://github.com/jagwey/rei/actions/runs/41535154115) başarılı;
  release yüklemesi sürüyor. 1.1.1 kararlı sürüm korunur.

## Kullanıcı yetkisi ve yerel durum

İlk istek laptopa kurulum yapmamaktı. Sonraki açık isteği EXE üretmek, kurulum
yapmak ve denemek oldu; REI kurulumuna artık izin var. Paket önce uzak GitHub
Windows runner'ında üretilir/test edilir. Mevcut bilgisayara geliştirme bağımlılığı,
Ollama veya büyük model kurmayın; normal REI installer'ı yeterlidir.

Kullanıcının açık isteğiyle orijinal **Ari 1.4.0**, kayıtlı
`C:\Program Files\Ari\unins000.exe` üzerinden kaldırıldı. Ari.exe ve Uninstall
kaydı artık bulunmuyor. REI kaynakları korunuyor. Eski kişisel AppData verileri
elle silinmedi.

## Paket/güncelleme kuralları

- Per-user hedef: `%LOCALAPPDATA%\Programs\REI`; yönetici izni istemez.
- Kullanıcı verileri: `%APPDATA%\REI`; kaldırma/güncelleme bu verileri silmez.
- Büyük sohbet/ses modeli ağırlıkları paketlenmez. MediaPipe wheel'in küçük el/palm
  modelleri paketlenir ve kamera açmadan gerçek inference smoke ile kontrol edilir.
  Açılışta model ısıtma/otomatik CosyVoice kurulum
  sorusu kapalıdır. Türkçe çevrimiçi Edge TTS ve Google STT varsayılandır.
- Otomatik kontrol ve kurulum ayarlardan kapatılabilir. Yalnızca kararlı sürüm,
  beklenen `REI-Setup-X.Y.Z.exe` adı ve GitHub SHA-256 digest'i kabul edilir.
- Kaynak-only sürümler ve eksik upload'lar güncelleme sayılmaz. Düşük/eşit sürüm
  uygulanmaz. Oyun/görev sırasında kurulum ertelenir; başarısız bir sürüm otomatik
  olarak tekrar tekrar kurulmaz. Portable kopya otomatik kuruluma dönüşmez.
- İmzalama sertifikası yapılandırılmış değildir; imzalı paket iddiasında bulunmayın.
- Her yeni sürümde Python/masaüstü/build metadata sürümlerini birlikte artırın,
  gerçek installer build/smoke başarılı olunca Release yayımlayın. Kaynak tag'ini
  geriye dönük başka commit'e taşımayın. Aynı version'ın binary'sini sessizce değiştirmeyin.

## Test ve doğrulama

```powershell
python -m unittest discover -s tests -v
python -m compileall -q desktop rei windows
python -m rei desktop --check
```

GitHub `Core tests`: Windows/Linux Python 3.11/3.12 ve ayrı Qt GUI testi.
`Windows installer build`: elle tetiklenir; paketleri yalnızca runner'a kurar,
updater/main EXE üretir, installer üretir, gerçek EXE açılış/kapanış, kurulum,
kurulu EXE ve kaldırma testlerini yapar. Başarısız logların gerçek sebebini çözün;
testi geçsin diye hata kontrollerini kaldırmayın.

İlk baseline installer build (`41517995267`, commit `cf8550f`) kullanılmayan
`onnxruntime.quantization` paketinin PyInstaller collect-all aşamasında native
çökmesiyle durdu. ONNX Runtime inference için binary/data toplanacak şekilde
daraltıldı, quantization/transformers/tools dışlandı ve sürüm 1.20.1'e pinlendi.
Bu sonuç başarılı EXE build olarak raporlanmamalıdır.

İkinci deneme (`41520734404`, `0902935`), kullanılmayan MediaPipe GenAI
bağımlılığı `sentencepiece` native import'unda çöktü. MediaPipe koleksiyonu
Solutions/hesaplayıcı/proto/model verileri ile sınırlandı; GenAI/test/benchmark
ve sentencepiece dışlandı. Bu bileşen el takibinde kullanılmaz.

Yerel son test: 60 test, 59 başarılı, Windows symlink yetkisi için 1 atlama.
`0902935` kaynak CI'si beş job ile başarılı; JARVIS paneli, Türkçe ayarlar ve
robot ekran görüntüleri kontrol edildi. `bf46af5` yerel Türkçe panel komutlarını
ve paket düzeltmesini ekler; binary build sonucu henüz bekleniyor.

3 Kasım: `41521731128` / `41522769791` EXE ve installer üretimini geçti,
gerçek el çıkarımı kontrolünde durdu. Yerel installer kuruldu. İzole script
çalıştırıcısıyla gerçek neden bulundu: MediaPipe 0.10.21 `_framework_bindings`
Windows DLL başlatma hatası (upstream issue #5838). VC DLL sürümü değiştirme
deneyi çözmedi; uygulama içindeki iki DLL orijinal hâline geri getirildi.
MediaPipe 0.10.14 aynı EXE ortamında **gerçek full Hands inference** testini
boş 128x128 kare üzerinde geçti; kamera açılmadı, ağırlık indirilmedi.
Bağımlılık ve lisans kaydı 0.10.14'e pinlendi. Bu Legacy API as-is'tir;
yeni Tasks API'sine geçiş ayrıca model/API/paket uyumluluğu kontrolü gerektirir.

Yerel fiziksel kamera testi: `HandCamera` ile 36 kare işlendi; fare kontrolü
kapalıydı, worker temiz kapandı. Kare kaydı/yükleme yapılmadı. JARVIS paneli
kurulu EXE'den görüldü. Normal panel kapatmasının robot moduna geçmesi Qt Quit'i
de engelliyordu; uygulama Quit olayını ayırt eden düzeltme eklendi. Aynı EXE'nin
izole işçisinde gerçek açılış/kapanış sonucu: gui_ready/clean_exit true,
7 heartbeat, 8.453 saniye, error_count 0. Son paket kaynak commit'i `f4684e6`;
build `41526370901` tüm düzeltmeleri içerir. Önceki `2692340` build'i yeni
çıkış düzeltmesi gelince iptal edildi. Son binary test sonucu hâlâ bekleniyor.

Ek temizlikte geçici `work/ari-upstream` kaynak klasörünün silinmesi otomatik
onay denetimi tarafından engellendi; kurulu Ari'nin kaldırılması daha önce
tamamlandı. Bu geçici klon REI dağıtımına alınmaz.

Qt offscreen Windows testinde sistem fontu elle kayıt edilir; aksi halde ekran
görüntüsü kutucuklarla dolabilir. Ayarlar açılırken otomatik marketplace ağ işçisi
başlatmayın; kullanıcı Ara/Yenile düğmesini kullanır. Kaynak dosyalar UTF-8'dir.

## Tamamlanmamış ürün işleri

Claude adaptörü henüz sesli araç listesine bağlı değil; kaynakta var olması canlı
entegrasyon değildir. UFO ve RTMPose henüz entegre değil. Gerçek Türkçe ses kalitesi,
gerçek el ile hedefleme kalitesi, OAuth hesap akışları ve oyun/FPS ölçümü tamamlanmadı. Ari'nin yürütücüsü
kendi izin katmanını kullanır; ilk REI Engine bütün Ari araçlarının evrensel güvenlik
kapısı değildir. Model/API bağlanmadan doğal dil sohbeti hazır sayılmaz.

## Devralacak yapay zekâ için

Önce git durumu ve bu belgeyi okuyun; kullanıcının değişikliklerini koruyun.
Lisans kontrolü olmadan kod/model/karakter görseli kopyalamayın. Yeni sürüm, test
sonucu, engel ve sonraki adımı buraya kısa ve doğrulanmış biçimde işleyin.
API anahtarı/Discord token/SSH anahtarı istemeyin, kaydetmeyin veya çıktılamayın.
Türkçe yanıt verin. Kullanıcı açıkça istemedikçe yeni sohbet veya alt ajan açmayın.

## Son doğrulanmış paket

Build `41527779984` başarılı. Binary kaynak commit'i
`7495288ed9c920ff2d8b92e9dbbb97286dd5e268`. MediaPipe'ın zorunlu boş `genai`
paket başlatıcısı korunur; kullanılmayan bundler/converter alt modülleri dışlanır.
Önceki `41526370901` bu başlatıcı dışlandığı için el testinde durdu.
Son build; portable/kurulu EXE, gerçek Hands inference, Türkçe installer,
gerçek updater ile yeniden kurulum ve GUI yeniden başlatma, kaldırma yollarını geçti.
Her iki GUI smoke raporu 0 hata ve temiz çıkış bildirdi.

Binary build sonrasındaki değişiklikler dokümantasyon, çizimler ve çizim üreticisidir;
masaüstü çalışma kodu değiştirilmedi. Kullanıcının son isteğiyle çizimli README,
`docs/HAND_CONTROL.md`, `docs/COMMANDS.md`, SVG hareket rehberi ve ekran görüntüleri
eklendi. GitHub açıklaması ve 9 konu etiketi güncellendi. Yerel dosya bağlantıları,
SVG XML ve çizimlerin gerçek Qt render'ı doğrulandı. Son installer indirilmesi,
yerel son kurulum ve release yüklemesi sürüyor; sonuç tamamlanınca buraya eklenmelidir.

## Yeni HUD isteği — 1.1.2

Kullanıcı gece şehri / JARVIS HUD görseli gönderip ana ekranın bu yönde
geliştirilmesini istedi. `ui/hud_components.py` özgün kesik köşeli cam paneller,
çerçeve, animasyonlu reaktör ve yerel sistem ölçümlerini sağlar.
`ui/hud_layout.py` canlı saat/tarih, CPU/RAM/disk/ağ/pil, model/erişim, komut,
kamera ve alt hızlı eylemleri bağlar. Gerçek ölçüm olmayan hava/konum/GPU
göstergeleri uydurulmaz. Oyun modu reaktör animasyonunu da yavaşlatır.
Şehir resmi `resources/hud-city-v1.png`; yerleşik image_gen ile üretildi,
istem ve kaynak bilgisi `desktop/ASSETS.md` içindedir. Kullanıcı resmi kopyalanmadı.

Maskot için kullanıcı kendi piksel görselini gönderecek; animasyonlarını bizim
hazırlamamızı istedi. Yeni maskot henüz gelmedi. Mevcut robot geçici olarak korunur;
gelmeden yeni karakter tasarımı/animasyon tamamlandı denmemeli.

1.1.2 yerel önizlemesi gerçek Qt/kurulu EXE işçisiyle render edildi; 60 kaynak
testi (59 başarılı/1 symlink atlama) geçti. Yeni HUD GUI/paket testleri ve release
henüz bekleniyor. 1.1.1'in SHA ve release dosyalarını değiştirmeyin.

HUD küçük pencere düzeltmesi `072e0f0`: komut kutusu/durum/input ve reaktör
birbirinin üzerine binmez. Yerelde 1400x794 ve 1024x700 doğrulandı; kaynak CI
`41533401926` başarılı. Doğru son binary build: `41533463245`, kaynak
`072e0f037760c45e81042887bb62352c3ef77add`. Önceki `89a2e7f` build'i
checkpoint'tir; son release için küçük pencere düzeltmesini içeren build kullanın.
Yeni HUD fotoğrafı, saati, yüzdeleri resme gömülü bir mockup değildir; arka plan
statiktir, kontroller ve ölçümler native Qt'dir. Kullanıcı maskotun görselini
kendisinin göndereceğini tekrar belirtti; animasyon işi görsel geldikten sonra yapılacak.

Sonuç: `41533463245` gerçek portable/kurulu EXE ve updater açılışlarını geçti;
testin geçici klasör temizliği yeniden açılan süreç bitmeden başladığından dosya
kilidi hatası aldı. `windows/smoke_package.py` artık rapordaki PID'nin bitmesini
bekler. Aynı installer yeniden derlenmeden `41535154115` ile doğrulandı; tüm
kontroller ve kaldırma başarılı. Portable yalnızca bu installer'dan çıkan
`REI.exe` + `_internal` dosyalarıdır, uninstaller/kurulum kaydı dahil değildir.
Installer SHA-256: `a0d01b53e741477c8179308015c72efc6101fc676df057bb7f4272389fa27f7a`.
GitHub gerçek HTTPS indirme/redirect/boyut/SHA kontrolü 1.1.1 asset'i ile yerelde
ayrıca geçti (334482540 bayt, 91.47 sn). Bu dosya testinde API/model çalıştırılmadı.

## Kullanıcının piksel karakteri geldi — sonraki sürüm

Kullanıcı beyaz/kırmızı saçlı, kırmızı gözlü, siyah-kırmızı kıyafetli piksel
karakteri gönderdi ve uygulamaya göre düzenleme yetkisi verdi. Tam boy saydam
master ve 4 sütun × 5 satır, 20 kare atlas ImageGen ile hazırlandı. Henüz
1.1.2'ye dahil edilmedi; bu release doğrulanmış HUD checkpoint'idir.
Yeni maskotu 1.1.3'te bağlayın; 1.1.2 dosyalarını/sürüm etiketini değiştirmeyin.
Animasyonlar: idle/blink, walk, talk, think, sleep. Uygulama entegrasyonu ve
gerçek kare geçişi henüz doğrulanmadan tamamlandı denmemeli.

## 1.1.3 maskot entegrasyonu

Kullanıcının referansı temelinde tam boy saydam maskot, portre ve 20 kare atlas
uygulamaya bağlandı. Beş grup: bekleme/göz kırpma, yürüme, konuşma, düşünme,
uyku. Altı eski davranış ismi mevcut gruplara eşlenir; 11 isim 11 ayrı çizilmiş
animasyon demek değildir. PNG kaynakları değiştirilmez; Qt kareleri merkez/tabana
hizalar. Portre uygulama simgesi ve HUD maskot kartındadır. Kullanıcı panelden
Animasyonları dene penceresini açabilir. Varsayılan sprite yüksekliği 160 px.
Özel karakter paketleri ve eski robot yedeği korunur.

Yerel gerçek Qt önizlemesi: 20 karenin tamamı saydam, her grupta dört ayrı kare;
beş önizleme durumu ve 1024x700 HUD çakışma kontrolü başarılı. 65 kaynak testi:
64 başarılı, Windows symlink testi atlandı. Derlenmiş 1.1.3 paket henüz bekleniyor.

Kurulu 1.1.1 → 1.1.2 gerçek otomatik güncelleme başarılı: GitHub latest metadata,
önceden indirilen doğrulanmış installer önbelleği, sessiz kurulum, yeni GUI'nin
60.203 saniye/59 heartbeat gözlemi, sıfır hata ve temiz çıkış. Ağdan önbelleksiz
indirme önceki ayrı testte doğrulandı. Yerel uygulama artık 1.1.2.

## 1.1.3 son doğrulama

Binary kaynak: `a36432305c328fd6aed944e818d87ee00ac11095`. Kaynak/UI CI
`41541868728` ve Windows paket hattı `41541921196` tamamen başarılı. Paket
installer/portable GUI, gerçek el inference, 20 maskot karesi, updater yeniden
kurulum/açılış ve kaldırma testlerini geçti. Bu bilgisayara aynı 1.1.3 installer
kuruldu: 5 grup × 4 farklı/saydam kare, el inference ve gerçek GUI açılışı
başarılı; 12.203 saniye, 11 heartbeat, 0 hata ve temiz çıkış. Installer SHA-256:
`48ec80e1377595ef9b2e7bbf15b661be1bd5cfda6b270fac03dc0b0bea458848`.
Kaynak arşivinin sonraki commit'i yalnızca belgeleri günceller; binary tekrar
derlenmedi. Kurulu uygulama artık 1.1.3. Doğrulama ayrıntıları release
`verification.json` içinde. Model/API/OAuth/Claude bağlantıları hâlâ yapılandırılmadı.

## 1.1.4 maskot hareketleri

Kullanıcının talebiyle göz kırpma çizimi düzeltildi; `motion.png` ayrı düşme ve
kenardan tırmanma kareleri içerir. Mevcut düşünme/uyku atlası korunur. Masaüstü
rastgele davranışında yürüme ağırlığı artırıldı; düşüş sırasında yeni davranış
başlamaz. Yedi animasyon grubu, yerel Qt atlas doğrulaması ve 65 kaynak testi
(Windows symlink testi atlandı) geçti. `motion.png` yerleşik ImageGen ile eski
atlas referans alınarak oluşturuldu; kimlik ve kıyafet korundu.

## 1.1.5 güncelleme deneyimi

Ayarlar güncelleme sayfasında yüklü sürüm ve GitHub indirme düğmesi gösterilir.
Elle kontrol otomatik kontrol kapalıyken de çalışır; yeni sürüm bildirimi indirme
başlamadan gönderilir. Açılış kontrolü üç saniye sonra yapılır, indirme devam
ederken ikinci kontrol başlamaz. GitHub ve SHA doğrulama kuralları korunur.

## 1.1.6 — Ayarlar, pencere taşıma ve bağlantılar

Seçili sağlayıcı API anahtarı model alanının altında; açık istekle sağlayıcıdan
model listesi alınır. UI'da gelişmiş ayarlar gizlenebilir, NVIDIA ve Ollama
seçimlerinin kaydedilmesi Qt testinde sahte anahtarla doğrulanır. Yerel tam
komutlar virgül/lütfen ile tanınır ve ses komutundan aynı UI yoluna aktarılır.

MediaPipe el takibine başparmak+yüzük ile pencere tutma eklendi: sanal masaüstü,
el kaybında bırakma, tema kontrastlı çerçeve ve ekran kaplayan pencereyi bırakınca
yeniden büyütme. Gecikme sıfır değildir; gerçek el/çoklu ekran denemesi beklenir.
Güncelleme: pencere tutma artık yumrukla; hızlı yana fırlatma komşu monitöre atar.
Avuç 1,5 sn duraklat/devam; tık histerezisi, kıstırmada imleç donar, 0,25 sn el
kaybı toleransı. Test: `python -m unittest tests.test_hands tests.test_window_drag` (15 OK).

Google Gmail/Takvim mevcut OAuth akışı Entegrasyonlar sayfasına taşındı; istemci
JSON dosyası seçilerek tarayıcı onayı kullanılır. Kendi Cloud OAuth istemcisi
ve izinleri gerekir, canlı hesap doğrulaması yapılmadı. Yeni araçlar: mail gövdesi,
taslak, çöpe taşıma (onaylı), etkinlik güncelle/sil (silme onaylı), Drive
listele/oku/yükle (`services/drive_service.py`); izinler genişledi, hesap yeniden
bağlanmalı. Testler `tests/test_google_tools.py`. Keep kişisel hesap için
resmî entegrasyon olarak sunulmaz. Yönetici modu kullanıcı seçerse normal UAC
onayıyla sonraki açılışta istenir; varsayılan kapalıdır.

### Gemini ses

Google Gemini 3.1 Flash TTS, ses ayarlarında ayrı anahtar ve ses seçimiyle
kullanılabilir. Gemini model anahtarı yedek olarak kullanılabilir; API anahtarı
DPAPI hassas alanıdır ve URL'ye eklenmez. API yanıtı 24 kHz PCM olarak bellekten
çalınır. Ana panelde yanıtları sesli okuma seçeneği var. Yerel kullanıcı anahtarı
kullanılmadı; canlı Google TTS çağrısı henüz doğrulanmadı.

### 1.1.6 paket doğrulaması

Windows kaynak/UI testleri `41605206254`; installer ve uygulama build'i
`41605278468`, binary kaynak `6339a4a1265bbf06af88363c918c40097a9d45c6`.
`41606530797` ayrı bir Windows ortamında kurulu EXE içinde Gemini ses ayarını,
sağlayıcı oluşturmayı, sahte PCM ses akışını ve Windows DPAPI şifreleme
round-trip'ini geçti. `41604307090` gerçek Win32 test penceresinin seçilmesi,
taşınması ve görsel çerçevenin açılıp kapatılmasını doğruladı. Bunlar fiziksel
el takibi/çoklu monitör, gerçek Gemini anahtarı veya Google hesabı testi değildir.


### 1.1.7 — Gemini araç sonucu 400 düzeltmesi

Kullanıcı günlüğünde Gemini araç sonuçlandırma isteği HTTP 400 dönüyor.
OpenAI uyumlu yanıtın extra_content/google/thought_signature alanı hem normal
hem akışlı yanıtta korunuyor; orijinal fonksiyon argümanları yerel normalizasyondan
ayrı tutuluyor. Sonuç isteği eşleşen araç şemasını da içeriyor.
400 hatası Türkçe ve gizli yanıt gövdesi gösterilmeden açıklanıyor; araç işlemi
otomatik tekrar edilmiyor. Sahte imzalı paralel çağrılar için çevrimdışı regresyon
testi eklendi. Gerçek kullanıcı API anahtarıyla çağrı yapılmadı.

### 1.1.7 — Google hesap araçları ve yumrukla pencere taşıma

Gmail gövde/taslak/çöp, Takvim güncelle/sil, Drive listele/oku/yükle eklendi;
riskli işlemler onay ister, hesap yeniden bağlanmalı. El kontrolünde pencere
tutma yumrukla, fırlatma komşu monitöre taşır. Notlar: `docs/RELEASE-1.1.7.md`.
Yayın: build run `41616940907`, publish run `41618250555`, commit `9ab779b`,
https://github.com/jagwey/rei/releases/tag/v1.1.7

### Review düzeltmesi (bcf0cf7)
8 yeni Google aracı dispatch'te `name` almıyordu, hepsi boş dönüyordu: `partial(..., name=name)` ile düzeltildi.
`upload_drive_file` artık tam erişimde de onay istiyor. Testler: `desktop/tests/test_google_tools.py` geçti,
`test_ai_command` dispatch testi eklendi (lokalde PySide6 yok, CI'da koşacak).
- Review 3: Calendar create/update saati yerel offset ile gönderiyor (`_event_time`).
- Review 4: Drive `read_file` stream ile okuyor, en fazla `MAX_TEXT_CHARS*4` bayt (`_take`).
- Eski "REI 1.1.7" taslak release silindi; yayınlanmış v1.1.7 duruyor.

### İki elli kamera kontrolü
Sağ el imleç (işaret=hareket, işaret+orta=scroll, yumruk=dondur, tıklamaz); sol el tetik (pinch<250ms tık,
uzun pinch sürükle, yumruk tek sağ tık, rock pencere tut/avuç bırak). İki avuç 1 sn duraklat, iki yumruk 1 sn devam, F8 acil stop.
4 kare debounce, pinch histerezis .04/.06. `rei/hands.py`, `desktop/ui/hand_camera.py`, `hud_layout.py` rehber. Test: `tests/test_hands.py` 13 OK.

### 1.1.8 — İki elli kamera kontrolü yayını
Notlar: `docs/RELEASE-1.1.8.md`.
Yayın: build run `41631276087`, publish run `41632656680`, commit `90348e0`,
https://github.com/jagwey/rei/releases/tag/v1.1.8

## 2026-11-03 — Sol el çift tık + jest ayarları
- Sol V işareti veya başparmak+orta çimdik (4-12) = çift tık, tek sefer; iki çimdik yakınsa yakın olan sayılır.
- Ayarlara 6 jest anahtarı (`hand_<key>`, kalıcı): çift tık V, çift tık orta çimdik, sağ tık, pencere taşıma, scroll, iki el komboları.
- Testler: `tests/test_hands.py` 16/16, tüm suite 83 OK.

### 1.1.9 — Sol el çift tık + jest ayarları yayını
Notlar: `docs/RELEASE-1.1.9.md`.
Yayın: build run `41637264820`, publish run `41638625057`, commit `9225aa4`,
https://github.com/jagwey/rei/releases/tag/v1.1.9


### Maskot ve ekran görüntüsündeki hatalar — geliştirme
Orijinal atlas değiştirilmedi. Qt üzerinde rüzgâr halkaları ve akçaağaç yaprakları,
imlece yaklaşma/durma, yavaş süzülme eklendi. UI Automation yalnızca masaüstü
ikonlarının sınırlarını okur; karakter bunlara sıçrayıp oturabilir. İkon platformları
şimdilik %100 ekran ölçeğinde etkin; diğer ölçeklerde zemin davranışı kullanılır.
Korece iç duygu etiketleri sohbet/ses/balon sunumundan temizlenir. Masaüstü kısayolu
silme isteği gerçek kısayol seçimi + oturum erişimi + onay ile geri dönüşüm kutusunu
kullanır. Uygulamanın kendisi silinmez. Canlı masaüstünde hiçbir dosya silinmedi.
Fiziksel kamera, erişilebilirlik sağlayıcısı ve karışık DPI henüz doğrulanmadı.

1.1.10 kaynak/arayüz testleri: 41643283398 başarılı. Binary kaynak a265f94;
Windows paket işi 41643164751. Sonraki commitler test ve belgelerdir.

### El kalibrasyonu ve hareket sıklığı
10 saniyelik sağ el hareket alanı kalibrasyonu; yetersiz örnekler kaydedilmez.
Kalibrasyonda kontrol kapanır, kullanıcı tekrar açar. Pencere çerçevesinde
PENCERE TUTULDU etiketi. Kamera panelinde 0–5 maskot hareket sıklığı; 0 yalnızca
kendiliğinden hareketi durdurur. Henüz yeni EXE yayımlanmadı.

### 2026-11-04 — HUD ve maskot tasarım cilası
- `desktop/ui/hud_components.py`: ortak `TOKENS` (renk, 4px boşluk ölçeği, tipografi); kart degrade dolgu; halka yazısı halkanın altındaki şeride taşındı (taşma yok).
- `desktop/ui/hud_layout.py`: stylesheet token'lardan üretiliyor; checkbox/scrollbar/slider/focus stilleri; sol kart genişlikleri eşitlendi; jestler 2 sütun ızgara; imleç tepkisi değer etiketi; maskot hareket sıklığı Maskot kartına taşındı; düşük kontrastlı metinler açıldı.
- Maskot: `speech_bubble.py` tek parça gövde+kuyruk, yumuşak gölge, vurgu çizgisi; `wind_companion.py` yumuşak geçişli (eased) efekt, uçları sönen rüzgâr şeritleri, yaprak çırpınması. Sprite pikselleri değişmedi.
- Doğrulama: 90 test OK, `scripts/desktop_ui_smoke.py` OK (PySide6 6.6.1 geçici venv).
Yayın 1.1.13: build run `41804338285`, publish run `41805697419`, commit `70fa89a`,
https://github.com/jagwey/rei/releases/tag/v1.1.13

## 1.1.14 — Native mouse input and hand-pipeline measurements

- Windows hand control now uses a small `SendInput` adapter instead of PyAutoGUI
  for cursor movement, click, drag, and scroll events. Non-Windows development
  keeps the PyAutoGUI fallback.
- Absolute cursor mapping uses the Windows virtual desktop bounds, so the input
  path supports negative monitor coordinates and mixed multi-monitor layouts.
- `HandCamera` records capture, MediaPipe inference, gesture, input, output, and
  total frame timings. Every 60 frames it reports average milliseconds and FPS
  in the existing camera status area.
- Added focused tests for the input fallback and performance snapshot. Python
  validation could not be rerun in this session because the sandbox refused to
  start `python.exe`; no release binary should be produced until CI passes.
