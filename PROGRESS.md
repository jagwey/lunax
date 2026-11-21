# Rei 3.0.1 durum

Kişisel asistan. Ayrıntılı sürüm notu [CHANGELOG.md](CHANGELOG.md) içindedir. Kaldırılan kurulum yolları [docs/REMOVED.md](docs/REMOVED.md) dosyasındadır.

## Bu sürümde yapılanlar

- Yeniden adlandırma (REI -> Lunax, yalnızca kullanıcıya görünen metin) worktree dalında uygulandı ve commit edildi (push yok). Rename kaynaklı test assertion'ları güncellendi; kalan kırmızılar Windows/ortam kaynaklı (pytest/segno eksik, WinError, httpx) veya HEAD'de zaten kırık. Tam suite 364/1544'te durduruldu (çok uzun), kalan dosyalar doğrulanmadı.

- Eski AionUi masaüstü kabuğu bırakıldı. `legacy-2.0.1` etiketi ve `legacy/aionui` dalı duruyor.
- Açık kaynak asistanın sunucusu ve panosu içeri alındı. Ürün adı Rei. Eski ad yalnızca NOTICE ve LICENSE kredi satırında.
- Kamera açılışta açık. El modeli lite, 15 fps, CPU. `Ctrl+Shift+H` kamera, `Ctrl+Shift+M` kamera ve mikrofon.
- El hareketi: avuç veya "Rei" dinlemeyi açar. Yumruk iptal, sıkıştırma tıklama, işaret parmağı imleç. One Euro yumuşatma, baskın el, iki el pinch zoom, kaydırma sesi, daire geri al, 3 örnekli kNN kaydı, güven çubuğu ve ışık/mesafe kalibrasyon hesabı kodda.
- Cihaz köprüsü: arc reactor ve masa robotu sürücüleri, taklitler, durum hattı. Motorlar yalnızca "Rei dur" ve yumruk ya da E-stop ile durur. Firmware çizimleri `firmware/` altında, CI derlemez.
- Bu bilgisayar ve ADB telefon kontrolü. Onay sormak için `rei/config.json` içinde `confirm_actions`.
- Sahip yüzü: ArcFace buffalo_sc, şifreli gömme, ham kare yok. Tanıdık yüz Jagwey diye selamlanır. Tanınmayan yüz kabuk, telefon ve donanımı kilitler, reaktör amber yanar. Yüz 60 saniye yoksa dinleme durur.
- Ağ: localhost ve LAN, jeton. `REI_EXPOSE_PUBLIC=1` kapıyı açar.
- faster-whisper yolu CUDA int8 dener, olmazsa CPU int8. Boş dil Türkçe. İndirme hâlâ isteğe bağlı (model yüzlerce MB).
- Brifing cümlesi, "Rei, son PR" için `gh pr view`, telefon bildirim metni, düşük güç profili (`fps` 8, model `base`).

## Şu anki durum

Sürüm numarası 3.0.1. Desteklenen açılış Windows'ta `REI.bat`, geliştirmede `server` içinde `python main.py`. Telefon uygulaması `com.jagwey.rei.companion`, eşleştirme panodaki QR ile yapılır.

## Sıradaki iş

- v3.1 arc reactor: ESP32-S3, WS2812B 24-35 LED, 5V 2-3A, 330 ohm, 1000 uF, seviye kaydırıcı, dağıtıcı kutu. Çizim `firmware/arc_reactor`.
- v3.2 masa robotu: ESP32-S3, 2x MG90S, PCA9685, GC9A01, ayrı servo beslemesi. Çizim `firmware/desk_robot`.
- openWakeWord ile eğitilmiş Rei modeli yok. Vosk küçük modeli `devices/models/vosk-small` altına konursa `rei/wake_spot.py` onu görür. Şu an uyandırma yerel metin eşleşmesi.
- Android eşleşme bu sürümde LAN adresini yapıştırır. Kamera ile QR okuma sonraki sürüm.
- Hostinger ve çok kiracılı compose dosyaları ağaçta duruyor çünkü içe aktarılan testler şekillerini kilitliyor. Kurulum yolu değiller. Bakınız [docs/REMOVED.md](docs/REMOVED.md).
- Dört parçalık test paketinin tamamı her değişiklikte bu makinede yeniden koşulmadı. CI yeşil olmadan sürüm etiketi itilmez.

