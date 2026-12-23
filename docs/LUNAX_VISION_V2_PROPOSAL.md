# Lunax 4.0.0 — Açık Kaynak Mimari Araştırma & Lunax Vision v2 Teknik Teklifi

> **Hedef Depo:** `C:\Users\Osman\lunax-dev` (`feat/lunax-4`)
> **Durum:** Tasarım & Mimari Teklif (Araştırma Fazı)
> **Güncel durum:** Bu belge tarihsel tekliftir. Python `services/vision-v2` yan servisi 4.5.0'da kaldırıldı; yerini Rust `native/lunax-vision` aldı.
> **Kapsam:** çoklu-ajan açık kaynak ajan mimarilerinin incelemesi, eski `legacy/vision_service.py` kamera sisteminin kök neden analizi, sıfırdan **Lunax Vision v2** tasarımı, düşük yorgunluklu el hareketi sözlüğü ve 3 fazlı uygulama yol haritası.

---

## Yönetici Özeti

Lunax 4.0.0, Effect/TypeScript monorepo çekirdeği (`packages/shared`, `apps/server`, `apps/web`, `apps/desktop`, `native/`) üzerine inşa edilmektedir. Eski **Lunax 3.x** neslindeki kamera ve el takip motoru (`legacy/vision_service.py`, 2052 satır), tek bir Python dosyasında kamera yakalama, MediaPipe çıkarımı, ArcFace yüz tanıma, MJPEG akış kodlama, Win32 `SendInput` enjeksiyonu ve pencere sürüklemeyi birleştiren monolitik yapısı nedeniyle **takılma (stutter), imleç kayması (pinch drift), çoklu monitör/DPI bozulması ve lisans riski** üretmiştir.

Bu belge beş temel soruya doğrulanmış, dürüst ve uygulanabilir mühendislik yanıtları sunar:

1. **Açık kaynak ajan/HUD ekosisteminden** (OpenHands, Cline, Roo Code, Continue, OpenCode, Zed ACP, Wave Terminal) hangi desenlerin Lunax 4'e alınacağı ve hangi anti-desenlerden kaçınılacağı.
2. **Eski kamera modüllerinin** (`legacy/vision_service.py`, `legacy/window_web.py`, `legacy/game_guard.py`, `legacy/face_embed.py`, `legacy/os_input.py`, `legacy/face_store.py`) satır ve sembol düzeyinde neden başarısız olduğu.
3. **Lunax Vision v2**'nin sıfırdan 3B avuç-düzlemi normalizasyonu, gerçek `dcutoff`'lu `OneEuroFilter`, deterministik durum makinesi (FSM), **Apache-2.0 / MIT ticari uyumlu yüz kilidi (YuNet + SFace)** ve kademeli **Modüler Python → Rust Native Sidecar** geçiş stratejisi.
4. **"Gorilla Arm" yorgunluğunu azaltan, yüksek isabetli yeni el hareketleri sözlüğü** (Tek El ve İki El profilleri, Pinch-Freeze, Lunax Radyal Komut Menüsü, çoklu monitör `window_fling`, E-STOP ve 3 adımlı ilk kurulum kalibrasyonu).
5. **Faz A / B / C** uygulama yol haritası.

---

## 1. çoklu-ajan Açık Kaynak Projelerden Yararlanılacak Mimari Desenler

### 1.1 Doğrulanmış Proje ve Lisans Matrisi

Aşağıdaki projelerin depo adresleri, güncel bakım durumları ve lisansları doğrudan doğrulanmıştır:

| Proje                                 | Doğrulanmış GitHub URL                                         | Lisans         | Güncel Durum & Mimari Odak                                                                                         | Lunax 4 İçin En Değerli Desen                                                                                           |
| :------------------------------------ | :------------------------------------------------------------- | :------------- | :----------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| **OpenHands** _(eski OpenDevin)_      | `https://github.com/OpenHands/OpenHands`                       | **MIT**        | Aktif; olay güdümlü otonom yazılım mühendisliği platformu                                                          | Değişmez, eklemeli **`EventStream`** (`Action → Runtime → Observation`) projeksiyon modeli                              |
| **Cline**                             | `https://github.com/cline/cline`                               | **Apache-2.0** | Aktif; VS Code tabanlı yerel otonom ajan                                                                           | `ask()` / `say()` risk sınıflandırmalı onay kapısı + **gölge Git checkpoint** (geri alınabilir zaman yolculuğu)         |
| **Roo Code** _(eski RooVetGit)_       | `https://github.com/RooCodeInc/Roo-Code`                       | **Apache-2.0** | _Not:_ Orijinal depo 2026 ortasında arşivlendi/topluluk çatallarına (örn. Zoo Code) evrildi; kod mirası Apache-2.0 | Rol/mod bazlı araç kısıtlama profilleri ve çoklu panel onay ergonomisi                                                  |
| **Continue**                          | `https://github.com/continuedev/continue`                      | **Apache-2.0** | _Not:_ IDE eklentisi çekirdeği salt-okunur/CLI odaklı dönüşüm geçirdi; Apache-2.0 geçerli                          | **Core ↔ GUI katman ayrımı**, bağlam sağlayıcı (context provider) soyutlaması ve MCP öncelikli entegrasyon              |
| **OpenCode** _(eski `sst/opencode`)_  | `https://github.com/anomalyco/opencode`                        | **MIT**        | Aktif; yerel sunuculu, model-bağımsız ajan runtime                                                                 | **Yerel İstemci-Sunucu (Local HTTP/SSE)** ayrımı — tek arka plan sunucusuna TUI, Web ve Desktop'ın eşzamanlı bağlanması |
| **Zed ACP** _(Agent Client Protocol)_ | `https://github.com/agentclientprotocol/agent-client-protocol` | **Apache-2.0** | Aktif; açık standart (Zed öncülüğünde)                                                                             | Editör/HUD istemcisi ile ajan yürütücüsü arasında sağlayıcıdan bağımsız JSON-RPC protokolü                              |
| **Wave Terminal**                     | `https://github.com/wavetermdev/waveterm`                      | **Apache-2.0** | Aktif; Go + TypeScript/React grafiksel terminal çalışma alanı                                                      | **Blok (Block) & Widget** tuvali + CLI'dan GUI widget'larına köprü kuran **`wsh`** komuta kanalı                        |

### 1.2 Lunax 4'ün Benimsemesi Gereken Somut Mimari Desenler

1. **Dayanıklı Olay Akışı ve Projeksiyonlar (OpenHands `EventStream` + Lunax `orchestration-v2`)**
   - OpenHands, ajanın niyetini (`Action`) ile ortamın yanıtını (`Observation`) tek yönlü, eklemeli bir `EventStream` üzerinde ayırır; tüm kullanıcı arayüzü ve durum bu akıştan türetilir.
   - Lunax 4 halihazırda `apps/server/src/orchestration-v2/` altında olay projeksiyonu (`WireProjection`, SQLite kalıcılığı) kullanıyor. **Vision v2** de aynı disiplini izlemelidir: Sidecar ham kare veya kontrolsüz OS komutu yerine tipli `VisionObservation` (el iskeleti özeti, aktif poz, güven, GameGuard/FaceGuard durumu) ve `VisionActionIntent` (`click`, `radial_select`, `window_fling`, `estop`) olayları yaymalı; sunucu politika katmanı bunları denetleyip kaydetmelidir. Böylece "neden yanlış tıklandı?" sorusu ham video saklamadan **olay günlüğünden (replay)** birebir yeniden oynatılabilir.

2. **ACP / Sağlayıcı Ayrıştırması ve Yerel İstemci-Sunucu Sınırı (Zed ACP + OpenCode + Continue)**
   - Lunax 4 çekirdeğinde zaten `packages/effect-acp`, `packages/provider-acp` ve `packages/provider-opencode` bulunuyor. OpenCode'un gömülü yerel sunucu + çoklu istemci (Desktop/Web/Mobile) modeli ve Continue'nun Core/GUI sınırı, Vision v2'ye doğrudan aktarılmalıdır:
     - **Vision v2 asla Electron renderer veya Node ana event-loop'u içinde koşmamalıdır.**
     - Tıpkı `apps/server/src/speech/SpeechService.ts` ve `native/resource-monitor/src/main.rs` örneklerinde olduğu gibi, Vision v2 **izole bir alt süreç (sidecar)** olarak çalışmalı, `apps/server/src/vision/` içindeki Effect servisine (`Context.Service` + `Schema.TaggedError`) NDJSON-over-stdio (veya loopback IPC) ile bağlanmalıdır.
     - Bu sınır sayesinde sidecar çökerse Lunax sunucusu ve aktif ajan oturumları ayakta kalır; ayrıca MCP aracı üzerinden ajanlar "kullanıcı ekran başında mı / kamera susturuldu mu?" bilgisini güvenle okuyabilir.

