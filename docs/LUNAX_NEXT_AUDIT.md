# Lunax Next — Faz 0 Teknik Denetim Raporu (Audit)

**Belge Sürümü:** 1.0 (Faz 0 Baz Çizgisi)  
**Hedef Ürün Adı:** **Lunax** (eski `REI` adlandırmasının tam yerini alır)  
**Denetlenen Depo Sürümü:** `3.2.1` (`VERSION` dosyası, git commit `2bd0293`)  
**Depo Adresleri:** `https://github.com/jagwey/lunax.git` (özel, MIT Lisansı) · `https://github.com/jagwey/rei-releases` (herkese açık sürüm çıktıları)  
**Doğrulama Ortamı:** Windows 10/11, Python `.venv`: `C:\Users\Osman\Rei\.venv\Scripts\python.exe`

---

## 1. Yönetici Özeti

Bu rapor, **Lunax Next** (`v3.3.0-dev`) dönüşümü öncesinde mevcut `3.2.1` kod tabanının gerçek durumunu, kurulu yerel araç zincirini, dış referansların lisans sınırlarını, doğrulanmış baz test sonuçlarını, güvenlik/gizlilik açıklarını ve geriye dönük sıfır veri kaybı ile **REI -> Lunax** yeniden adlandırma matrisini belgelemektedir.

Bu raporda yer alan tüm sürüm numaraları, yol bilgileri, test sayıları ve lisans sınıflandırmaları doğrudan depo dosyaları ve yerel komut çıktıları üzerinden doğrulanmıştır; doğrulanamayan hiçbir bileşen "çalışıyor" olarak işaretlenmemiştir.

---

## 2. Kod Tabanı ve Modül Envanteri

| Alan / Dizin | Mevcut Yapı | Teknik Gözlemler |
|---|---|---|
| **Sunucu Çekirdeği (`server/`)** | FastAPI + Uvicorn arka ucu (`server/main.py` ~20.000 satır monolit + 160+ yardımcı modül) | Motor yönlendirici, MCP Hub (`mcp_hub.py`), İkinci Beyin (`brains/`), Kanban/Zamanlayıcı (`tasks.py`, `reminders.py`), ses hattı (`voice_*.py`), PTY kodlama terminali (`coding_terminal.py`, `terminal.py`) mevcuttur. Monolit boyut nedeniyle yeni Çoklu-Ajan Çalışma Alanı modüler `server/lunax_workspace/` paketi olarak ayrıştırılmalıdır. |
| **Masaüstü Kabuğu (`lunax_desktop.py` / `rei_desktop.py`)** | `PySide6 + QWebEngineView + QSystemTrayIcon` + Kaedehara Kazuha / Hologram Çekirdek + Üst HUD | Chrome/Edge gerektirmeden yerel sunucuyu (`127.0.0.1:7777`) yönetir, 5 sn sağlık watchdog'u ve `Ctrl+Alt+Space` global kısayolunu sunar. Faz 0'da HUD `DUR` kimlik doğrulama hatası ve geniş `QWebEnginePage` izinleri tespit edilmiştir. |
| **Web Pano (`dashboard/`)** | Build adımı gerektirmeyen düz HTML/CSS/JS + `i18n/` (`tr`, `en`, `vi`) + MediaPipe WASM | Hafif ve yerel çalışır; el/yüz takibi, bilgi grafiği, sesli etkileşim ve maskot animasyonları mevcuttur. Çoklu-ajan çalışma alanı paneli eksiktir. |
| **Yerel Uzantılar (`rei/` & `lunax/`)** | `guard.py`, `pc.py`, `android.py`, `vision_service.py`, `face_store.py`, `os_input.py`, `wakeword.py`, `window_web.py` | Yerel PC kontrolü, ADB köprüsü, iki elli MediaPipe + OneEuro imleç/örümcek ağı pencere taşıma, ArcFace sahip kilidi ve yüz koruması (`face_guard`) içerir. `lunax/` paket ad alanı yönlendirmesi eklenmiştir. |
| **Cihaz & Donanım Köprüsü (`devices/`, `firmware/`)** | `state_bus.py`, `api.py`, `registry.py`, `arc_reactor.py`, `desk_robot.py`, ESP32-S3 `.ino` çizimleri | Yazılım simülatörleri (mock) ve durum otobüsü mevcuttur; fiziksel ESP32-S3 firmware'i CI'da derlenmez ve gerçek donanımda doğrulanmamıştır. |
| **Android Companion (`android/`)** | Native Java 17 Android uygulaması (AGP `8.5.2`, `compileSdk 35`, `minSdk 26`, CameraX + ZXing QR, Android KeyStore) | Programatik UI (`ReiActivity.java`), QR tarayıcı (`QrScanActivity.java`), şifreli jeton/geçmiş (`Api.java`), arka plan izleme (`MonitorService.java`). Faz 0'da sabit sürüm numarası (`3.0.7`), hatalı kamera telemetri anahtarı ve hacim (`volume`) op uyumsuzluğu tespit edilmiştir. |
| **Paketleme & Başlatıcılar (`packaging/`, kök betikler)** | PyInstaller `.spec`, Inno Setup 6 `.iss`, PowerShell / `.bat` / `.vbs` başlatıcılar, macOS `.dmg` betikleri | `Lunax.bat`, `Lunax.spec`, `lunax-setup.iss`, `get-lunax.ps1` ile tam Lunax markasına geçirilmiş; `REI.bat` ve `rei_desktop.py` geriye dönük uyumlu sarmalayıcıya dönüştürülmüştür. |