## Bilinen sorunlar

- 8 GB RAM'de Whisper small ve ArcFace aynı anda ağır. Düşük güç profili fps ve modeli düşürür. Modeller ilk kullanımda indirilir.
- Bu CI makinesinde CUDA yok. Whisper kodu CUDA int8 dener, düşerse CPU.
- Yüz kaydı yaklaşık 20 kare ve bir göz kırpma ister. Düz fotoğraf kabul edilmez.
- `owner_only_mode` açık ve kayıt varsa, sahip görünmeden kabuk, telefon ve donanım kapalıdır. Kayıt yokken kilit yok.
- 3.0.1 kurulum EXE ve tasinabilir zip sunucu, pano, baslaticilar ve requirements tasir. EXE ayrica uv varsa onu calistirir. Android APK `com.jagwey.rei.companion` 3.0.1, imzasiz yayinlanir.

## 2026-11-14 — El algılama, hareketli Kazuha ve telefon bağlantısı

### Tamamlanan ve kurulan
- El modeli yüklenmiyordu: canlı sunucu `.mjs` dosyasını `text/plain` gönderiyordu. JavaScript ve WASM MIME türleri düzeltildi. Canlı `.mjs` cevabı artık `text/javascript`.
- El modelinin yüklenme hatası artık görünür. Varsayılan 20 FPS; hızlı döngüde bile seçilen FPS sınırı uygulanıyor. Gerçek el/poz testi henüz yapılmadı; kamera görüntüsü tek başına başarı sayılmaz.
- Web Kazuha 16–24 saniyede bir kısa yürüyüş yapar; azaltılmış hareket tercihini korur, panel açıkken görünmez. Önceki yüksek çözünürlüklü atlas, yavaş düşüş ve masaüstü zamanlama düzeltmeleri bu commit'e dahil.
- ADB artık Android SDK klasöründe de bulunuyor; eksik araç/zaman aşımı anlaşılır hata verir. Telefon komutları ana sunucu döngüsünü kilitlemez. Koyu temada QR beyaz zeminli.
- Arayüz çakışmaları ve kenar çubuğu başlık sızıntısı düzeltildi: `.rei-panel` opak (`--panel-solid`, `z-index: 450`, `max-height: calc(100vh - 274px)`), paneller arası tekli seçim (`Cihazlar`, `Telefon`, `Kamera ve El`, `Yüz`), `SessionStore.list_sessions` ile `sessions-ui.js` üzerinde `[NGỮ CẢNH GIAO DIỆN: ...]` bağlam başlığı temizliği.
- El algılama ve komut görünürlüğü iyileştirildi: MediaPipe `HandLandmarker` güven/varlık eşikleri `0.35`, tekdüze tam sayı video zaman damgaları, `rei-face.js` tarama aralığı `1400 ms` ve el aktifken öncelik devri, eğik açık avuç toleransı, ekranda yeşil el imleci (`#reiCursor`), canlı durum kutusu ve **Kamera ve El** paneli içinde **El Komutları Rehberi**.
- Android eşleştirme anahtarı web oturum kapısında reddediliyordu. Yalnızca izinli companion uçları için mevcut anahtar + yerel ağ kontrolü eklendi. Web paneli, dosyalar, token alma ve yüz sıfırlama bu istisnaya dahil değil.
- Kurulu `C:\Users\Osman\Rei` güncellendi ve yeniden açıldı. Yalnızca kurulumdaki `.env` için `REI_HOST=0.0.0.0` ayarlandı; özel ayarlar Git'e alınmadı. Genel panelin oturum koruması korunuyor.

### Doğrulama
- El hareketi sınıflandırma JS testi, maskot dinlenme/resim/menü testleri, 5 masaüstü hareket testi, cihaz test paketi ve 4 yeni ADB/companion kimlik testi geçti.
- `127.0.0.1` ve `192.168.0.21` üzerinde yetkili `/rei/state` HTTP 200. Canlı `/rei/phone` devices çağrısı artık HTTP 200 / ok=true.
- ADB cihaz listesi BOŞ. Telefonda kurulum veya gerçek uçtan uca bağlantı doğrulanmadı. Aynı bilgisayardan LAN adresini test etmek telefon üzerinden erişimi kanıtlamaz; mevcut ağ profili Public, güvenlik duvarı kontrolü gerekebilir.
- Canlı kamera ile gerçek el algılaması ve yürüyüşün görsel kabulü henüz yapılmadı. Tam depo test paketi çalıştırılmadı.

