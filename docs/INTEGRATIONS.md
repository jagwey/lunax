# Entegrasyonlar ve izinler

## Gemini ses

**Ayarlar → Ses ayarları → Google Gemini Ses** seç. Google AI Studio API anahtarını
ses alanına gir; aynı anahtar yapay zekâ ayarlarında zaten kayıtlıysa bu alanı boş
bırakabilirsin. Ses adını seç, **Test** düğmesiyle dene ve ayarları kaydet. Ana
panelde **Yanıtları sesli oku** seçeneği bulunur. Metin Google'a gönderilir;
internet ve hesap kotası gerekir. Ses anahtarı Windows hesabına bağlı şifreli
depoda tutulur. Gerçek anahtarla bağlantı bu çalışma sırasında denenmemiştir.

REI'de **Ayarlar → Entegrasyonlar** bölümünü aç. Google bölümü Gmail'i okuma,
gönderme ve Takvim etkinliklerini kullanma izni ister. Google hesabının şifresi
REI'ye girilmez: giriş ve izin seçimi Google'ın kendi tarayıcı sayfasındadır.

## Google hesabını bağlama

Mevcut sürümün Google'a ait yayımlanmış bir OAuth istemci kimliği yoktur. İlk
kurulum için kendi Google Cloud projenizde Gmail ve Calendar API'lerini açın,
OAuth onay ekranını yapılandırın ve **Masaüstü uygulaması** türünde bir OAuth
istemcisi oluşturun. Test modundaki izinler ve Google'ın doğrulama kuralları
hesabın erişimini etkileyebilir. Google'ın [masaüstü kurulum rehberi](https://developers.google.com/workspace/gmail/api/quickstart/python)
adımları açıklar.

Google Cloud'un indirdiği istemci JSON dosyasını **Google OAuth istemci dosyasını
seç** düğmesiyle seçin. **Bağlan** ile tarayıcıda Google'a giriş yapın ve istenen
izinleri inceleyin. Giriş bilgilerini sohbete göndermeyin. Bağlantı bilgileri ve
yenileme belirteci Windows hesabına bağlı şifreli depoda tutulur. Bağlantıyı kesmek
için aynı sayfadaki düğmeyi kullanın.

Mail okuma listesinde gönderen, konu, tarih ve kısa önizleme bulunur. REI'nin mail
göndermesi için model bağlantısı ve panelde oturumluk **Tam bilgisayar erişimi**
gerekir; gönderme isteğinin alıcı ve içeriği onayda gösterilir. Gmail ve Takvim
canlı hesapla bu çalışma sırasında doğrulanmamıştır.

## Google Keep

[Resmî Google Keep API](https://developers.google.com/workspace/keep/api/guides)
kurumsal Workspace ve yönetici yetkilendirmesine odaklanır. Kişisel Google Keep
hesabını destekleyen resmî bir bağlantı bu sürüme eklenmedi.

## Windows yönetici izni

**REI açılırken Windows yönetici onayı istesin** seçeneği kaydedilirse sonraki
açılışta Windows'un UAC ekranı izin isteyebilir. Reddedersen uygulama standart
izinlerle açılır. Bu ayar uygulamanın kendi oturumluk tam erişim anahtarından
ayrıdır; Windows hesabı, diğer uygulamalar ve işletim sistemi sınırları geçerlidir.