---

## 3. Özellik Olgunluk Matrisi

Her bileşen kesin olarak şu dört durumdan biriyle sınıflandırılmıştır: **`çalışıyor`** · **`kısmen çalışıyor`** · **`eksik`** · **`doğrulanamadı`**.

| Özellik / Alt Sistem | Durum | Kanıt ve Teknik Gerekçe |
|---|---|---|
| Native PySide6 masaüstü penceresi ve sistem tepsisi | `çalışıyor` | `QWebEngineView`, tek-örnek IPC, sistem tepsisi, `Ctrl+Alt+Space`, 5 sn watchdog ve Kazuha 13 animasyon / 56 kare `test_kazuha_motion.py` ile doğrulanmıştır. |
| Kazuha & Hologram Çekirdek masaüstü maskotu | `çalışıyor` | 5 aşamalı `Chihayaburu` zıplama fiziği, sürükleme/düşüş sınırları ve offscreen unittest'ler (`5/5 PASS`) doğrulanmıştır. |
| Masaüstü Üst HUD (`Panel` / `Dinle` / `DUR`) | `kısmen çalışıyor` | Arayüz ve telemetri çalışır; Faz 0'da `DUR` / `Dinle` düğmelerinin `REI_TOKEN` ortam değişkeni boşken `401` alıp hatayı sessizce yuttuğu tespit edilmiştir (bu dalda `lunax_desktop.py` içinde düzeltildi; genişletilmiş `/lunax/estop` sunucu ucu güvenlik dalında tamamlanıyor). |
| FastAPI sohbet sunucusu, İkinci Beyin ve MCP Hub | `çalışıyor` | `server/main.py`, SQLite+FTS5 oturum kaydı, `mcp_hub.py` yetki katmanı ve `tests/run.py coding` (`7/7 PASS`) aktiftir. |
| Çoklu-Ajan Çalışma Alanı (Proje, Worktree, Onay Kapısı) | `eksik` | `3.2.1` bazında tekil proje/worktree orkestrasyonu ve SQLite WAL olay akışı yoktur; Faz 1'de `server/lunax_workspace/` ile eklenmektedir. |
| Yerel CLI Motorları (Claude Code, Codex CLI) | `çalışıyor` | Bu makinede `claude 2.1.330` (Pro oturumu açık) ve `codex 0.171.0` (ChatGPT oturumu açık) kurulu ve erişilebilirdir. |
| Ollama yerel model yürütme | `kısmen çalışıyor` | İstemci `ollama 0.40.14` kurulu ancak arka plan servisi (`daemon`) Faz 0 taramasında çevrimdışıdır. |
| Antigravity CLI (`agy.EXE`) vs Antigravity ACP | `kısmen çalışıyor` | `agy.EXE` yerel olarak kuruludur; ancak T3 Code tarzı bağımsız `antigravity-acp` süreci PATH üzerinde kurulu değildir. |
| Gemini CLI & OpenCode entegrasyonu | `eksik` | Ne yerel PATH'te kurulu ne de aktif adaptör olarak bağlıdır (Faz 2 kapsamı). |
| Yerel Vision / İki Elli Kontrol & Yüz Kilidi | `kısmen çalışıyor` | MediaPipe Tasks + `OneEuroFilter` + `window_web.py` + ArcFace kodları ve birim testleri mevcut; canlı donanım kamera/ışık kabulü ve 60 FPS harici kamera doğrulaması yapılmamıştır (`HP Wide Vision` donanım sınırı 30 FPS). |
| Oyun / Tam Ekran / OBS Otomatik Koruması | `eksik` | `3.2.1` bazında tam ekran oyun veya OBS yayını algılayıp kamera/jest/maskotu duraklatan `game_guard` yoktur (güvenlik sertleştirme dalında eklenmektedir). |
| Android Companion Eşleştirme (QR / PIN / USB) | `kısmen çalışıyor` | Sunucu `/pair`, `/jobs`, `/status`, `/rei/state` uçları Python birim testleriyle (`14/14 PASS`) doğrulanmıştır; fiziksel Android cihazda canlı Wi-Fi/USB uçtan uca test ve APK derlemesi Unicode çalışma dizini (`Y.U.R.E.İ`) nedeniyle bu oturumda doğrulanmamıştır. |
| Android Companion Ses / Kamera Telemetri & Workspace | `kısmen çalışıyor` | Faz 0'da `privacy.camera` okuma hatası ve `volume_up`/`volume_down` sözleşme uyumsuzluğu tespit edilip bu dalda kodda düzeltildi; canlı cihaz testi henüz yapılmadı. |
| ESP32-S3 Arc Reactor & Masa Robotu Donanımı | `doğrulanamadı` | Mock cihazlar ve `firmware/` çizimleri depoda mevcuttur; fiziksel ESP32-S3 donanımı bağlı olmadığı için gerçek donanım doğrulaması yapılmamıştır. |
| İmzasız / İmzalı Otomatik Güncelleyici Doğrulaması | `kısmen çalışıyor` | Android `Updates.java` SHA-256 doğrulaması yapar; sunucu/masaüstü güncelleyici indirme bütünlüğü Faz 0'da yüksek öncelikli güvenlik açığı olarak işaretlenmiştir. |