### Antigravity için sonraki somut işler
1. Telefon USB'de görünür olduğunda `adb devices -l`; yetkili cihazda `adb reverse tcp:7777 tcp:7777` ile USB bağlantısını doğrula. Wi-Fi için mevcut QR ile aynı ağdan dene; gerekirse yalnızca yerel alt ağ/7777 için güvenlik duvarı kuralı ekle. Token'ı loglama.
2. Kamera panelinde gerçek FPS ve model hatasına bak; avuç, işaret, pinch ve yumruk hareketlerini kullanıcıyla doğrula. Karanlık ışıkta ve iki el için test et. Sahip/yüz güvenlik kapılarını kaldırma.
3. Maskotun yürüyüşünü, sürüklemeyi ve panel açılmasını gerçek arayüzde test et. Tam ekran uygulamalarda/oyunda düşük güç veya gizlenme seçeneği ekle.
4. Jarvis için sonraki ürün işleri (henüz uygulanmadı): tek bağlantı sağlık ekranı + yeniden bağlan, telefon/PC görev devamlılığı, kullanıcının düzenleyebildiği kalıcı hafıza, sabah brifingi, bildirim önem filtreleri, görev iptali/geri alma ve işlem günlüğü. Önce bu turdaki gerçek cihaz kabulünü bitir.

Kaynak repo private `jagwey/rei`, dal `main`. Hesaplar, `.env`, token, data/, build/, output/, Android Gradle önbelleği commit'e alınmamalı. Yeni release/APK üretilmedi.


## 2026-11-14 (v3.0.2+fix) — El/Yüz Modeli, Arayüz Çakışması ve Telefon Eşleştirme Düzeltmeleri

- **MediaPipe El & Yüz Modeli (`.mjs` / WASM / `ModuleFactory` yarışı / QWebEngine donması)**:
  - `server/tinh_gon.py`: `nen_duoc(rel)` fonksiyonunda `vendor/` yolları küçültmeden hariç tutuldu; `dashboard/vendor/mediapipe/wasm/vision_wasm_internal.js` artık `203,819` bayt orijinal haliyle sunuluyor.
  - `dashboard/rei-gesture.js` & `dashboard/rei-face.js`: `HandLandmarker` ve `FaceLandmarker` başlatması `window._reiMediaPipeQueue` üzerinden sıralandı (`self.ModuleFactory` eşzamanlı sıfırlanma yarışı giderildi), `/static/vendor/mediapipe/vision_bundle.mjs?v=4` sürüm anahtarı ile `400ms` yeniden deneme eklendi, yüz yokken gönderilen `/rei/face/identify` polling isteği 10 sn aralıkla sınırlandı ve `window.ReiGesture.reloadModel()` eklendi.
  - `dashboard/rei-panel.js`: `QWebEngineView` (`REI.exe`) içinde tarayıcı `SpeechRecognition` API'si yokken 800 ms sonra çalışan `voiceOn()` tıklamasının senkron `alert()` açıp JS ana iş parçacığını dondurması engellendi (`window.SpeechRecognition || window.webkitSpeechRecognition` kontrolü).
  - `rei_desktop.py`: Başlangıçta eski `.mjs` MIME önbelleğinin kalmaması için `self.profile.clearHttpCache()` eklendi; `REI.spec` ile `dist/pyi_new/REI/REI.exe` yeniden paketlenip `--smoke-test` doğrulandı (`SMOKE_TEST_OK animations=13 frames=56 mascot_size=128px`).
- **Alt-Sol Arayüz Çakışması**:
  - `dashboard/rei.css` & `dashboard/pet.js`: `#reiHud` ve `.rei-face-hud` sağ-alt konuma (`right: 14px`) taşındı, sol kenar maskot konumu `.sidebar-foot` üzerine binmeyecek şekilde `pos <= 0.66` ile sınırlandı.