3. **Lunax HUD Çalışma Alanı Blokları ve Widget Mimarisi (Wave Terminal)**
   - Wave Terminal, çalışma alanını tek parça bir ekrana hapsetmek yerine her biri kendi yaşam döngüsüne sahip **Block** kapsayıcılarına ve içlerindeki **Widget** bileşenlerine (terminal, dosya önizleme, tarayıcı, AI sohbet, sistem izleyici) böler; `wsh` ile komut satırından doğrudan bir grafik widget açılabilir.
   - Lunax 4 arayüzünde (Lunax temaları üzerinde) sabit bir "Kamera Sayfası" yerine tak-çıkar **HUD Widget Blokları** tasarlanmalıdır:
     - _Optik Telemetri Bloğu_ (sadece abone varken 15–24 FPS vektör iskelet çizimi — MJPEG zorunluluğu yok!),
     - _Gizlilik & Biyometri Kilit Bloğu_ (Owner / Guest / Muted / GameGuard tek bakışta),
     - _Radyal Komut Yüzeyi_ (jestle tetiklenen bağlamsal aksiyon çarkı),
     - _Canlı Zihin Ağı / Alt-Ajan Onay Bloğu_ (jestle veya tek tıkla ajan onay kuyruğunu yönetme).

4. **Çoklu Panel Onay Ergonomisi ve Risk Katmanlı Geri Alınabilirlik (Cline + Roo Code)**
   - Cline'ın `requires_approval` ayrımı (salt-okunur vs yan-etkili işlem) ve gölge Git checkpoint'leri ile Roo Code'un mod bazlı yetki profilleri, hem ajan onaylarında hem de Vision v2 jest politikalarında kullanılmalıdır:
     - **Düşük riskli jestler** (imleç hareketi, kaydırma, debriyaj): Sıfır onay, anlık tepki.
     - **Orta riskli jestler** (pencere fırlatma, sekme değiştirme, radyal menüden komut): Net görsel/işitsel HUD geri bildirimi + 300–650 ms cooldown.
     - **Yüksek riskli jestler** (ajan yıkıcı işlem onayı, `E-STOP` gizlilik kapatma): Uzun basma (`hold >= 900 ms`) + imleç etrafında dolan dairesel onay halkası; asla tek karelik kaza ile tetiklenmez.

### 1.3 Lunax 4'ün Kesinlikle Kaçınması Gereken Anti-Desenler

| Kaçınılacak Desen                                               | Kaynak Riski                                     | Lunax 4'e Vereceği Zarar                                                                                                                                                          |
| :-------------------------------------------------------------- | :----------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **İş mantığını IDE/Renderer içine gömmek**                      | Cline / klasik Continue eklenti yapısı           | Electron penceresi küçültüldüğünde veya arka planda kaldığında OS zamanlayıcı kısıtlamasına (timer throttling) girer; Web/Mobile istemcileri aynı durumu paylaşamaz.              |
| **Gerçek zamanlı girdi için ağır Docker/VM sandbox**            | OpenHands konteyner çalışma zamanı               | Ajan kabuk komutları için harika olsa da kamera/el takibi ve Win32 `SendInput` host-native `<25 ms` gecikme ister; sanallaştırma USB kamera erişimini ve gecikme bütçesini bozar. |
| **Onay yorgunluğu (Approval Fatigue) & sınırsız mod karmaşası** | Roo Code'daki aşırı parçalı özel modlar          | Havada el hareketiyle çalışırken sık modal onay penceresi açmak kol yorgunluğunu katlar ve kullanıcıyı özelliğe küstürür.                                                         |
| **Çift ağır backend runtime (Go + Node + Python)**              | Wave Terminal'in Go backend'ini aynen kopyalamak | Lunax 4 zaten Effect/Node + Rust (`native/resource-monitor`) üzerine kurulu; üçüncü bir kalıcı sunucu dili (Go) bakım ve paketleme yükünü gereksiz artırır.                       |

---

## 2. Eski Kamera Sisteminin (`legacy/vision_service.py`, 2052 Satır) Kök Neden Analizi

Eski sistemdeki `legacy/vision_service.py` (2052 satır), `legacy/window_web.py` (460 satır), `legacy/game_guard.py` (337 satır), `legacy/face_embed.py` (91 satır), `legacy/os_input.py` (250 satır) ve `legacy/face_store.py` (229 satır) dosyaları satır satır incelendi. Sistemin neden takıldığı, yanlış tıkladığı ve çoklu monitörde bozulduğu aşağıda **5 somut kök neden** altında belgelenmiştir.

### 2.1 Monolitik Tek Dosya Bağımlılığı ve Kilit/Durum Karmaşası

- **`legacy/vision_service.py` (2052 satır)** içinde birbirinden tamamen farklı **8 sorumluluk** tek sınıfa (`VisionService`, L616–L2048) yığılmıştır:
  1. Kamera yakalama thread'i (`_CameraGrabber`, L517–L614),
  2. MediaPipe `HandLandmarker` & `FaceLandmarker` başlatma/kapatma (`_init_hand_landmarker` L1729, `_init_face_landmarker` L1746),
  3. 2B el/parmak geometri heuristikleri (`_extended` L121, `classify_hand` L151, `classify_action_hand` L277),
  4. Çift el takip/rol eşleme (`_assign_hands`, L1060–L1160),
  5. Birbiriyle çakışan iki ayrı durum makinesi (`_step_action_hand` L1194–L1335 + `process_landmarks` içi tek-el pinch/debounce/swipe/spider mantığı L1337–L1684),
  6. ArcFace ONNX yüz gömme ve canlı kayıt (`_run_face_loop` L1772–L1848, `_step_enroll` L1686–L1728),
  7. Win32 `SendInput` OS fare/klavye enjeksiyonu (`OsInputController`) ve örümcek ağı pencere taşıma (`WebGrab`, `_step_spider` L813–L828),
  8. Dashboard MJPEG çizimi ve JPEG sıkıştırma (`_render_preview` L1850–L1962, `get_preview_jpeg` L988–L991).
- **Sıkı Süreç İçi Bağlantı:** Dosya başında doğrudan `devices.registry`, `devices.state_bus.BUS` ve `legacy.wakeword` ithal edilir (L25–L27); dosya sonunda modül yüklenir yüklenmez global `VISION = VisionService()` singleton'ı yaratılır ve `atexit.register(VISION.stop)` bağlanır (L2051–L2052). Bu yapı kamera motorunun ayrı süreçte izole edilmesini ve bağımsız deterministik testini engeller.
- **50+ Mutable Alan & Yarış Koşulları (Data Races):** `VisionService.__init__` (L619–L750) içinde dağınık zamanlayıcı ve bayraklar tanımlanır. `_run_loop` (el thread'i) ve `_run_face_loop` (yüz thread'i) aynı `self._metrics` sözlüğünü ve `self._face_norm_box`, `self._face_zone`, `self._face_present` alanlarını `self._lock` almadan eşzamanlı günceller/okur (L1810–L1831 vs L1412, L1660–L1668, L2034).

### 2.2 3B Avuç İçi Düzlem Normalizasyonu Olmadan 2B Açı/Mesafe Heuristikleri

- **`hand_world_landmarks` Tamamen Çöpe Atılıyor:** `_run_loop()` (L2007–L2009) MediaPipe `HandLandmarker.detect_for_video()` çıktısından yalnızca normalize ekran koordinatlı `h_res.hand_landmarks` verisini okur; MediaPipe'ın zaten ücretsiz hesapladığı metre ölçekli 3B **`h_res.hand_world_landmarks`** çıktısı hiç kullanılmaz.
- **2B İzdüşüm Bozulması (Foreshortening):**
  - `_extended()` (L121–L148) ve `classify_hand()` (L151–L268) birincil kararını `_dist2d()` (L86–L89) ve `use_z=False` ile `_cos_angle()` (L92–L110, L137) üzerinden verir.
  - `palm_scale = max(0.02, _dist2d(9,0), _dist2d(5,17), _dist2d(5,0))` (L122, L159, L288) tamamen 2B piksel düzlemindedir. Kullanıcı elini kameraya doğru hafifçe eğdiğinde (pitch/yaw), avuç içi 2B izdüşümü kısalır; `pinch_norm = pinch_d / palm_scale` (L169) yapay biçimde büyür veya el yan döndüğünde başparmak (4) ile işaret parmağı (8) 2B'de üst üste binerek **hayalet pinç (phantom pinch)** üretir.
  - Bunu yamalamak için eklenen derinlik kontrolü `abs(z4 - z8) < palm_scale * 0.70` (L173, L295), MediaPipe'ın görece `z` eksenini 2B `palm_scale` ile kaba bir katsayıyla kıyaslar; gerçek 3B avuç düzlemi normali ($\mathbf{n}$) olmadığı için el bilek açısı değiştikçe tutarsız davranır.
  - `_folded()` (L271–L274) yalnızca 2B bilek mesafesine (`_dist2d(tip, wrist) < _dist2d(pip, wrist) * 1.02`) bakar. İşaret veya orta parmak merceğe doğru uzatıldığında 2B'de bileğe yaklaşır ve yanlışlıkla "katlı" sınıflandırılır; bu da `fist` (debriyaj) veya `spider` yanlış tetiklemelerine yol açar.
  - `thumbs_up` / `thumb_down` (L236–L244) el yerel koordinatına değil ham ekran Y eksenine (`landmarks[0]["y"] - landmarks[4]["y"]`) bağlıdır; kamera üst/alt açısı değiştikçe bozulur.