---

## 4. Zorunlu GitHub Referansları ve Lisans Doğrulama Tablosu

Lunax Next mimarisi tasarlanırken aşağıdaki 7 dış referans depo erişilebilirlik ve lisans koşulları bakımından doğrulanmıştır:

| Depo | Lisans / Kullanım Koşulu | Erişilebilirlik & Doğrulanan Belgeler | Lunax Next İlişkisi |
|---|---|---|---|
| `pingdotgg/t3code` | **MIT** (açık kaynak, aktif) | Doğrulandı: `overview.md`, `providers-acp.md`, `providers-antigravity.md` | Yalnızca mimari desen ilhamı (çoklu-ajan thread, worktree izolasyonu, ACP adaptör soyutlaması). Marka, Electron kabuğu veya kod kopyalanmaz. |
| `openai/codex` | **Apache-2.0** (CLI / app-server); barındırılan modeller **OpenAI Commercial ToS** | Doğrulandı | Harici süreç (`codex`) adaptörü olarak çalıştırılır; oturum kimlik bilgileri kullanıcının kendi CLI'ında kalır. |
| `anthropics/claude-code` | **Proprietary — Anthropic Commercial ToS** (açık kaynak **DEĞİL**) | Doğrulandı | Yalnızca kullanıcının kendi kurduğu resmi `claude` ikilisi / SDK üzerinden çağrılır; kaynak kod veya ikili yeniden dağıtılmaz. |
| `google-gemini/gemini-cli` | **Apache-2.0** | Doğrulandı | Faz 2 isteğe bağlı harici CLI sağlayıcı adaptörü. |
| `anomalyco/opencode` | **MIT** | Doğrulandı | Faz 2 isteğe bağlı harici CLI / ACP sağlayıcı adaptörü. |
| `ollama/ollama` | **MIT** | Doğrulandı | Yerel özel inference motoru (veriler makine dışına çıkmaz). |
| `google-antigravity/antigravity-sdk-python` | **Apache-2.0** (SDK); paket içi çalışma zamanı **Google Antigravity ToS** | Doğrulandı | Faz 2/ACP adaptör stratejisinde SDK ve yerel `agy.EXE` ayrımı net korunur. |