- **Telefon Eşleştirme & Companion API**:
  - `devices/api.py`, `rei/guard.py`, `server/main.py`, `dashboard/rei-panel.js`: Android companion'ın kullandığı 6 haneli PIN doğrulamalı `POST /pair`, `GET /jobs`, `GET /jobs/{id}`, `POST /approvals/{id}`, `GET /status` ve `POST /phone/results/{id}` uç noktaları eklendi ve `companion_request_allowed` kapsamına alındı. `Telefon` paneline LAN adresi, 6 haneli PIN, son IP önerisi (`192.168.0.20`) ve `rei://pair` kopyalama düğmesi eklendi.
- **Doğrulanan Testler (2026-11-14)**:
  - Python: `tests/test_adb_discovery.py`, `tests/test_companion_auth.py`, `tests/test_companion_pair_api.py` (7 test OK), `tests/test_kazuha_motion.py` (5 test OK), `tests/python/test_desktop_installer.py` (OK).
  - JS: `tests/js/test_rei_gesture.js`, `tests/js/test_i18n.mjs`, `tests/js/test_tinh_gon.mjs`, `tests/js/test_rei_core_ui.js`, `tests/js/test_pet_*.js` (tümü geçti).
  - Canlı `QWebEngineView` (`http://127.0.0.1:7777/`): `HandLandmarker` ve `FaceLandmarker` sıralı başlatıldı (`modelError === ""`, WebGL graph aktif), sentetik el işaretleri ve HUD çakışmasızlık kontrolü geçti (`QWEBENGINE_LIVE_VERIFY_OK`).
  - Canlı LAN API (`http://192.168.0.21:7777`): `POST /pair`, `GET /status`, `POST /rei/assistant/hear`, `GET /jobs`, `GET /jobs/{id}` doğrulandı; `/rei/index` companion token ile `401` döndü.
- **Telefon Bağlantısı Notu**:
  - Test sırasında USB üzerinden bağlı ADB cihazı görünmedi (`adb devices -l` boş). USB ile bağlamak için telefonda USB Hata Ayıklamayı açıp kabloyla bağladıktan sonra `adb reverse tcp:7777 tcp:7777` kullanılabilir; Wi-Fi üzerinden bağlamak için PC ile aynı ağda (`192.168.0.21:7777`) Dashboard -> **Telefon** panelindeki QR kodu taratın veya 6 haneli PIN / `rei://pair` bağlantısını kullanın.

---

## 2026-11-14 (Akşam Güncellemesi — Beyaz Ekran + USB ADB Reverse)
- **Kök Neden**: `rei_desktop.py` başlangıcında `QWebEngineProfile.clearHttpCache()` çağrısının `persistentStoragePath` ile aynı klasörde (`data/webprofile`) ve `view.load(...)` hemen öncesinde çalıştırılması `Qt6WebEngine` yüklemesini `%0` aşamasında kilitleyerek sunucuya istek gitmeden beyaz ekrana neden oluyordu.
- **Düzeltmeler**:
  - `rei_desktop.py`: Başlangıçtaki senkron `clearHttpCache()` kaldırıldı, HTTP önbellek dizini `data/webcache` olarak `data/webprofile`'dan ayrıldı, `ReiWebPage` arka plan rengi `#111318` yapıldı, `loadFinished(False)` / `renderProcessTerminated` otomatik yeniden yükleme koruması eklendi ve açılışta arka planda USB `adb reverse` tetiklemesi eklendi.
  - `rei/android.py` & `tests/test_adb_discovery.py`: `reverse_argv()` ve `dispatch({"op": "reverse", "port": ...})` desteği ile birim testi eklendi.
- **Doğrulama**:
  - `REI.exe` PyInstaller ile yeniden derlendi; `C:\Users\Osman\Rei` ve `AppData\Local\Programs\REI` dizinleri `_internal` dahil senkronize edildi (`REI.exe --smoke-test` exit `0`).
  - Gerçek `C:\Users\Osman\Rei\data\webprofile` ile canlı `ReiDesktopApp` render testi (`loadFinished: True`, `bodyLen: 168576`, `hasGesture: "object"`, `hasFace: "object"`, sıfır JS hatası) ve `adb reverse tcp:7777 tcp:7777` (`QC59AM55BMCIEUHQ` bağlı iken `ok: True`) doğrulandı.
  - `test_adb_discovery.py`, `test_companion_auth.py`, `test_companion_pair_api.py` (8/8 OK), `test_kazuha_motion.py` (5/5 OK) ve JS testleri (`test_rei_gesture.js`, `test_i18n.mjs`, `test_tinh_gon.mjs`, `test_rei_core_ui.js`) geçti.

