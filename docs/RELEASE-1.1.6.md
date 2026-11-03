# REI 1.1.6 — Ayarlar, pencereler ve entegrasyonlar

- Seçili yapay zekâ sağlayıcısının API anahtarı model alanının altında; kullanılabilir modeller istek üzerine listelenebilir.
- Ayarlar penceresi yapay zekâ sayfasıyla açılır; gelişmiş seçenekler ayrı tutulur.
- Başparmak ve yüzük parmağını birleştirerek imlecin altındaki pencereyi tutup sürükleyebilirsin; işaret ve orta parmağın açık olmalı. Bırakınca pencere bırakılır. Vurgu çerçevesi seçili temaya göre değişir.
- İmleç ve pencere hareketi Windows sanal masaüstünü kullanır. F8 kamera ve el kontrolünü durdurur.
- Yazılı yerel komutlar noktalama ve “lütfen” ile tanınır; aynı yerel komutlar ses tanıma yolundan da yönlendirilir.
- Entegrasyonlar sekmesinde Gmail/Takvim için Google OAuth tarayıcı girişi, hesap durumu, bağlantıyı kesme ve istemci JSON seçimi bulunur.
- İstenirse sonraki açılışlarda standart Windows UAC onayıyla yönetici yetkisi istenebilir.
- Ses ayarlarında Google Gemini Türkçe TTS seçeneği, ayrı API anahtarı alanı, ses seçimi ve test düğmesi bulunur. Ana panelde yanıtları sesli okuma açılıp kapatılabilir.

Google girişi için kullanıcının uygun Google Cloud masaüstü OAuth istemcisi ve gerekli API izinleri gerekir; canlı hesapla doğrulanmamıştır. Google Keep'in resmî API'si kurumsal Workspace yönetici yetkilendirmesine yöneliktir; kişisel Keep bağlantısı bu sürümde yoktur. Fiziksel el hareketleri ve çoklu ekran davranışı gerçek cihazda ayrıca denenmelidir. El hareketleri kamera, kare işleme ve Windows gecikmesine bağlıdır; sıfır gecikme garanti edilemez.

Gemini ses Google API'ye metin gönderir; internet ve kullanılabilir API kotası gerekir. Gemini bağlantısı sahte yanıtlarla test edilmiştir; gerçek API anahtarıyla henüz denenmemiştir.