### 2.3 Eksik Giriş/Çıkış Histerezisi, İmleç Kayması ve Bozuk `OneEuroFilter`

- **Tıklama Öncesi İmleç Dondurma Yok (Pinch Drift):**
  - Tek-el modunda `pinch-lock` mekanizması yalnızca `eff_name == "pinch"` onaylandıktan **sonra** imleci `self._hover_anchor` noktasına sabitler (`vision_service.py` L1543–L1545).
  - Oysa insan eli pinç yaparken işaret parmağı ucu (`landmarks[8]`, L327) başparmağa doğru 15–45 piksel aşağı/içe çekilir. Bu kapanma sürecinde (`pinch_norm` 0.65 → 0.31) poz hâlâ `"point"` sayıldığı için L1549–L1550 `self._hover_anchor` değerini kaymış konumla sürekli günceller. Tıklama ateşlendiğinde imleç hedeften çoktan kaymıştır.
  - İki-el modunda ise L1565 (`can_steer = eff_name == "point" or (eff_name == "pinch" and two_hand_on)`) sol el tıklarken sağ eldeki doğal sempatik kıpırdamayı durduran bir **pre-click lookback anchor** (örn. 100 ms önceki stabil pozisyon) barındırmaz.
- **Eksik Histerezis & Ölü/Bağlanmamış Kod:**
  - `classify_hand` yalnız `pinch` ve `middle_pinch` için `enter_norm = 0.30` / `exit_norm = 0.49` (L176–L179) uygular; `point`, `two`, `fist`, `open_palm`, `spider` ve `classify_action_hand` içindeki `vsign`/`fist`/`open` (L302–L314) için geometrik histerezis yoktur.
  - `classify_hand` tarafından üretilen **`middle_pinch` (sağ tık)** pozu `process_landmarks()` içinde (L1596–L1653) **hiçbir OS tıklama eylemine bağlanmamıştır** (L1628'de debounce'tan çıkarılmış, tek-el dalında işlenmemiştir — ölü poz!).
- **Eksik `dcutoff` İçeren `OneEuroFilter` Hatası (`vision_service.py` L424–L457):**
  - Standart Casiez, Roussel & Vogel (2012) `OneEuroFilter` algoritmasında hız türevi önce sabit bir `dcutoff` (genellikle 1.0 Hz) alçak-geçiren filtresinden geçirilir. Eski implementasyon `dcutoff` aşamasını tamamen atlayıp ham `speed = hypot((x - _px)/dt, (y - _py)/dt)` değerini doğrudan `cutoff = min_cutoff + beta * speed` formülüne sokar (L449–L452). Sonuç: tek karelik MediaPipe landmark gürültüsü `speed`'i yapay olarak fırlatır, filtre kesim frekansını açar ve titreşimi doğrudan imlece geçirir! Ek olarak `cursor_step()` (L460–L476) içindeki `sensitivity` parametresi gövdede hiç kullanılmaz.

### 2.4 CPU / Thread Çekişmesi, Gizli Disk I/O Darboğazı ve Yüksek Gecikme

Aynı Python süreci (tek GIL) içinde 4 yoğun iş parçacığı ve kontrolsüz I/O birbiriyle çekişir:

1. **Ana El Takip Döngüsünü Bloklayan Senkron MJPEG Kodlama (`vision_service.py` L2033–L2034, L1850–L1962):** Dashboard açıkken (`now_s - _last_stream_req < 5.0`), `_run_loop` her karede `_render_preview()` çağırır; 480p tam BGR kareyi baştan `cv2.resize + cv2.flip` (L1857) eder, iskelet/HUD çizer ve `cv2.imencode(".jpg", quality=76)` (L1959) yapar. Bu doğrudan el takip ve imleç döngüsüne kare başına +4–12 ms bloklama ekler.
2. **Saniyede ~240–300 Senkron Disk Okuma & Fernet Şifre Çözme (`face_store.py` L91–L177):**
   - `process_landmarks()` her karede `_owner_permits_control()` (L1468) çağırır → `face_store.owner_only()` diskten `legacy/config.json` okur, ardından `face_store.status()` diskten `owner.json` + 3 kez `config.json` okur; fonksiyon sonunda `self.status()` (L1684) aynı okumaları tekrarlar! 60 FPS'de saniyede yüzlerce kez gereksiz disk I/O + JSON parse yapılır.
   - `_run_face_loop` her yüz doğrulamasında `face_store.observe()` → `gallery()` (L165–L177) çağırır ve 20 adet Fernet-şifreli 512-boyutlu vektörü her seferinde diskten okuyup sıfırdan decrypt eder (bellek içi önbellek yoktur).
3. **500 Hz CPU Bitmap Polling & Sistem Zamanlayıcı Sızıntısı (`window_web.py` L318–L385):**
   - `_WebOverlay._run()` pencere yakalandığında `self._wake.wait(0.002)` ile **~500 Hz** döngü kurar (L382–L383); animasyon sırasında tam pencere boyutunda (örn. 1920×1080 BGRA ≈ 8.3 MB/kare) NumPy/OpenCV örümcek ağı çizip `ctypes.memmove` + `UpdateLayeredWindow` ile GDI'a basar (L371–L375).
   - L321'de `ctypes.windll.winmm.timeBeginPeriod(1)` çağrılır ancak süreç/thread kapanırken eşleşen `timeEndPeriod(1)` hiç çağrılmaz; tüm Windows sisteminin güç tasarrufu ve zamanlayıcı çözünürlüğü kalıcı olarak 1 ms'e kilitlenir.
4. **ONNX Runtime Thread Çekişmesi & DirectML Eksikliği (`face_embed.py` L25–L49):**
   - Yalnızca `CUDAExecutionProvider` ve `CPUExecutionProvider` denenir; Windows AMD/Intel GPU'larda hızlandırma sağlayan `DmlExecutionProvider` (DirectML) yoktur. `SessionOptions` içinde `intra_op_num_threads` sınırlanmadığından ONNX Runtime tüm çekirdeklere yayılıp MediaPipe XNNPACK ile çekişir. Ayrıca `_TRIED = True` (L43) geçici hata sonrası kurtarmayı kalıcı olarak kilitler.
5. **Periyodik `EnumWindows` Taraması (`game_guard.py` L178–L207) & OpenCV `CAP_MSMF` Donmaları (`vision_service.py` L557–L600):**
   - `GameGuard.check()` her 250 ms'de bir tüm üst düzey pencereleri `EnumWindows` + yeni `_ENUM_PROC` ctypes callback ile tarar (L1353, L204); olay güdümlü Win32 kancası kullanmaz.
   - `_CameraGrabber._open_capture()` (L557) Windows'ta `CAP_MSMF` ile başlar; bazı USB web kameralarında MSMF açılışta 3–10 sn donar veya MJPG yerine sıkıştırılmamış YUY2'ye düşerek 15–30 FPS tavanına takılır.

### 2.5 DPI / Çoklu Monitör Koordinat Kırılganlığı ve Görsel Kalibrasyon Eksikliği

- **`MOUSEEVENTF_VIRTUALDESK` Eksik — İkinci Monitör Ulaşılamaz (`legacy/os_input.py` L181–L187):**
  - `OsInputController.move_norm()` Win32 `SendInput`'a yalnızca `MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE` bayraklarını gönderir (`MOUSEEVENTF_VIRTUALDESK = 0x4000` yoktur!). Win32 dokümantasyonuna göre bu bayrak olmadan `[0..65535]` koordinatları **yalnızca birincil monitöre** haritalanır.
- **Çelişkili Koordinat Uzayları ve Karma DPI Kayması (`legacy/window_web.py` L191–L195 vs L443–L447):**
  - `abs_to_px()` (L191–L195) piksel dönüşümünü `SM_CXSCREEN` / `SM_CYSCREEN` (birincil ekran) ile yaparken, `WebGrab.update()` (L443–L447) pencere konumunu `SM_XVIRTUALSCREEN` / `SM_CXVIRTUALSCREEN` (sanal masaüstü) ile sınırlar.
  - `os_input.py` içinde `SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)` hiç çağrılmaz; karma DPI (örn. %150 laptop + %100 harici monitör) ve negatif koordinatlı sol monitörlerde imleç ile yakalanan pencere çerçevesi birbirinden ayrılır.
- **0 ms Sentetik Çift Tıklama (`legacy/os_input.py` L211–L229):** `double_click()` dört olayı (`LEFTDOWN`, `LEFTUP`, `LEFTDOWN`, `LEFTUP`) tek `SendInput` dizisinde 0 ms aralıkla gönderir; birçok modern Chromium/Electron/WPF uygulaması bunu tek tık olarak yutar.
- **Sıfır Kalibrasyon & Kör Etkileşim:** `edge_margin = 0.10` (L497) ve `sensitivity = 1.35` (L490) sabit kodlanmıştır. Kamera yerleşimine, kol uzunluğuna veya masaüstü monitör düzenine göre kalibrasyon sihirbazı yoktur; normal çalışma sırasında imleç çevresinde pinç/debriyaj/radyal HUD geri bildirimi olmadığından kullanıcı "algıladı mı?" belirsizliği yaşar.

### 2.6 Kök Neden Özet Tablosu