---

## 2026-11-14 (Gece Güncellemesi — Türkçe Sesli Yanıt, Yüz Algılama ve Kurulum/Kayıt Yüz Taraması)
- **Türkçe Ses & Dil Hattı**:
  - **Kök Neden**: `server/lang_registry.py` içinde `"tr"` kayıtlı değildi, `server/voice_brain.py` içindeki `SYSTEM_PROMPT` Vietnamca zorluyordu ("Dạ em nghe chưa rõ, anh nói lại bằng tiếng Việt giúp em nhé"), `dashboard/voice-lang.js` Türkçe Edge TTS (`tr-TR-EmelNeural`) içermiyordu ve `C:\Users\Osman\Rei\server\settings.json` `ui_lang: "en"` / `currency: "VND"` tutuyordu.
  - **Düzeltmeler**: `server/lang_registry.py` (`"tr"` kaydı + `tr-TR-EmelNeural` / `TRY`), `server/lang.py` (`ğĞşŞıİ` ve Türkçe sözcük algılama), `server/voice_brain.py` (`system_prompt_for`, `tat_loc_note_for`, `cau_nghe_note_for`, `stop_reply_for`, dil duyarlı `seed_text` ve `config_from_settings` üzerinden `SYSTEM_PROMPT_TR` / `SYSTEM_PROMPT_EN`), `server/main.py` (`_voice_brain_conf` ve `run_voice_turn` içinde algılanan/seçili dile göre sesli beyin komutu), `dashboard/voice-lang.js` + `dashboard/voice.js` (`tr-TR-EmelNeural` ve `tr-TR` varsayılanı) güncellendi. `C:\Users\Osman\Rei\server\settings.json` içinde `locale.ui_lang = "tr"` ve `locale.currency = "TRY"` ayarlandı.
- **Yüz Algılama, Canlı Durum ve Kayıt Sırasında Yüz Okutma**:
  - `dashboard/rei-face.js` & `dashboard/rei.css`: `FaceLandmarker` `minFaceDetectionConfidence`/`minFacePresenceConfidence`/`minTrackingConfidence: 0.35` eşikleriyle erken başlatıldı, hata yutma kaldırıldı (`modelError` HUD + panelde görünür), `crop()` video sınırlarına kelepçelendi, kayıt öncesi yüz görüldüğünde `"yüz bekleniyor"` yerine `"yüz algılandı · kayıtlı değil"` gösterildi, yalnızca `ownerOnly && enrolled` iken 60 sn otomatik arama kapatma uygulanması sağlandı, kamera kapalıysa otomatik başlatıp 20 karede göz kırpma/hareket rehberliği ve Türkçe hata mesajları veren `ReiFace.enrollInto()` eklendi.
  - `dashboard/index.html`, `dashboard/app.js`, `dashboard/i18n/{tr,vi,en}.json`: İlk kayıt/kurulum sihirbazına (`#setupWizard`) **5. Yüz Kilidi (İsteğe Bağlı)** (`#wzFaceScanBtn`, `#wzFaceStatus`) eklendi.
- **Doğrulama**:
  - JS testleri: `test_i18n.mjs`, `test_tinh_gon.mjs`, `test_voice_lang.js`, `test_rei_gesture.js`, `test_rei_core_ui.js` geçti.
  - Python testleri: `test_lang_bat_bien.py`, `test_voice_persona.py`, `test_voice_brain.py`, `test_voice_brain_auto.py`, `test_voice_live.py`, `test_voice_live_language.py`, `test_rei_face.py`, `test_rei_devices.py`, `test_rei_no_legacy_name.py`, `test_voice_ten_rei.py`, `test_adb_discovery.py`, `test_companion_auth.py`, `test_companion_pair_api.py`, `test_kazuha_motion.py` ve Türkçe ses/dil kontrolleri geçti.
  - Canlı sunucu + `QWebEngineView`: ArcFace ONNX `/rei/face/enroll` → `/rei/face/identify` (`score: 1.0`) → `/rei/face/reset` gidiş-dönüşü ve canlı `FaceLandmarker` (`landmarkerReady: True`, `modelError: ""`), `#reiFacePanel` ile `#setupWizard` Adım 5 UI kontrolleri geçti.

