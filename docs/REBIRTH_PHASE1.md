# REI 2.0 Rebirth — Faz 1

Windows EXE/ZIP deneme paketi: [2.0.0-alpha.2](https://github.com/jagwey/rei/releases/tag/v2.0.0-alpha.2).
Paketin gerçek açılış/kapanış, installer ve updater kontrolleri
[Windows build](https://github.com/jagwey/rei/actions/runs/42088184992) üzerinde geçti.
Aşağıdaki kaynak alpha.1 notları ilk teslimin tarihsel kaydıdır; gerçek hesap ve
cihaz kabulü halen kullanıcı denemesi gerektirir.

5 Kasım 2026; `feat/rei-2-rebirth`. Bu dal çalışan kaynak geliştirmesidir.
Kararlı Windows 1.2.0 ve Android 1.1.0 paketlerini değiştirmez.

## Depo denetimi ve uygulama

Doğru kaynak `jagwey/rei`, başlangıç commit'i `fc0fb666b6c0e2125e0908eb83ad4d414ac44f18`.
İstenen `agent/` ve `ui/` modülleri kökte değil, `desktop/` altındadır.

- `desktop/agent/rei_hub.py`: lazy ortak servisler; kayıtlı proje kontrolü,
  CLI işleri, Windows UIA, ayrı Brave profili, kullanım ve telefon köprüsü.
  Yeni ekran aynı Hub'ı kullanır; ikinci motor eklenmedi.
- `desktop/ui/control_hub.py`: mevcut kurulum/proje/bağlantı/kullanım paneli.
  Yeni ekrandan açılır; hesaplar yeniden yetkilendirilmez.
- `rei/agent_jobs.py`: mevcut iki işçili CLI yürütücüsü, sınırlı kuyruk/çıktı,
  Codex/Claude ayrı worktree, iptal/zaman aşımı ve SQLite meta veri.
  Kısa çıktının 4096 bayt dolmasını bekleme sorunu `read1` ile giderildi.
  UTF-8 karakterleri ayrı parçalarda gelse de artımlı çözülür.
  İptal durumu süreç sonlandırıldıktan sonra atanır; süreç akışları kapatılır.
- `desktop/agent/llm_provider.py`: mevcut Ollama, OpenAI uyumlu ve diğer
  sağlayıcılar korunur. Yeni otomatik ücretli fallback veya yeni model yoktur.
- `desktop/commands/ai_command.py`: aynı araç dispatch ve izin kapıları.
  `TextInterfaceThread` buna streaming/araç sonucu callback'i bağlar.
  Hatalı etkileşim başka sağlayıcıdan sessizce tekrar çalıştırılmaz.
- `desktop/agent/task_queue.py`: mevcut arka plan kuyruğu korunur.
  `workspace_controller.py` yalnızca Qt adaptörüdür; ayrı iş kuyruğu değildir.
- `rei/computer_access.py`: aynı SAFE/MONITOR/ASK/BLOCK ve oturumluk erişim.
  Merkezi onay köprüsüne yalnızca durum sinyalleri eklendi.

`desktop/Main.py` artık `WorkspaceWindow` açar. Eski HUD sınıfı uyumluluk ve
ortak kamera/maskot/ayar yöntemleri için tabandır; HUD animasyonu yeni pencerede
başlatılmaz. Önceden seçilmiş maskot sunumu ayarı korunur. Yeni gezinme dokuz
bölümlüdür. Chat, Agents ve Tasks çalışan servislerin olaylarına bağlıdır.
Yeni çalışma alanı metinleri Türkçedir; eski ayar penceresindeki dil seçimi korunur.
Yeni ekranın tam İngilizce çevirisi bu aşamada tamamlanmadı.

Sohbet işçisi, CLI başlatma/durum/iptal ve yerel uygulama başlatma arka plandadır.
Kamera kapanışı yeni ekranda yalnızca durma isteği gönderir; normal gezinmede
Qt kamera/LLM/alt süreç beklemez. Uygulama kapanışındaki mevcut bounded temizleme
ve eski ayar pencerelerinin kendi davranışları korunur.

## Durum ve gizlilik sözleşmesi

`control/workspace.sqlite` yalnızca görev kimliği, türü, durum, zaman ve kontrollü
olay kodlarını saklar. Sohbet metni, komut, araç argümanı, URL ve çıktı bu yeni
geçmişe yazılmaz. Canlı metinler oturum belleğinde sınırlı tutulur; mevcut diğer
günlük/hafıza mekanizmalarının politikası değişmez. Son 200 bitmiş iş ve iş başına
200 olay tutulur. Açılışta yarım işler `interrupted` olur; otomatik tekrar yoktur.

Durumlar: queued, planning, running, waiting_approval, paused, completed, failed,
cancelled, interrupted. Mevcut yürütücüler gerçek pause sunmadığından düğme kapalıdır.
Sohbette `completed` yalnızca **yanıt alındı** demektir; `verified=false` kalır.
CLI bitişi de bağımsız test doğrulaması değildir; çıkış/protokol belirsizse başarısız
/ doğrulanamadı gösterilir. Plan açıklamaları ve `step_done.success` gerçek motor
olaylarıdır; tahmini yüzde veya üretilmiş adım yoktur. Hata/iptal sinyalleri kaydedilir.

Acil durdur oturum erişimini kapatır, kamerayı durdurur ve mevcut işlere iptal
gönderir. Dış sağlayıcının ağ isteğinin anında kesileceği garanti edilmez.
CLI kendi hesabının kota/ücret politikasına tabidir; başlatmadan proje/kip/görev
gösterilir. CLI'nin kendi izin modeli işletim sistemi güvenlik izolasyonu değildir.

## Açık kaynak seçimi

5 Kasım 2026 tarihinde upstream README, lisans ve GitHub latest-release kayıtları
incelendi. Aşağıdakiler GitHub release etiketleridir; paket dağıtımıyla aynı olmak
zorunda değildir. Windows uyumluluğu upstream beyanı/teknik değerlendirmedir,
REI donanım testi değildir. Bellek/FPS/başlangıç süresi karşılaştırması ölçülmedi.
Göreli maliyet yorumları mimari çıkarımdır; MB veya FPS sonucu değildir.

Agent kategorisinde **REI'nin mevcut orchestrator + CLI adaptörleri** seçildi:

- [LangGraph](https://github.com/langchain-ai/langgraph): 1.2.20, MIT;
  Python/Windows entegrasyonu mümkün. Checkpoint/durum fikirleri yararlı;
  ikinci graf ve depolama katmanı Faz 1 için ek karmaşıklık.
- [OpenHands Software Agent SDK](https://github.com/OpenHands/software-agent-sdk):
  v1.60.1, MIT; araç/runtime sınırları iyi referans. Bazı runtime'ların container
  gereksinimi Windows kurulumunu ağırlaştırır; mevcut dört CLI'nin yerine alınmadı.
- [AutoGen](https://github.com/microsoft/autogen): python-v0.7.5; kod MIT,
  belgeler CC-BY-4.0. Python/Windows mümkün; agent ekipleri ek model çağrıları
  ve koordinasyon yükü getirir. Upstream yeni projeler için Agent Framework önerir.
- [CrewAI](https://github.com/crewAIInc/crewAI): 1.15.35, MIT; Python'da mümkün,
  upstream Windows bazı bağımlılıklarda C++ Build Tools ihtiyacını anlatır.
  Yeni bellek/rol/araç altyapısı mevcut REI ile çakışır.
- [OpenClaw](https://github.com/openclaw/openclaw): v2026.11.1, MIT;
  Windows PowerShell ve WSL2 yolları var. Ayrı Node/Gateway yaşam döngüsü
  ekler; REI içine ikinci kişisel asistan olarak gömülmedi.

Computer Use seçiminde **mevcut Win32/UIA ve Brave** korunur;
Faz 2'de **isteğe bağlı Playwright adaptörü** adaydır:

- [pywinauto](https://github.com/pywinauto/pywinauto): 0.6.9, BSD-3-Clause;
  Windows odaklı, UIA/Win32 iyi uyum. Mevcut UIA işçisini çoğaltmamak için eklenmedi.
- [Playwright Python](https://github.com/microsoft/playwright-python): v1.64.1,
  Apache-2.0; Windows destekli, locator ve tekrar gözlem için uygun. Tarayıcı
  binary/driver disk maliyeti vardır; bu aşamada kurulmadı.
- [Browser Use](https://github.com/browser-use/browser-use): 0.13.14, MIT;
  Python/browser ve LLM döngüsü ekler. Windows kurulumu ayrıca doğrulanmalı;
  mevcut provider/izin döngüsünün yerine kullanılmayacak.
- [OpenAdapt](https://github.com/OpenAdaptAI/OpenAdapt): v1.20.0, MIT;
  Windows/macOS/Linux kayıt ve program/onarım akışları. Capture ve sürücülerin
  veri gizliliği, ek süreç ve model maliyeti var; varsayılan masaüstü bağımlılığı değil.

Hand kategorisinde **mevcut MediaPipe/OpenCV**, Faz 3 için **One Euro** seçildi:

- [MediaPipe](https://github.com/google-ai-edge/mediapipe): v1.2.2 GitHub release,
  Apache-2.0; bu Python wheel sürümü değildir. REI'nin 0.10.14 pin'i ve mevcut
  `solutions.hands`/model dosyaları korunur. Yeni Hand Landmarker API'sine geçiş
  ayrı adaptör ve Windows wheel/model uyumluluk testi ister.
- [OpenCV](https://github.com/opencv/opencv): 5.0.0 upstream release, Apache-2.0;
  Windows kamera yakalama uygun. REI'deki 4.11 bağımlılığı körlemesine yükseltilmedi.
- [One Euro Filter](https://gery.casiez.net/1euro/): CHI 2012 algoritması;
  upstream Python uygulaması BSD, C örneği MIT; tek GitHub latest release yok.
  Hıza göre low-pass ayarı az durumla uygulanabilir; katsayı ve gecikme hedefleri
  gerçek kamera testinden sonra belirlenecek. Bu fazda kopyalanmadı.
- [GestureOS](https://github.com/amitkarmakar1980/GestureOS): MIT, yayımlanmış
  latest release bulunmadı; MediaPipe/OpenCV/PyAutoGUI prototipi. Zaman penceresi
  ve cooldown fikirleri referans; REI'nin mevcut debounce/hysteresis motoru korunur.
  Windows 11 güvenilirlik ve gecikme testi bulunmadığından performans iddiası yok.

GUI seçiminde **mevcut PySide6 QWidget** korundu:

- [PySide6](https://pypi.org/project/PySide6/): PyPI 6.12.0; kullanılan sürüm 6.6.1.
  LGPL/GPL veya ticari Qt lisansları, modüle göre değerlendirilmelidir.
  Windows wheel ve mevcut sinyal/işçi entegrasyonu yeniden kullanılır.
- [QFluentWidgets](https://github.com/zhiyiYo/PyQt-Fluent-Widgets): v1.7.0,
  GPL-3.0/ticari lisans yolu; tasarım iyi referans. Mevcut MIT uygulamaya ilave
  dağıtım/lisans değerlendirmesi ve widget bağımlılığı eklememek için alınmadı.
- [Qt Quick / QML](https://doc.qt.io/qtforpython-6/): Qt ailesinin aynı sürüm hattı,
  modüle göre Qt lisansları. Windows destekli; sahne grafı/GPU kaynakları ve QML
  geçiş maliyeti bu fazda gereksiz. QWidget düzeni ve sabit CSS kullanılır.

Yeni runtime paketi veya upstream proje kodu eklenmedi. Yeni uygulama kodu
REI'ye aittir; mevcut Ari/Qt ve diğer üçüncü taraf lisans bildirimleri korunur.

## Sonraki faz sınırları

- Faz 2: rol/delegasyon olayları aynı controller'a; seçili proje ve merkezi izin
  zorunlu. Browser adaptörü ayrı işçide; locator/URL doğrulama ve eylem sonrası gözlem.
  Eski ayrı Cowork başlatma düğmesi yeni ekrana taşınmadı; dört CLI Agents'tadır.
  Sabit çok adımlı quick-workflow CLI'da korunur, yeni sohbette ayrı kısayol değildir.
- Faz 3: mevcut `HandController` ve `HandCamera` arkasında One Euro/profil/kalibrasyon
  ölçümleri; kamera kaybında bırakma ve F8 korunur. Yeni motor tamamlanmadı.
- Faz 4: yalnızca isteğe bağlı seri adaptör; JSON id/ACK/timeout/olay ve simülatör
  sözleşmesi. pyserial veya fiziksel hareket bu faza eklenmedi. Mevcut maskot ayrı.
- Faz 5: 16 GB RAM + RTX 3060 üzerinde idle/oyun/eller ölçümü, paket yükseltme ve
  uzun regresyon. Yeni kaynak kodu yüklü PC/telefonun güncellendiği anlamına gelmez.

## Kontroller

`python -m unittest discover -s tests -q`; Windows'ta Qt bağımlılıklarıyla
`python scripts/workspace_ui_smoke.py` ve `python scripts/desktop_ui_smoke.py`.
Yeni testler gerçek QThread, olay döngüsü heartbeat'i, SQLite yeniden açılışı,
gerçek yerel Python alt süreciyle CLI başlatma/stream/iptal ve kayıtlı AICommand
yolunu kapsar. LLM/model ve dış hesaplar fixture'dır; ücretli çağrı yapılmaz.
Görsel [önizleme](assets/rei-workspace-2.png) izole test verisiyle üretilmiştir.

Gerçek model/CLI hesabı, Brave hesabı, mikrofon, kamera/eller, Android, robot ve
hedef donanım performansı bu turda doğrulanmadı. Kaynak ön sürümünde yeni EXE/APK yoktur.

Ek başlangıç regresyonu: `desktop/tests/test_main_startup.py` içindeki 6 testin
3'ü başarısızdır. Aynı testler değişmemiş `fc0fb66` Main.py ile çalıştırıldığında
aynı üç hata oluştu: iki eksik fixture global'i (`os`, `ConfigManager`) ve eski
opsiyonel açılış senaryosu. Bunlar düzeltilmiş veya geçiyor gibi raporlanmaz;
tam uygulama başlangıcı/paket kabulü için Faz 5'te ele alınmalıdır.
