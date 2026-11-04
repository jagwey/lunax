# Güvenlik ve izin sınırları

## REI 1.2 güncellemesi

Masaüstü `authorize_tool` artık aynı Permission seviyelerini sınıflandırır.
Bilinmeyen araç ASK, sır çıkarma/güvenlik aşma adları BLOCK. Eski GUI hızlı
komutları ve güvenilen eklentiler için kendi denetimleri de geçerlidir; tüm
Python kodunu kısıtlayan bir OS sandbox iddiası yoktur. Güvenilmeyen eklenti kodu
kullanıcı güveni olmadan yüklenmez. Ayrı süreç tek başına güvenlik izolasyonu değildir.

Kodlama ajanları mevcut ayrı CLI oturumlarını kullanır; REI anahtarları çocuğa
aktarılmaz. Codex read-only/workspace-write ve Claude sınırlı araç listesi
kullanır; bypass/force/yolo kipleri verilmez. Düzenleme ayrı worktree'dedir.
Cursor/OpenCode bu adaptörde plan/inceleme sunar. Güvenilen proje seçimi ve her
başlatma için somut onay gerekir. CLI kendi sağlayıcısına proje içeriği gönderebilir.

Brave kişisel profili kopyalanmaz; ayrı profil ve sabit locator işlemleri vardır.
Tıklama/doldurma sayfanın gözlemlenen URL'sini gerektirir ve ASK'tir. Windows UIA
ve Android hedefleri kısa ömürlü gözlemlere bağlıdır. Araç çıktıları dış veridir.

Android kablosuz taşıması isteğe bağlı TLS ve tam sertifika SHA-256 pin'i kullanır.
TLS anahtarı PC uygulama verisindedir; APK veya Git'e konulmaz. Güvenlik duvarı
ve modem ayarı değiştirilmez. Android erişilebilirlik izni ve cihaz ajanı kapalı
başlar; yan etkiler telefon üstünde ayrıca onaylanır. Görünen ekran içeriği izin
verildiğinde PC ajanına ve seçilmiş sağlayıcıya iletilebilir.

Kullanım sayacı yalnızca model/sağlayıcı, token, durum ve tahmini tutar saklar.
İçerik saklanmaz. Fiyatlar kullanıcı tarafından girilir. Bilinmeyen fiyatlı model
USD sınırı açıkken durur; başarısız/belirsiz istek rezervasyonu ihtiyatla tutulur.
Görsel, önbellek, muhakeme ve sağlayıcı ücretleri kesin fatura garantisi değildir.
CLI hesap maliyetleri bu sayaçtan bağımsızdır.

Aşağıdaki ilk çekirdek notlarının sınıflandırma/kablosuz bölümleri bu güncellemeyle
genişletildi. Gerçek hesap, cihaz ve uzun kullanım testleri kullanıcıya bırakıldı.

## Uygulanan kapılar

`rei.core.Tool.permission`: SAFE salt okunur otomatik; MONITOR rutin işlem,
görev günlüğünde görünür; ASK hedef/argümanlara bağlı tek kullanımlık onay;
BLOCK çağrılmaz ve onayla açılamaz. İzin seviyesini güvenilen host kaydı seçer,
modelin argümanları seçemez. Eski `consent=True` ASK, `False` SAFE olarak kalır.
Bilinmeyen araç reddedilir. Acil durdurma yeni işleri durdurur; çalışmakta olan
keyfi Python kodunu zorla sonlandıran bir güvenlik sınırı değildir.

Masaüstünün araç kapısı `rei.computer_access.authorize_tool` ve ilgili araçların
kendi denetimleridir. Tüm masaüstü araçları yeni dört seviyeli çekirdekten
geçiyor iddiası yoktur. Güvenilir eklentiler aynı süreçte çalışır; Python modülünü
yüklemek işletim sistemi izolasyonu sağlamaz. Kalıcı kapsamlı izinler ve bütün
araçları kapsayan tek politika motoru sonraki iştir.

HUD'daki sabit Brave/GitHub/proje açma akışı oturumluk Tam bilgisayar erişimi
ister, hedefleri gösterir ve her adım öncesi iptali kontrol eder. Genel shell,
form gönderimi, dosya yazma veya hesap değişikliği yapmaz. Komutun tamamı sabit
gramere uymuyorsa bu yerel yol hiçbir adımı çalıştırmaz. Normal ajan yolu kendi
izinleriyle devam edebilir. CLI'de önizleme varsayılandır, `--execute` uygulama
açmayı açıkça seçer. Başlatma sonucu sayfa/pencere içeriğinin doğrulandığı
anlamına gelmez.

## Gizlilik

Masaüstü sır deposu Windows DPAPI kullanır (`desktop/core/secret_store.py`).
Anahtarlar README, günlük, görev özeti veya Git'e eklenmemeli. Model seçimi
uygulamadadır; kişisel yapılandırma bu repoda tutulmaz. Bulut sağlayıcıları
istek içeriğini alır; özel veri ve fallback hedefleri açıkça değerlendirilmelidir.
Referans projelerin varsayılan izin atlama kipleri REI'ye aktarılmaz.

Tarayıcı çerezleri, şifreler ve profil dosyaları modele verilmez. Yeni yerel
komut yalnızca Brave'e HTTPS profil URL'si verir; CDP açmaz, oturum verisi okumaz.
Ekran, e-posta, web içeriği ve araç çıktısı güvenilmeyen veridir; izin kaynağı
değildir. Uçtan uca prompt injection dayanıklılığı henüz kanıtlanmadı.

Android köprüsü loopback, eşleştirme süresi, token hash'i ve Origin/Host kontrolü
kullanır. API anahtarları PC'de kalır. USB bağlantısı internetten uzaktan erişim
sayılmaz. APK imza anahtarı repoya veya release'e konulmaz.

## Henüz garanti edilmeyenler

Genel geri alma, tüm alt süreç ağacının iptali, her araçta zaman aşımı, bütün
sağlayıcılarda kesin maliyet sınırı ve zararlı eklentilerin OS seviyesinde
izolasyonu tamamlanmış değildir. Ücretli servis, faturalandırma ve yeni geniş
hesap izinleri ayrıca onay gerektirir. Generative Language API bu çalışma için
etkinleştirilmez. Test sonuçları [PROGRESS.md](PROGRESS.md) içindedir.