| Kök Neden                                | Kesin Dosya & Sembol Referansı                                                  | Kullanıcıya Yansıyan Belirti                      | Vision v2 Çözümü                                         |
| :--------------------------------------- | :------------------------------------------------------------------------------ | :------------------------------------------------ | :------------------------------------------------------- |
| Monolit + Yarış Koşulu                   | `vision_service.py` (2052L, `VisionService`, L616–L2052)                        | Bakım zorluğu, kilitlenme, düzensiz durum geçişi  | İzole modüler sidecar + Effect servis köprüsü            |
| 2B Heuristik (`world_landmarks` yok)     | `vision_service.py` (`_extended` L121, `classify_hand` L151, `_run_loop` L2009) | El eğilince hayalet pinç / yanlış yumruk          | 3B `hand_world_landmarks` avuç-düzlemi normalizasyonu    |
| Eksik Pinch-Freeze & `dcutoff`           | `vision_service.py` (`OneEuroFilter` L424, L1543–L1552)                         | Tıklarken imlecin butondan kayması, mikro titreme | Pre-pinch lookback freeze + gerçek `dcutoff` 1€ filtre   |
| CPU/GIL + Disk Thrashing + 500Hz Overlay | `vision_service.py` L2034, `face_store.py` L91–L177, `window_web.py` L321/L383  | FPS düşüşü, kasma, yüksek fan/CPU                 | Bellek önbelleği, ayrı önizleme kanalı, olay-güdümlü HUD |
| `VIRTUALDESK` & DPI Eksikliği            | `os_input.py` L184/L211, `window_web.py` L191/L443                              | Yan monitöre geçememe, karma DPI kayması          | `PerMonitorV2` + `EnumDisplayMonitors` + `VIRTUALDESK`   |

---

## 3. Sıfırdan Lunax Vision v2 Mimarisi & Açık Kaynak Seçenekleri

### 3.1 Üst Düzey Katmanlı Mimari

Lunax Vision v2, **algılama (sidecar)**, **politika & durum projeksiyonu (Effect server + shared FSM)** ve **görsel geri bildirim (Web/Desktop HUD)** katmanlarını kesin olarak ayırır:

```mermaid
flowchart LR
    subgraph SC["İzole Vision v2 Sidecar (Faz A-B: Python / Faz C: Rust)"]
        direction TB
        CAP["1. Capture Thread<br/>(1-slot Lock-Free Buffer,<br/>Donanım LED Kapatma)"]
        PERC["2. Perception Engine<br/>(MediaPipe HandLandmarker 3B +<br/>YuNet/SFace + Opsiyonel HaGRIDv2)"]
        NORM["3. 3B Palm-Plane Normalizer<br/>+ Real OneEuroFilter (dcutoff)<br/>+ 100ms Lookback Ring"]
        GUARD["4. FaceGuard 3B &<br/>GameGuard (WinEventHook + QUNS)"]
        ACT["5. Win32 OS Actuator<br/>(PerMonitorV2 + VIRTUALDESK +<br/>Window Fling)"]
        CAP --> PERC --> NORM --> GUARD --> ACT
    end

    subgraph CORE["Lunax 4 Çekirdek (Effect / TypeScript)"]
        direction TB
        SH["packages/shared/src/lunaxVision.ts<br/>(Effect Schema + Saf Deterministik FSM)"]
        SRV["apps/server/src/vision/<br/>(VisionService Context.Service +<br/>Sidecar Supervisor + Politika)"]
        WS["ws.ts RPC + MCP Araçları"]
        SH --- SRV --> WS
    end

    subgraph UI["İstemci & Lunax HUD"]
        direction TB
        PANEL["LunaxVisionPanel.tsx<br/>(Telemetri, Profil, E-STOP, Kalibrasyon)"]
        HUD["Hafif Masaüstü HUD Overlay<br/>(Pinch Ring, Clutch, 6-Dilim Radyal Menü)"]
    end

    SC <== "NDJSON over stdio<br/>(Tipli Gözlem & Komutlar)" ==> SRV
    WS <== "WebSocket / SSE" ==> PANEL
    SRV -- "Düşük Gecikmeli HUD Olayları" --> HUD
```

### 3.2 3B Avuç İçi Normalizasyonu ve Gerçek `OneEuroFilter` Matematiği

1. **Yerel 3B Avuç Koordinat Sistemi (`hand_world_landmarks`, metre uzayı):**
   - Bilek $\mathbf{p}_0$, İşaret MCP $\mathbf{p}_5$, Orta MCP $\mathbf{p}_9$ ve Serçe MCP $\mathbf{p}_{17}$ noktalarından ölçek-bağımsız ve rotasyon-bağımsız bir ortonormal taban kurulur:
     - Avuç ölçeği: $S_{3D} = \max(0.04,\ \|\mathbf{p}_9 - \mathbf{p}_0\|_3)$ (metre cinsinden gerçek avuç uzunluğu, tipik $0.075\text{–}0.105\,\text{m}$).
     - Yukarı ekseni: $\hat{\mathbf{u}} = \text{norm}(\mathbf{p}_9 - \mathbf{p}_0)$.
     - Yatay avuç ekseni: $\hat{\mathbf{r}} = \text{norm}(\mathbf{p}_5 - \mathbf{p}_{17})$ (sol/sağ el işaret düzeltmeli).
     - Avuç düzlemi normali: $\hat{\mathbf{n}} = \text{norm}(\hat{\mathbf{r}} \times \hat{\mathbf{u}})$.
   - Tüm 3B mesafeler ($d_{4,8} = \|\mathbf{p}_4 - \mathbf{p}*8\|*3 / S*{3D}$, $d*{4,12}$, $d_{4,16}$) ve gerçek 3B eklem bükülme açıları ($\cos\theta_{\text{PIP}}$) bu uzayda hesaplanır. El kameraya 45° eğilse bile $d_{4,8} / S_{3D}$ değişmez — **hayalet 2B pinç tamamen ortadan kalkar**.
   - `thumbs_up` / `thumb_down` ve avuç yönü ($\hat{\mathbf{n}} \cdot \hat{\mathbf{z}}_{\text{cam}}$) kamera açısına duyarlı olmayan 3B bilek-başparmak vektörüyle kontrol edilir.

2. **Tam Casiez et al. (2012) `OneEuroFilter` (BSD-3-Clause):**
   - Eski koddaki eksik türev filtresi (`dcutoff = 1.0 Hz`) geri eklenir:
     $$\alpha(f_e, f_c) = \frac{1}{1 + \frac{f_e}{2\pi f_c}}, \quad \hat{\dot{x}}_t = \text{LPF}(\dot{x}_t, \alpha(f_e, f_{d_{\text{cutoff}}})), \quad f_c = f_{c_{\min}} + \beta |\hat{\dot{x}}_t|$$
   - Önerilen başlangıç parametreleri: `min_cutoff = 1.1 Hz`, `beta = 0.007` (normalize uzay için kalibrasyonla ölçeklenir), `dcutoff = 1.0 Hz`.
   - Ek olarak **100 ms Lookback Ring Buffer** son 6–8 filtrelenmiş imleç konumunu zaman damgasıyla tutar; pre-pinch yakınsaması algılandığı anda imleç, parmak bükülmesinin henüz başlamadığı `t - 90 ms` konumuna kilitlenir.

### 3.3 Takip & Jest Tanıma Açık Kaynak Seçenekleri (Lisans Doğrulamalı)

| Bileşen                                                      | Depo / Kaynak                                                                                   | Doğrulanmış Lisans                                                                                                                                                    | Rolü & Dürüst Mühendislik Değerlendirmesi                                                                                                                                                                                                                                                                                                                                                                                                                             |
| :----------------------------------------------------------- | :---------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **MediaPipe Tasks (`HandLandmarker` / `GestureRecognizer`)** | `https://github.com/google-ai-edge/mediapipe`                                                   | **Apache-2.0**                                                                                                                                                        | **Birincil çekirdek.** 21 noktalı 2B + gerçek metrik 3B `hand_world_landmarks`, iki el takibi, CPU/XNNPACK'te 6–10 ms. Tam ticari uyumlu.                                                                                                                                                                                                                                                                                                                             |
| **OneEuroFilter** _(Casiez, Roussel, Vogel)_                 | `https://gery.casiez.net/1euro/`                                                                | **BSD-3-Clause**                                                                                                                                                      | İmleç ve pencere taşıma sinyal yumuşatma. ~40 satır saf matematik; hem TypeScript hem Python/Rust'ta sıfır bağımlılıkla uygulanır.                                                                                                                                                                                                                                                                                                                                    |
| **HaGRIDv2 (33 jest + `no_gesture`)**                        | `https://github.com/hukenovs/hagrid` · `hukenovs/hagrid-models` · `ai-forever/dynamic_gestures` | **DİKKAT — Karma Lisans:** Veri seti **CC BY-SA 4.0 / değiştirilmiş CC-BY 4.0**; `hagrid-models` kodu **BSD-3-Clause**; `dynamic_gestures` kodu **Apache-2.0 türevi** | **Dürüst Lisans Uyarısı:** Sıkça "tamamen Apache-2.0" sanılsa da HaGRIDv2 veri seti ShareAlike (`CC BY-SA 4.0`) türevi lisans taşır; ön-eğitimli ağırlıkların ticari pakette dağıtımı hukuki inceleme gerektirir. **Karar:** Çekirdek jestler **MediaPipe Tasks (Apache-2.0) + 3B Deterministik FSM** ile çözülmeli; HaGRIDv2 ONNX sınıflandırıcısı yalnızca **Faz C'de opsiyonel kullanıcı-indirmeli genişletme** (33 zengin/dinamik jest için) olarak sunulmalıdır. |

