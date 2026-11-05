# REI hibrit performans mimarisi

REI'nin ürün mantığı Python/PySide6 üzerinde kalır. Zaman kritik bölümler ise
zaten native-backed kütüphaneler veya Windows API sınırları kullanır:

- MediaPipe/OpenCV kamera ve el çıkarımı native kod çalıştırır.
- Windows'ta `desktop/core/mouse_input.py`, `user32.SendInput` kullanır.
- Pencere taşıma ve sistem metrikleri Windows API'leri üzerinden çalışır.
- Python tarafı; izin, görev planı, UI, hafıza, model ve entegrasyon akışını yönetir.

Bu release'e yeni C++/Rust DLL eklenmedi. Bunun nedeni performans hedefinin henüz
ölçülmemiş olması ve yeni bir ABI/PyInstaller bağımlılığının installer güvenilirliğini
azaltacak olmasıdır. Yeni native modül ancak şu koşullar sağlanırsa eklenmelidir:

1. Gerçek cihaz profilinde kamera → jest → imleç gecikmesi ölçülür.
2. Darboğazın Python glue kodu olduğu gösterilir; MediaPipe inference süresi ayrı raporlanır.
3. Saf ve küçük bir C ABI/PyO3 sınırı tanımlanır; `HandController` davranışı native'e taşınmaz.
4. Python fallback davranışı korunur.
5. Windows build'i native artefact'ı üretir, PyInstaller içine aldığını kontrol eder ve
   temiz runner'da frozen EXE smoke testiyle yükler.

## Ölçüm sözleşmesi

El hattı şu alanları raporlar:

`capture_ms`, `inference_ms`, `gesture_ms`, `input_ms`, `ui_ms`, `total_ms`, `fps`.

Metrikler son N karelik rolling window üzerinden ortalanır. Bu, uygulama ısındıktan
sonra güncel gecikmeyi gösterir; uygulamanın açılışından beri biriken toplam süre
anlık performansı maskelemez.

## Karar eşikleri

- `total_ms <= 33 ms`: 30 FPS hedefi için kabul edilebilir.
- `33–50 ms`: cihaz profili ve kamera çözünürlüğü gözden geçirilir.
- `> 50 ms`: önce MediaPipe model complexity, çözünürlük ve preview FPS ayarlanır;
  ancak ölçüm Python overhead'ini gösterirse native kernel değerlendirilir.
