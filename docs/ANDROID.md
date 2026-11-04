# REI Android 1.1.0

Güncel kablosuz bağlantı ve telefon ajanı kurulumu bu belgenin sonundadır.
Aşağıdaki ilk kurulum adımları USB seçeneği için geçerlidir.

Bildirim izleme kullanıcı tarafından açılır. Sürekli izleme Android'in süre
sınırına ulaştığında veya sistem tarafından durdurulduğunda JobScheduler yaklaşık
15 dakikalık arka plan kontrolünü sürdürür. Android pil/ağ politikaları bu kontrolü
geciktirebilir; anlık veya kesintisiz teslim garantisi verilmez. İzlemeyi kapatma
düğmesi sürekli hizmeti ve planlanmış arka plan işini birlikte durdurur.

REI Android, bilgisayardaki Rei ajanını telefondan kullanır. İlk kararlı Android sürümünde bilgisayarın açık ve USB bağlantısının etkin olması gerekir. Bağımsız bir telefon modeli veya internet üzerinden uzak erişim içermez.

## Kurulum ve eşleştirme

1. [Android sürümünden](https://github.com/jagwey/rei/releases/tag/android-v1.0.0) `REI-Android-1.0.0.apk` dosyasını indir ve Android'in kurulum ekranını onayla. Eski sürümün üzerine aynı imzayla güncellenir; uygulamayı silme.
2. Aynı sürümdeki `REI-connections.zip` dosyasını bilgisayarda `%APPDATA%/REI/plugins/` klasörüne koy. Eklentiyi Rei'de etkinleştir.
3. Telefonu veri aktarabilen USB kablosuyla bağla; Android'in bilgisayara güven onayını cihaz üzerinde ver. ADB platform-tools gerekir.
4. USB bağlantısını yönlendir: `adb reverse tcp:43901 tcp:43901`. USB yeniden bağlandığında bu yönlendirmenin yenilenmesi gerekebilir.
5. Bilgisayarda Rei sağ tık menüsü → **Hesap ve telefon bağlantıları** → **Android eşleştirme kodu oluştur**. Altı haneli kodu telefondaki **Bağlantı** ekranına gir. Kod beş dakika ve tek kullanım için geçerlidir.

Bağlantı kesildiğinde telefonda bağlantı kartı görünür; uygulama tekrar bağlanmayı dener. Eşleştirme ve sohbet kaybolmaz. Alınıp alınmadığı belirsiz bir görev otomatik yeniden çalıştırılmaz. Bilgisayar servisi yeniden başladığında eski görevin sonucu doğrulanamıyorsa uygulama bunu açıkça bildirir.

## Ajan ve hesaplar

- Telefonda **Sohbet**, **Görevler** ve **Bağlantı** ekranları bulunur. Yanıt akışı ve araç adımları görev sırasında gösterilir.
- Bilgisayardaki seçili sağlayıcı/model, API anahtarları ve mevcut Google/Spotify/Telegram/Discord bağlantıları kullanılır. API anahtarları telefona aktarılmaz.
- Bilgisayardaki erişim modu korunur. Kısıtlı araçlar telefondan açılamaz. Desteklenen işlem onayları yalnızca ilgili mobil görev için, hedef ve içerik gösterilerek telefondan verilir; süre dolması veya reddetme işlemi engeller. Masaüstü görevlerinin kendi onay yolu değişmez.
- Telefonda sesle yazma, cihazdaki konuşma tanıma hizmetini açar. Hizmet yoksa yazılı giriş kullanılabilir. Sürekli mikrofon dinleme eklenmez.
- Spotify ve telefon için hızlı durum komutları bulunur. WhatsApp kişisel hesap bağlantısı, Brave'deki eşleştirilmiş WhatsApp Web oturumunu ve taslak açmayı kullanır; arka planda tüm sohbet arşivini çekmez.

## Bildirimler

Bildirim izleme açıkken görev yanıtı, hata ve işlem onayı için uyarı gelir. Değişmeyen durumlar sessizdir. Android gereği düşük öncelikli bir izleme bildirimi görünür. USB kesikse bildirim teslimi garanti edilmez; bilgisayar yeniden bağlandığında durum sorgulanır. Android'in arka plan servis sınırları ve pil politikaları geçerlidir; kesintisiz internet bildirimi vaat edilmez.

## Güncellemeler

Telefonda **Bağlantı → GitHub’dan güncellemeyi kontrol et**. Yalnızca `jagwey/rei` deposunun yayımlanmış `android-vX.Y.Z` etiketleri ve `REI-Android-X.Y.Z.apk` dosyaları seçilir. İndirme GitHub'ın SHA-256 değeriyle doğrulanır; Android son kurulum onayını ve imza uyumluluğunu kontrol eder. Anahtar veya hesap bilgisi GitHub'a gönderilmez.

Android sürümleri masaüstündeki `vX.Y.Z` sürümlerinden ayrı etiketlenir ve GitHub'ın masaüstü “latest” kanalını değiştirmez. Telefon güncellemesi masaüstü installer'ı olarak seçilmez.

## Veri ve güvenlik

Bilgisayar köprüsü yalnızca `127.0.0.1:43901` üzerinde dinler; yerel ağa veya internete açılmaz. Tarayıcı kaynaklı istekler ve farklı Host başlıkları reddedilir. Her telefon isteğinde eşleştirme anahtarı gerekir. Yeni eşleştirme eski cihaz anahtarını geçersiz kılar.

Telefon eşleştirme anahtarı ve son otuz sohbet mesajı Android KeyStore ile şifrelenir. Bilgisayarda hesaplar Windows DPAPI ile korunur. Ekran görüntüleri ve dosya aktarımı Android'in ortak depolama izinleriyle sınırlıdır. Root, ekran kilidi aşma, özel uygulama veritabanları ve sürekli bildirim/SMS okuma eklenmez.

## Kaynaktan derleme

Windows, JDK 21, Android platform 36 ve build-tools 36.1.0 gerekir. CI özel imzalama anahtarı kullanmadan yalnızca derlemeyi doğrular:

```powershell
./android-companion/build.ps1 -SdkPath $env:ANDROID_HOME -JdkHome $env:JAVA_HOME -Unsigned
```

Cihaza güncelleme dağıtırken ilk kurulumla aynı imzalama anahtarını `-KeystorePath` ile ver; parola `REI_ANDROID_STORE_PASS` ortam değişkeninden okunur. İmzalama dosyaları, hesap token'ları ve yerel ayarlar repoya eklenmez.
# Android 1.1 · kablosuz bağlantı ve telefon ajanı

Bilgisayarda Yönetim merkezi → Hesaplar ve telefon → bağlantı panelini aç.
Kablosuz bölümünde bu bilgisayarın özel ağ adresini seçip bağlantıyı aç.
Adresi ve sertifika SHA-256 özetini göster. Telefonda Bağlantı bölümüne bu iki
değeri gir; sonra PC'deki 6 haneli kodla eşleştir. Adres değişince eski eşleştirme
silinir. TLS sertifikası uyuşmazsa bağlantı reddedilir; düz HTTP yalnızca USB
loopback adresinde kullanılabilir. PC açık olmalı. Güvenlik duvarı/modem/VPN
ayarları uygulama tarafından değiştirilmez. USB hâlâ desteklenir.

Telefon ajanı başlangıçta kapalıdır. Telefonda “Telefon ajanı izinlerini ayarla”
düğmesinin açıklamasını inceleyip Android Erişilebilirlik ayarından hizmeti aç.
REI ekran denetimlerini okuyabilir; şifre/edit alan değerleri gözleme eklenmez.
Dokunma, yazma ve uygulama açma gibi işlemler telefonda ayrıca gösterilip onaylanır.
Ekran değişirse veya gözlem eskirse işlem reddedilir; otomatik tekrar yapılmaz.
İstediğinde uygulamadaki kapat düğmesi ve Android ayarından izni geri alabilirsin.
Bu, Android kilitlerini aşma, SMS/özel veritabanı okuma veya root erişimi değildir.

PC aracı `rei_phone_agent`: önce `observe`, sonra sonuçtaki snapshot/node.
Komut yanıtları süreli kuyruktadır; command_id ile sonucu sorgula. Telefon
kapalı/izin kapalı olduğunda görev başarı diye raporlanmaz.

Aşağıdaki 1.0 kurulum notlarının USB'ye özgü sınırları 1.1'de isteğe bağlı TLS
taşımasıyla genişletilmiştir. Android 1.1 aynı paket ve imzayla güncellenir.
