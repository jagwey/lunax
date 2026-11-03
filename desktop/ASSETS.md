# REI piksel robot

2 Kasım 2026'da yerleşik ImageGen aracıyla REI için üretildi. Ari'nin karakteri
veya başka bir çizim referans olarak kullanılmadı. PNG'nin saydamlığı korundu;
çıktı dosyasına sonradan görsel düzenleme uygulanmadı.

Üretim istemi:

> Create a single original pixel-art desktop assistant mascot for REI, on genuinely transparent background. One character only, centered, full body, front-facing, compact small friendly nonhuman robot with rounded-square graphite casing, cyan illuminated two pixel eyes and a small cyan chest light, short chunky arms and feet, subtle violet accents. Clear 32-bit retro pixel art with crisp square pixels, minimal palette, strong readable silhouette at 96 pixels tall. Neutral idle pose. No human body, no sexual elements, no text, no letters, no watermark, no props, no ground shadow, no other frames. Fill most of canvas with comfortable transparent margin. This is a production desktop sprite, cleanly isolated RGBA.

Dosya `images/rei.png`; 1.1.1–1.1.2 sürümlerinde simge olarak da kullanıldı; 1.1.3’te yalnızca yedektir. Qt karakteri varsayılan 112 piksel yükseklikte,
en yakın piksel ölçeklemesiyle gösterir. Dokuz davranış durumu aynı temel görseli
kullanır; gezinme/sürükleme/düşme hareketleri Ari'nin mevcut widget motorundan
gelir. Ayrı yürüme, göz kırpma veya konuşma sprite kareleri henüz üretilmedi.
# HUD şehir arka planı — 1.1.2

`resources/hud-city-v1.png`, REI için yerleşik görsel üretimi aracıyla 3 Kasım
2026'da üretilmiş özgün arka plandır. Kullanıcının sağladığı HUD görseli tasarım
referansıdır; mevcut resmin pikselleri projeye kopyalanmadı. Yazılar, paneller,
saat, göstergeler ve kontroller native Qt bileşenleridir; arka plan resmine gömülü değildir.

Üretim istemi: 16:9, yağmurlu gece şehri; ıslak yolda camgöbeği neon yansımaları,
merkezî kaçış noktası, koyu cam gökdelenler. Kenarlar gerçek uygulama panellerinin
okunabilmesi için karanlık ve düşük kontrastlı. Lacivert/siyah/camgöbeği palet.
Yazı, logo, HUD, harita, insan, yüz, robot, önde araba ve filigran yok.




# Kullanıcının seçtiği maskot — 1.1.3

Kullanıcı 3 Kasım 2026’da piksel karakter referansını sağladı ve uygulama için
uyarlanmasına izin verdi. Tasarımın tüm mülkiyetinin REI’ye ait olduğu iddia
edilmez; kullanıcı referansına dayalı uyarlamadır. Ari’nin eski çizimleri kullanılmadı.

Yerleşik ImageGen ile üç çıktı üretildi: tam boy saydam ana çizim, dört sütun ve
beş satırdan oluşan 20 kare atlas ve simge için portre. İstemlerin özeti: referanstaki
fildişi saç, kırmızı saç çizgisi, kehribar/kırmızı gözler ve siyah/kırmızı kıyafeti
koru; tamamen giyinik, okunaklı piksel karakter, gerçek saydam RGBA arka plan;
atlasta sırasıyla dört bekleme/göz kırpma, dört yürüme, dört konuşma, dört düşünme
ve dört uyku karesi; yazı, filigran ve arka plan ekleme.

`resources/mascot/master.png`, `atlas.png`, `portrait.png` üretim çıktılarıdır.
`icon.png` portreyi, `image.png` ana çizimi kullanır. `atlas.json` kare ve süre
eşlemesini tanımlar. PNG pikselleri sonradan düzenlenmedi; Qt çizim sırasında
kareleri böler, ana bağlı şekli bulur, merkez ve tabana hizalar ve en yakın piksel
ölçeklemesi uygular. Bu hizalama kaynak görseli değiştirmez. Varsayılan karakter
160 piksel yüksekliğindedir. Beş özgün grup ve altı uyumluluk eşlemesi vardır.

## Kaynak dosyaların SHA-256 değerleri

- `master.png`: `128369953697a686229ed582fe0d251015dcd9d83d676bf61f393bd90112d8f5`
- `atlas.png`: `7c770d383cfe331f13a949b3ac9ad09a13060cc67506f50eaa80220d772ac90d`
- `portrait.png`: `c7e6f06ac9399cb0fa8bc414852c39147e3ee1861fc728580462c931d21cc874`
- `atlas.json`: `b2de582142a0db123c9df2e32419299458752ad2763186e38bb561167e7c8ce9`

## 1.1.4 hareket atlası

`resources/mascot/motion.png`, kullanıcının isteği üzerine yerleşik ImageGen ile
mevcut atlas referans alınarak üretildi. İstem: karakterin saç, kıyafet, renk ve
piksel stilini koru; göz kırpışında iki gözü de kapat; dört düşüş ve dört kenara
tırmanış karesi üret; 4×5 düzen ve saydam arka planı koru. Uygulama bu dosyadan
bekleme, düşme ve tırmanma karelerini; eski atlastan yürüyüş, konuşma, düşünme ve
uyku karelerini okur. Toplam yedi hareket grubu ve 28 ayrı kaynak karesi vardır.
