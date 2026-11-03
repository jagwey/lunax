# El kontrolü kullanım rehberi

[← README](../README.md) · [Türkçe komutlar](COMMANDS.md)

![Temel el hareketlerinin çizimli rehberi](assets/hand-controls.svg)

## Başlatma

1. REI'de **JARVIS kontrol panelini** aç.
2. **Kamera** numarasını seç; ilk kamera genellikle `0` olur.
3. **Kamerayı aç** düğmesine bas. Sağdaki önizlemeyi ve gerçek durum mesajını kontrol et.
4. Elini kadraja getir. İlk denemede tek el, kameraya dönük avuç ve iyi ışık kullan.
5. **El hareketleriyle fareyi kontrol et** seçeneğini aç.

Kamerayı açmak tek başına fare kontrolünü açmaz. `el kontrolünü aç` yazılı komutu
ise kamerayı da başlatmayı ister. Kameranın gerçekten açılıp açılmadığı panelde gösterilir.
Model veya API bağlantısı gerekmez.

## İmleç ve tıklama

**İmleç:** işaret parmağını uzat, orta/yüzük/serçe parmaklarını kapat. Parmağını
hareket ettir. Önizleme ayna görüntüsüdür. Başlangıçta ekran kenarlarını hedeflemek
yerine ortadaki geniş bir düğmede dene.

**Sol tık:** başparmak ve işaret parmağı uçlarını kısa süre birleştirip ayır.
Tık, birleştirirken değil ayırırken oluşur. Kıstırma sırasında imleç donar, tık
hedeflediğin yere düşer. Çok uzun tutarsan sürüklemeye dönüşür.

**Çift tık:** iki kısa kıstırma yap. Ayrı bir çift tık hareketi tanıyıcısı yoktur;
iki sol tık Windows'un çift tık süresinde gelmelidir.

**Sürükleme:** başparmak–işaret kıstırmasını yaklaşık **0,75 saniye** tut.
Fare düğmesi basılı hâle gelir. Elini hareket ettir; parmaklarını ayırdığında bırakılır.
El kaybolduğunda veya kontrol kapatıldığında uygulamanın kendi tuttuğu sürükleme bırakılır.

**Sağ tık:** başparmak ve orta parmak uçlarını birleştirip ayır. Aynı anda
başparmak–işaret kıstırması yapma.

**Pencere taşıma:** imleci pencerenin üzerine getir ve **yumruk** yap. Pencere seçilir;
yumruğu tutarak elini hareket ettir, bırakmak için elini aç. Yumruğu yana hızlıca
**fırlatıp** elini açarsan pencere o yöndeki komşu monitöre geçer. Çerçeve seçimi
gösterir. El kaybolursa veya F8'e basılırsa taşıma bırakılır. Ekranı kaplayan
pencere taşıma sırasında normal boyuta geçer, bırakınca tekrar ekranı kaplar.
Kamera ve işleme nedeniyle sıfır gecikme garanti edilemez.

## Kaydırma ve duraklatma

**Kaydırma:** işaret ve orta parmağı uzat; yüzük ve serçe kapalı kalsın.
Elini yukarı veya aşağı hareket ettir. Bu sırada başparmağın işaret/orta
parmak uçlarıyla kıstırma yapmasın.

**Duraklatma:** bütün parmakların açık olduğu avucunu yaklaşık **1,5 saniye** tut.
Kamera açık kalır; fare kontrolü duraklar.

**Devam:** avucunu tekrar **1,5 saniye** açık tut. Duraklatılmış fare kontrolü devam eder.
Parmakların kıstırma pozunda kalmaması hareketin ayırt edilmesini kolaylaştırır.

## Tamamen durdurma

- **F8:** kamera ve el kontrolünü kapatır. Uygulamayı kapatmaz.
- **Kamera ve el kontrolünü durdur** düğmesi aynı amaçla kullanılabilir.
- **Oyun modu** kamerayı durdurur.
- `kamerayı kapat` komutu kamerayı ve kontrolü kapatır.
- `el kontrolünü kapat` yalnızca fare girdisini kapatır; önizleme açık kalabilir.

Dizüstünün F8 tuşu medya işlevi gönderiyorsa gerçek F8 için cihazına göre
`Fn + F8` gerekebilir. Windows klavye davranışını değiştirmek zorunda değilsin;
paneldeki durdurma düğmesini de kullanabilirsin.

## İmleç tepkisi ayarı

Düşük değer daha yumuşak/yavaş takip, yüksek değer daha hızlı tepki verir.
Bu bir model doğruluğu ayarı değildir. Varsayılan değerden başlayıp küçük
adımlarla değiştir. El başına 21 nokta takip edilir; iki el görüntülenebilir,
fare kontrolü ilk izlenen ele göre yapılır. İlk denemede tek el kullanmak daha öngörülebilirdir.

## Görüntü ve izinler

Bu kamera işçisi kareleri yerel bellekte işler; görüntü kaydetmez veya yüklemez.
Kamera başlangıçta kapalıdır. Robot görünümüne geçmek açık kamerayı tek başına
kapatmaz; F8 veya durdurma düğmesini kullan. Kamera ile el kontrolü için
“Tam bilgisayar erişimi” anahtarını açman gerekmez; bunlar doğrudan seçtiğin yerel kontrollerdir.

Windows kameraya erişim izni isterse bu kararı kendin ver. Windows hesabının ve
cihazın izinleri uygulamanın kamera erişimini sınırlayabilir.

## Sorun giderme

**Kamera açılamadı:** kamerayı kullanan başka uygulamayı kapatıp yeniden dene;
doğru kamera numarasını seç. Windows kamera iznini ve fiziksel kamera kapağını kontrol et.

**El bekleniyor:** elin tamamı kadrajda olsun; arkadan güçlü ışık gelmesin.
Birden çok el yerine tek elle dene. Yalnızca el algılanması, fare kontrolünün açıldığı anlamına gelmez.

**İmleç hareket etmiyor:** fare kontrolü kutusunu ve duraklatma durumunu kontrol et.
Duraklatıldıysa avucunu 1,5 sn açık tutarak devam et. Oyun modundayken kamera kapanır.

**Yanlış tıklamalar:** önce kontrolü kapat. Kıstırma hareketlerini açıkça ayır;
sol tıkta başparmak–işaret, sağ tıkta başparmak–orta kullan. Önce boş masaüstünde dene.

**Paket bileşeni eksik / yüklenemiyor:** yayımlanmış son installer'ı yeniden kullan.
Uygulama eksik el modellerini sessizce indirmez. Geliştirme kaydı bilinen
paket sorunlarını [progres.md](../progres.md) içinde açıklar.

## Doğrulama kapsamı

MediaPipe 0.10.14 full Hands inference ve fiziksel kameradan 36 kare yerelde
kontrol edildi. Fare kontrolü bu kamera testinde kapalıydı. Sentetik el noktaları
ile tık/sürükleme/kaydırma durumları otomatik test edilir. Gerçek el ile hedefleme
kalitesi, çift tık temposu ve farklı ışık koşulları kullanıcı denemesi gerektirir.
