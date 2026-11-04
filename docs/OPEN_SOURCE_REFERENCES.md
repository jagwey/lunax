# REI için açık kaynak seçimleri

İnceleme: 4 Kasım 2026. Lisans dosyaları, bağımlılık bildirimleri ve aşağıdaki
gerçek kaynak modülleri sabit commit üzerinden okundu. Bu turda üçüncü taraf kodu
aktarılmadı, yeni çalışma zamanı bağımlılığı eklenmedi. Mevcut bildirimler:
[OPEN_SOURCE.md](OPEN_SOURCE.md), `third_party/ari/LICENSE`.

## Dodaios

[Kaynak ve Apache-2.0 lisansı](https://github.com/Dodaios/Dodaios/tree/146fec095463eac56d984f1df1be3e58823c9857).
İncelenen: `dodaios/agent_chat/permissions.py`,
`dodaios/agentic_ide/orchestration.py`, `pyproject.toml`, `LICENSE`.
Son push 2026-11-04; arşivlenmemiş. Bu bilgi bakım garantisi değildir.

Uygun yön: ajan seçimi, çalışma alanı ve izin modlarının ayrı tutulması; görevin
teslim edilmesiyle bitmesinin ayrılması. REI'de mevcut görev kuyruğu üzerine
küçük CLI adaptörleri tercih edilecek. Projenin tüm masaüstü/ses/tarayıcı yığını
alınmayacak. Kaynakta bazı ajanlar için izin atlama seçenekleri var; REI bunları
varsayılan yapmayacak. İleride kaynak aktarımında Apache lisansı, telif/NOTICE
ve değişiklik bildirimleri korunmalı; alt bileşenler ayrıca incelenmeli.

## Microsoft UFO

[Kaynak ve MIT lisansı](https://github.com/microsoft/UFO/tree/eae3c0a8d168c47cb10df0652e293e092eda1078).
İncelenen: `ufo/automator/ui_control/controller.py`, `requirements.txt`, `LICENSE`.
Son push 2026-10-30; arşivlenmemiş.

Uygun yön: UIA kontrol alıcısı, kontrol özelliklerini okuma ve eylem sonrası
yeniden gözlem. REI'nin mevcut Windows araçları genişletilecek; UFO/Galaxy
orkestratörü içeri alınmayacak. UIA önceliği koordinat bağımlılığını azaltır;
erişilebilirlik ağacı da özel metin içerebilir. Paket veya model belleği bu
incelemede ölçülmedi. Kod alınırsa MIT bildirimi korunmalı.

## ONEPUNCHMAN411/Jarvis

[Kaynak ve MIT lisansı](https://github.com/ONEPUNCHMAN411/Jarvis/tree/9bbb3bf26bb4cdea578dd58d26eb74871445fade).
İncelenen: `jarvis/brain/provider.py`, `jarvis/control/browser.py`,
`pyproject.toml`, `LICENSE`. Son push 2026-07-07; arşivlenmemiş.

Uygun yön: ortak sağlayıcı sözleşmesi, Playwright locator'ları ve ayrı tarayıcı
katmanı. REI'de sağlayıcı katmanı zaten var; ikinci bir sağlayıcı sistemi
eklenmeyecek. Bildirimde torch, faster-whisper, silero-vad, Playwright ve
pywinauto bulunuyor; tüm paketi almak 8 GB hedefi için gereksiz yük oluşturabilir.
Çalışma zamanı ölçülmedi; bağımlılıklardan kesin RAM tüketimi çıkarılmadı.
Tarayıcı otomasyonu sonradan izinli ayrı adaptörle eklenecek.

## onlyflames360/jarvis

[Kaynak ve MIT lisansı](https://github.com/onlyflames360/jarvis/tree/e21ce95f40d8f653eed80cfa4d515c89f795edfb).
İncelenen: `jarvis/ui/settings/tabs/voice.py`, `pyproject.toml`, `LICENSE`.
Son push 2026-09-09; arşivlenmemiş.

Uygun yön: giriş/çıkış cihazı ve ses seçimini tek panelde açıkça yönetmek.
PySide6, faster-whisper, Silero VAD ve Piper bağımlılıkları var. REI'nin ses
adaptörleri korunacak; ağırlıklar talep üzerine ve lisansları ayrı kontrol
edilerek yüklenmeli. Üst projenin MIT lisansı Piper/model/ses bağımlılıklarının
lisansını belirlemez. Türkçe kalite ve oyun performansı henüz karşılaştırılmadı.

## Karar ve entegrasyon kapısı

Önce mevcut Ari tabanlı doğrudan entegrasyon, sonra sınırlı adaptör, en son özgün
kod. Bu turdaki özgün ek, birkaç sabit yerel açma komutunu birleştirir; bu amaçla
yeni bir otomasyon framework'ü yüklemek gerekmiyor.

Playwright MCP, Open Interpreter, OpenHands, OpenClaw ve Home Assistant bu fazın
bağımlılığı değildir; ayrıntılı sürüm/lisans/güvenlik incelemeleri yapılmış
sayılmaz. İlgili ihtiyaca geçildiğinde ayrı karar kaydı açılacak.

Yeni entegrasyonda sabit sürüm/commit, lisans ve NOTICE, alt bağımlılıklar,
model/veri lisansları, izin kapsamı ve ölçülen kaynak kullanımı kaydedilmeli.
Bir projenin açık kaynak olması veya yakın zamanda güncellenmesi güvenlik
denetiminden geçtiği anlamına gelmez. Bu inceleme tam zafiyet taraması değildir.
