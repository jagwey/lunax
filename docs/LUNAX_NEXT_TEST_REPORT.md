# Lunax Next — Faz 1 Entegrasyon ve Doğrulama Test Raporu

**Tarih:** 2026-11-23  
**Dal:** `feat/lunax-next` (temel sürüm: `3.2.1`, baz commit `2bd0293`)  
**Test Yorumlayıcısı:** `C:\Users\Osman\Rei\.venv\Scripts\python.exe` (Python 3.12 + PySide6 + FastAPI) & Node.js  

---

## 1. Birleştirilen Faz 1 Dalları ve Çapraz Entegrasyon Özeti

Faz 1 kapsamında 4 paralel iş akışı sıfır dosya çakışmasıyla `feat/lunax-next` dalında `--no-ff` ile birleştirildi:

| İş Akışı | Kaynak Dal / Commit | Birleştirme Commit'i | Kapsam |
|---|---|---|---|
| **Çalışma Alanı Çekirdeği** | `t3/lunax-workspace-backend` (`40d1b40`) | `b5acd63` | `server/lunax_workspace/*` (SQLite WAL, Git worktree, ACP, Claude/Codex/Ollama/ACP adaptörleri, koordinatör, proje terminali) + `tests/test_lunax_workspace.py` |
| **Güvenlik Sertleştirme** | `t3/lunax-security-hardening` (`a4e1571`) | `5324abd` | Windows DPAPI, `LanOnly` + forwarding başlığı reddi, 300 sn / 5 deneme kilitli eşleştirme PIN'i, PowerShell/ADB enjeksiyon giderimi, `rei/game_guard.py`, `/lunax/*` çift bağlama, `tests/test_lunax_security_regressions.py` |
| **Web Workspace & Rebrand** | `t3/lunax-workspace-rebrand` (`d456c12`) | `23855ea` | 3 panelli koyu Lunax Workspace UI (`dashboard/lunax-workspace.{css,js}`), tam dashboard/PWA/SW/i18n Lunax dönüşümü, `tests/js/test_lunax_workspace_ui.mjs` |
| **Masaüstü, Android & Docs** | `t3/lunax-desktop-android-rebrand` (`9fec055`) | `4844db0` | `lunax_desktop.py`, `rei_desktop.py` sarmalayıcı, `lunax/__init__.py`, `Lunax.bat`/`Lunax.spec`/`lunax-setup.iss`, Android Companion `Lunax` + Workspace kartı, `docs/LUNAX_NEXT_{AUDIT,ARCHITECTURE,ROADMAP}.md` |

### Çapraz Dal Entegrasyon Düzeltmeleri (Entegrasyon Aşaması)
- [server/rei_ext.py](../server/rei_ext.py): `/api/lunax/workspace` (Web UI) ve `/lunax/workspace` (Android Companion) yönlendiricileri bağlandı; `_ORCHESTRATOR_SINGLETON` yalnız oluşturulmuşsa çalışan tembel kapanış kancası eklendi.
- [server/lunax_workspace/models.py](../server/lunax_workspace/models.py), [orchestrator.py](../server/lunax_workspace/orchestrator.py), [routes.py](../server/lunax_workspace/routes.py): Android `provider` alanı (`claude` -> `claude-code`, `gemini` -> `gemini-cli`, `antigravity` -> `antigravity-acp`, `auto` + boş `project_id` yedeği) ve `ApprovalDecideRequest` (`allow`/`reject`/`approved`) normalizasyonu eklendi; koordinatör okuma adımları `read_only` yapıldı; Windows `_spawn_terminal_task` tırnak kaçış hatası `create_subprocess_shell` ile giderildi; `/stream?once=true` tek-turluk SSE çıkışı eklendi.
- [rei/guard.py](../rei/guard.py): LAN Companion jetonu için en az ayrıcalıklı `_companion_workspace_path_allowed()` izin listesi eklendi (`projects`, `sessions`, `approvals`, `decide`, `estop` açık; `/terminal/*`, `/projects/*/file`, `/projects/*/tree`, `/worktree/cleanup`, `/coordinator/*` ve `/auth/setup`, `/ws/terminal` 403 engelli).
- [server/main.py](../server/main.py): `_auth_guard` loopback/pair kontrolleri `/lunax/*` ve `/api/lunax/workspace/*` yollarını kapsayacak şekilde genişletildi; `POST /auth/setup` loopback-dışı istemciler ve proxy forwarding başlıkları için HTTP `403` ile kilitlendi (`LUNAX_ALLOW_REMOTE_SETUP=1` ile aşılabilir).
- [dashboard/lunax-workspace.js](../dashboard/lunax-workspace.js): `apiFetch` içine `X-Lunax-Token` başlığı ve `ingestEvent` meta yenilemesine `turn_completed`/`session_error`/`session_cancelled`/`git_merged`/`git_merge_failed`/`worktree_cleaned` olayları eklendi.
- [.gitignore](../.gitignore) & [.dockerignore](../.dockerignore): `server/lunax_workspace.sqlite3*` ve `server/lunax_worktrees/` çalışma artığı olarak dışlandı.
- [tests/python/route_table.json](../tests/python/route_table.json): Çakışmasız **986** rota kaydına güncellendi.

