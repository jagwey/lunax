# REI AionUi geçişi

2026-11-06: Kullanıcı eski Windows REI sürüm yayınlarının kaldırılmasını, yeni AionUi temelli ürünün ana dala ve gerçek indirme yayınına alınmasını istedi. Önceki main GitHub'da `archive/rei-before-aionui-2026-11-06` dalında korundu. Yerel `feat/rei-platform-rebuild` klasörüne dokunulmadı.

Yeni dağıtım: AionUi/AionCore sabit alt modüller, ayrı REI profili, Node ile çalışan salt okunur MCP köprüsü. Python bağımlılığı olmadan paketlenmiş açılış ve MCP testi tamamlanmadan yeni yayın yapılmayacak; eski Windows yayınları yeni yayın doğrulandıktan sonra kaldırılacak. Android ayrı tutulur. Kaynak depo özel, genel indirme deposuna yalnızca dağıtım ve belgeler gönderilir.

Köprü testleri: 9 başarılı. Temiz kilit dosyasından taşınabilir paket tekrar üretildi; gerçek paket açılışı, AionCore ve MCP bağlantısı geliştirme Node/Python yolları kapalıyken geçti. Resmi MCP SDK ile paket içindeki Electron üzerinden gerçek kaynak okuma ve kapalı gözlem doğrulandı. Yükleme ve yayın temizliği devam ediyor. Model hesapları, Windows kontrolü, ses/el takibi ve Arduino doğrulanmış değildir.