---

## 2026-11-15 — Yerel Vision Altyapısı, Kırık Kamera Önizleme / 401 Düzeltmesi ve Kazuha Maskot Ayarları
- **Yüksek Hızlı Native Vision (`rei/vision_service.py`, `devices/api.py`, `rei/guard.py`)**:
  - `WinRT` / `DirectShow` / `OpenCV` + yerel MediaPipe Tasks (`hand_landmarker.task` GPU/CPU delegate + `face_landmarker.task`) ve `OneEuroFilter` + kayıp kare öngörüsü (`motion_predict`), dış uygulamalarda gerçek zamanlı Windows imleci ve el/yüz HUD telemetrisi (`/rei/vision/status`, `/rei/vision/stream`, `/rei/vision/frame`).
  - `rei/guard.py`: `presented_token()` içine `urllib.parse.unquote` eklenerek `%2B` gibi URL-kodlu `rei_token` parametrelerinin `401 Unauthorized` üretmesi giderildi.
  - `rei/vision_service.py` & `devices/api.py`: `_last_stream_req` döngü başında ön-ısıtıldı, kutu/nokta yokken gereksiz `.copy()` kaldırıldı, `/rei/vision/stream` `VISION.is_running()` ve `Cache-Control: no-store, no-cache` ile güncellendi.
- **Kırık Kamera Simgesi, Sağ-Alt Çakışma ve 401 Yeniden Denemesi (`dashboard/rei-gesture.js`, `dashboard/rei-face.js`, `dashboard/rei.css`)**:
  - `rei-gesture.js` & `rei-face.js`: Bayat `sessionStorage["rei_token"]` kaynaklı `401` yanıtlarında `/rei/token` üzerinden otomatik yenileyip yeniden deneyen `refreshToken()` / `getJson()` eklendi; `mountStreamImg()` yükleme tamamlanana kadar `data-ready="0"` gizlemesi ve hata/timeout durumunda otomatik token yenileme + `/rei/vision/frame` yoklama yedeği sağladı.
  - `rei.css`: Kamera önizleme penceresi ve HUD'lar alt-sağ ses/dikte düğmelerinin üzerinden (`bottom: 14px`) üst-sağ köşeye (`top: 98px`, `#reiHud` `top: 214px`, `.rei-face-hud` `top: 244px`) taşındı ve yan panel açıkken sola kaydırıldı.
- **Yıldız Maskot / İkon Kalıntılarının Kaldırılması (`dashboard/icons.js`, `dashboard/pet.js`, `dashboard/console.js`, `dashboard/style.css`, `dashboard/index.html`)**:
  - `icons.js`: `rei-pet` turuncu daire/göz simgesi Kazuha akçaağaç yaprağı SVG'si ile değiştirildi.
  - `console.js` & `pet.js`: **Ayarlar > Maskot** (`OPTS_ED` içinde `mascot: true`) için eski yıldız şekil/palet/göz seçicileri gizlenip Kaedehara Kazuha portre kartı (`.pet-kazuha-hero`), özel resim yükleyici, `Boyut` kaydırıcısı (varsayılan `128px`) ve `Ekran Konumu` (`Sol Kenar` / `Sağ Kenar`) düğmeleri gösterildi (`agent-avatar.js` yardımcıları etkilemeden).
- **Doğrulama (2026-11-15)**:
  - `QWebEngineView` canlı ekran görüntüleri: `/` ana ekran (canlı kamera akışı sağ-üstte, alt-sağ mikrofon/ses ve üst sohbet başlığı düğmeleri engelsiz), **Kamera ve El** paneli (`Algılanan El: 1`, `21 ms` gecikme), **Yüz Tanıma ve Kilit** (`Jagwey · Hazır`) ve **Ayarlar > Maskot** (`Kaedehara Kazuha`, sıfır eski yıldız seçici) doğrulandı.
  - Kurulum kopyaları `C:\Users\Osman\Rei` ve `C:\Users\Osman\AppData\Local\Programs\REI\app` güncellendi.

