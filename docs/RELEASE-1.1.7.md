# REI 1.1.7

- Gemini araç sonuçlandırmada 400 hatasına yol açabilen kayıp düşünce imzası düzeltildi.
- Akışlı ve normal yanıtlarda orijinal araç argümanları ve Google ek alanları korunuyor.
- Sonuç isteğine eşleşen araç tanımları eklendi.
- Araç sonucu 400 hatası Türkçe açıklanıyor; işlem otomatik tekrar edilmiyor.

Doğrulama: çekirdek testleri ve Windows CI üzerinde imzalı paralel araç çağrısı regresyon testi. Gerçek Google hesabı/API kotası kullanılmadı.

## Google hesabı ve el kontrolü

- Gmail: mail gövdesini okuma, taslak oluşturma ve onayla çöpe taşıma.
- Takvim: etkinlik güncelleme; silme onay ister.
- Google Drive: dosya listeleme, metin dosyası okuma ve yükleme.
- Tam erişim açık değilse yazan Google araçları çalışmaz; okuma araçları her zaman çalışır.
- El kontrolü: pencere yumrukla tutulur, el açılınca bırakılır. Yumruğu yana hızlıca fırlatıp açarsan pencere komşu monitöre geçer.
- Avuç duraklatma 1,5 saniye; kıstırma sırasında imleç donar, sürükleme 0,75 saniye tutmayla başlar.

Google izinleri genişledi (Gmail değiştirme/gönderme, Takvim, Drive). Entegrasyonlar sayfasından hesabı kesip yeniden bağlaman gerekir. Canlı Google hesabıyla doğrulanmadı. Fiziksel el hareketleri ve çoklu monitör gerçek cihazda ayrıca denenmelidir.
