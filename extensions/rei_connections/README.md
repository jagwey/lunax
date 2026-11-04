# REI hesap ve telefon bağlantıları

Eklenti sürümü **1.2.0**, Android köprü sürümü **1.0.0**. [Android kurulum ve güncelleme rehberi](../../docs/ANDROID.md).
Menüde **Dil: Türkçe** ve **Language: English** seçenekleri bulunur. Android eşleştirme kodu ana Rei çalışırken bu panelden oluşturulur.
Mobil görevler bilgisayardaki seçili modeli kullanır; işlem onayları yalnızca ilgili mobil göreve yönlendirilir. Köprü USB üzerinden yalnızca yerel bilgisayara bağlanır.

Bu eklenti mevcut REI'nin sağ tık menüsüne **Hesap ve telefon bağlantıları** panelini ve sohbet/Cowork araçlarını ekler. Yeni API açmak veya ücretli abonelik başlatmak gerekmez. Hesap anahtarları bu panelde girilir, sohbette paylaşılmaz; Windows DPAPI ile `REI/connections/accounts.dpapi` içinde şifreli tutulur.

## Bağlantılar

- **Google Tasks ve Kişiler:** REI'nin mevcut Google bağlantısını kullanır. Önceden verilmiş `tasks.readonly` ve `contacts.readonly` izinleri gerekir. Görev listelerini/görevleri ve kişileri okuyabilir. Gmail, Takvim ve Drive araçları REI'de zaten bulunur; Drive üzerinden Docs, Sheets ve Slides metni okunabilir.
- **Telegram:** BotFather'dan aldığın bot anahtarını ve izin verdiğin sohbet kimliklerini panele gir. Test düğmesi bot kimliğini doğrular, mesaj göndermez. Gönderme sırasında alıcı ve içerik onaylanır. Kişisel sohbet geçmişinin tamamına erişim veya telefondan gelen komutları dinleme eklenmez.
- **Discord:** Ayrı bir bot anahtarı ve izinli kanal kimlikleri gerekir. Botu sunucuna gerekli kanal izinleriyle ekle. Kişisel hesap token'ı kullanılmaz. Kanal okuma ve onayla mesaj gönderme desteklenir; toplu etiketlemeler devre dışıdır. Mesaj içeriği, botunun Discord izinlerine ve Message Content ayarına bağlıdır.
- **Spotify:** Ücretsiz web araması kullanılabilir. API üzerinden çalan parçayı/cihazı okumak ve oynatmayı kontrol etmek için mevcut Premium abonelik, geliştirici Client ID ve `http://127.0.0.1:43897/callback` yönlendirme adresi gerekir. PKCE kullanılır; client secret istenmez. Bu eklenti abonelik satın almaz.
- **WhatsApp:** WhatsApp Web'i telefonundan QR ile eşleştir. Eklenti web uygulamasını veya numara/metin verilmiş bir sohbet taslağını açar; mesajı göndermez, sohbet geçmişini arka planda çekmez. Business API etkinleştirilmez.
- **Android:** Platform-tools ve USB bağlantısı gerekir. Telefonun USB hata ayıklama ve bilgisayara güven onayları cihaz üzerinde verilir. Panelde telefon araçlarını aç. Birden fazla cihaz varsa cihaz kimliğini seç. Ekran görüntüsü, dokunma/kaydırma, geri/ana ekran/son uygulamalar, uygulama açma ve ortak depolamada dosya aktarımı desteklenir. Her kontrol/aktarım ayrı onay ister. Özel uygulama veritabanları, kilit aşma, root, SMS ve bildirim dinleyicisi eklenmez.

## Kurulum ve doğrulama

`REI-connections.zip` dosyasını `%APPDATA%/REI/plugins` içine koy. REI'yi yeniden açıp eklenti onayını incele. Sağ tık menüsünde paneli aç. Bir bağlantının ayarlanmış olması, çalıştığının doğrulandığı anlamına gelmez; test düğmelerini kullan.

Örnek komutlar: “Google görev listelerimi göster”, “Spotify'da ne çalıyor?”, “Telefon ekranının görüntüsünü al”, “WhatsApp'ta şu numaraya mesaj taslağı hazırla”. Araçların kullanılabilmesi REI'nin erişim moduna ve açık hesap izinlerine bağlıdır.

Telefon ekran görüntüleri ve indirilen dosyalar yerel `REI/connections` klasörüne kaydedilir. İndirmeler tek dosya ve en fazla 100 MB ile sınırlıdır. Yüklemeler benzersiz adla `/sdcard/Download/` içine yapılır. Kullanıcı dosyaları otomatik temizlenmez.
