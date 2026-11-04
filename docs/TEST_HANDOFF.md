# REI 1.2.0 / Android 1.1.0 — son kullanım kontrolü

Bu liste son testleri yapacak kullanıcıya veya başka bir araca devretmek içindir.
Hesap bağlama bu çalışmanın dışındadır. Anahtar/token/kod sohbet veya rapora yazılmaz.
Ücretli çağrı, kurulum, mesaj gönderimi ve gerçek kullanıcı dosyalarında değişiklik
yapılmaz. Yerel denemeler yalnızca yeni oluşturulmuş geçici test klasöründedir.
Canlı projelerin veritabanı/startup komutları çalıştırılmaz.

## Hesapsız temel kontrol

1. Windows sürümünü Ayarlar → Bilgi ve güncellemeden 1.2.0, telefonda 1.1.0 doğrula.
2. Yönetim merkezi: Ajanlar, Hesaplar ve telefon, Kullanım ve performans,
   İzinler ve hafıza sekmelerini aç. Kaydırma ve pencereyi büyütme/küçültmeyi dene.
   Henüz kurulmamış ajanların “kurulum gerekli” olması hata değildir.
3. Oturumluk bilgisayar erişimi kapalıyken Brave/proje açma komutunun uygulanmadığını
   doğrula. Erişimi açıp “Rei, Brave'i aç, GitHub profilime git ve bilgisayarımdaki
   REI projesinin klasörünü göster.” komutunu dene. İstenirse doğru repo klasörünü
   seç. Hem pencere/sayfa sonucunu gözlemle hem REI'nin bildirdiği durumla karşılaştır.
4. Hesap bağlantı ekranını aç. Boş alanların açıklamaları, maskeli anahtar girişleri,
   Telegram/Discord izinli hedefleri ve kablosuz kurulum alanları görünmeli. Hesap
   bağlama veya kişisel içerik okuma denemesi yapma.
5. Acil durdurma bilgisayar erişimini kapatmalı; yeni yan etkili işlemler durmalı.
   İptal edilmiş/belirsiz görevler kendiliğinden yeniden başlatılmamalı.

## İsteğe bağlı, kullanıcının mevcut bağlantısıyla

- Ajan: sadece geçici bir Git test projesi ekle. Tek kısa inceleme isteği gönder;
  bu adım CLI hesabının kotasını kullanır. Düzenleme kipinde çalışma klasörü ana
  projeden ayrı olmalı; değişiklikler ana dala otomatik aktarılmamalı. Kuyruk,
  iptal, süre aşımı ve yeniden açılışta interrupted durumunu incele.
- Brave: ayrı otomasyon oturumunu aç. Sekme ve denetimleri gözlemle. Zararsız
  bir test sayfasında benzersiz seçiciyle alan doldurmayı dene. Yanlış URL,
  kaybolan/çoklu seçici ve şifre alanı işlemleri reddedilmeli. Satın alma,
  hesap değişikliği veya gerçek mesaj gönderme denemesi yapma.
- Windows UIA: yalnızca geçici bir Not Defteri penceresinde denetimleri gözlemle;
  eski snapshot'ın reddedildiğini, parola alanına erişilmediğini doğrula.
- Kullanım: gerçek ücretli çağrı yerine sahte SDK istemcisiyle token sınırını
  kontrol et. Sayaç veritabanında mesaj/istem/anahtar içeriği bulunmamalı. Fiyatı
  bilinmeyen model USD sınırı açıkken durmalı; tutarlar kesin fatura diye sunulmamalı.

## Telefon ve uzun kullanım

- USB eşleştirmesinden sonra kabloyu çıkar; bağlantı kartı görünmeli, eski görev
  otomatik tekrarlanmamalı. Kablo takılınca yeniden bağlanmayı kontrol et.
- Kablosuz: yalnızca kendi özel ağında PC adresi ve sertifika özetiyle eşleştir.
  Yanlış sertifika reddedilmeli; düz HTTP uzak adres kabul edilmemeli.
- Telefon ajanı için Android iznini kullanıcı kendisi açar. Zararsız bir ekranı
  gözlemle; dokunma için telefon onayı gelmeli. Reddetme, eski hedef, kapatılmış
  ajan ve kapatılmış PC erişimi işlemi engellemeli. Kilitleri aşmayı deneme.
- Bildirim izni verildiğinde yalnızca önemli yeni görev sonucu/hata/onay uyarıları
  gelmeli. Değişmeyen/offline durum sessizdir. Sürekli hizmet durunca arka plan
  kontrolü Android'in uygun gördüğü zamanda çalışır; anlık teslim garanti değildir.
- Oyun, mikrofon, konuşurken araya girme ve çoklu DPI davranışını gerçek cihazda
  ayrıca gözlemle. Kaynak ölçümünü başlat/durdur; CSV'deki ölçümlerle karşılaştır.

Rapor: Her deneme için “çalıştı”, “hata” veya “doğrulanmadı” yaz; kısa tekrar
adımı ve kişisel veri içermeyen kanıt ekle. Sadece sürecin açılmasını görevin
başarıyla tamamlandığı şeklinde raporlama. Eksik hesap/izinleri ürün hatasıyla karıştırma.
