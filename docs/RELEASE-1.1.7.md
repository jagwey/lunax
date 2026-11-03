# REI 1.1.7

- Gemini araç sonuçlandırmada 400 hatasına yol açabilen kayıp düşünce imzası düzeltildi.
- Akışlı ve normal yanıtlarda orijinal araç argümanları ve Google ek alanları korunuyor.
- Sonuç isteğine eşleşen araç tanımları eklendi.
- Araç sonucu 400 hatası Türkçe açıklanıyor; işlem otomatik tekrar edilmiyor.

Doğrulama: çekirdek testleri ve Windows CI üzerinde imzalı paralel araç çağrısı regresyon testi. Gerçek Google hesabı/API kotası kullanılmadı.
