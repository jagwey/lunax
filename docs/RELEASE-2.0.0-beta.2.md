# REI 2.0.0-beta.2 — Windows + Android deneme paketi

Geliştirme ön sürümüdür; kararlı/latest sürümü değiştirmez. Windows dosya
sürümü 2.0.0.

## Yenilikler

- Masaüstü arayüzü sade siyah-beyaz tasarıma geçti: ortalanmış sohbet sütunu,
  hap şeklinde komut kutusu, sadeleştirilmiş yan menü.
- Çalışma alanı penceresi ve robot yüzü de aynı siyah-beyaz tasarıma geçti.
- Kamera panelinde yüz/göz, kol/gövde takibi ve odak modu: dağılma, uyuklama,
  masadan kalkma, kamburluk ve 25 dakikalık mola uyarıları.
- Cowork paneli, Gemini anahtarı yoksa yerel OpenJarvis modelini kullanabilir.
- Android eşlikçi 1.2.0: yeni siyah-beyaz arayüz, alt sekme çubuğu, masaüstü
  odak durumunu gösteren Odak sekmesi ve odak uyarısı bildirimleri.

## Kurulum

`REI-Portable-2.0.0.zip` dosyasını tamamen çıkartıp `REI.exe`'yi aç; EXE'yi
`_internal` klasöründen ayırma. `REI-Setup-2.0.0.exe` kullanıcı hesabına kurar.
Eski REI açıksa önce tepsi simgesinden tamamen kapat. İmza bulunmadığında
Windows yayıncıyı doğrulayamaz.

`REI-Android-1.2.0.apk` önceki eşlikçi sürümün üzerine güncelleme olarak
kurulur; eşleşme korunur.

Kamera takibi ve odak modu gerçek kamerayla sınırlı denenmiştir. Bu paket yerelde derlendi; neyin denendiği ve
neyin denenmediği `verification.txt`, dosya özetleri `SHA256SUMS.txt` içindedir.
