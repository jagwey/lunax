# REI AionUi geçişi

2026-11-06: Kullanıcı eski Windows REI sürüm yayınlarının kaldırılmasını, yeni AionUi temelli ürünün ana dala ve gerçek indirme yayınına alınmasını istedi. Önceki main GitHub'da `archive/rei-before-aionui-2026-11-06` dalında korundu. Yerel `feat/rei-platform-rebuild` klasörüne dokunulmadı.

Yeni dağıtım: AionUi/AionCore sabit alt modüller, ayrı REI profili, Node ile çalışan salt okunur MCP köprüsü. Python bağımlılığı olmadan paketlenmiş açılış ve MCP testi tamamlanmadan yeni yayın yapılmayacak; eski Windows yayınları yeni yayın doğrulandıktan sonra kaldırılacak. Android ayrı tutulur. Kaynak depo özel, genel indirme deposuna yalnızca dağıtım ve belgeler gönderilir.

Köprü testleri: 9 başarılı. Temiz kilit dosyasından taşınabilir paket tekrar üretildi; gerçek paket açılışı, AionCore ve MCP bağlantısı geliştirme Node/Python yolları kapalıyken geçti. Resmi MCP SDK ile paket içindeki Electron üzerinden gerçek kaynak okuma ve kapalı gözlem doğrulandı. Yükleme, sunucu dosya özeti doğrulaması ve eski Windows yayınlarının kaldırılması tamamlandı. Model hesapları, Windows kontrolü, ses/el takibi ve Arduino doğrulanmış değildir.

Paket: `REI-Portable-2.0.0-beta.1.zip`, 415302751 bayt, SHA-256 `ada11e22047e7fd7f01622f5478d4b81ba2b8f60ee5b56ebe6ec5d8234581e8b`. 65571 arşiv girdisinin CRC kontrolü geçti. Türkçe karakter ve boşluk içeren yeni klasöre çıkarılan uygulama yeni profille açıldı; E2E uygulama bayrağı olmadan, PATH yalnız System32 iken arka uç/MCP testi geçti. Aynı çıkarılmış pakette resmi MCP SDK araç çağrıları geçti.

Ana dal: `806e24954d76f92b2324026b9cb711b1dd90ee9c`; önceki çalışan Python bağdaştırıcısı `integrations/legacy-bridge` altında korundu ve 12 testi geçti. İki ana kod commit'inin GitHub Actions kontrolleri başarılı. Paket ikilisi `1ba02b1339e14675ccd0a894a3de6c4d055209d9` koduna karşılık gelir; sonraki commit isteğe bağlı geliştirme bağdaştırıcısını ekler.

Her iki depoda `v2.0.0-beta.1` yayımlandı (beta). Gerçek Windows ZIP, SHA256SUMS.txt ve verification.txt genel indirme deposunda bulunur: https://github.com/jagwey/rei-releases/releases/tag/v2.0.0-beta.1 . Kaynak deposundaki yayın aynı doğrulanmış ZIP'e bağlanır. GitHub varlık SHA-256 özeti yerel dosyayla eşleşir.

Eski 22 kaynak deposu / 1 genel depo Windows yayını kaldırıldı. Android yayınları ve Git etiketleri korunur. Önceki main arşiv dalında ve Git geçmişinde saklanır. Eski 1.2.4 ZIP yedeğinin SHA-256 özeti doğrulandı. Yerel geliştirme klasörü `feat/rei-platform-rebuild` dalında temiz kaldı. Kullanıcının yerel kodu, ayarları ve verileri değiştirilmedi.
