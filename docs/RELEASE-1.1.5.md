# REI 1.1.5 — Güncelleme kontrolleri

- Ayarlar → Bilgi ve güncelleme bölümünde yüklü sürüm ve güncelleme durumu görünür.
- **Güncellemeleri kontrol et** düğmesi, otomatik kontrol kapalı olsa da GitHub'ı kontrol eder.
- Yeni sürüm bulunduğunda **GitHub'dan indir** düğmesi sürüm sayfasını açar.
- Otomatik kontrol açıksa uygulama açıldıktan kısa süre sonra GitHub Releases'a bakar ve yeni sürümü bildirir.
- Otomatik indirme seçiliyse doğrulanmış kurulum dosyası indirilir ve uygulama boşta olduğunda kurulur.
- Oyun, açık kamera, görev ve ayarlar penceresi gibi durumlarda otomatik kurulum bekler.

Güncellemeler yalnızca `jagwey/rei` kararlı GitHub sürümlerinden alınır; kurulum
dosyasının SHA-256 değeri denetlenir. İnternet gerekir. Taşınabilir sürümde
kurulum otomatik uygulanmaz; GitHub sayfasından yeni taşınabilir paket indirilebilir.