### 3.4 Sidecar Çalışma Zamanı Karşılaştırması: Modüler Python vs Rust Native

Lunax 4 deposu halihazırda `native/resource-monitor/` altında üretimde kullanılan bir Rust ikilisine (`Cargo.toml` + `pnpm build:resource-monitor`) sahiptir. Buna rağmen ilk sürüm hızı ile uzun vadeli performans arasında bilinçli bir iki aşamalı seçim yapılmalıdır:

| Kriter                            | Seçenek A: Modüler Python Sidecar (`services/vision-v2/`)                                                                  | Seçenek B: Rust Native Sidecar (`native/vision-daemon/`)                                                                                                                         |
| :-------------------------------- | :------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Temel Yığın**                   | Mevcut Windows `.venv`: `mediapipe` (Apache-2.0), `opencv-python-headless` (Apache-2.0), `onnxruntime` (MIT)               | `ort` (`pykeio/ort`, MIT/Apache-2.0, DirectML+CUDA), `nokhwa` (Apache-2.0, Media Foundation), `windows` / `windows-rs` (MIT/Apache-2.0)                                          |
| **Geliştirme & Çıkış Hızı**       | **Çok Hızlı (Faz A–B):** Resmi MediaPipe Tasks `.task` modelleri doğrudan çalışır; 3B FSM ve kalibrasyon hemen doğrulanır. | **Orta-Yüksek Efor (Faz C):** MediaPipe 2-aşamalı BlazePalm + HandLandmark grafiğinin ONNX pipeline'ına port edilmesi ve UVC kamera format dönüşümleri (NV12/YUY2/MJPG) gerekir. |
| **Uçtan Uca Gecikme (p50 / p95)** | ~14–22 ms / ~32 ms (MJPEG ve disk I/O ayrıştırıldığında)                                                                   | **~6–10 ms / ~15 ms** (sıfır GIL, sıfır GC duraklaması, DirectML GPU hızlandırma)                                                                                                |
| **Bellek & Paket Boyutu**         | ~240–380 MB RAM · ~400+ MB `.venv` bağımlılığı                                                                             | **~30–65 MB RAM · ~15–25 MB tek `.exe` + ONNX modelleri**                                                                                                                        |
| **Windows Sistem Entegrasyonu**   | `ctypes` üzerinden Win32 (`SendInput`, `SetWinEventHook`, `PerMonitorV2`)                                                  | Doğrudan tipli `windows-rs` API'leri — bellek güvenliği ve sıfır FFI sarma hatası                                                                                                |
| **Tavsiye Edilen Rol**            | **Faz A & Faz B Varsayılan Motoru** (mevcut `.venv` ile hemen teslim)                                                      | **Faz C Opt-In / Drop-In Yükseltmesi** (aynı NDJSON IPC sözleşmesiyle sıfır UI/Server değişikliği)                                                                               |

> **Mimari Karar:** Faz A'da **protokolü (NDJSON over stdio + `packages/shared/src/lunaxVision.ts` şemaları) sabitliyoruz**. Böylece Faz A–B'de Modüler Python Sidecar ile gerçek kullanıcılardan veri toplayıp ergonomiyi mükemmelleştiriyor, Faz C'de tek bir ayar anahtarıyla (`vision.engine: "python" | "rust"`) `native/vision-daemon` Rust ikilisine kesintisiz geçiyoruz.

### 3.5 Yüz Kilidi (Face Lock) ve Gizlilik Mimarisi

#### Açık Lisans Riski: InsightFace / ArcFace (`buffalo_*`) vs OpenCV YuNet + SFace

Eski `legacy/face_embed.py` (L1, L14) InsightFace `buffalo_sc` paketinden **`w600k_mbf.onnx`** modelini yükler. **Bu kritik bir lisans riskidir:**

- InsightFace Python kütüphanesi MIT lisanslı olsa da, **`buffalo_l`, `buffalo_m`, `buffalo_s`, `buffalo_sc` (`w600k_mbf.onnx`) ve `antelopev2` ön-eğitimli ağırlıkları açıkça "Non-Commercial Research Only" (Ticari Olmayan Araştırma Amaçlı)** olarak lisanslanmıştır. Ticari veya geniş dağıtımlı bir Lunax 4 paketinde bu ağırlıklar yasal olarak dağıtılamaz.
- **Önerilen Tam Ticari Uyumlu Alternatif — OpenCV Zoo (`https://github.com/opencv/opencv_zoo`):**
  - **Yüz Tespiti — YuNet** (`models/face_detection_yunet`, **MIT Lisansı**): Ultra hafif (~230 KB ONNX), 5 yüz noktası (gözler, burun, ağız köşeleri) ile birlikte CPU'da <2 ms.
  - **Yüz Tanıma — SFace** (`models/face_recognition_sface`, **Apache-2.0 Lisansı**, hem kod hem ağırlıklar!): MobileFaceNet omurgalı 128-boyutlu gömme vektörü, ~%99 LFW doğruluğu, CPU'da <4 ms, ONNX Runtime veya `cv2.FaceRecognizerSF` ile doğrudan çalışır.

| Özellik                  | Eski: InsightFace (`w600k_mbf.onnx`)      | Yeni: OpenCV Zoo (**YuNet + SFace**)                                                                         |
| :----------------------- | :---------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| **Ağırlık Lisansı**      | **Non-Commercial Research Only (RİSKLİ)** | **MIT (YuNet) + Apache-2.0 (SFace) — TİCARİ SERBEST**                                                        |
| **Model Boyutu / Hız**   | ~13 MB / ~6–12 ms CPU                     | ~0.23 MB + ~37 MB (veya int8 ~10 MB) / ~3–5 ms CPU                                                           |
| **Gömme & Doğruluk**     | 512-dim / NIST üst sırası                 | 128-dim / ~%99 LFW (yerel tek-sahip kilidi için fazlasıyla yeterli)                                          |
| **Hizalama (Alignment)** | Eski kodda yoktu (kaba bbox kırpma, L394) | YuNet'in 5 noktasıyla **benzerlik dönüşümlü (similarity-transform) yüz hizalama** — eğik başta isabet artışı |

#### 3B Baş Pozu + Çene/Ağız Yanlış Tetikleme Filtresi (`FaceGuard v2`)

1. **Derinlik + Geometri Çift Kapısı:** Eski 2B kutu kontrolü (`hand_near_face`, `vision_service.py` L378–L391) el yüzün 40 cm önünde havada dururken bile eli haksız yere bastırabiliyordu. Vision v2'de:
   - Yüz 3B derinlik kestirimi (gözler arası piksel mesafesinden monoküler derinlik) ile el 3B avuç ölçeği $S_{\text{proj}}$ karşılaştırılır.
   - El yalnızca **yüz/çene/ağız 2B bölgesi içindeyse VE yüzle benzer derinlik düzlemindeyse** (`|z_rel_hand - z_rel_face| < 0.18 m` eşdeğeri) bastırılır.
   - El yüz bölgesinden ayrıldığında `400 ms` çıkış tamponu (release grace) uygulanır, böylece elini çeneden indirirken yanlış tıklama oluşmaz.
2. **Baş Pozu / Dikkat Kapısı (Attention Gate):** Kullanıcı başını ekrandan `|yaw| > 38°` veya `|pitch| > 32°` çevirdiğinde (yanındaki biriyle konuşurken) OS enjeksiyonu otomatik olarak `paused_look_away` durumuna geçer.

#### Anlık Yazılım & Donanım Gizlilik Susturucusu (`E-STOP` & Camera Kill)

- **Sıfır Görüntü Saklama İlkesi:** Ham kamera kareleri asla diske yazılmaz; eski `keep_images` opt-in JPEG kaydetme yolu (`face_store.py` L156) varsayılan olarak kaldırılır. Yalnızca 128-boyutlu SFace gömmeleri Windows DPAPI / işletim sistemi anahtarlığıyla şifrelenerek saklanır ve oturum açılışında **bir kez** belleğe yüklenir (sıfır kare-başı disk I/O).
- **Gerçek Donanım Kamera Kapatma (`Camera Kill`):** `E-STOP` (jest, global kısayol `Ctrl+Shift+Alt+X` veya HUD tek tık) tetiklendiğinde `<50 ms` içinde:
  1. Tüm basılı fare/klavye durumları serbest bırakılır (`mouse_up`, aktif pencere bırakılır),
  2. Yakalama thread'i durdurulur ve OS kamera tanıtıcısı (`VideoCapture.release()` / Media Foundation `IMFMediaSource::Shutdown`) tamamen kapatılır → **web kamerasının fiziksel LED ışığı gerçekten söner**.
  3. Sidecar `muted_hard` durumuna geçer; yalnızca kullanıcının açık UI/kısayol onayıyla yeniden açılır (ses veya uzaktan ajan çağrısı kamerayı sessizce açamaz!).

