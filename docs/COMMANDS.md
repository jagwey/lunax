# Türkçe komut rehberi

[← README](../README.md) · [El kontrolü](HAND_CONTROL.md)

## Yerel yazılı komutlar

Aşağıdaki ifadeler JARVIS panelindeki komut alanında model kullanmadan tanınır.
Türkçe harfler ve büyük/küçük harf farklılıkları normalleştirilir. Cümle başına
`REI `, `Rey ` veya `Jarvis ` ekleyebilirsin: `Jarvis kamerayı aç`.

### Kamera

- `kamerayı aç`: seçili kameranın başlatılmasını ister. Gerçek sonucu sağdaki durum alanında kontrol et.
- `kamerayı kapat`: kamera işçisini ve fare kontrolünü durdurur.
- `el kontrolünü aç`: kamera başlatılmasını ister ve fare kontrolünü seçer.
- `el kontrolünü kapat`: fare kontrolünü kapatır; kamera önizlemesini tek başına kapatmaz.

### Görünüm

- `maskot moduna geç`, `maskot görünümüne geç` veya `karakter moduna geç`: paneli gizler, seçilen piksel karakteri gösterir.
- Eski `robot moduna geç` ve `robot görünümüne geç` komutları da uyumluluk için çalışır.
- `jarvis moduna geç` veya `kontrol panelini aç`: JARVIS panelini gösterir.
- Maskot görünümündeyken panele dönüş için sistem tepsisindeki **JARVIS kontrol paneli** seçeneğini kullan.

**Animasyonları dene:** ana panelin sağındaki **Masaüstü maskotu** kartından açılır.
Listeden bekleme/göz kırpma, yürüme, konuşma, düşünme, uyku, düşme veya tırmanmayı seç.
Bu pencere yalnızca görsel önizlemedir; kamerayı, mikrofonu veya model isteğini başlatmaz.

### Uygulamalar ve dosyalar

- `not defterini aç` veya `notdefterini aç`: Windows Not Defteri'ni başlatır.
- `hesap makinesini aç`: Windows Hesap Makinesi'ni başlatır.
- `dosyalarımı aç`: kullanıcı ana klasörünü Windows dosya gezgininde açar.
- `ayarları aç`: REI ayarlarını açar.

### Oyun ve görevler

- `oyun modunu aç`: oyun modunu etkinleştirir; kamera kapatılır.
- `oyun modunu kapat`: oyun modundan çıkar. Kamerayı kendiliğinden yeniden açmaz.
- `görev geçmişini göster`: REI görev meta verisi geçmişini açar.
- `görevleri göster`: masaüstü görev arayüzünü açar.

Birden fazla isteği tek cümlede birleştirmek bu küçük tanıyıcının kapsamı dışındadır.
Eşleşmeyen cümleler mevcut yapay zekâ komut yoluna gider. Dolayısıyla bu liste
genel amaçlı doğal dil anlama veya bütün ses komutları için çevrimdışı garanti değildir.

## Model ile görev verme

Önce **Ayarlar → Yapay zekâ ayarları** bölümünde yerel model veya API bağlantısını kur.
Kaynakta sağlayıcı kodunun bulunması, o sağlayıcının senin hesabında bağlı olduğu anlamına gelmez.

```text
Açık uygulamalarımı göster.
Belgeler klasörümdeki dosyaları listele.
Şu dosyanın içeriğini özetle: C:\...\belge.txt
Ekrandaki hata mesajını incele.
Seçtiğim dosyayı şu klasöre taşı.
```

Gerekli koşullar:

- **Dosya/uygulama işlemleri:** araç desteği ve Windows hesabının erişimi.
  İşlem türüne göre oturumluk tam erişim ve hedefli onay gerekir.
- **Ekranı yorumlama:** görsel model ve ilgili ekran aracı gerekir. Qwen3 14B
  metin modelidir; tek başına ekranı görmez.
- **Mail/takvim:** ilgili hesap/OAuth bağlantısı ve araç desteği gerekir.
  E-posta göndermek ayrıca onay ister. Hesap akışları canlı doğrulanmış değildir.
- **GitHub:** bağımsız çekirdek halka açık repo bilgisini okuyabilir. Bütün
  GitHub yazma işlemlerinin sesli komuta bağlandığı iddia edilmez.
- **Claude Code:** kaynakta adaptör vardır; masaüstü sesli araç listesine canlı
  devir henüz bağlı değildir. Kullanıcı yapılandırması olmadan görev devredilmiş sayılmaz.

Bir araç doğrulanmış sonuç döndürmediyse işin tamamlandığını varsayma.
Model, hesap, ağ, görsel yetenek ve araç sınırları sonucu etkiler.

## İşlem onayı ve durdurma

**Tam bilgisayar erişimi** bu oturum için araçları açar; Windows hesabının
yetkilerinin ötesine geçmez. Silme, üzerine yazma ve gönderme gibi işlemler
hedef ve argüman gösterilerek ayrıca onaylanır. Normal pencere kapatma robot
görünümüne geçirir; uygulamadan tamamen çıkmak için tepside **Çıkış** kullan.

**Durdur** düğmesi yanıt/görev iptali ister. Bu, her işletim sistemi işlemini
anında geri alan bir mekanizma değildir. Kamera ve el kontrolü için **F8**
ve sağ paneldeki durdurma düğmesi kullanılabilir.

## Geliştirici komutları

Depo kökünde Python 3.11+ ile:

```powershell
python -m rei demo
python -m rei files .
python -m rei desktop --check
python -m unittest discover -s tests -v
python -m compileall -q desktop rei windows
```

`demo` sahte veriyle görev/onay/bildirim akışını gösterir; gerçek model, ses,
kamera veya Claude çalıştırmaz. `files` yalnızca adları listeler. `desktop --check`
kurulum yapmadan eksik temel paketleri raporlar. `python -m rei desktop` kaynak
uygulamayı başlatmak içindir ve masaüstü bağımlılıklarını ayrıca gerektirir.