---

## 5. Yerel Makine CLI ve Çalışma Zamanı Taraması

Faz 0 sırasında bu Windows geliştirme makinesinde doğrudan doğrulanan kurulu araçlar:

| Bileşen | Durum | Doğrulanan Yol / Sürüm | Oturum / Çalışma Durumu |
|---|---|---|---|
| Python `.venv` | Kurulu | `C:\Users\Osman\Rei\.venv\Scripts\python.exe` | `PySide6`, `segno`, `FastAPI` kurulu ve çalışır |
| Claude Code CLI | Kurulu | `C:\Users\Osman\.local\bin\claude.exe` (`v2.1.330`) | `claude.ai` Pro hesabı ile oturum açık |
| Codex CLI | Kurulu | `C:\Users\Osman\AppData\Roaming\npm\codex.ps1` (`v0.171.0`) | ChatGPT hesabı ile oturum açık |
| Ollama İstemcisi | Kurulu | `C:\Users\Osman\AppData\Local\Programs\Ollama\ollama.exe` (`v0.40.14`) | Arka plan servisi (daemon) şu an çevrimdışı |
| Antigravity CLI | Kurulu | `C:\Users\Osman\AppData\Local\agy\bin\agy.EXE` | İkili mevcut; bağımsız `antigravity-acp` PATH'te yok |
| `antigravity-acp` | Kurulu Değil | PATH üzerinde bulunamadı | Kurulmadan ACP olarak varsayılan etkinleştirilmez |
| `gemini` (Gemini CLI) | Kurulu Değil | PATH üzerinde bulunamadı | Faz 2 isteğe bağlı sağlayıcı |
| `opencode` | Kurulu Değil | PATH üzerinde bulunamadı | Faz 2 isteğe bağlı sağlayıcı |

---

## 6. Baz Test Envanteri ve Doğrulanmış Sonuçlar

### Depo Test Envanteri
- `tests/python/`: **1.169** Python test betiği
- `tests/js/`: **375** JavaScript test dosyası
- Üst düzey `tests/test_*.py`: **4** `unittest` modülü (`test_adb_discovery.py`, `test_companion_auth.py`, `test_companion_pair_api.py`, `test_kazuha_motion.py`)
- **Tespit Edilen Süreç Boşluğu:** Üst düzey 4 `tests/test_*.py` modülü `tests/run.py` çalıştırıcısına ve CI boru hattına bağlanmamıştı; otomatik regresyon kapsamından kaçma riski taşıyordu.

### Doğrulanmış Faz 0 Koşuları (`C:\Users\Osman\Rei\.venv\Scripts\python.exe`)
- **Üst düzey `tests/test_*.py`:** **14/14 PASS** (`test_adb_discovery`, `test_companion_auth`, `test_companion_pair_api`, `test_kazuha_motion`).  
  *(Not: Sistem Python'u ile çalıştırıldığında `PySide6` ve `segno` paketleri `.venv` içinde bulunduğu için `2/10` başarısızlık görülmüştür; resmi test yorumlayıcısı `.venv` Python'udur.)*
- **`tests/run.py coding --jobs 4`:** **7/7 PASS** (`7 sn`).

---

## 7. Faz 0 Güvenlik ve Gizlilik Bulguları