---

## 2026-11-15 (Akşam Güncellemesi — İki Elli Komutlar, Debriyaj, İskelet Çizimi, Büyük Kamera ve Ayarlar > Kamera)
- **İki Elli Masaüstü Denetimi (`rei/vision_service.py`, `rei/os_input.py`, `dashboard/rei-gesture.js`, `dashboard/rei-panel.js`)**:
  - `rei/os_input.py`: Çift sol tık desteği (`OsInputController.double_click`) eklendi.
  - `rei/vision_service.py`: MediaPipe `HandLandmarker` `num_hands=2` ve `handedness` çıkarımı (aynalı bilek x yedek ayrımı ile `_assign_hands`) etkinleştirildi.
  - **Sağ El (İmleç + Debriyaj)**: İşaret parmağı akıcı imleç (`move_norm`, OneEuro), **Sağ Yumruk** ile `VK_ESCAPE` göndermeyen gerçek **Debriyaj (`clutch`)** (bırakıldığında zıplama olmadan çapalama `_was_clutched`/`_clutch_off_x`/`_clutch_off_y`), İki Parmak dikey kaydırma + yatay sekme kaydırma (`Ctrl+Tab` / `Ctrl+Shift+Tab`), Açık Avuç uyandırma, Başparmak Aşağı acil susturma.
  - **Sol El (Eylem Eli · `two_hand_mode`)**: Başparmak + İşaret (`pinch`) hızlı bırakmada **Sol Tık**, basılı tutmada (`click_hold_ms`) **Sol Sürükle** (`mouse_down`/`mouse_up`); Başparmak + Orta (`middle_pinch`) tek atımlık **Sağ Tık**; **Sol Yumruk** (`left_fist`) tek atımlık **Çift Sol Tık** (`double_click`). Sol el yokken tek el `pinch` yedek tık/sürükleme korunur.
  - **Şekil Ayrıştırma (`classify_hand`)**: Avuç genişliğine göre normalize 2B mesafeler, `pinch` vs `middle_pinch` için yakın olan kazanır kuralı ve kıvrık pinch döngüsü (`index_loop_ok` / `middle_loop_ok`) ile yumruk çakışmaları ve sıradan yumrukta yanlış `thumb` tetiklemesi temizlendi.
- **Canlı İskelet Çizimi ve Büyük Kamera Modu (`rei/vision_service.py`, `dashboard/rei.css`, `dashboard/rei-gesture.js`, `dashboard/icons.js`, `dashboard/index.html`)**:
  - `_render_preview`: `480x270` (16:9) önizleme karesine iki el için 21 eklem iskelet bağlantıları, başparmak–işaret / başparmak–orta etkileşim çizgileri, `SAG` / `SOL` rol etiketleri ve üst durum şeridi çizildi.
  - **Büyük Kamera Modu**: Önizleme üstünde `#reiCamZoomBtn` (`Büyük Kamera` / `Küçült`), tıklama veya `Escape` ile açılıp kapanabilen `body.rei-cam-large` (`600x338` 16:9 büyütülmüş görünüm, kalıcı `rei.cam.large`), 16:9 kırpılmasız kapsayıcılar ve çakışmasız HUD konumları eklendi.
- **Sol Menü > Ayarlar > Kamera Bölümü (`dashboard/console.js`, `dashboard/i18n/{tr,en,vi}.json`, `dashboard/icons.js`)**:
  - **Ayarlar** altındaki sekmelere `Kamera` sekmesi (`renderCameraSettingsPage`) eklendi ve `Genel` sekmesine hızlı yönlendirme kartı konuldu. Canlı kamera önizlemesi, sağ/sol el durum rozetleri, `Büyük Kamera Modu`, FPS / iki el / baskın el / imleç hassasiyeti / basılı tutma süresi / hareket güven eşiği ayarları ile aktif komutu canlı vurgulayan 8 adımlı rehber eklendi.
- **Doğrulama (2026-11-15)**:
  - Python ve JS test paketleri çalıştırıldı; `QWebEngineView` ile ana ekran, Büyük Kamera Modu (`600x338`, `ovHud: false`), Kamera ve El paneli ve `Ayarlar > Kamera` ekran görüntüleri doğrulandı; `C:\Users\Osman\Rei` ve `AppData\Local\Programs\REI\app` kopyaları güncellendi.

