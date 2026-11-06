# REI 2.0.0-beta.1 doğrulaması

2026-11-06, Windows x64.

## Geçen kontroller

- AionUi `bun run package`: derleme başarılı.
- AionCore `cargo +stable build --locked -p aionui-app --bin aioncore`: derleme başarılı. Bu ilk pakette debug profili kullanılır; performans için optimize edilmiş release derlemesi olduğu iddia edilmez.
- Yeni taşınabilir Node köprüsü: 9 test başarılı. Gerçek Git envanteri, gerçek kaynak okuma, hassas/izlenmeyen/yol dışına çıkan dosya isteğinin reddi, 64 KiB sınırı, anahtar maskeleme, kapalı gözlem/yazma, JSON-RPC hataları, proje dışına çıkan junction/symlink reddi ve büyük çerçeveden sonra protokolün toparlanması.
- Gerçek `REI.exe`, `app.isPackaged=true`, sürüm `2.0.0-beta.1`, ayrı profil ile açıldı. PATH yalnızca Windows System32 olarak sınırlandı; geliştirme Node/Python/Git yolları kaldırıldı. E2E uygulama modu kullanılmadı.
- Paket içindeki AionCore başlatıldı; gerçek arka ucun MCP test uç noktası REI köprüsüne bağlandı ve dört araç listelendi.
- Resmi MCP SDK ile paket içindeki Electron'un Node çalışma modu üzerinde el sıkışma ve araç çağrısı testi. Proje seçilmediğinde kaynak inceleme reddedilir; Git kurulu/seçili proje durumunda gerçek kaynak okunur. Gözlem her durumda kapalıdır.
- Bağımlılık kurulumu türetilmiş kilit dosyasıyla tekrarlandı: `--frozen-lockfile --production --ignore-scripts --linker hoisted`, değişiklik yok.

## Mevcut sınırlar

- Sağlayıcı hesabıyla gerçek Claude/Codex/model görevi çalıştırılmadı. CLI keşfi giriş doğrulaması değildir.
- Windows eylemleri, tarayıcı kontrolü, ses, el takibi, Arduino ve eski profil göçü bu pakete entegre değildir.
- Upstream bütün testler tamamen yeşil değildir: önceki tam koşuda 5002 başarılı, 4 başarısız, 6 atlanan test. Üç hata Windows sembolik bağ oluşturma izni, bir hata paketleme testinin Bash/Windows yol davranışıyla ilgilidir. Bu başarısızlıklar gizlenmedi ve başarılı sayılmadı.
- Eski better-sqlite3 yerel eklentisi bu ortamda derlenemedi. Yeni AionCore veritabanıyla açılış ve MCP doğrulandı; eski yerel eklentiye bağlı tüm yan işlevler doğrulanmış değildir.
- Bu yayın kurulum sihirbazı değil, tamamen çıkarılıp çalıştırılan taşınabilir klasördür. İmzalı Windows sertifikası yoktur.
- Arayüz AionUi atıflarını korur; henüz tam REI görsel özelleştirmesi yapılmamıştır.

Bu sınırlar nedeniyle yayın beta olarak işaretlenir. İndirilebilir gerçek uygulamadır; bütün REI yol haritasının tamamlandığı anlamına gelmez.

## Yayımlanan arşiv

`REI-Portable-2.0.0-beta.1.zip`: 415302751 bayt; SHA-256 `ada11e22047e7fd7f01622f5478d4b81ba2b8f60ee5b56ebe6ec5d8234581e8b`. GitHub sunucu özeti eşleşti. 65571 girdinin CRC kontrolü geçti. Son ZIP Türkçe karakter/boşluk içeren yeni klasöre çıkarıldı; yeni profille gerçek paket açılışı, arka uç ve MCP testi tekrar geçti. Aynı çıkarılmış pakette resmi MCP SDK ile araç çağrıları geçti. İsteğe bağlı eski Python bağdaştırıcısı için ayrıca 12 test başarılı. Yeni köprü CI kontrolleri ana dalda başarılı.