---

## 4. Önerilen Yeni El Hareketleri Sözlüğü (Düşük Yorgunluk, Yüksek İsabet)

### 4.1 Ergonomik Tasarım İlkeleri ("Gorilla Arm" Önleme)

Uzun süreli el takibi sistemlerinin başarısız olmasının ana sebebi, kullanıcının kolunu havada tutmaya zorlanmasıdır (_Gorilla Arm_ yorgunluğu). Lunax Vision v2 sözlüğü şu 4 ergonomik kurala göre tasarlanmıştır:

1. **Dirsek Masada Mikro-Zarf:** 3 adımlı kalibrasyonla tanımlanan küçük bir çalışma kutusu (~20×14 cm hava alanı) tüm çoklu monitör masaüstünü kapsar; omuz kaldırmaya gerek yoktur.
2. **Pre-Pinch Lookback Freeze:** Tıklama başlamadan hemen önceki yakınsama bölgesinde imleç 90 ms önceki stabil noktaya kilitlenir; hedef üzerinde ince motor stresi biter.
3. **Doğal Debriyaj + Otomatik Uyku:** Mousepad'de fareyi kaldırıp ortaya koymak gibi, kısa debriyaj pozuyla bilek merkezlenir; el 1.5 sn masaya inince sistem sessizce `idle_sleep` moduna geçer.
4. **Profil Ayrımı:** Tek elle rahat tüketim/gezinme ile iki elle hassas pencere/üretim işi birbirinden ayrılır.

### 4.2 İki Ayrı Çalışma Profili

| Özellik                     | Profil 1: **Tek El — Günlük Ergonomik Mod** (`one_hand_ergonomic`)        | Profil 2: **İki El — Hassas Üretim / Pencere Yönetimi** (`two_hand_precision`)                                                         |
| :-------------------------- | :------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------- |
| **Kullanım Senaryosu**      | Kahve içerken, not alırken, hızlı okuma/gezinme, tek elle Lunax komutları | Kod inceleme, çoklu monitörde pencere taşıma, hassas sürükle-bırak ve yoğun tasarım/üretim                                             |
| **Dominant El Rolü**        | İmleç + Pre-Pinch Freeze tıklama + kaydırma + radyal menü + debriyaj      | **Yalnızca** yüksek hassasiyetli imleç, kaydırma, sekme savurma, debriyaj ve pencere taşıma (tıklama sırasında parmak bükülmez!)       |
| **Aksiyon (Diğer) El Rolü** | Yoksayılır (yalnızca acil çift-el `E-STOP` için dinlenir)                 | **Yalnızca** sol tık / sürükleme, sağ tık, çift tık, radyal menü tetikleyici ve pencere yakalama kilidi (imleci asla hareket ettirmez) |
| **Hızlı Geçiş**             | Lunax Radyal Menü Dilim 5 veya `LunaxVisionPanel`                         | Aynı — anında canlı geçiş (kalibrasyonu bozmaz)                                                                                        |

### 4.3 Kesin Jest Sözlüğü, 3B Eşikler, Histerezis ve Cooldown Tablosu

> **Ölçek Tanımı:** Tüm parmak mesafeleri 3B avuç uzunluğuna ($S_{3D} = \|\mathbf{p}_9 - \mathbf{p}_0\|_3$) bölünerek boyutsuzlaştırılır. `enter` eşiğini geçen jest, `exit` eşiğine dönmeden serbest kalmaz (histerezis).

| Jest ID                                 | Tek El Hareketi                                                                                | İki El Hareketi                                                    | 3B Eşikler (`enter` / `exit`)                                                                                                                  | Hold / Onay                                      | Cooldown                     | Davranış & Koruma                                                                                                                                                                                                                                                                               |
| :-------------------------------------- | :--------------------------------------------------------------------------------------------- | :----------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------- | :--------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`pointer_move`**                      | İşaret parmağı doğal yarı-açık (avuç rahat)                                                    | Dominant el işaret parmağı                                         | İşaret $\cos\theta_{\text{PIP}} < -0.55$, diğerleri serbest/yarı bükülü                                                                        | 0 ms (sürekli)                                   | —                            | Gerçek `dcutoff`'lu `OneEuroFilter` + adaptif deadzone (`0.0035`) + `VIRTUALDESK` eşleme                                                                                                                                                                                                        |
| **`left_click`**                        | **Başparmak + İşaret Pinç**                                                                    | Aksiyon eli: **Başparmak + İşaret Pinç**                           | **Pre-freeze:** $d_{4,8}/S_{3D} \le 0.44$<br/>**Enter:** $\le 0.28$<br/>**Exit:** $\ge 0.46$                                                   | `40 ms` (≥2 kare)                                | `180 ms`                     | **Pre-freeze anında imleç `t - 90ms` konumuna dondurulur.** `< 280 ms` bırakılırsa `left_click` ateşlenir; sağ elde sempatik kayma engellenir.                                                                                                                                                  |
| **`left_drag`**                         | `left_click` pinçini basılı tutma                                                              | Aksiyon eli pinçini basılı tutma                                   | Aynı `enter <= 0.28` / `exit >= 0.46`                                                                                                          | `>= 280 ms`                                      | Bırakışta `150 ms`           | `280 ms` aşılınca `mouse_down("left")` gönderilir, imleç kilidi kalkar ve akıcı sürükleme başlar. 220 ms geçici örtülme toleransı.                                                                                                                                                              |
| **`right_click`**                       | **Başparmak + Orta Parmak Pinç** _(işaret açık)_                                               | Aksiyon eli: **Başparmak + Orta Pinç** _(veya V-işareti)_          | **Pre-freeze:** $d_{4,12}/S_{3D} \le 0.44$<br/>**Enter:** $\le 0.28$<br/>**Exit:** $\ge 0.46$                                                  | `65 ms` (tek el)<br/>`110 ms` (iki el)           | `480 ms`                     | İşaret parmağının açık olma şartı `left_click` ile çakışmayı sıfırlar. Pre-freeze dahildir.                                                                                                                                                                                                     |
| **`double_click`**                      | **Hızlı Çift Sol Pinç** _(aynı noktada)_                                                       | Aksiyon eli: **Hızlı Çift Pinç** veya **Yumruk** _(re-arm şartlı)_ | İki `left_click` arası `< 360 ms` (veya yumruk: 4 parmak `curl > 0.68`)                                                                        | `40 ms × 2` _(yumruk: `130 ms`)_                 | `600 ms`                     | İkinci pinç ilk tıklamanın dondurulmuş koordinatını korur! OS'ye `LEFTDOWN/UP` + **`35 ms` aralık** + `LEFTDOWN/UP` gönderilir (0 ms bug'ı biter).                                                                                                                                              |
| **`clutch_pause` / `clutch_resume`**    | **Gevşek Yumruk** _(4 parmak kapalı)_                                                          | Dominant el: **Gevşek Yumruk**                                     | **Enter:** 4 parmak `curl > 0.64`<br/>**Exit:** ≥2 parmak `curl < 0.38`                                                                        | `60 ms`                                          | `120 ms`                     | İmleç o anki pikselde donar, HUD'da kehribar debriyaj ikonu yanar. Yumruk açılınca elin yeni konumu referans alınır (`clutch_offset`) — sıfır sıçrama, sıfır kol yorgunluğu.                                                                                                                    |
| **`air_scroll`**                        | **İki Parmak (İşaret + Orta birleşik)** dikey/yatay hareket                                    | Dominant el: **İki Parmak** dikey/yatay hareket                    | İşaret+Orta açık, Yüzük+Serçe kapalı, parmak uçları mesafesi $d_{8,12}/S_{3D} \le 0.36$                                                        | `80 ms`                                          | Sürekli (deadzone `0.012`)   | Orantılı ivmeli `MOUSEEVENTF_WHEEL` (dikey) ve `MOUSEEVENTF_HWHEEL` (yatay). Kaydırma aktifken `tab_swipe` `400 ms` kilitlenir.                                                                                                                                                                 |
| **`tab_swipe`**                         | İki parmakla **hızlı yatay kırbaç** (sol/sağ)                                                  | Dominant el iki parmak hızlı yatay savurma                         | $\|\Delta x\| \ge 0.18$, $\|\Delta x\| \ge 2.4\|\Delta y\|$, $\|v_x\| \ge 0.95\ \text{ekran/sn}$                                               | `< 320 ms` pencere                               | `650 ms`                     | `Ctrl+Shift+Tab` / `Ctrl+Tab` (veya Lunax içindeyken önceki/sonraki thread/panel). Yavaş hareket asla sekme atlatmaz.                                                                                                                                                                           |
| **`window_grab` & `window_fling`**      | **3-Parmak Kıskaç** _(Başparmak+İşaret+Orta birleşik; opsiyonel klasik "Örümcek" alternatifi)_ | Aksiyon eli: **3-Parmak Kıskaç** + Dominant el taşıma              | $d_{4,8}/S_{3D} \le 0.34$ VE $d_{4,12}/S_{3D} \le 0.34$, yüzük/serçe açık                                                                      | `140 ms` yakalama<br/>`160 ms` bırakma toleransı | `350 ms`                     | `PerMonitorV2` + `DwmGetWindowAttribute` ile pencereyi yakalar. Bırakma anında filtrelenmiş bilek hızı $v_{\text{release}} \ge 1.35\ \text{ekran/sn}$ ise pencere hız vektöründeki **komşu monitörün `rcWork` alanına** fırlatılır/yerleştirilir; düşük hızda bırakılırsa mevcut konumda kalır. |
| **`radial_menu`** _(Lunax Komut Çarkı)_ | **Başparmak + Yüzük Parmağı Pinç (`ring_pinch`)**                                              | Aksiyon eli: **Açık Avuç Sabit** _(veya `ring_pinch`)_             | **Enter:** $d_{4,16}/S_{3D} \le 0.30$ (işaret+orta açık)<br/>**Exit:** $\ge 0.48$                                                              | `120 ms` _(iki el açık avuç: `240 ms`)_          | `500 ms`                     | İmleç merkezinde 6 dilimli şeffaf **Lunax Radyal Menü** açar. El `> 45 px` bir dilime çekilip bırakıldığında komut tetiklenir; merkezde bırakılırsa güvenli iptal.                                                                                                                              |
| **`estop`** _(Acil Durdurma)_           | **Başparmak Aşağı** _(3B yönelimli)_ + Global Kısayol `Ctrl+Shift+Alt+X`                       | **Çift Açık Avuç Dur İşareti** _(iki el ileri/sabit)_              | `thumb_down`: $\hat{\mathbf{v}}_{\text{thumb}} \cdot (-\hat{\mathbf{y}}) > 0.78$, 4 parmak kapalı<br/>Çift avuç: 2 el `open_palm` hız $< 0.25$ | `900 ms` _(tek el)_<br/>`350 ms` _(çift el)_     | Kalıcı kilit (manuel açılış) | Geri sayım halkası dolunca tüm OS girdilerini serbest bırakır, aktif ajan çalıştırmalarına dur sinyali iletir ve **kamerayı donanım seviyesinde kapatır**.                                                                                                                                      |