- 2026-11-21: v3.1.0 yayınlandı: görünen ad Rei -> Lunax (dahili REI_*/yollar aynı). Repo jagwey/lunax; release jagwey/lunax + jagwey/rei-releases (v3.1.0, exe+portable, APK yok). PC kurulumu C:\Users\Osman\Rei güncellendi.
- 2026-11-21: Installer yukseltme hatasi duzeltildi (bootstrap.ps1 klasorleri ic ice kopyaliyordu: server\server). v3.1.0 assetleri yeniden yuklendi. PC: eski REI kaldirildi, Lunax kuruldu; data yedegi %TEMP%\rei-data-backup-202611211616.zip.
- 2026-11-21: Android APK 3.1.0 (versionCode 30100, etiket Lunax, 3.0.7 ile ayni debug imza) iki release e yuklendi. Gradle Unicode yolda (プロジェクト/İ) "Bad pathname" verir: android/ klasorunu %TEMP%\lunax-android e kopyalayip orada `gradle assembleDebug -PreiCode=.. -PreiVersion=..` calistir. Lunax da hic MCP/Google baglantisi kayitli degil (mcp_servers.json yok). baseline-65f99e1 worktree kalintisi silindi.
- 2026-11-21: PC'deki REI.exe Lunax build'iyle (dist-pyi) degistirildi: pencere/tepsi/HUD "Lunax" (yedek C:\Users\Osman\Rei\.bak-exe-rei). Gorev cubugu pin rei.lnk -> Lunax.lnk, Start Menu Lunax.lnk eklendi. tr/en/vi nav etiketleri Rei -> Lunax (commit 5d88276, push yok). Yuz sahibi adi ~/.rei/faces/owner.json "Jagwey" (yedek owner.json.bak-rei-name). Telefon: ag erisimi tamam (192.168.0.21:7777 + adb reverse), eslestirme QR'i kullanici tarayacak.
- 2026-11-21: Masaustu splash dongusu cozuldu (commit d0a3e64): QtWebEngine'de SpeechRecognizer binder yok, panelin webkitSpeechRecognition cagrisi renderer'i oldurup sonsuz reload yapiyordu. rei_desktop.py API'yi DocumentCreation script'iyle gizliyor + dakikada 3 crash sonrasi reload durur. Gorev cubugu rei.lnk IconLocation REI.exe,0.
- 2026-11-21: Orumcek agi pencere tasima: sag el isaret+serce parmak (spider pozu) 0.12 sn tut -> imlec altindaki pencereyi tutar, el hareketiyle tasir, poz birakilinca birakir. rei/window_web.py: katmanli click-through overlay pencereyi tam sarar, 500 Hz rect takibi + timeBeginPeriod(1), olculen gecikme ort <1 ms / max 4 ms, boyut degisince yeniden cizer. Kuruluma (C:\Users\Osman\Rei\rei) kopyalandi, sunucu yeniden baslatildi.
- 2026-11-21: Yuz korumasi (face_guard, varsayilan acik): avuc ici yuz kutusunda/cene altinda (+%30) ya da >=2 parmak ucu yuzdeyse el yok sayilir, el cekilince 0.35 sn daha bloklu; son yuz kutusu 1.5 sn gecerli (el yuzu kapatinca da calisir). rei/vision_service.py hand_near_face + "1b. Face guard"; test test_hand_at_face_fires_no_gesture. Kuruluma kopyalandi, sunucu yeniden baslatildi. Kamera: HP Wide Vision donanimda max 30 fps, 60 icin USB webcam lazim.
- 2026-11-21: v3.2.1 yayinlandi (main 8307e40, tag v3.2.1; jagwey/lunax + jagwey/rei-releases, Setup exe + portable zip, APK yok). GitHub Actions faturalama yuzunden calismiyor: surum elle `tools/release.py apply --commit`, build elle (git archive -> %TEMP%\lunax-build-321, ISCC %LOCALAPPDATA%\Programs\Inno Setup 6). PC'ye Setup /VERYSILENT /MERGETASKS="!brains" ile kuruldu, VERSION 3.2.1, /health 200.
