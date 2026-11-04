# REI 1.1.12

- Maskotun masaüstü ikonlarına konması paketlenmiş EXE'de de çalışıyor: UI Automation sarmalayıcısı derleme sırasında üretilip pakete ekleniyor.
- Ekran ölçeği %100 dışında olsa da (ör. %125, %150, farklı ölçekli çoklu monitör) ikon konumları doğru hesaplanıyor.
- Kullanılmayan eski el koordinat fonksiyonu kaldırıldı.

Doğrulama: çekirdek testleri (yeni ekran ölçeği testi dahil) ve Windows CI. İkon üstü konma gerçek masaüstünde ayrıca denenmelidir.