### 4.4 Lunax Radyal Komut Menüsü (6 Varsayılan Dilim)

Radyal menü, sık kullanılan Lunax 4 eylemlerini ezberlenecek 20 farklı el hareketi icat etmeden tek bir kas hafızasına indirger:

```mermaid
flowchart TD
    M["Merkez: İptal (< 45px)"]
    M --> S1["12:00 · Sesli Dinle / Dikte Başlat"]
    M --> S2["02:00 · Aktif Ajan Onay / Durdur"]
    M --> S3["04:00 · Ekran Görüntüsü → Sohbete Ekle"]
    M --> S4["06:00 · Gizlilik Sustur (Kamera Kapat)"]
    M --> S5["08:00 · Profil Değiştir (Tek El ↔ İki El)"]
    M --> S6["10:00 · Pencereyi Sonraki Monitöre Fırlat"]
```

### 4.5 Deterministik Jest FSM Akışı

```mermaid
stateDiagram-v2
    [*] --> Disabled
    Disabled --> Calibrating: start_calibration
    Disabled --> IdleSleep: enable_camera
    Calibrating --> Tracking: calibration_saved

    IdleSleep --> Tracking: hand_detected & guards_clear
    Tracking --> IdleSleep: no_hand > 1500ms

    Tracking --> PausedGuard: GameGuard / FaceGuard / LookAway
    PausedGuard --> Tracking: guards_clear + 400ms grace

    Tracking --> PrePinchFreeze: pinch_3d <= 0.44 (lock t-90ms)
    PrePinchFreeze --> Tracking: pinch_3d > 0.46 (cancel)
    PrePinchFreeze --> PinchHeld: pinch_3d <= 0.28 (>= 40ms)
    PinchHeld --> Tracking: release < 280ms [emit left_click]
    PinchHeld --> Dragging: hold >= 280ms [emit mouse_down]
    Dragging --> Tracking: pinch_3d >= 0.46 [emit mouse_up]

    Tracking --> Clutched: fist_curl > 0.64 (>= 60ms)
    Clutched --> Tracking: open_fingers [update clutch_offset]

    Tracking --> WindowGrabbed: 3-finger_grab >= 140ms
    WindowGrabbed --> Tracking: release [fling if v >= 1.35]

    Tracking --> RadialOpen: ring_pinch >= 120ms
    RadialOpen --> Tracking: release [select slice or cancel]

    Tracking --> HardMuted: estop (900ms / dual-palm / hotkey)
    PausedGuard --> HardMuted: estop
    Dragging --> HardMuted: estop [force mouse_up]
    WindowGrabbed --> HardMuted: estop [force window_drop]
    HardMuted --> Disabled: manual_rearm_only
```

### 4.6 Güvenlik Koruma Katmanları (GameGuard v2 & FaceGuard v2)

- **GameGuard v2 (Olay Güdümlü, 0 Polling Yükü):**
  - Eski 250 ms `EnumWindows` taraması yerine Windows **`SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_CAPTURESTART)`** ile yalnızca ön plan penceresi değiştiğinde tetiklenir.
  - **`SHQueryUserNotificationState`** (`QUNS_BUSY`, `QUNS_RUNNING_D3D_FULL_SCREEN`, `QUNS_PRESENTATION_MODE`) + tam ekran pencere boyutu + yayın/kayıt süreç listesi (`obs64.exe`, `streamlabs desktop.exe`, `xsplit.core.exe`) + kullanıcı denylist'i kontrol edilir.
  - Aktif olduğunda basılı tüm fare/pencere tutuşları anında bırakılır; kamera algılaması düşük-güç beklemesine (`5 FPS` veya duraklatma) iner.
- **FaceGuard v2 (Çene/Ağız + 3B Derinlik + Bakış):**
  - El yüz/çene bölgesinde ve yüz derinliğine yakınken (`< 18 cm` eşdeğeri) tüm jestler bastırılır (`400 ms` çıkış sönümlemesi).

### 4.7 3 Adımlı İlk Kurulum Kalibrasyon Sihirbazı (~45 Saniye)

| Adım                                     | Süre   | Kullanıcının Yaptığı                                                                           | Sistemin Ölçüp Kaydettiği                                                                                                                                                           |
| :--------------------------------------- | :----- | :--------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Optik & Mesafe Kontrolü**           | ~10 sn | Normal oturma pozisyonunda kameraya bakar, elini rahat mesafede gösterir                       | En hızlı kamera backend'i (`DSHOW`/`MSMF`/MediaFoundation), gerçek FPS, ışık yeterliliği, kişisel 3B avuç ölçeği $S_{3D}$ ve yüz-el taban derinliği                                 |
| **2. Ergonomik Çalışma Zarfı (ROI)**     | ~15 sn | **Dirseği masadayken** kolunu yormadan ulaşabildiği sol-üst ve sağ-alt köşeleri 1 sn işaretler | Kişisel `roiRect` (`[xMin, yMin, xMax, yMax]`), çoklu monitör sanal masaüstü haritası (`EnumDisplayMonitors`) ve otomatik `sensitivity` (sabit `edge_margin = 0.10` tarihe karışır) |
| **3. Canlı Pinch, Clutch & Radyal Test** | ~20 sn | 3 hedefe pinç-freeze tıklar, 1 debriyaj yapar, 1 radyal menü dilimi seçer                      | Kullanıcının doğal başparmak-işaret kapanma dağılımına göre ince ayarlı `pinchEnter` / `pinchExit` eşikleri ve `preferredProfile` (`one_hand_ergonomic` / `two_hand_precision`)     |

---

## 5. Uygulama Fazları (Yol Haritası)

Yol haritası Lunax 4'ün mevcut Effect servis kurallarına (`docs/internals/effect-services.md`), `knip` ölü-kod denetimine ve mevcut `native/resource-monitor` sidecar desenine tam uyumlu olarak 3 faza bölünmüştür.

### Faz A — Bu Sprint: Tipli Şemalar, Deterministik FSM, Effect Köprüsü ve Modüler İskelet

> **Hedef:** Hiçbir kamera donanımı olmadan bile uçtan uca test edilebilen, sözleşme-öncelikli (contract-first) Vision v2 omurgasını kurmak.

1. **Paylaşılan Kontratlar & Saf FSM — `packages/shared/src/lunaxVision.ts`**
   - `effect/Schema` tabanlı tipli veri modelleri: `VisionConfig`, `VisionProfile`, `CalibrationProfile`, `HandLandmarks3D`, `VisionGuardState`, `VisionHudState`, `VisionEvent`, `VisionCommand`, `SidecarNdjsonMessage`.
   - 3B avuç-düzlemi normalizasyon fonksiyonları, gerçek `dcutoff`'lu `OneEuroFilter`, 100 ms lookback anchor ve saf deterministik `stepVisionFsm(state, frame, config)` fonksiyonu.
   - `packages/shared/src/lunaxVision.test.ts`: Sentetik 3B el dizileri üzerinde hayalet pinç reddi, pre-pinch freeze doğruluğu, çift tık zamanlaması, debriyaj ofseti, radyal menü seçimi ve `E-STOP` temizliği için %100 deterministik Vitest test paketi.

