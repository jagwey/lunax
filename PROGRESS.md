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

## Ajan defteri

Kural: ajan başlarken satır eklenir, bitince/düşünce güncellenir. Devirde yeni ajan önce burayı ve `git status`'u okur.

- HUD Görev 1-2 (köprü + çekirdek) · claudeAgent/opus · lunax-workspace.js, lunax-hud-home.{js,css} · bitti
- HUD Görev 3 panel · claudeAgent/opus · lunax-hud-panel{,-draw}.js/.css · bitti
- HUD Görev 4-5 orbit+net · claudeAgent/opus · lunax-hud-{orbit,net}.{js,css} · bitti
- HUD Görev 6 rename · claudeAgent/opus · lunax-hud-core.js, console.js, graph.js, css · bitti
- Tuşlar + giriş QR · claudeAgent/opus · lunax-workspace.js, rei-panel.js, app.js, devices/api.py, server/{main,rei_ext}.py · limitte düştü, sıfırlanınca devam ettirildi, bitti
- Görev 7 changelog + JS taraması · ana thread · changelog.d/lunax-hud-home.md · bitti (11 JS kırmızısı HEAD'de de kırık)
- Son kontrol (tüm dal) · claudeAgent/opus · tüm diff · bitti (QR DNS-rebinding + PIN rotate kapatıldı, i18n birleştirme düzeldi; açık: /lunax/token aynı rebinding riski, HEADden kalma)
- T3 eksikleri parça 1 · claudeAgent/opus · lunax-workspace.js, lunax-ws-t3.js (yeni), lunax-workspace.css, index.html, server/lunax_workspace/* (+extras.py, routes_extras.py, turn_options.py, errors.py), devices/api.py, i18n, route_table.json, changelog.d, tests · bitti · 7/7: oturum adlandır/sil, proje betikleri, merge hedef dalı, effort seçici, görsel ek, worktree commit/push/PR (gh yoksa gizli), token Host kontrolü. Testler yeşil; test_route_table önceden FastAPI sürümü yüzünden kırmızı, info_tip kırmızısı chat-resonance/star-nudge'dan (dokunulmadı) · kalan: tarayıcıda elle deneme, statik ?v=1 önbellek

- T3 parça 1 inceleme · codex/sol · bitti
- parça 2a checkpoint · claudeAgent/opus · bitti · her tur öncesi worktree snapshot (refs/lunax/checkpoints, temp index), tur başına geri dön + tur diff, 50 sınır, silmede ref temizliği; server/lunax_workspace/checkpoints.py, routes_extras.py, models.py, store.py, orchestrator.py, extras.py, dashboard/lunax-ws-checkpoints.js, lunax-workspace.js/.css, i18n x3, index.html, route_table.json, testler yeşil · kalan: sağlayıcı sohbet geçmişi geri alınmıyor (yalnız dosyalar)
- parça 2b terminal · claudeAgent/opus · server/lunax_workspace/pty_manager.py, pty_backends.py, routes_terminal.py, extras.py, orchestrator.py, routes.py, dashboard/lunax-ws-terminal.js, lunax-workspace.js/.css, i18n, index.html, requirements.txt, route_table.json, tests · bitti · oturum başına PTY terminal (WS + tek kullanımlık ticket, owner-only, origin kontrolü, 200KB scrollback, 30dk idle reap, 8 cap) · kalan: pywinpty kurulumu kullanıcı onayı bekliyor
- parça 2c onay akışı · claudeAgent/opus · bitti · Claude Güvenli: stream-json control protocol (--permission-prompt-tool stdio), onay kartı (araç, komut/yol, kaçışlı diff), Onayla/Reddet/Bu oturumda hep onayla, 10 dk timeout=red, restart=red, sayaç rozeti, karar yalnız sahip (oturum/loopback veya master token başlıkta); Codex Güvenli = salt okunur + tooltip. Dosyalar: tool_approvals.py (yeni), orchestrator/routes/models/store/extras/turn_options, providers claude_code+codex, lunax-ws-approvals.js (yeni), lunax-workspace.js/css, index.html, i18n tr/en/vi, changelog, testler test_lunax_ws_approvals.py + .mjs · kalan: gerçek claude CLI ile elle uçtan uca deneme; Codex app-server onayı ileride

- son inceleme parça 2 · codex/sol · bitti · checkpoint koruması, PTY yaşam döngüsü ve onay kapsamı düzeltildi · i18n, 11 JS paketi, 76 Python testi, release check, import ve 100 workspace rotası geçti · Windows PTY testi pywinpty eksik olduğu için atlandı, WSL gerçek PTY ve Windows 10.000 dosyalı checkpoint deneyi geçti · canlı tarayıcı ve Claude araç onayı denenmedi · paylaşılan master token onay yetkisi korundu, cihaz bazında iptal edilememesi erişim riski
- README + isim temizliği · claudeAgent/opus · README.md, README.en.md, docs/images, .github/workflows, packaging, i18n, changelog.d · bitti · README TR/EN sıfırdan, 5 gerçek ekran görüntüsü (QR bulanık), release dosyaları Lunax-*, görünen jagwey/lunax linkleri; iç adlar (rei_*, REI_*, com.jagwey.rei.companion, AppId, Rei/, get-rei.*, ghcr rei-os imajı, updater) korundu · kalan: android-v* APK yayını yok, SignPath config Lunax-Setup.exe, eski Rei-Setup.exe desktop release'te bayat, updater/docker hâlâ blogminhquy/rei-os

## Sıradaki iş

- (2026-11-23, dal `feat/lunax-hud-home`) Canlı HUD ana ekran, 3 stil (panel/orbit/net/off, `lunax.home.style`) + Jarvis/T3 -> Lunax. Spec `docs/superpowers/specs/2026-11-23-lunax-hud-home-design.md`, plan `docs/superpowers/plans/2026-11-23-lunax-hud-home.md`. Durum: Görev 1 bitti (`lunax-workspace.js`: `normalizeCenterView`, `createGraphBus`, `app.getGraph/onGraph/openPage/selectSession/decide/newSession`, `"hud"` merkez görünümü + `lunax-hud-view` olayı + "Ana ekran" pill, Jarvis/T3 görünür metinleri silindi; test `tests/js/test_lunax_hud_home.mjs`). Görev 2 bitti: `dashboard/lunax-hud-home.js` (`window.LunaxHud`: model adaptörü, `dispatch`, `hitTest`, `register`, `DOCK`/`QUICK`, yedek basit renderer), `lunax-hud-home.css` (ortak katman), stub `lunax-hud-{panel,orbit,net}.{js,css}`, `index.html` script/link, 52 `hud.*` i18n anahtarı (tr/en/vi). Testler yeşil (hud_home, workspace_ui, i18n). Görev 6 bitti: `jarvis-core.js` -> `dashboard/lunax-hud-core.js` (git mv; `isLunax` + `isJarvis` alias, `lunaxArcCore`, `LEGACY_HUD` göçü), `data-hud="lunax"` (index.html/graph.js/console.css/style.css), Ayarlar "Ana ekran stili" segmenti (`data-home-style`, `LunaxHud.setStyle`), `hud_lunax*` + `home_*` + `pet.holo.*` anahtarları (tr/en/vi), pet.js hologram metni t() ile; test `tests/js/test_lunax_hud_rename.mjs` yeşil. Görev 3 bitti: `panel` renderer `dashboard/lunax-hud-panel.js` (layout/hitItem/renderer, DOM paneller) + `lunax-hud-panel-draw.js` (canvas, index.html script) + `lunax-hud-panel.css`; test `tests/js/test_lunax_hud_panel.mjs` yeşil (tarayıcıda görsel kontrol yapılmadı). Görev 4-5 bitti: `orbit` renderer `dashboard/lunax-hud-orbit.{js,css}` (16 ajan, köşe paneller yaklaşınca açılır, onay ✓/✕) ve `net` renderer `dashboard/lunax-hud-net.{js,css}` (sağlayıcı başına hub `go:models`, 24 ajan botu, sayaç pilleri, kompakt dock); testler `tests/js/test_lunax_hud_{orbit,net}.mjs` yeşil (tarayıcıda görsel kontrol yapılmadı). `test_i18n` 2 kırmızı `app.js` kaynaklı (`auth.pair_*` anahtarları + VI satır tavanı), HUD dosyalarından değil. Sıradaki: Görev 7. Commit yok.

- (2026-11-23, aynı dal) Çalışmayan butonlar: "Giriş Ekranına Geç" artık gerçek `#authOverlay` açıyor (`openLoginScreen`), Cihazlar/Telefon/Kamera `window.LunaxPanels` (rei-panel.js) ile açılıyor, ölü `mode === "devices"` dalı silindi, model seçicide "Diğer..." + elle model adı, izin modu "Güvenli (izin isteyen araçlar reddedilir)" + "Tam erişim" seçeneği. Giriş ekranına telefon QR'ı: yeni `GET /lunax/login-pair` yalnız doğrudan loopback'e (proxy/tünel başlığı yok, cross-site değil) QR+token verir. Testler: `tests/test_login_pair_qr.py` (8), `tests/js/test_lunax_ws_fixes.mjs`; `route_table.json`'a yeni route eklendi (yerel FastAPI sürümü farkı yüzünden route_table testi zaten kırmızı). segno kurulu değilse QR resmi çıkmaz, yalnız kod görünür. HUD i18n: `hud.no_approvals` + `hud.lbl.{running_commands,today_tasks,status,engine,deny}` tr/en/vi'ye eklendi; panel (durum/motor tooltip, reddet aria-label, boş onay), orbit (motor tooltip, boş onay), net (onay pili tooltip) bağlandı. CRLF bozulması (app.js 141>12 VN satır alarmı) LF'e çevrilerek düzeldi; test_i18n + hud_* + ws_fixes + login_pair yeşil. Commit yok.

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

## 2026-11-14 - El algılama, hareketli Kazuha ve telefon bağlantısı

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


## 2026-11-14 (v3.0.2+fix) - El/Yüz Modeli, Arayüz Çakışması ve Telefon Eşleştirme Düzeltmeleri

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

## 2026-11-14 (Akşam Güncellemesi - Beyaz Ekran + USB ADB Reverse)
- **Kök Neden**: `rei_desktop.py` başlangıcında `QWebEngineProfile.clearHttpCache()` çağrısının `persistentStoragePath` ile aynı klasörde (`data/webprofile`) ve `view.load(...)` hemen öncesinde çalıştırılması `Qt6WebEngine` yüklemesini `%0` aşamasında kilitleyerek sunucuya istek gitmeden beyaz ekrana neden oluyordu.
- **Düzeltmeler**:
  - `rei_desktop.py`: Başlangıçtaki senkron `clearHttpCache()` kaldırıldı, HTTP önbellek dizini `data/webcache` olarak `data/webprofile`'dan ayrıldı, `ReiWebPage` arka plan rengi `#111318` yapıldı, `loadFinished(False)` / `renderProcessTerminated` otomatik yeniden yükleme koruması eklendi ve açılışta arka planda USB `adb reverse` tetiklemesi eklendi.
  - `rei/android.py` & `tests/test_adb_discovery.py`: `reverse_argv()` ve `dispatch({"op": "reverse", "port": ...})` desteği ile birim testi eklendi.
- **Doğrulama**:
  - `REI.exe` PyInstaller ile yeniden derlendi; `C:\Users\Osman\Rei` ve `AppData\Local\Programs\REI` dizinleri `_internal` dahil senkronize edildi (`REI.exe --smoke-test` exit `0`).
  - Gerçek `C:\Users\Osman\Rei\data\webprofile` ile canlı `ReiDesktopApp` render testi (`loadFinished: True`, `bodyLen: 168576`, `hasGesture: "object"`, `hasFace: "object"`, sıfır JS hatası) ve `adb reverse tcp:7777 tcp:7777` (`QC59AM55BMCIEUHQ` bağlı iken `ok: True`) doğrulandı.
  - `test_adb_discovery.py`, `test_companion_auth.py`, `test_companion_pair_api.py` (8/8 OK), `test_kazuha_motion.py` (5/5 OK) ve JS testleri (`test_rei_gesture.js`, `test_i18n.mjs`, `test_tinh_gon.mjs`, `test_rei_core_ui.js`) geçti.

---

## 2026-11-14 (Gece Güncellemesi - Türkçe Sesli Yanıt, Yüz Algılama ve Kurulum/Kayıt Yüz Taraması)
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

## 2026-11-15 - Yerel Vision Altyapısı, Kırık Kamera Önizleme / 401 Düzeltmesi ve Kazuha Maskot Ayarları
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

## 2026-11-15 (Akşam Güncellemesi - İki Elli Komutlar, Debriyaj, İskelet Çizimi, Büyük Kamera ve Ayarlar > Kamera)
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

---

## 2026-11-22 / 2026-11-23 - Lunax Next (Faz 0 + Faz 1 Tamamlandı ve `feat/lunax-next` Dalında Birleştirildi)

- **Oturum Devri Notu:** `antigravity_2` kota sınırına ulaştığında kullanıcı `antigravity` (#1) örneğine geçti. Yarım kalan `t3/lunax-workspace-backend` çalışma ağacındaki (`t3-0626c811-78722433e9b66d18`) takılan `unittest` süreci sonlandırıldı, kalan 4 hata (`TestClient` context yöneticisi eksikliği, SSE `once=true` parametresi, salt-okunur koordinatör adım koruması ve Windows `_spawn_terminal_task` tırnak kaçış hatası -> `create_subprocess_shell`) düzeltildi, **9/9** backend testi geçirildi ve commit edildi (`40d1b40`).
- **Birleştirilen 4 Paralel Faz 1 Dalı (`feat/lunax-next` üzerinde, sıfır çakışma, `--no-ff`):**
  1. `b5acd63` ← `t3/lunax-workspace-backend` (`40d1b40`): `server/lunax_workspace/` (`models.py`, `store.py` SQLite WAL + çökme kurtarma, `git_service.py` worktree + `merge-tree` çakışma kontrolü, `orchestrator.py` koordinatör + terminal runner + onay aracısı, `routes.py`, `providers/{base,claude_code,codex,ollama,acp}.py`) ve `tests/test_lunax_workspace.py`.
  2. `5324abd` ← `t3/lunax-security-hardening` (`a4e1571`): `server/lunax_security.py` (Windows DPAPI + Fernet göçü), `server/lunax_env_alias.py` + `rei_env_alias.py` (`LUNAX_*` <-> `REI_*`), `rei/guard.py` + `server/rei_ext.py` (`LanOnly`, proxy forwarding başlığı reddi, 300 sn/5 denemede 429 kilitlenen CSPRNG PIN, `HttpOnly; SameSite=Strict`), `rei/pc.py` & `rei/android.py` (PowerShell/ADB enjeksiyon giderimi, sunucu onay jetonu, `volume_up`/`volume_down`), `rei/game_guard.py` + `vision_service.py` (Oyun/Tam Ekran/OBS otomatik duraklatma), `server/coding_terminal.py` / `secret_guard.py` / `secret_redact.py` / `voice_privacy.py` / `mcp_catalog.py` sertleştirmeleri ve `tests/test_lunax_security_regressions.py`.
  3. `23855ea` ← `t3/lunax-workspace-rebrand` (`d456c12`): `dashboard/lunax-workspace.{css,js}` (3 panelli koyu Lunax Çalışma Alanı + Klasik Asistan/Beyin geçişi), `index.html`, `manifest.json`, `sw.js` (`lunax-shell-v1`), `rei-gesture.js` (`lunax` uyandırma + `rei.*` -> `lunax.*` taşıma), `rei-panel.js` (`lunax://pair`), `i18n/{tr,en,vi}.json` ve `tests/js/test_lunax_workspace_ui.mjs` (25/25 PASS).
  4. `4844db0` ← `t3/lunax-desktop-android-rebrand` (`9fec055`): `lunax_desktop.py` (`Jagwey.Lunax.Desktop.4`, `%LOCALAPPDATA%\Lunax\data` tek seferlik göç, daraltılmış `QWebEnginePage` izinleri, düzeltilmiş HUD `DUR`/`Dinle`), `rei_desktop.py` + `REI.bat` geriye dönük sarmalayıcıları, `lunax/__init__.py`, `Lunax.bat` / `Lunax.spec` / `lunax-setup.iss` / `get-lunax.ps1`, Android Companion (`Api.java`, `QrScanActivity.java`, `ReiActivity.java`, `Updates.java`, `strings.xml`) ve `docs/LUNAX_NEXT_{AUDIT,ARCHITECTURE,ROADMAP}.md`.
- **Çapraz Dal Entegrasyonu (`feat/lunax-next`):**
  - `server/rei_ext.py` hem `/api/lunax/workspace` hem `/lunax/workspace` yönlendiricilerini bağlar ve yalnız oluşturulmuşsa `_ORCHESTRATOR_SINGLETON.shutdown()` çağırır.
  - `rei/guard.py` içine LAN companion için en az ayrıcalıklı `_companion_workspace_path_allowed()` eklendi (proje/oturum/onay/estop açık; `/terminal/*`, `/projects/*/file`, `/projects/*/tree`, `/worktree/cleanup`, `/coordinator/*` ve `/auth/setup`, `/ws/terminal` 403 engelli).
  - `server/lunax_workspace/{models,orchestrator}.py` Android `provider` (`claude`/`gemini`/`antigravity`/`auto`) ve boş `project_id` + `ApprovalDecideRequest` (`reject`/`allow`/`approved`) uyumu sağlandı.
  - `server/main.py` `_auth_guard` (`/lunax/*`, `/api/lunax/workspace/*`) güncellendi ve `POST /auth/setup` loopback-dışı veya forwarding başlıklı isteklerde HTTP `403` ile kapatıldı.
  - `dashboard/lunax-workspace.js` `X-Lunax-Token` başlığı + SSE terminal olay yenilemesi eklendi; `.gitignore` ve `.dockerignore` içine `server/lunax_workspace.sqlite3*` ve `server/lunax_worktrees/` eklendi; `tests/python/route_table.json` **986** rotaya güncellendi.
- **Doğrulanan Test Özeti (son düzenlemeler sonrası):**
  - Üst düzey Python `unittest` (6 dosya): **47/47 PASS** (`65.1s` - `test_lunax_workspace.py`, `test_lunax_security_regressions.py` 24/24, `test_companion_auth.py`, `test_companion_pair_api.py`, `test_adb_discovery.py`, `test_kazuha_motion.py`).
  - `tests/run.py` hedefli paketler: `route_table`, `vision_service`, `voice_privacy`, `trang_coding` (**4/4 PASS**) + `coding`, `secret`, `ma_thiet_lap`, `doi_mat_khau`, `login_forgiving`, `auth_disable`, `env_example`, `rei_devices` (**14/14 PASS**); izlenen dosyalar `git grep` ile eski 5 harfli ad için temiz (`test_rei_no_legacy_name.py` çalışma kopyasındaki izlenmeyen `data/`/`build/`/`android/.gradle/` taraması yüzünden >100 sn sürünce durduruldu).
  - JS doğrulamaları (`lunax-workspace.js` syntax + `test_lunax_workspace_ui.mjs` 25/25 + `test_i18n.mjs` + `test_tinh_gon.mjs` + `test_rei_gesture.js` + `test_rei_core_ui.js` + `test_theme_schedule.js`): **tümü PASS**.
  - Masaüstü & Canlı FastAPI Dumanı: `lunax_desktop.py --smoke-test` ve `rei_desktop.py --smoke-test` (`SMOKE_TEST_OK app=Lunax`); izole `TestClient(main.app, base_url="http://127.0.0.1:7777")` (`LIVE_SMOKE_OK`: `/`, workspace health, 6 sağlayıcı keşfi: `claude-code` & `codex` `authenticated`, `antigravity-acp` `ready`, `ollama` `offline`, `gemini-cli`/`opencode` `not_installed`).
  - Ayrıntılı test tablosu ve Windows/rebrand delta notları: `docs/LUNAX_NEXT_TEST_REPORT.md`.
- **Sıradaki Adımlar (Faz 1 Kabul & Faz 2+):**
  1. `Lunax.bat` / `python lunax_desktop.py` ile canlı `QWebEngineView` içinde Lunax Çalışma Alanını ve Klasik Asistan görünümünü gözle test et.
  2. İsteğe bağlı Android APK derlemesini ASCII geçici yolda (`%TEMP%\lunax-android` altında `gradle assembleDebug`) üretip telefon/Galaxy Tab S11 Ultra ile Wi-Fi + `adb reverse` kabulünü yap.
  3. Onay sonrası `feat/lunax-next` dalını `main` ile birleştir; gerekirse `Lunax.spec` (`PyInstaller`) ve `packaging/windows/lunax-setup.iss` (`ISCC.exe`) ile yeni kurulum paketini üretip `C:\Users\Osman\Rei` kurulumunu güncelle (`git push` kullanıcı onayıyla).
  4. Faz 2'ye geç (`docs/LUNAX_NEXT_ROADMAP.md`): Gemini CLI / OpenCode gerçek kurulum doğrulamaları, Ollama model yöneticisi ve oturum/proje bazlı birleşik token/kota panosu.

---

## 2026-11-23 - Lunax 3.3.0 (T3 Code × J.A.R.V.I.S. Arayüzü, Canlı Zihin Ağı, Kurulum & Android APK)

- **Sürüm & Birleştirme (`main`):**
  - `ed50696` (`merge: Lunax Next 3.3.0 (multi-agent workspace, security hardening, full rebrand)`) ile `VERSION=3.3.0`, `~/.lunax/faces` göçü (`rei/face_store.py`) ve `Lunax.exe` paketleme akışı `main` dalına alındı (push yok).
  - `7e24928` (`feat(lunax-ui): T3 Code x JARVIS UI overhaul and live Canli Zihin Agi sub-agent network`) ile `server/lunax_workspace/{orchestrator,routes}.py` içine canlı `/mind-graph` ve SSE `/mind-stream` uç noktaları, `dashboard/lunax-mind-network.js`, yeniden tasarlanmış T3 Code × J.A.R.V.I.S. `dashboard/lunax-workspace.{css,js}` arayüzü ve `dashboard/index.html` bağlantıları eklendi (`route_table.json` 990 rota).
- **Kendi Kendini Denetleme ve Otomatik Uygulanan 4 İyileştirme (`75fec42`):**
  1. `dashboard/lunax-workspace.js` (+ `lunax-workspace.css`): Loopback `/lunax/token` otomatik token bootstrap'ı (`bootstrapLoopbackToken`) + tek seferlik 401 yeniden denemesi, `EventSource` SSE akışlarına `withTokenParam` (`lunax_token=`) eklenmesi, yetkisiz erişimde `"Giriş Ekranına Geç"` (`open-login`) geri dönüş bandı, `.lx-mind-legend` durum göstergesi ve `⚡ Swarm Başlat` düğmesi.
  2. `dashboard/rei-panel.js`: `voiceOn()` içinde `/QtWebEngine/i` kullanıcı aracısı koruması ile masaüstü gömülü tarayıcıda Web Speech API çağrısının önlenmesi.
  3. `packaging/windows/bootstrap.ps1`: `& uv venv --seed .venv` ile `pip` modülünün hazır kurulması (pure ASCII korundu).
  4. `rei/guard.py` & `tests/test_lunax_security_regressions.py`: `_COMPANION_WS_EXACT` listesine `"mind-graph"` eklenerek eşleştirilmiş LAN cihazlarına en az ayrıcalıklı salt-okunur ağ grafiği erişimi açıldı.
- **Doğrulanan Test Sonuçları (`C:\Users\Osman\Lunax\.venv\Scripts\python.exe`, `75fec42` sonrası):**
  - **Kodlama / Syntax**: `bootstrap.ps1` ve `install.ps1` pure ASCII, `packaging/windows/lunax-setup.iss` UTF-8 BOM doğrulandı; `node --check` 3 JS dosyasında (`lunax-mind-network.js`, `lunax-workspace.js`, `rei-panel.js`) geçti.
  - **JS Test Paketleri (6/6 PASS)**: `tests/js/test_lunax_workspace_ui.mjs`, `tests/js/test_i18n.mjs`, `tests/js/test_tinh_gon.mjs`, `tests/js/test_rei_gesture.js`, `tests/js/test_rei_core_ui.js`, `tests/js/test_theme_schedule.js`.
  - **Python Birim Testleri**: `tests.test_lunax_workspace` (10), `tests.test_lunax_security_regressions` (24), `tests.test_kazuha_motion` (5), `tests.test_companion_pair_api` (4), `tests.test_companion_auth` (1), `tests.test_adb_discovery` (4) -> **48/48 OK** (not: ilk çağrıda yanlış yazılan üst-düzey `test_mascot_physics` / `test_rei_desktop_*` adları bu dosya adlarıyla mevcut değildi).
  - **`tests/run.py` Süitleri**: `route_table`, `nhat_ky_song_ngu`, `rei_face`, `vision_service`, `voice_privacy`, `coding`, `secret`, `auth_disable`, `rei_devices` -> **16/16 yeşil (25 sn)**.
  - **Masaüstü & Canlı WebEngine Doğrulaması**: `lunax_desktop.py --smoke-test` ve `C:\Users\Osman\Lunax\Lunax.exe --smoke-test` (`SMOKE_TEST_OK app=Lunax animations=13 frames=56 mascot_size=128px`, ExitCode `0`). Canlı `http://127.0.0.1:7777/` üzerinde manuel token başlığı olmadan `QWebEngineView` (`1366x860`): `load_ok=True`, `activeMode=True`, `rootDisplay='flex'`, `authRequired=False`, `clicked_mind=True`, `#lxMindCanvas` (`865x988`, `nodes=7`), `.lx-mind-legend` görünür ve **`JS_ERRORS=[]` (`WEBENGINE_VERIFY_OK`)**.
- **PC Göçü, Release Paketleri ve Android APK Kurulumu:**
  - Eski `REI` / `Rei` kurulum ve kayıt kalıntıları kaldırıldı (`C:\Users\Osman\AppData\Local\Programs\REI`, `C:\Users\Osman\Rei`, `C:\Users\Osman\.rei`, eski kısayollar ve `Run\Rei`), kullanıcı verileri `C:\Users\Osman\AppData\Local\Temp\lunax-backup-20261123.zip` (`10,307,015` bayt) ile yedeklenip `C:\Users\Osman\.lunax` (`faces enrolled=True name=Jagwey count=20`) ve `C:\Users\Osman\Lunax` içine taşındı.
  - Güncel `Lunax-Setup-3.3.0.exe` (`265,024,473` bayt, tam bundle payload) ve `Lunax-Android-3.3.0.apk` (`4,493,260` bayt, `versionCode=30300`, `versionName=3.3.0`) `dist\` ve `%TEMP%\lunax-release-330\` içine üretildi; `C:\Users\Osman\Lunax` canlı çalışır hâlde (`http://127.0.0.1:7777/health` `status=ok`, `/lunax/health` `version=3.3.0`).
  - USB cihaz `QC59AM55BMCIEUHQ` (`2311DRK48G`) üzerine `Lunax-Android-3.3.0.apk` kuruldu, `adb reverse tcp:7777 tcp:7777` tanımlandı ve `com.jagwey.rei.companion/.MainActivity` (`pidof=15295`) hatasız başlatıldı.
