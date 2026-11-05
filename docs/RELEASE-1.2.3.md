# REI 1.2.3

## Hibrit performans temeli

- Python/PySide6 ürün katmanı korunurken MediaPipe/OpenCV ve Windows `SendInput`
  native sınırları belgelenip ölçülebilir hale getirildi.
- El performans metrikleri artık son N karelik rolling window üzerinden hesaplanıyor.
- Windows sanal masaüstü koordinat normalizasyonu saf yardımcı fonksiyon olarak ayrıldı;
  negatif monitör koordinatları için regresyon testleri eklendi.
- Yeni C++/Rust DLL eklenmedi; ölçüm ve PyInstaller doğrulaması olmadan yeni ABI
  eklemek yerine mevcut native-backed yollar korunuyor.

## Doğrulama

Çekirdek testleri, Python derleme kontrolü ve native input yardımcı testleri geçmelidir.
Windows installer build'i; PyInstaller, gerçek EXE/installer smoke, portable paket,
provenance ve SHA-256 doğrulamasıyla yayınlanacaktır. Gerçek kamera, mikrofon, TTS,
UAC ve UI Automation sonuçları cihaz bazında ayrıca doğrulanmalıdır.
