# REI 1.2.1

Bu sürüm Windows HUD ve el kontrolü kullanımını daha dengeli hale getirir.

- Üstteki REI markası tek tip, doğru hizalanmış başlık olarak yenilendi.
- HUD kolonları küçük laptop pencerelerinde daha esnek ölçülenir; kamera paneli dikey kaydırmayı korur.
- Şehir arka planına daha dengeli karartma ve dikey vignette eklendi.
- Ayarlar penceresi ekran çözünürlüğüne göre boyutlanır ve sekmeler dar genişliklerde kaydırılabilir.
- Windows'ta el hareketi fare girdisi `SendInput` ile gönderilir; çoklu monitör sanal masaüstü koordinatları desteklenir.
- El-kamera hattında capture, inference, jest, input ve toplam frame gecikmesi ölçülür.

Kaynak testleri ve Python derleme kontrolleri geçti. Qt arayüz smoke testi Windows build runner'ında, Python 3.11 ve sabit PySide6 bağımlılıklarıyla çalıştırılır. Gerçek kamera, cihaz ve hesap entegrasyonları kullanıcı donanımında ayrıca doğrulanmalıdır.