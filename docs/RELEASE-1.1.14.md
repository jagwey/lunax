# REI 1.1.14

- Google Drive: Google'ın izin ekranında Drive kutusu işaretlenmediyse REI artık bunu bağlanırken söylüyor ve Drive araçları açık bir "yeniden bağla" yönlendirmesi veriyor (önceden belirsiz hata). Drive/Gmail/Takvim API'si Google Cloud projesinde kapalıysa bunu Türkçe açıklıyor.
- Cowork modu (Gemini): sol paneldeki "Cowork" kartından açılır. Görevi Drive, Gmail, Takvim, dosyalar ve kendi eklediğin uygulamalar üzerinde adım adım yapar; her adım komut bağlantısında görünür, Durdur işi keser.
- Güvenlik: bilgisayar erişimi kapalıyken hiçbir Cowork aracı çalışmaz. Silme, e-posta gönderme, dosya yazma/düzenleme, Drive'a yükleme, takvim değişikliği ve uygulama başlatma her seferinde onay ister. Uygulamalar yalnızca eklediğin listeden seçilir.
- "Uygulama ekle…" ile .exe/.lnk/.bat/.cmd eklenir; Cowork bunları araç olarak kullanabilir.

Doğrulama: çekirdek ve masaüstü Google/Cowork testleri. Gerçek Gemini ve Google hesabıyla uçtan uca deneme ayrıca yapılmalı; Drive için hesabı yeniden bağlayıp izin ekranında tüm kutuları işaretle.
