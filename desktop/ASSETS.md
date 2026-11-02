# REI piksel robot

2 Kasım 2026'da yerleşik ImageGen aracıyla REI için üretildi. Ari'nin karakteri
veya başka bir çizim referans olarak kullanılmadı. PNG'nin saydamlığı korundu;
çıktı dosyasına sonradan görsel düzenleme uygulanmadı.

Üretim istemi:

> Create a single original pixel-art desktop assistant mascot for REI, on genuinely transparent background. One character only, centered, full body, front-facing, compact small friendly nonhuman robot with rounded-square graphite casing, cyan illuminated two pixel eyes and a small cyan chest light, short chunky arms and feet, subtle violet accents. Clear 32-bit retro pixel art with crisp square pixels, minimal palette, strong readable silhouette at 96 pixels tall. Neutral idle pose. No human body, no sexual elements, no text, no letters, no watermark, no props, no ground shadow, no other frames. Fill most of canvas with comfortable transparent margin. This is a production desktop sprite, cleanly isolated RGBA.

Dosya `images/rei.png`; simge uyumluluğu için aynı dosya `icon.png` ve
`image.png` olarak da bulunur. Qt karakteri varsayılan 112 piksel yükseklikte,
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

Maskot kullanıcının göndereceği piksel karakterle değiştirilecek; o zamana kadar
mevcut özgün REI robotu geçicidir. Yeni maskot henüz alınmadı veya animasyonlanmadı.