Aşağıdaki bulgular Faz 0 kod incelemesinde tespit edilmiştir. Arka uç sertleştirmeleri paralel `lunax-security-hardening` dalında, masaüstü/Android düzeltmeleri bu dalda uygulanmaktadır:

| Önem | Bulgu | Etkilenen Bileşen | Düzeltme Durumu / Hedef Dal |
|---|---|---|---|
| **Kritik** | `/pair` üzerinde proxy/tünel forwarding başlıklarının istemci IP doğrulamasını atlatması + statik, süresi dolmayan 6 haneli PIN -> `/rei/pc` üzerinden uzaktan kod yürütme (RCE) riski | `devices/api.py`, `rei/guard.py` | Paralel `lunax-security-hardening` dalında (kısa ömürlü PIN, proxy başlık reddi, hız sınırlama) |
| **Kritik** | `gate_on == False` iken `LanOnly` ara yazılım atlatması: companion jetonu ile `/ws/terminal` ve tam pano HTTP yollarına erişim | `server/rei_ext.py`, `rei/guard.py` | Paralel `lunax-security-hardening` dalında (sıkı kapsamlı companion izin listesi) |
| **Yüksek** | Google Workspace bağlayıcısında `default_perm: "safe"` + `*share*`/`*upload*` tehlike etiketlerinin eksik olması | `server/mcp_catalog.py`, `system/mcp-catalog.json` | Paralel `lunax-security-hardening` dalında |
| **Yüksek** | `rei/pc.py` ekran görüntüsü yolunda PowerShell enjeksiyonu ve `rei/android.py` içinde ADB kabuk enjeksiyonu | `rei/pc.py`, `rei/android.py` | Paralel `lunax-security-hardening` dalında |
| **Yüksek** | Düz metin jeton saklama ve erişim günlüklerinde sorgu dizesi (`?rei_token=...`) jeton sızıntısı | `rei/guard.py`, `server/rei_ext.py` | Paralel `lunax-security-hardening` dalında |
| **Yüksek** | Loopback dışı bağlantılarda kimlik doğrulamasız `/auth/setup` ilk kurulum ele geçirmesi | `server/main.py` | Paralel `lunax-security-hardening` dalında |
| **Yüksek** | Sunucu/masaüstü güncelleyicide bütünlük doğrulaması (SHA-256) olmayan indirmeler | `rei/updater.py`, `server/updater.py` | Paralel `lunax-security-hardening` + `packaging/windows/get-lunax.ps1` |
| **Orta** | Masaüstü HUD `DUR` / `Dinle` düğmelerinin `REI_TOKEN` env yoksa `401` ile sessizce başarısız olması (`except Exception: pass`) ve eksik `/rei/estop` kapsamı | `lunax_desktop.py` (eski `rei_desktop.py`), `devices/api.py` | **Bu dalda düzeltildi** (`lunax_desktop.py` jeton çözümü + `/lunax/estop` + HUD hata bildirimi); sunucu kapsamı güvenlik dalında |
| **Orta** | Tam ekran oyun / OBS yayını algılayan koruma (`game_guard`) eksikliği | `rei/game_guard.py` (yeni) | Paralel `lunax-security-hardening` dalında (`lunax.game_guard` yönlendirmesi hazır) |
| **Orta** | `secret_guard` / `secret_redact` ve Windows PowerShell güvenlik rayı boşlukları | `server/secret_*.py`, `server/coding_terminal.py` | Paralel `lunax-security-hardening` dalında |
| **Orta** | Windows DPAPI sır sarmalama eksikliği | `server/secrets_store.py` | Paralel `lunax-security-hardening` dalında |
| **Orta** | `QWebEnginePage` izin politikasının localhost için tüm özellikleri (konum vb. dahil) otomatik onaylaması | `lunax_desktop.py` (eski `rei_desktop.py`) | **Bu dalda kapatıldı** (yalnızca localhost ses/video yakalama ve bildirim izin listesi) |

---

## 8. REI -> Lunax Güvenli Yeniden Adlandırma Matrisi (Safe Rebrand Matrix)