2. **Effect Sunucu Köprüsü — `apps/server/src/vision/`**
   - `VisionErrors.ts`: `Schema.TaggedError` ile sınırlı ve güvenli hata tipleri (`VisionSidecarSpawnError`, `VisionProtocolError`, `VisionCameraUnavailableError`, `VisionPermissionError`).
   - `VisionSidecarClient.ts`: Alt süreç başlatma, NDJSON satır çerçeveleme, kalp atışı (heartbeat), üstel geri çekilme (bounded retry) ve temiz kapatma (`Effect.acquireRelease` + `Scope`).
   - `VisionService.ts`: `Context.Service` + `Layer.scoped` (`apps/server/src/speech/SpeechService.ts` ve `resourceTelemetry` desenini takip eder). Durum abonelikleri, profil/kalibrasyon kalıcılığı, acil `estop()` ve `ws.ts` ince RPC işleyicileri (`vision.status`, `vision.start`, `vision.stop`, `vision.updateConfig`, `vision.startCalibration`, `vision.estop`).

3. **Modüler Python Sidecar İskeleti — `services/vision-v2/`**
   - Eski 2052 satırlık monolit yerine tek sorumluluklu temiz paket:
     - `services/vision-v2/ipc_stdio.py` (NDJSON protokolü + mock/replay test modu),
     - `services/vision-v2/capture.py` (1-slot tampon + donanım kamera serbest bırakma),
     - `services/vision-v2/perception.py` (MediaPipe Tasks 3B arayüzü),
     - `services/vision-v2/filters.py` (gerçek `dcutoff`'lu `OneEuroFilter` + 3B avuç normalizasyonu),
     - `services/vision-v2/fsm.py` (TypeScript referans FSM ile birebir eşleşen durum makinesi),
     - `services/vision-v2/guards.py` (`FaceGuard v2` + `GameGuard v2`),
     - `services/vision-v2/os_input.py` (`PerMonitorV2` + `VIRTUALDESK` + `window_fling` iskeleti),
     - `services/vision-v2/main.py` (giriş noktası ve zarif kapanış).

4. **UI Kontrol Paneli — `apps/web/src/components/LunaxVisionPanel.tsx`**
   - Vision v2 durum kartı (FPS, uçtan uca gecikme `ms`, aktif poz, profil geçişi `Tek El` / `İki El`),
   - **Tek tık kırmızı `E-STOP` / Donanım Kamera Kapatma** anahtarı,
   - `GameGuard` & `FaceGuard` canlı durum rozetleri,
   - Vektör el iskeleti önizleme tuvali (MJPEG'e ihtiyaç duymadan 21 nokta üzerinden hafif Canvas/SVG çizimi) ve Kalibrasyon Sihirbazı başlatma girişi.

### Faz B — Canlı Kamera Hattı, Lunax HUD Katmanı ve 3 Adımlı Kalibrasyon

> **Hedef:** Gerçek Windows masaüstünde eski sisteme kıyasla ölçülebilir gecikme düşüşü, sıfır pinç kayması ve çoklu monitör pencere fırlatma.

1. **Canlı MediaPipe + OpenCV Hattı (`services/vision-v2/`)**
   - Mevcut Windows `.venv` ile `HandLandmarker` (`hand_world_landmarks` 3B) + `FaceLandmarker` (baş pozu + çene derinliği) canlı çalıştırma.
   - `SetWinEventHook` + `SHQueryUserNotificationState` olay-güdümlü `GameGuard v2`.
   - `PerMonitorV2` + `MOUSEEVENTF_VIRTUALDESK` + `EnumDisplayMonitors` tabanlı çoklu monitör imleç ve **`window_fling`** momentum motoru; çift tıkta gerçekçi `35 ms` aralık.
   - `timeBeginPeriod(1)` sızıntısı ve saniyede 250+ disk okuma hatasının tamamen ortadan kaldırılması.
2. **Hafif Masaüstü HUD Katmanı (`apps/desktop` şeffaf click-through pencere)**
   - Eski 500 Hz CPU bitmap overlay'i yerine GPU hızlandırmalı, yalnızca durum değiştiğinde yeniden çizilen (event-driven) şeffaf Electron HUD:
     - İmleç çevresinde pre-pinch kilit halkası & dolum göstergesi,
     - Debriyaj (amber) ve `E-STOP` geri sayım halkası,
     - **6 Dilimli Lunax Radyal Komut Menüsü**.
3. **3 Adımlı İlk Kurulum Kalibrasyon Sihirbazı & Doğrulama**
   - `LunaxVisionPanel.tsx` içinden açılan etkileşimli 3 adım sihirbazı (Optik kontrol → Ergonomik ROI → Canlı Pinch/Clutch/Radyal testi).
   - Kabul kriterleri: `p50 < 22 ms`, `p95 < 35 ms`, tıklama hedef sapması `< 4 px`, 1 saatlik normal çalışma ve yemek/içme sırasında `< 1` yanlış tetikleme.

### Faz C — Ultra-Düşük Gecikmeli Rust Daemon, SFace Apache-2.0 Yüz Kilidi ve HaGRIDv2 Eklentisi

> **Hedef:** Python `.venv` bağımlılığını opsiyonel hâle getiren, ticari lisans açısından tamamen temiz, `<10 ms` gecikmeli yerel üretim motoru.

1. **Rust Native Vision Daemon (`native/vision-daemon/`)**
   - Mevcut `native/resource-monitor/` derleme ve paketleme hattıyla aynı yapıda (`Cargo.toml`, `pnpm build:vision-daemon`).
   - `nokhwa` (Apache-2.0, Windows Media Foundation sıfır-kopya yakalama) + `ort` (`pykeio/ort`, MIT/Apache-2.0, **DirectML** + CUDA + CPU) + `windows-rs` (MIT/Apache-2.0, doğrudan Win32 `SendInput` / `SetWinEventHook` / `SHQueryUserNotificationState` / `PerMonitorV2`).
   - Faz A'da sabitlenen **aynı NDJSON IPC protokolünü** uygular; `apps/server/src/vision/` ve `apps/web/` tarafında sıfır kırıcı değişiklikle drop-in geçiş sağlar.
   - Hedef bütçe: `< 10 ms` p50 gecikme, `< 60 MB` RAM, sıfır GIL.
2. **Ticari Lisanslı Yüz Kilidi — OpenCV Zoo YuNet (MIT) + SFace (Apache-2.0)**
   - InsightFace `w600k_mbf.onnx` (non-commercial) modelinin tamamen kaldırılması.
   - YuNet 5-nokta hizalama + SFace 128-dim L2-normalize gömme + Windows DPAPI şifreli bellek-önbellekli galeri + canlılık (göz kırpma + 3B baş hareketi) doğrulaması.
   - `scripts/sync-third-party-license-notices.ts` (`pnpm licenses:sync`) ile tüm yeni MIT/Apache-2.0/BSD-3-Clause bildirimlerinin otomatik envantere eklenmesi.
3. **Opsiyonel HaGRIDv2 Genişletme Paketi**
   - 33 statik/dinamik jest isteyen ileri kullanıcılar için opt-in indirilebilir ONNX eklenti yuvası (CC BY-SA 4.0 veri seti lisans uyarısı açıkça gösterilerek ve çekirdek dağıtım paketinden ayrı tutularak).

---

## Doğrulanmış Açık Kaynak Referans Özeti

- **OpenHands** (MIT): `https://github.com/OpenHands/OpenHands`
- **Cline** (Apache-2.0): `https://github.com/cline/cline`
- **Roo Code** (Apache-2.0): `https://github.com/RooCodeInc/Roo-Code`
- **Continue** (Apache-2.0): `https://github.com/continuedev/continue`
- **OpenCode** (MIT): `https://github.com/anomalyco/opencode`
- **Agent Client Protocol / Zed ACP** (Apache-2.0): `https://github.com/agentclientprotocol/agent-client-protocol`
- **Wave Terminal** (Apache-2.0): `https://github.com/wavetermdev/waveterm`
- **Google MediaPipe Tasks** (Apache-2.0): `https://github.com/google-ai-edge/mediapipe`
- **OpenCV Zoo — YuNet (MIT) & SFace (Apache-2.0)**: `https://github.com/opencv/opencv_zoo`
- **HaGRIDv2** (Veri seti: CC BY-SA 4.0 / değiştirilmiş CC-BY 4.0; `hagrid-models`: BSD-3-Clause; `dynamic_gestures`: Apache-2.0 türevi): `https://github.com/hukenovs/hagrid` · `https://github.com/hukenovs/hagrid-models` · `https://github.com/ai-forever/dynamic_gestures`
- **1€ Filter (OneEuroFilter)** (BSD-3-Clause): `https://gery.casiez.net/1euro/`
- **Rust `ort`** (MIT OR Apache-2.0): `https://github.com/pykeio/ort`
- **Rust `nokhwa`** (Apache-2.0): `https://github.com/l1npengtul/nokhwa`
- **Microsoft `windows-rs`** (MIT OR Apache-2.0): `https://github.com/microsoft/windows-rs`