---

## 2. Doğrulanan Test ve Kontrol Sonuçları

Tüm kontroller son kod düzenlemelerinden **sonra** bu makinede çalıştırılmıştır.

### 2.1 Python Birim ve Entegrasyon Paketleri

| Komut / Paket | Sonuç | Gözlenen Detay |
|---|---|---|
| `python -m unittest tests/test_lunax_workspace.py tests/test_lunax_security_regressions.py tests/test_companion_auth.py tests/test_companion_pair_api.py tests/test_adb_discovery.py tests/test_kazuha_motion.py -v` | **47/47 PASS (`OK`)** | `65.096s`: Workspace motoru (9/9, ACP stdio + worktree + koordinatör + estop + crash recovery), güvenlik & çapraz entegrasyon regresyonları (24/24), companion auth & pair API, ADB keşfi, Kazuha hareket testleri. |
| `python tests/run.py route_table vision_service voice_privacy trang_coding -v` | **4/4 PASS** | `10s`: `test_route_table.py` (986 rota, sıfır çift rota), `test_vision_service.py`, `test_voice_privacy.py`, `test_trang_coding.js`. |
| `python tests/run.py coding secret ma_thiet_lap doi_mat_khau login_forgiving auth_disable env_example rei_devices` (19 eşleşen dosyanın ilk 14'ü) | **14/14 PASS** | `test_auth_disable_keeps_2fa.py`, `test_coding_{checkpoint,process,store,terminal,tool_context}.py`, `test_doi_mat_khau.py`, `test_env_example_may_doc_duoc.py`, `test_graph_output_secrets.py`, `test_khoa_lech_khong_xoa_secret.py`, `test_login_forgiving.py`, `test_ma_thiet_lap.py`, `test_quyen_cong_cu_coding.py`, `test_rei_devices.py`. |
| İzlenen Git dosyalarında eski 5 harfli ad taraması (`git grep -in ... -- ':!NOTICE' ':!LICENSE' ':!third_party'`) | **0 eşleşme (`exit 1`)** | İzlenen tüm kaynak ve belge dosyalarında istenmeyen eski ad yok (`test_rei_no_legacy_name.py` çalışma kopyasındaki izlenmeyen `data/`/`build/`/`android/.gradle/` dizinlerini tararken >100 sn beklediği için durduruldu). |

### 2.2 JavaScript ve Arayüz Testleri

| Test | Sonuç | Gözlenen Detay |
|---|---|---|
| `node --check dashboard/lunax-workspace.js` | **PASS** | Sözdizimi hatası yok (`exit 0`). |
| `node tests/js/test_lunax_workspace_ui.mjs` | **25/25 PASS** | Workspace durum/izin etiketleri, unified diff, storage göçü, sağlayıcı rozetleri, güvenli Markdown, sahte veri yokluğu, PWA/SW/i18n kontrolleri. |
| `node tests/js/test_i18n.mjs` | **PASS** | `Tất cả xanh.` |
| `node tests/js/test_tinh_gon.mjs` | **PASS** | `OK - test_tinh_gon: all pass` (`lunax-workspace.css` dahil tüm CSS/JS küçültme dengeli). |
| `node tests/js/test_rei_gesture.js` | **PASS** | Sınıflandırma, debounce, estop, gecikme, OneEuro, kNN. |
| `node tests/js/test_rei_core_ui.js` | **PASS** | `OK test_rei_core_ui` |
| `node tests/js/test_theme_schedule.js` | **PASS** | `All OK` |

### 2.3 Masaüstü Kabuğu ve İzole Canlı FastAPI Duman Testi

| Kontrol | Sonuç | Gözlenen Detay |
|---|---|---|
| `python lunax_desktop.py --smoke-test` | **PASS** | `SMOKE_TEST_OK app=Lunax animations=13 frames=56 mascot_size=128px` |
| `python rei_desktop.py --smoke-test` | **PASS** | `SMOKE_TEST_OK app=Lunax animations=13 frames=56 mascot_size=128px` |
| İzole `TestClient(main.app, base_url="http://127.0.0.1:7777")` (geçici `LUNAX_STATE_DIR`) | **LIVE_SMOKE_OK** | `GET /` `200` (`#lunax-workspace-root` + `Lunax`); `/api/lunax/workspace/health` `200` (`app="Lunax"`, `version="3.2.1"`); `/lunax/workspace/health` `200`; `/lunax/health` `200`; `/rei/health` `200`; `/api/lunax/workspace/providers?refresh=true` 6 sağlayıcıyı dürüstçe raporladı: `claude-code` & `codex` (`authenticated`), `antigravity-acp` (`ready`, `agy.EXE acp`), `ollama` (`offline`), `gemini-cli` & `opencode` (`not_installed`). |

### 2.4 Bilinen Windows / Rebrand Baz Farkları

| Test | Gözlenen Durum | Açıklama |
|---|---|---|
| `python tests/run.py desktop_installer -v` | **11 FAIL** | 7 başarısızlık Windows'ta `bash -n` çağrısından kaynaklıdır; 4 başarısızlık ise `QUICKSTART.md` dosyası `Lunax` (`get-lunax.ps1` / `Lunax-Setup.exe`) olarak güncellendiği halde testin hâlâ `get-rei.ps1` / `Rei-Setup.exe` aramasındandır. |
| `python tests/run.py ignore_files -v` | **1 FAIL** | Yalnızca yerel çalışma kopyasında önceden bulunan izlenmeyen `android/.gradle/8.11.1/*` önbellek dosyaları yüzündendir; gizli dosyalar, Docker ignore kuralları ve `lunax_workspace.sqlite3*` / `lunax_worktrees/` kuralları geçmiştir. |

---

## 3. Henüz Doğrulanmayan / Eksik Kalan Öğeler

Aşağıdaki kalemler bu makinede canlı/fiziksel olarak çalıştırılmadığı için **doğrulanmamış** olarak işaretlenmiştir:

1. **Android APK Derlemesi ve Gerçek Cihaz Eşleştirme (`android/`):** Gradle Unicode yol (`プロジェクト/İ`) kısıtı nedeniyle `%TEMP%\lunax-android` içinde `gradle assembleDebug` henüz çalıştırılmadı; telefon / Galaxy Tab S11 Ultra üzerinden canlı QR (`lunax://pair`), USB `adb reverse` ve Workspace onay akışı test edilmedi.
2. **Windows Paketleme (`Lunax.exe` & `Lunax-Setup.exe`):** `Lunax.spec` ile PyInstaller ve `packaging/windows/lunax-setup.iss` ile Inno Setup 6 (`ISCC.exe` kurulu) derlemesi henüz üretilmedi; canlı `C:\Users\Osman\Rei` kurulumu bilerek değiştirilmedi.
3. **Canlı `QWebEngineView` Görsel UI Turu:** `lunax_desktop.py` penceresinde 3 panelli Lunax Çalışma Alanının gerçek kullanıcı etkileşimi ve ekran görüntüsü doğrulaması yapılmadı.
4. **Harici CLI ve Donanım:** `gemini` ve `opencode` CLI ikilileri makinede kurulu değil (`not_installed`); Ollama arka plan servisi (`ollama serve`) kapalı (`offline`); fiziksel ESP32-S3 (`firmware/arc_reactor`, `firmware/desk_robot`) donanımı bağlı değil.
5. **Tam Depo Test Taraması:** Depodaki 1.169+ Python testinin tamamı tek seferde çalıştırılmadı (yalnızca Faz 1 ile ilgili ve yüksek riskli paketler doğrulandı); ayrıca `dashboard/` JS tam paketinde 11 önceden var olan baz hata (`t3/lunax-workspace-rebrand` raporunda belgelendiği üzere) bulunmaktadır.
