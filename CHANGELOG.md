# Sürüm geçmişi

## 1.2.4 — 5 Kasım 2026

- Genişletilmiş maskot atlası için desktop UI smoke testindeki eski sabit kare
  varsayımları kaldırıldı.

## 1.2.3 — 5 Kasım 2026

- Hibrit performans mimarisi belgelendi.
- El hattı performans metrikleri rolling window ile güncel hale getirildi.
- Native Windows mouse koordinat normalizasyonu ayrıştırıldı ve negatif monitör
  koordinatları için test eklendi.
- Yeni native DLL eklenmeden önce ölçüm ve frozen-build doğrulaması zorunlu hale getirildi.

## 1.1.2 — 3 Kasım 2026

- Şehir arka planlı, camgöbeği native Qt HUD ana ekranı ve animasyonlu merkez.
- Canlı Türkçe saat/tarih ve gerçek CPU, RAM, disk, ağ, pil göstergeleri.
- Kamera/komut/model/erişim kontrolleri ve alt hızlı eylemler korunur.
- 1024x700 pencerede komut alanı/reaktör çakışması düzeltildi.
- Oyun modunda animasyon yavaşlatılır; kamera kapalı kalır.
- Güncelleme testi, geçici dosyaları temizlemeden önce yeniden açılan sürecin
  gerçekten bitmesini bekler. Aynı immutable installer yeniden doğrulandı.
- Gerçek EXE/installer/el modeli/updater/yeniden açılış/kaldırma doğrulaması başarılı.

Bu sürüm mevcut robotu içerir. Kullanıcının sonradan sağladığı piksel karakterin
animasyon entegrasyonu sonraki sürümde hazırlanır.

## 1.1.1 — 3 Kasım 2026

- Türkçe per-user Windows installer ve portable EXE paketi.
- JARVIS kontrol paneli / özgün piksel robot görünümü arasında geçiş.
- MediaPipe 0.10.14 ile 21 nokta el takibi; tık, çift tık, sağ tık, sürükleme,
  kaydırma, açık avuç/yumruk ile duraklatma/devam ve F8 durdurma.
- Yerel kamera önizlemesi, kamera seçimi ve imleç tepkisi ayarı.
- Oturumluk bilgisayar erişimi ve geri alınamaz işlemler için hedefli onay.
- Model gerektirmeyen belirli Türkçe panel/uygulama komutları.
- GitHub kararlı sürüm kontrolü, boyut/SHA-256 doğrulaması, boşta kurulum ve
  ayrı updater ile yeniden başlatma. Portable kopya otomatik installer çalıştırmaz.
- Küçük ekranlarda kaydırılabilir kamera bölümü ve gerçek uygulama çıkışı düzeltmesi.
- Çizimli README, dokuz hareket rehberi, komut referansı ve `progres.md` devralma kaydı.
- Gerçek EXE, el inference, kurulum, updater/yeniden açılış ve kaldırma testleri başarılı.

Büyük sohbet modeli otomatik kurulmaz. Doğal dil görevleri model/API, mail OAuth
hesap bağlantısı ister. Canlı Claude Code görev devri henüz masaüstü araç listesine bağlı değildir.

## 1.1.0 — 2 Kasım 2026

İlk GitHub Release: Ari tabanlı Türkçe REI kaynak sürümü.

- Ari'nin MIT lisanslı masaüstü, ses, model, hafıza ve görev kaynakları entegre edildi.
- Orijinal karakter varlıkları yerine özgün, saydam piksel robot eklendi.
- 574 sabit arayüz metni, ek Google hesap durumları ve tema adları Türkçeleştirildi.
- Türkçe STT ve Ahmet/Emel ses seçenekleri; nötr Türkçe asistan kişiliği eklendi.
- REI uygulama kimliği ve veri klasörü ayrıldı; Ari güncelleme hattı engellendi.
- Ayarlar açılışında otomatik eklenti kataloğu ağ isteği kaldırıldı.
- Görev bitişleri REI günlük, bildirim kuyruğu ve görev geçmişi menüsüne bağlandı.
- İlk REI çekirdeği korundu; kaynak denetimi ve uzak Windows GUI testleri eklendi.

Bu sürüm kaynak kod dağıtımıdır. Ses/model/hesap bağlantıları ve gerçek cihaz
otomasyonu uçtan uca doğrulanmadı. Hazır çalıştırılabilir/kurulum dosyası içermez.
Laptopa kurulum yapılmadı. Ayrıntılı kapsam: `docs/ARI_INTEGRATION.md`.
