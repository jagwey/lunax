# Lunax 4 - PROGRESS

## Durum (2026-12-03)

- Ürün: T3 tabanlı Lunax 4 (bu repo). Son build: release-out/ 4.4.0 (apk+exe). 4.5.0 sürüm numarası verildi, yayınlanmadı.
- Bilinen hatalar: mobil dil varsayılanı "en" (system olmalı), mobil tr.json ~2427 metin İngilizce, arayüzde "Jarvis" yazıları.

## Sıradaki

- [x] Mobil Türkçe düzeltmesi
- [x] Web: Jarvis -> Lunax, ana ekran sinir ağı + kamera paneli yenileme
- [x] 4.5.0 apk+exe build, telefona/PC'ye kurulum, release (telefon kurulumu bekliyor: ADB kopuk)

## Ajan defteri

- Mobil Türkçe fix · claudeAgent/opus · apps/mobile/src/i18n/** · durum: bitti (2026-12-06) · ne yaptı: I18nProvider varsayılanı "system" (cihaz tr ise Türkçe, native modül yoksa Intl yedeği); tr.json 5370 kaydın tamamı çevrili (en ile aynı kalan 48 kayıt marka/teknik terim: URL, PR, Terminal, Beta vb.), placeholder/ICU yapısı doğrulandı, BOM yok; gt generate katalogla senkron (yeni/eski anahtar 0); no-untranslated-copy lint 0; mobilde görünür Jarvis/T3 metni yok; typecheck geçti; test 3805/3817 geçti, 12 fail Windows/ortam kaynaklı (CRLF, uzun dosya yolu, bash, tarih bağımlı test), değişen dosyalarla ilgisiz · kalan: packages/shared/src/speechCopy.ts kaynak metninde "T3 requests zero data retention" (mobil dışı, tr çevirisi zaten "Lunax"); scripts/i18n-check.ts Windows'ta gt'yi shell'siz çağırdığı için hata veriyor
- Web sinir ağı + kamera + Jarvis->Lunax · claudeAgent/opus · apps/web/src/components/lunax/**, NoProjectsHero, DraftHeroHeadline, SidebarChrome, apps/web/src/i18n · durum: bitti 2026-12-06 (1 Jarvis->Lunax bitti; 2 sinir ağı LunaxNeuralNetwork.tsx bitti, test geçti; 3 Vision HUD nesne etiketi overlay + panele bağlı bitti; 4 sinir ağı açıklama satırı eklendi; 5 i18n 88 anahtar 11 dile eklendi (tr Türkçe, diğerleri İngilizce), eski Jarvis anahtarları silindi; 6 Jarvis/T3 grep temiz (t3 CLI/t3.json teknik ad, kaldı); 7 typecheck 0 hata, lint temiz (Sparkles ikonu ScanSearch yapıldı), unit test 751/752 geçti (tek hata UsageLimitRecoveryBanner 12 saat formatı, sistem TR locale kaynaklı, bu işle ilgisiz); ekran görüntüsü release-out/home-preview.png; kalan: sunucu tarafı vision detections gönderimi yok, client parse hazır)
- 4.5.0 build+kurulum · claudeAgent/opus · release-out, package.json sürümleri · durum: bitti · exe 06:30 build, PC kurulum OK (4.5.0.0), apk build OK, release v4.5.0 yayında · kalan: telefona adb install (kablosuz hata ayıklama kapalı)
- Sinir ağı alt ajan uyduları · claudeAgent/opus · LunaxNeuralNetwork.tsx(+test), LunaxCoreHome.tsx rozet, 11 çeviri JSON (+2 anahtar) · durum: bitti · alt ajanlar ebeveyn etrafında kesikli halkalı uydu, ebeveyn→çocuk akış animasyonu, "N ajan · M alt ajan" rozeti, legend "Alt ajan", hover "Ana ajan: X", limitte kökler önce + "+N" rozeti; testler 32/32, typecheck+lint temiz; önizleme release-out/neural-subagents-preview.png · kalan: yok