Kullanıcı talimatı doğrultusunda tüm görünür marka ve birincil giriş noktaları **Lunax** olarak yenilenirken mevcut kullanıcıların ayar, jeton, beyin ve Android eşleştirme verilerini kaybetmemesi için aşağıdaki iki katmanlı strateji uygulanır:

| Katman / Bileşen | Eski (`REI`) | Yeni Birincil (`Lunax`) | Geriye Dönük Uyumluluk Koruması |
|---|---|---|---|
| **Ürün & Pencere / HUD / Tepsi Adı** | `REI`, `REI HUD`, `J.A.R.V.I.S. Üst HUD` | `Lunax`, `Lunax HUD`, `Lunax Üst HUD` | `JarvisTopHudOverlay` Python sınıf takma adı korunur |
| **Masaüstü Giriş Noktası** | `rei_desktop.py`, `REI.exe`, `REI.spec` | `lunax_desktop.py`, `Lunax.exe`, `Lunax.spec` | `rei_desktop.py` tam re-export sarmalayıcısı (`test_kazuha_motion.py` uyumlu) |
| **Windows Başlatıcılar** | `REI.bat`, `start-rei.vbs`, `open-rei.vbs`, `stop-rei.*`, `rei-autostart.*` | `Lunax.bat`, `start-lunax.vbs`, `open-lunax.vbs`, `stop-lunax.*`, `lunax-autostart.*` | `REI.bat` ince sarmalayıcı olarak `Lunax.bat` çağırır; eski `rei-*` betikleri bozulmaz |
| **Windows Kurulum Sihirbazı** | `Rei-Setup.exe`, `{localappdata}\Programs\REI` | `Lunax-Setup.exe`, `{localappdata}\Programs\Lunax` | Eski `%USERPROFILE%\Rei` kurulumu varsa korur; eski `REI.lnk` kısayollarını temizler |
| **Masaüstü Veri Dizini** | `%LOCALAPPDATA%\Rei\data` | `%LOCALAPPDATA%\Lunax\data` | İlk açılışta tek seferlik güvenli kopyalama (`.migrated_from_rei`), eski klasör silinmez |
| **Win32 AppUserModelID & IPC Pipe** | `Jagwey.REI.Desktop.3`, `REI_Desktop_SingleInstance_v3_<desk>` | `Jagwey.Lunax.Desktop.4`, `Lunax_Desktop_SingleInstance_v4_<desk>` | `notify_running_instance()` eski v3 pipe'ını da kontrol eder |
| **Python Paket Ad Alanı** | `import rei.guard` | `import lunax.guard` (`lunax/__init__.py`) | Kod kopyalamadan `rei.*` modüllerine tembel yönlendirme (`lunax.guard is rei.guard`) |
| **Ortam Değişkenleri** | `REI_PORT`, `REI_HOST`, `REI_TOKEN`, ... | `LUNAX_PORT`, `LUNAX_HOST`, `LUNAX_TOKEN`, ... | `LUNAX_*` tanımlı değilse `REI_*` otomatik okunur |
| **HTTP / Companion Yolları & Başlıklar** | `/rei/*`, `X-Rei-Token`, `rei://pair` | `/lunax/*`, `X-Lunax-Token`, `Authorization: Bearer`, `lunax://pair` | 404/405 durumunda `/rei/*` yedeği; QR/link parser hem `lunax://` hem `rei://` kabul eder |
| **Android Paket & Depolama** | `com.jagwey.rei.companion`, `SharedPreferences("rei")`, KeyStore `"rei-pairing"` | Görünen ad `"Lunax"`, `rootProject.name = "Lunax"`, `Updates.java` -> `jagwey/lunax` | Mevcut kurulum ve şifreli eşleştirme jetonunu korumak için `applicationId`, `ReiActivity` sınıf adı ve KeyStore takma adı korunur |
| **Lisans & Atıf** | `LICENSE`, `NOTICE` | `NOTICE` içinde "Lunax keeps..." güncellenir | `LICENSE` dosyasına **dokunulmaz**; üst akış MIT atfı eksiksiz korunur |
