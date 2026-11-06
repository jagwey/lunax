# REI 2 — AionUi tabanlı masaüstü çalışma alanı

REI'nin aktif Windows ürünü artık **AionUi + AionCore** üzerine kuruludur. Eski Python/Qt uygulaması ana dalın giriş noktası değildir. Kaynak kod deposu özeldir; herkese açık indirme kanalı [jagwey/rei-releases](https://github.com/jagwey/rei-releases/releases) adresidir.

## Çalıştırma

Windows x64 taşınabilir ZIP dosyasını tamamen çıkarın ve `REI.exe` dosyasını açın. Electron ve AionCore paketin içindedir; uygulamayı açmak için Python veya geliştirme klasörü gerekmez. Ajanları kullanmak için ilgili sağlayıcının hesabı/CLI kurulumu ya da kendi model bağlantınız gerekir. Hesap girişleri otomatik yapılmaz.

Yeni profil `%APPDATA%\REI-2` altında tutulur. Önceki REI profilleri otomatik taşınmaz veya silinmez. Bu dağıtım upstream AionUi güncellemelerini otomatik kurmaz.

## Bu ilk sürümün kapsamı

- AionUi masaüstü arayüzü ve derlenmiş AionCore arka ucu.
- AionUi'nin Claude/Codex oturumları, Teams ve model ayarları için mevcut ekranları.
- Gerçek MCP bağlantısı üzerinden REI yetenek sorgusu ve kullanıcı tarafından seçilen Git projesinde salt okunur kaynak inceleme.
- Paketlenmiş uygulamanın gerçek pencere, arka uç ve MCP bağlantı testi.

CLI bulunması, hesaba giriş yapıldığı veya bir model görevinin başarıyla çalıştığı anlamına gelmez. Bu yayında ücretli/model hesabı kullanan uçtan uca ajan görevi doğrulanmadı. Teams aynı çalışma klasörünü paylaşabilir; birbirinden yalıtılmış Git çalışma alanları sağlandığı iddia edilmez.

**Windows tıklama/yazma, tarayıcı kontrolü, ses, el takibi ve Arduino bu sürümde REI köprüsüne bağlı değildir.** Eski uygulamanın bu özellikleri otomatik aktarılmış sayılmaz. Köprüde bilgisayar gözlemi ve yazma araçları kapalıdır.

## Kaynak inceleme

Git kurulu bir bilgisayarda, uygulamayı açmadan önce `REI_PROJECT_ROOT` ortam değişkenini incelemek istediğiniz yerel Git projesinin tam yoluna ayarlayın. Belirlenmezse köprü kullanıcı klasörlerini taramaz. `rei_project_inventory` ve `rei_read_source` yalnızca Git tarafından izlenen, hassas isim filtresinden geçen kaynakları okur; içerik güvenilmeyen veri olarak işaretlenir. Dosya okuma üst sınırı 64 KiB'dir.

## Kaynak ve derleme

`upstream/AionUi` ve `upstream/AionCore` resmi depolara bağlı, sürümü sabitlenmiş Git alt modülleridir. REI'ye ait dağıtım kodu `desktop/`, paketleme aracı `scripts/` altındadır. Geliştirme için Node, Bun, Python ve Rust gerekir; son kullanıcı paketinin açılışı bunlara bağlı değildir.

1. Depoyu alt modülleriyle alın: `git submodule update --init --recursive`.
2. AionUi'de kilit dosyasıyla bağımlılıkları kurup `bun run package` çalıştırın.
3. AionCore'da `cargo +stable build --locked -p aionui-app --bin aioncore` çalıştırın.
4. `scripts/package_windows.py --help` ile taşınabilir paketleme seçeneklerine bakın.
5. `node --test desktop/bridge.test.cjs` ile REI köprüsünü doğrulayın.

## Önceki sürümün korunması

Önceki geliştirmede çalışan Python/REI köprüsü de `integrations/legacy-bridge/` altında korunur. Bu isteğe bağlı geliştirici bağdaştırıcısı eski REI kaynak klasörü, Python ve Git gerektirir; taşınabilir paketin varsayılan köprüsünden ayrıdır. Açık yerel tercih ile yalnızca ön plandaki pencere başlığını, mevcut REI izin katmanından geçirerek okuyabilir. Tıklama/yazma sağlamaz. Yeni ana dal yerine arşivdeki veya korunmuş eski geliştirme klasörüne bağlanmalıdır. Korunmuş geliştirme klasöründe 12 entegrasyon testi yeniden geçti.

Eski ana dal `archive/rei-before-aionui-2026-11-06` dalında ve Git geçmişinde korunur. `feat/rei-platform-rebuild` geliştirme dalı değiştirilmez. Kullanıcının yerel proje klasörü ve hesap/veri dosyaları değiştirilmez. Eski Windows indirmeleri yeni paket yayımlandıktan sonra kaldırılır; Android sürümleri ayrı üründür.

Lisans ve sabit kaynak sürümleri için [THIRD_PARTY.md](THIRD_PARTY.md), doğrulamanın sınırları için [docs/VERIFICATION.md](docs/VERIFICATION.md) dosyasına bakın.
