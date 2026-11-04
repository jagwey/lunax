# REI ilerleme kaydı

Her oturumda önce bu dosyayı oku. Ayrıntılı eski sürüm geçmişi `../progres.md`;
başka yerel çalışmalar kullanıcıya aittir ve topluca commit edilmemelidir.

## 2026-11-04 — PROJECT REI / Faz 1

Başlangıç: `main`, `1b50b5b`; Windows 1.1.14 ve Android 1.0.0 zaten yayımlı.
Mevcut Ari/PySide6 sağlayıcı, araç, ses, hafıza, MCP ve görev altyapısı korundu.
Yeni framework veya model indirilmedi. Referans incelemesi:
[OPEN_SOURCE_REFERENCES.md](OPEN_SOURCE_REFERENCES.md).

Uygulanan:
- Tam eşleşen Türkçe çok adımlı yerel akış: Brave + GitHub profili + REI klasörü.
  HUD'a bağlı; API/LLM çağrısı yok. CLI `quick` önizleme ve açık `--execute`.
- Hedefler işlemden önce doğrulanır; genel shell yok. Kısmi hata ve iptal ayrı
  sonuçtur; süreç açılması içerik doğrulaması olarak raporlanmaz.
- Çekirdekte SAFE/MONITOR/ASK/BLOCK; eski tek kullanımlık onay korunur.
- Güncel mimari, altı fazlı yol haritası ve güvenlik sınırları yazıldı.

Doğrulama:
- `py -3.13 -m unittest discover -s tests -q`: 112 test, başarılı; 1 platform testi atlandı.
- `python -m rei demo`: onay öncesi bekleme, onay sonrası başarı ve tek bildirim.
- `python -m rei quick ... --project .`: bu bilgisayardaki Brave, GitHub sahibi
  ve Unicode proje yolu doğru önizlendi; uygulama başlatılmadı.
- `scripts/desktop_ui_smoke.py`: başarılı; erişim kapalıyken açma çağrısı yok,
  erişim açıkken tam komut yerel yola gidiyor ve model işçisi başlamıyor.
  Kamera/ses cihazı kullanılmadı, gerçek uygulama başlatma mock edildi.
- Secret store 14 (1 atlandı), model router 3, provider 71 test başarılı.
  Toplam 200 birim test çalıştı, 2 atlandı. Provider davranış testleri gerçek
  istemci oluşturmuyor; timeout testi yalnızca kendi yerel HTTP sunucusunu kullanır.
- Eski provider beklentileri korunan ham araç protokolü ve temizlenen duygu
  etiketlerine uyarlandı. Sır testi sabit anahtar sayısı yerine tüm API anahtarı
  alanlarının şifreli depoda olmasını denetliyor. Bu gruplar CI'a eklendi.
- Aynı çekirdek ve Qt kontrolleri GitHub `Core tests` akışında, sağlayıcı/şifre
  testleri de bu akışın masaüstü işinde çalışır. [Çalıştırmalar](https://github.com/jagwey/rei/actions/workflows/test.yml).

Sınırlar: Bu kaynak güncellemesidir; kurulu EXE/APK değişmedi. Gerçek Brave
sayfası/Explorer açılışı bu turda gözlemlenmedi. 8 GB RAM/RTX 3060, ses ve oyun
performansı ölçülmedi. Faz 1'in temeli çalışır; şartnamenin tümü tamamlanmadı.

Sıradaki işler: ortak masaüstü politika adaptörü, izole kodlama ajanı yaşam
döngüsü ve onaylı Brave locator adaptörü. Fiyat/bütçe kaydı olmadan maliyet
kontrolü tamamlandı denmez. Ajan entegrasyonları ve donanım özellikleri için
[ROADMAP.md](ROADMAP.md) kabul ölçütlerini uygula.
