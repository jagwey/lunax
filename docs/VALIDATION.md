# Doğrulama kaydı

Tarih: 2 Kasım 2026. Ortam: Windows, mevcut Python 3.12.10.
Paket/model/servis kurulmadı; testler standart kütüphane ve sahte taşıma kullanır.

## Ari entegrasyonu sonrası

`python -m unittest discover -s tests -v`: **37 test, 36 başarılı, 1 atlandı**.
Yeni testler tüm sabit UI çevirilerinin karşılığını, biçim alanlarının korunmasını,
Türkçe varsayılanları, robot PNG saydamlığını ve gerçek görev olayının kayıt/bildirim
akışını kontrol eder. `python -m compileall -q desktop` aktarılan kaynakta başarılı.
`python -m rei desktop --check` eksik GUI/ses paketlerini kurulum yapmadan raporlar.
Qt arayüz kontrolü için ayrı uzak GitHub job'u eklendi; sonuç Actions üzerinden doğrulanır.

Aşağıdaki ilk çekirdek kayıtları tarihsel başlangıç doğrulamasıdır. Masaüstü
bağlantılarının kapsamı [entegrasyon belgesinde](ARI_INTEGRATION.md) açıklanır.

## Yerel sonuçlar

`python -m unittest discover -s tests -v`: **28 test, 27 başarılı, 1 atlandı**.
Atlanan test sembolik bağlantı üzerinden çalışma alanı dışına çıkmayı deniyor;
mevcut Windows hesabında symlink oluşturma yetkisi yok. Düz `../` ve mutlak yol
kaçış testleri geçti. GitHub CI aynı paketi Linux/Windows, Python 3.11/3.12 üzerinde çalıştırır;
uzak koşuların durumu ayrıca GitHub'dan kontrol edilmelidir.

`python -m rei demo`: onay bekleme → başarılı demo sonucu → bir Türkçe bildirim.
Çıktıdaki `demo: true` gerçek Claude görevi çalışmadığını açıkça belirtir.

Test kapsamı: izinsiz işlem engeli, argüman değişince onay geçersizliği,
onay tekrar kullanımı, iptal, durdurma, oyun modu kaynak kapısı, yeniden başlatma,
bildirim yeniden denemesi, günlükte özel veri tutulmaması, özel verinin API'ye
gitmemesi, model HTTP gövdesi, araç kaydı, Claude sahte başarı/hata/zaman aşımı,
el filtresi ve dosya alanı sınırı.

İlk uzak koşu Windows demo çıktısında Türkçe karakter kodlaması hatasını yakaladı.
CLI çıktısı UTF-8 olarak sabitlendi; ASCII ortamında alt süreç çalıştıran regresyon
testi eklendi. Uzak doğrulama bağlantıları GitHub Actions geçmişindedir.

## Henüz doğrulanmayanlar

Canlı Claude Code, API/model sunucusu, Windows pencere gözlemi, faster-whisper,
ses kalitesi, kamera/RTMPose, UIA, mail OAuth, Windows toast, gerçek oyun/FPS,
donanım kaynak tüketimi ve paket kurulum süreci denenmedi.
Bu özelliklerin canlı çalıştığı iddia edilmez. Testlerde başarılı bir taşıma
taklidi gerçek sağlayıcıyla uçtan uca uyumluluk kanıtı değildir.

## Sınırlar

Tek işçi seri çalışır; durdurma bayrağı yalnızca yeni işleri engeller. Çalışan işi
kesme, model boşaltma ve sürekli arka plan görev yöneticisi sonraki aşamadır.
Çalışma alanı yolu kontrolü yarış koşullarına karşı OS izolasyonu sağlamaz.
Claude çıktısı bellekte toplanır; çıktı boyutu sınırı ve alt süreç ağ izolasyonu
canlı kod düzenleme yetkileri eklenmeden önce ele alınmalıdır.
