<p align="center">
  <img src="docs/assets/rei-banner.svg" alt="REI — Türkçe kişisel Windows asistanı" width="100%">
</p>

<p align="center">
  <a href="https://github.com/jagwey/rei-releases/releases"><strong>Sürümleri indir</strong></a> ·
  <a href="#hızlı-başlangıç">Başlangıç</a> ·
  <a href="#el-hareketleri">El hareketleri</a> ·
  <a href="#türkçe-komutlar">Komutlar</a> ·
  <a href="progres.md">Geliştirme kaydı</a>
</p>

# REI

Kaynak kod özel depoda tutulur; platform yenilemesi `feat/rei-platform-rebuild`
dalında geliştirilir. Herkese açık
[dağıtım deposunda](https://github.com/jagwey/rei-releases) yalnızca uygulama
paketleri ve dağıtım belgeleri yayımlanır. [Yayın düzeni](docs/DISTRIBUTION.md).

## 2.0 platform yenilemesi · geliştirme dalı

Bu dalda bağımlı görev grafiği, düğüm bazında onay/iptal, mevcut sohbet ve CLI
ajanlarına bağlı yürütücüler, gözlemlenen Windows/Brave hedefleri için kontrol
paneli, One Euro el filtreleri/profilleri ve Robot Studio simülasyonu bulunur.
MCP şemaları doğrulanır; alternatif sağlayıcı kullanımı açık onay gerektirir.
Mikrofon oturum başında sessizdir. Sohbet metnini kaydetmek isteğe bağlıdır ve
Windows DPAPI ile şifreleme doğrulanmadan kayıt yapılmaz.

[Uygulama ve doğrulama kaydı](docs/PLATFORM_REBUILD.md) ·
[El motoru ve ölçümler](docs/PLATFORM_VISION.md) ·
[Robot kapsamı](docs/PLATFORM_ROBOT.md).
Bu geliştirme dalı için yeni release yayımlanmadı; aşağıdaki alpha.2 paketi bu
değişiklikleri içermez. Fiziksel cihaz, gerçek hesap ve uçtan uca model testleri
tamamlanmış sayılmaz. Keyfi öğrenilmiş el hareketleri ve tam İngilizce çeviri
henüz yoktur; Android tarafına bu görev grafiği için yeni ekran/APK eklenmedi.

### Önceki yayımlanmış ön izleme

Yeni varsayılan **çalışma alanı**: antrasit/cyan PySide6 arayüzü, dokuz bölüm,
canlı sohbet/plan/araç olayları, mevcut dört kodlama ajanı ve iptal edilebilir görevler.
Eski model, hesap, hafıza ve izin ayarları korunur; ikinci ajan motoru kurulmaz.
Görev geçmişi yalnızca durum meta verisini tutar; yarım işler yeniden çalıştırılmaz.

![REI 2.0 çalışma alanı: izole test verisiyle önizleme](docs/assets/rei-workspace-2.png)

Windows deneme paketi **2.0.0-alpha.2** hazır: taşınabilir ZIP'i tamamen çıkarıp
`REI/REI.exe` dosyasını aç. `_internal` klasörünü yanında tut; eski REI'yi önce
tepsi simgesinden tamamen kapat. Python kurulumu gerekmez. Kurulum EXE'si de
aynı sürüm sayfasındadır; kurulu REI'yi değiştirebilir. Android güncellemesi içermez.
Bu dağıtım deposunda şu anda 2.0 ön sürümü bulunur; önceki kararlı Windows
ve Android paketleri özel depoda korunur. Henüz yeni bir kararlı/latest sürüm yoktur.
Aşağıdaki 1.2.0 bölümü önceki sürümün kaydıdır. Yeni ekran Türkçedir;
tam İngilizce çeviri henüz tamamlanmadı. Bu eski pakette yeni görev grafiği,
One Euro ve Robot Studio bulunmaz. Gerçek model/hesap/kamera/donanım doğrulaması yapılmadı.

[Windows EXE/ZIP deneme paketini indir](https://github.com/jagwey/rei-releases/releases/tag/v2.0.0-alpha.2) ·
[Faz 1 uygulaması, araştırma ve sınırlar](docs/REBIRTH_PHASE1.md) ·
[2.0.0-alpha.2 notları](docs/RELEASE-2.0.0-alpha.2.md) ·
[yol haritası](docs/ROADMAP.md).

## 1.2.0 · tek yönetim merkezi

**Yönetim merkezi** düğmesi: kodlama ajanları/projeler, görev kuyruğu ve iptal,
hesap/telefon kurulum yerleri, kullanım sınırları, kaynak ölçümü, hafıza ve acil durdurma.
Hesapları daha sonra bağlayabilirsin; anahtarlar sohbetten istenmez.

- Codex/Claude/Cursor/OpenCode mevcut CLI oturumunu kullanır; iki görev paralel
  yürür. Codex/Claude düzenlemeleri ayrı Git worktree'de kalır, otomatik merge yoktur.
- Windows UIA ile denetim gözlemi ve hedefli eylemler; ayrı Brave profilinde
  sekmeler, sayfa/denetim okuma, locator ile tıklama/doldurma. Şifre/çerez okuma yoktur.
- Günlük token ve tahmini USD sınırı; yalnızca meta veri kaydı. Fiyatları kullanıcı
  girer; CLI ajan faturaları ayrıca kendi sağlayıcısındadır.
- Android 1.1: USB veya sertifika eşleştirmeli TLS kablosuz bağlantı. İsteğe bağlı
  erişilebilirlik ajanı, ekranda gözlemlenmiş hedefler ve telefonda işlem onayı.
- Telegram/Discord gelen `/rei` komutları isteğe bağlı ve izinli göndericilerle
  sınırlıdır; başlangıçta kapalıdır. WhatsApp kişisel hesap için Web/taslak desteğidir.
- Yeni kurulum hafif API-first OpenRouter free profilidir; büyük yerel model
  yüklenmez. Mevcut sağlayıcı ve hesap ayarları korunur.

Bu sürümün gerçek hesap, cihaz ve uzun kullanım testleri kullanıcıya bırakılmıştır.
[1.2 notları](docs/RELEASE-1.2.0.md) · [güncel ilerleme](docs/PROGRESS.md).

![REI yönetim merkezi: ajanlar, projeler, görevler ve hesap kurulumları](docs/assets/rei-control-hub-1.2.png)

Güncel geliştirme: [ilerleme](docs/PROGRESS.md) · [mimari](docs/ARCHITECTURE.md) ·
[altı faz](docs/ROADMAP.md) · [güvenlik](docs/SECURITY.md) ·
[açık kaynak seçimleri](docs/OPEN_SOURCE_REFERENCES.md).

Kararlı 1.2 HUD'da şu komut desteklenir (2.0 çalışma alanında ayrı kısayol olarak taşınmadı; CLI yolu korunur):
**“Rei, Brave'i aç, GitHub profilime git ve bilgisayarımdaki REI projesinin klasörünü göster.”**
Oturumluk Tam bilgisayar erişimi açıkken sabit yerel akış çalışır; model/API
çağrısı yapmaz. Proje kaynağı bulunamazsa klasör sorulur. Süreç başlatma sonucu
pencerenin/sayfanın hazır olduğu iddiasıyla sunulmaz. REI 1.2.0 paketine dahildir.

CLI önizlemesi: `python -m rei quick "Brave'i aç ve GitHub profilime git" --project .`.
Uygulamak için `--execute`; GitHub sahibi checkout'tan okunamazsa `--github-profile KULLANICI`.

**Windows'ta çalışma alanı ve piksel maskotu; bilgisayara bağlanan Android uygulamasıyla telefonda kişisel ajan.**

Güncelleme kontrolü: Ayarlar → Bilgi ve güncelleme bölümünden yüklü sürümü
görebilir, GitHub'daki yeni sürümleri elle kontrol edebilirsin. Otomatik kontrol
açıksa REI açıldığında da kontrol eder; yeni sürüm bildirilir.

Windows sürümü [v1.2.0](https://github.com/jagwey/rei/releases/tag/v1.2.0), Android sürümü
[1.1.0](https://github.com/jagwey/rei/releases/tag/android-v1.1.0).
Dosya/uygulama araçları, ses sağlayıcıları, görev geçmişi ve oyun modu masaüstünde bulunur.
Kamera ve el hareketlerinin gerçek donanımdaki davranışı cihazına göre ayrıca doğrulanmalıdır.

## Android ve hesap bağlantıları

- **Sohbet, Görevler, Bağlantı:** telefondan bilgisayardaki seçili ajanla konuş; yanıt akışını ve araç adımlarını izle.
- Bağlantı kopunca yeniden bağlanma kartı otomatik açılır; sohbet ve eşleştirme korunur. Belirsiz görevler kendiliğinden tekrarlanmaz.
- İşlem onayları ilgili mobil görev için telefonda gösterilir. Bilgisayarın erişim modu korunur.
- Önemli görev sonuçları, hatalar ve onaylar için isteğe bağlı Android bildirimleri; değişmeyen durumlar sessizdir.
- Telefonda GitHub güncelleme kontrolü, doğrulanmış APK indirme ve Android'in kurulum ekranı. Aynı imzayla güncelleme verileri korur.
- Bilgisayarda **Dil: Türkçe / Language: English** menü seçenekleri ve ayarlarda Türkçe/English seçimi.
- Google Tasks/Kişiler okuma, Spotify PKCE bağlantısı, Telegram/Discord bot araçları, WhatsApp Web ve onaylı Android USB araçları.

Android için bilgisayarın ve Rei'nin açık olması gerekir. Yetkili USB bağlantısı veya
sertifika özetiyle eşleştirilmiş özel ağ/VPN üzerinden TLS kullanılabilir.
API anahtarları bilgisayarda kalır; telefona veya GitHub'a kopyalanmaz. Hesap bağlantıları ayrıca kurulmalıdır;
uygulamayı yüklemek tüm hesaplara kendiliğinden erişim vermez. Gemini API veya ücretli servis etkinleştirilmez.

**Kurulum:** Windows 1.2.0 kurulum paketini bilgisayara, [Android sürümündeki](https://github.com/jagwey/rei/releases/tag/android-v1.1.0) APK'yı
telefona kur. Bağlantılar Windows paketine dahildir; ayrıca eklenti yüklemek gerekmez.
Yönetim merkezi → Hesaplar ve telefon bölümünden eşleştirmeyi aç.
[Eşleştirme, bildirimler, güncellemeler ve derleme](docs/ANDROID.md) ·
[Hesap bağlantıları ve desteklenen izinler](extensions/rei_connections/README.md).
Android sürümleri ayrı `android-vX.Y.Z` etiketlerini kullanır; Windows güncelleme kanalı ayrı kalır.

### HUD ana ekranı

Şehir arka planı, camgöbeği cam paneller, canlı saat ve animasyonlu merkez.
CPU, RAM, disk, ağ hızı ve pil değerleri yerel sistemden okunur; ekran gerçek Qt
uygulamasıdır. Seçilen maskot ve gerçek sistem verileri uygulamaya bağlıdır.

![REI HUD: canlı saat ve sistem ölçümleri, Türkçe komut alanı, kamera/el kontrolü ve maskot geçişi](docs/assets/rei-hud-1.1.3.png)

## Neler yapabilirsin?

### JARVIS paneli ve piksel maskot

- Animasyonlu kontrol merkezi, Türkçe menüler, yazılı komut alanı ve görev durumu.
- v1.1.2 HUD: canlı saat/tarih, gerçek CPU/RAM/disk/ağ/pil göstergeleri. Konum,
  hava veya GPU ölçümü bağlı değilken bu alanlarda uydurma değer gösterilmez.
- **Maskot görünümü** düğmesiyle masaüstü karakterine geçiş. Sistem tepsisindeki
  **JARVIS kontrol paneli** seçeneğiyle panele dönüş.
- Ayarlar, dosyalar, zamanlanmış görevler ve görev geçmişine hızlı erişim.
- Görev sonuçlarının REI günlüğüne aktarılması ve tepsi bildirimleri.

<p align="center"><img src="desktop/resources/mascot/master.png" width="180" alt="Kullanıcının seçtiği REI piksel karakteri"></p>

- **Geliştirme sürümü 1.1.4: 7 animasyon, 28 kare:** bekleme/göz kırpma, yürüme, konuşma, düşünme, uyku, düşme ve tırmanma.
- Panelde **Animasyonları dene** ile hareketleri önizle. Görsel önizleme görev çalıştırmaz.
- Konuşma TTS oynarken, düşünme görev beklerken etkinleşir; hareket halindeki karakterin yürümesini kesmez.
- Düşme ve tırmanma ayrı karelere sahiptir; diğer uyumluluk davranışları mevcut grupları kullanır.
- [Görsel kaynak ve atlas bilgileri](desktop/ASSETS.md).

### Kamera ve el ile fare kontrolü

- MediaPipe/OpenCV ile iki ele kadar, el başına **21 nokta** takibi.
- İmleç, sol/sağ tık, çift tık, sürükleme, kaydırma, duraklatma ve devam.
- Yerel kamera önizlemesi; kamera seçimi ve imleç tepkisi ayarı.
- Kamera başlangıçta kapalıdır. Fare kontrolü ayrıca açılır. **F8 ikisini de durdurur.**
- Bu el takibi yolu kamera karelerini dosyaya yazmaz ve buluta göndermez.

### Bilgisayar işlemleri

- Dosya okuma/listeleme/arama ve mevcut masaüstü araçları.
- Uygulama açma, ekran/uygulama gözlemi ve modelin planladığı araç görevleri.
- **Tam bilgisayar erişimi**, bu oturum için Windows hesabının dosya ve uygulama
  araçlarını açar. Silme, mevcut dosyanın üzerine yazma ve dışarıya gönderme gibi
  işlemler ayrıca hedef gösterilerek onaylanır.
- Bu seçenek yönetici yetkisi vermez. Bazı eski hızlı komutlar ve güvenilen
  eklentiler kendi izin kontrollerini kullanır; ayrıntı [entegrasyon belgesinde](docs/ARI_INTEGRATION.md).

### Türkçe ses ve model seçenekleri

- Türkçe arayüz ve `tr-TR` ses tanıma varsayılanları.
- Çevrimiçi Edge TTS için **Ahmet / Emel** ses seçenekleri; isteğe bağlı yerel ses adaptörleri.
- Ollama ve API sağlayıcıları için mevcut bağlantı katmanları.
- Qwen3 14B bir hedef seçenektir; otomatik indirilmez. Çalışması için mevcut model
  sunucusu veya seçtiğin API yapılandırılmalıdır. Metin modeline ekran görme özelliği atfedilmez;
  ekran analizi ayrı bir görsel model gerektirir.
- Yerel/API seçenekleri, her hatada otomatik ve izinsiz buluta geçiş anlamına gelmez.

### Oyun modu ve güncellemeler

- Oyun modu kamerayı ve el kontrolünü kapatır; görev/bildirim akışının müdahalesini azaltır.
- Güncelleme kurulumu oyun, kamera, açık onay veya çalışan görev sırasında ertelenir.
- Kurulu uygulama kendi GitHub Releases kanalını kontrol eder; sürüm, dosya adı,
  boyut ve SHA-256 doğrulanmadan installer çalıştırmaz.
- Otomatik kontrol ve kurulum ayarlardan kapatılabilir. Portable sürüm kendi kendine kuruluma dönüşmez.

## Hızlı başlangıç

1. [Releases](https://github.com/jagwey/rei-releases/releases) sayfasından yayımlanmış
   sürümün **`REI-Setup-X.Y.Z.exe`** dosyasını indir. v1.1.0 kaynak sürümüdür, EXE içermez.
2. Türkçe kurulum sihirbazıyla REI'yi kendi kullanıcı hesabına kur ve aç.
3. İlk olarak `hesap makinesini aç` veya `kamerayı aç` gibi model gerektirmeyen bir komut dene.
4. Gelişmiş doğal dil görevleri için **Ayarlar → Yapay zekâ ayarları** bölümünden
   mevcut yerel modelini veya API sağlayıcını yapılandır.
5. Bilgisayarda işlem yaptırmak istediğinde panelde **Tam bilgisayar erişimi** seçeneğini aç.
6. El ile kontrol için önce **Kamerayı aç**, ardından **El hareketleriyle fareyi kontrol et** seçeneğini aç.

Kurulum; Python geliştirme ortamı, Ollama, Qwen3 14B veya bir başlangıç servisi kurmaz.
Masaüstü kısayolu isteğe bağlıdır. Paket için kod imzalama sertifikası henüz yapılandırılmamıştır.

## El hareketleri

![Dokuz el kontrolü: imleç, sol tık, çift tık, sürükleme, sağ tık, kaydırma, duraklatma, devam ve F8](docs/assets/hand-controls.svg)

1. **İmleç:** işaret parmağını uzat, orta/yüzük/serçe parmaklarını kapat. Parmağını kadrajda hareket ettir.
2. **Sol tık:** başparmak ile işaret parmağını kısa süre kıstır, sonra ayır. Tıklama ayırdığında oluşur.
3. **Çift tık:** iki kısa kıstırmayı Windows'un çift tık süresi içinde tekrarla.
4. **Sürükle:** başparmak–işaret kıstırmasını yaklaşık **0,6 saniye** tut, hedefi taşı, parmaklarını ayırarak bırak.
5. **Sağ tık:** başparmak ile orta parmağını kıstır ve ayır; başparmak–işaret kıstırması açık kalsın.
6. **Kaydır:** işaret ve orta parmağı uzat, diğer iki parmağı kapat; elini yukarı/aşağı hareket ettir.
7. **Duraklat:** açık avucunu yaklaşık **0,8 saniye** tut.
8. **Devam:** yumruğunu yaklaşık **0,8 saniye** tut.
9. **Acil durdur:** klavyeden **F8**. Kamera ve el kontrolü kapatılır; uygulama açık kalır.

**İlk deneme:** kameraya dönük, iyi aydınlatılmış tek el kullan. İki el algılanabilir;
fareyi ilk izlenen el yönetir. **İmleç tepkisi** arttıkça takip daha hızlı, azaldıkça daha
yumuşak olur. El kaybolursa uygulamanın tuttuğu sürükleme bırakılır. Oyun modu kamerayı kapatır.

[Ayrıntılı el kontrolü rehberi ve sorun giderme →](docs/HAND_CONTROL.md)

## Türkçe komutlar

### Model gerektirmeyen yazılı komutlar

Bu komutlar panelde tam eşleşmeyle yerel olarak işlenir. Başlarına `REI `,
`Rey ` veya `Jarvis ` eklenebilir; örneğin **`Jarvis kamerayı aç`**.

- **Kamera:** `kamerayı aç` · `kamerayı kapat`
- **El ile fare:** `el kontrolünü aç` · `el kontrolünü kapat`
- **Görünüm:** `maskot moduna geç` · `robot moduna geç` · `jarvis moduna geç` · `kontrol panelini aç`
- **Ayarlar ve dosyalar:** `ayarları aç` · `dosyalarımı aç`
- **Oyun:** `oyun modunu aç` · `oyun modunu kapat`
- **Görevler:** `görev geçmişini göster` · `görevleri göster`
- **Uygulamalar:** `not defterini aç` · `hesap makinesini aç`

Bu küçük komut tanıyıcı bütün Türkçe cümleleri anlamaz. Birden çok işlem veya
serbest anlatım, model bağlantısı gerektiren gelişmiş komut yoluna gider.

### Model / araç bağlantısı gerektiren örnekler

```text
Açık uygulamalarımı göster.
Belgeler klasörümdeki PDF dosyalarını listele.
Seçtiğim dosyanın içeriğini özetle.
Ekrandaki hatayı incele.       → görsel model de gerekir
Bu işi zamanlanmış görev yap. → ilgili görev aracı gerekir
```

Bunlar kullanım örnekleridir; her sağlayıcı ve araçla uçtan uca doğrulanmış
işlem garantisi değildir. Mail için ayrıca OAuth/hesap bağlantısı gerekir.
**Durdur** düğmesi çalışan yanıt/görev için iptal isteği iletir.

[Komutların kapsamı ve bağlantı koşulları →](docs/COMMANDS.md)

## Ayarlar

![Türkçe REI ayarları](docs/assets/turkce-ayarlar.png)

Model/API sağlayıcısı, ses, mikrofon, görünüm ve güncelleme seçenekleri ayarlardan yönetilir.
Kamera kullanmak için API gerekmez. Çevrimiçi STT/TTS seçersen ses veya konuşulacak
metin ilgili sağlayıcıya iletilir; bu durum el takibindeki yerel kamera işleyişinden ayrıdır.

## Otomatik güncelleme nasıl çalışır?

```mermaid
flowchart LR
    A[GitHub kararlı sürümü] --> B{Daha yeni ve installer hazır mı?}
    B -->|Evet| C[Boyut ve SHA-256 doğrulaması]
    B -->|Hayır| D[Mevcut sürümle devam]
    C --> E{Uygulama uygun durumda mı?}
    E -->|Oyun / kamera / görev / onay açık| F[Kurulumu ertele]
    F --> E
    E -->|Boşta| G[Ayrı güncelleme yardımcısı]
    G --> H[REI kapanır · tekrar doğrulama]
    H --> I[Kurulum · REI yeniden açılır]
```

Yalnızca `jagwey/rei-releases` deposundaki kararlı sürümler kabul edilir. Kaynak-only
sürümler, tamamlanmamış yüklemeler ve daha eski/eşit sürümler kurulmaz.
Başarısız bir sürüm otomatik olarak tekrar tekrar denenmez.

## Veriler nerede tutulur?

- **Uygulama:** `%LOCALAPPDATA%\Programs\REI`
- **Ayarlar ve çalışma verisi:** `%APPDATA%\REI`
- **Kaynak geliştirme ortamı:** `.rei_runtime` veya açıkça verilmiş `REI_APP_DATA_DIR`
- Güncelleme ve normal kaldırma kullanıcı ayarlarını elle silmez.
- Eski Ari veri klasörü otomatik okunmaz. REI kullanıcının seçtiği piksel maskotu kullanır; eski karakter çizimleri dağıtılmaz.
- REI görev köprüsü sınırlı görev meta verisi tutar. Masaüstünün konuşma hafızası ve
  denetim kayıtları kendi ayarlarına tabidir; bütün uygulama için “hiç veri kaydedilmez” iddiası yoktur.

## Mimari

```mermaid
flowchart TD
    U[Türkçe kullanıcı komutu] --> P[JARVIS paneli / robot]
    P --> L{Yerel komut eşleşmesi}
    L -->|Var| C[Kamera / görünüm / temel uygulamalar]
    L -->|Yok| M[Yapılandırılmış model sağlayıcısı]
    M --> A[Araç planı ve izin denetimi]
    A --> W[Windows / dosya / web araçları]
    W --> R[Doğrulanmış sonuç]
    R --> N[Görev günlüğü / bildirim]
    K[Kamera kareleri] --> H[MediaPipe · 21 nokta]
    H --> G[El hareketi durum makinesi]
    G --> O[İzinle yerel fare girdisi]
```

- `desktop/`: Ari MIT kaynak tabanından uyarlanan Qt/ses/model/araç masaüstü katmanı.
- `rei/`: bağımsız görev/izin/günlük çekirdeği, model/Claude adaptörleri, el hareketi ve güncelleyici.
- `windows/`: EXE, Türkçe installer ve gerçek paket testleri.
- `third_party/`: lisanslar, kaynak commit'leri ve değişiklik kayıtları.
- `progres.md`: başka geliştiricilerin/devralan yapay zekâların okuyacağı güncel durum.

## Doğrulananlar ve sıradaki işler

**Yerelde doğrulandı:** kaynak testleri, Türkçe arayüz görüntüleri, gerçek full el
modeli çıkarımı, fiziksel kameradan 36 kare, JARVIS açılışı ve temiz kapanış düzeltmesi.
Son Windows paketinde EXE, gerçek el çıkarımı, kurulum, updater ile yeniden açılış
ve kaldırma testleri de [başarılı](https://github.com/jagwey/rei/actions/runs/41535154115).

**Ek yapılandırma veya doğrulama gerekiyor:** gerçek el ile hedefleme/tıklama kalitesi,
Türkçe ses kalitesi, API/model sağlayıcıları, mail OAuth, oyun/FPS ölçümü.
Claude Code adaptörü kaynakta bulunur; sesli araç listesine canlı görev devri henüz bağlı değildir.
UFO ve RTMPose motorları entegre edilmiş değildir. Bu depo aşamalı geliştirilir.

## Geliştirme ve test

Python 3.11+ ile depo kökünde, GUI paketi kurmadan:

```powershell
python -m rei demo
python -m rei desktop --check
python -m unittest discover -s tests -v
python -m compileall -q desktop rei windows
```

`demo` açıkça örnek veri kullanır; kamera, mikrofon veya model çalıştırmaz.
`desktop --check` paket durumunu raporlar; kurulum yapmaz. Kaynak masaüstü
çalıştırması ayrıca bağımlılık ister. Windows build bağımlılıkları
`windows/requirements-build.txt` içinde tutulur ve GitHub runner'ında kurulur.

Kaynak testleri Linux/Windows ve Python 3.11/3.12 üzerinde, Qt kontrolü ayrı Windows
job'unda çalışır. Paket hattı gerçek EXE, el çıkarımı, installer, kurulu EXE,
güncelleme yardımcısı ve kaldırma yollarını test eder.

## Dağıtım ve lisanslar

Geliştirme kaynakları özel `jagwey/rei` deposunda tutulur; herkese açık
`jagwey/rei-releases` deposuna yalnızca uygulama paketleri ve dağıtım belgeleri
gönderilir. Yeni REI geliştirmeleri [LICENSE](LICENSE) kapsamındadır.
Önceki MIT dağıtımlarının bildirimi ve Ari kaynak bildirimleri korunur;
MediaPipe **0.10.14** Apache-2.0 ile kullanılır. Bu Legacy Hands sürümü Windows
paket uyumluluğu için sabitlenmiştir; yeni Tasks API'sine geçiş ayrı çalışma gerektirir.
Özgün dokümantasyon çizimleri `scripts/generate_readme_art.py` ile yeniden üretilebilir.

[Üçüncü taraf bildirimleri](THIRD_PARTY_NOTICES.md) ·
[Kaynak/lisans incelemesi](docs/OPEN_SOURCE.md) ·
[Ari entegrasyonu](docs/ARI_INTEGRATION.md) ·
[Mimari](docs/ARCHITECTURE.md) ·
[Doğrulama](docs/VALIDATION.md) ·
[Yol haritası](docs/ROADMAP.md) ·
[Sürüm geçmişi](CHANGELOG.md) ·
[Devralma / ilerleme](progres.md)


### 1.1.10: Rüzgâr maskotu ve kısayollar

Karakterin orijinal pixel çizimi korunur. Rüzgâr halkaları ve akçaağaç yaprakları
ayrı bir katmandır; oyun modunda efektler gizlenir. Maskot imlece yaklaşır ve
çok yakınında durur. Sağ tık → **Rüzgârla masaüstü ikonuna çık** görünür bir
masaüstü ikonuna sıçrar; ara sıra kendiliğinden de yapar. İkon geometrisi Windows
UI Automation ile salt okunur alınır. %100 ekran ölçeği dışındaki ekranlarda
bu davranış devre dışıdır; normal zemin yürüyüşü sürer.

**“Masaüstündeki CapCut kısayolunu sil”** gibi yazılı istekler gerçek kısayol
seçme penceresini açar. Bilgisayar erişimi açık olmalı ve seçilen tam yol
onaylanmalıdır. Yalnızca `.lnk`/`.url` kısayolu geri dönüşüm kutusuna taşınır;
hedef uygulama kaldırılmaz. Sesli komutların bu yerel seçme akışı henüz yoktur.

Doğrulama: 86 çekirdek testi (yerel Windows'ta 85 başarılı, 1 symlink testi
atlandı), Windows/Linux CI, Qt arayüz/efekt çizimi, ikon zemin hesabı ve sahte
kısayollarla izin/onay/iptal testleri. Fiziksel el takibi, gerçek UI Automation
ikon erişimi ve farklı DPI ekranları canlı kullanıcı cihazında doğrulanmadı.
