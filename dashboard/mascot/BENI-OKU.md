# Kazuha — Maskot ve İkon Paketi

13 hareket grubu, 56 kare. Yalnızca görsel varlık paketi; uygulamaya kurulmadı.

## Açma
- previews klasöründeki GIF dosyaları doğrudan açılır. GIF önizlemeleri tekrar eder; oyun içi tek-seferlik davranış manifest.json içinde tanımlıdır.
- Şeffaf hareketli WebP sürümleri de aynı klasörde.
- icons/kazuha.ico Windows ikonu; PNG sürümleri 32–1024 piksel.
- frames: ayrı şeffaf PNG kareleri, 128 piksel ve yüksek çözünürlüklü kaynak kesitleri.
- sheets/combined-56-frames.png: bütün seçili kareler tek atlas. 8 sütun, 7 satır, 128x128 hücre.

## Hareketler
Bekleme, yürüme, koşma, konuşma, düşünme, uyuma, kısa rüzgâr yükselişi/iniş, serbest düşme, Midare Ranzan dalışı, planörle süzülme, tırmanma, Kazuha Slash, yaprakla çalma.

Chihayaburu E yeteneği anlık rüzgâr yükselişidir. wind_jump 8 karelik tek-seferlik hareket; sürekli uçuş veya havada asılı kalma değildir. Planör ayrı hareket olarak sunulur. Doğru yükseliş jump.png içindedir.

Hareket süreleri masaüstü maskotu için seçildi, oyundaki birebir süreler değildir. Bunlar AI ile üretilmiş stilize animasyon anahtar kareleridir; gerçek uygulama motorundaki konum hareketi/fizik ayrıca uygulanır. Kaynak hücre konumları korunmuştur; kare bazında otomatik merkezleme yapılmamıştır. Küçük kullanımda 72–96 piksel karakter yüksekliği önerilir.

## Kaynaklar
- Resmî karakter yetenek tanıtımı: https://www.youtube.com/watch?v=ytUO6XLh2pU
- Chihayaburu / Midare Ranzan / Kazuha Slash: https://library.keqingmains.com/characters/anemo/kaedehara-kazuha
- Ek açıklama: https://www.hoyolab.com/article/7056333

Karakter: Kaedehara Kazuha, Genshin Impact / HoYoverse. Bu paket resmî oyun dosyaları değil, yeniden çizilmiş hayran çalışmasıdır. Üretim: yerleşik image_gen; komutlar generation-prompts.json içinde. Noroi varlığı içermez.
