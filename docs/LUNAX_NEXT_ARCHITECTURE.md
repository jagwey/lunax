# Lunax Next — Sistem Mimarisi (`v3.3.0-dev`)

**Hedef:** Mevcut kişisel yapay zekâ asistanını (İkinci Beyin, ses, yerel görüntü/el kontrolü, masaüstü maskot/HUD, Android companion) **yerel, güvenli ve sağlayıcıdan bağımsız bir Çoklu-Ajan Kodlama Çalışma Alanı (Lunax Workspace)** ile tek çatı altında birleştirmek.

---

## 1. Mimari İlkeler

1. **Yerel-Öncelikli (Local-First) ve Tek Çalışma Zamanı:** Electron/Node masaüstü kabuğu eklemek yerine mevcut hafif **Python + FastAPI + PySide6 (`QWebEngineView`)** yığını korunur.
2. **T3 Code Mimari Derslerinin Yerel Uyarlaması (Marka veya Kod Kopyalamadan):**
   - Proje -> Git Worktree -> Ajan Oturumu (Thread) hiyerarşisi.
   - Sağlayıcıya özgü CLI/SDK detaylarını gizleyen tekil **`ProviderAdapter`** sözleşmesi.
   - Normalize edilmiş olay akışı (`text_delta`, `tool_call`, `tool_result`, `approval_requested`, `diff_updated`, `session_status`, `error`).
   - Uzun süren ajan oturumlarının sekme/pencere kapanmasından bağımsız sunucuda yaşaması ve **SQLite WAL** olay günlüğü ile çökme sonrası kurtarılması.
3. **Varsayılan Güvenli (Secure by Default):** Onay kapılı yazma/birleştirme, loopback/LAN sınırı, telefona sıfır API anahtarı aktarımı, daraltılmış WebEngine izinleri ve her an ulaşılabilen donanım+yazılım `DUR` (E-STOP).
4. **Sıfır Veri Kaybı ile REI -> Lunax Geçişi:** Kullanıcı verileri, ayarları, sanal ortamları ve Android eşleştirme jetonları bozulmadan taşınır.

---

## 2. 9 Katmanlı Modüler Sistem Mimarisi

```mermaid
flowchart TD
    subgraph L1["1. Sunum ve Istemci Katmani"]
        DESK["lunax_desktop.py (PySide6 + QWebEngineView + HUD + Kazuha)"]
        WEB["dashboard/ (Web Pano + Workspace UI)"]
        MOB["android/ (Lunax Companion: QR/PIN/USB + Onay/Ajan Yonetimi)"]
    end

    subgraph L2["2. API Ag Gecidi ve Guvenlik Katmani"]
        GW["FastAPI + WebSocket (server/main.py + server/rei_ext.py)"]
        SEC["lunax.guard + web_security + DPAPI/Fernet + LanOnly"]
    end

    subgraph L3["3. Calisma Alani Orkestrasyon Katmani"]
        WS["server/lunax_workspace/ (Projects, Sessions, Approvals, EventBus)"]
    end

    subgraph L4["4. Saglayici Adaptor ve ACP Katmani"]
        PA["ProviderAdapter Sozlesmesi"]
        P1["Claude Code CLI/SDK"]
        P2["Codex CLI"]
        P3["Ollama Yerel HTTP"]
        P4["Antigravity CLI / ACP + Faz 2 (Gemini, OpenCode)"]
    end

    subgraph L5["5. Git Worktree Izolasyon Katmani"]
        WT["Worktree Manager (git worktree add/diff/status + Onayli Merge)"]
    end

    subgraph L6["6. Kalicilik ve Olay Gunlugu Katmani"]
        DB["SQLite WAL (workspace.sqlite3, sessions, kanban) + Crash Recovery"]
    end

    subgraph L7["7. Arac, MCP Hub ve Ikinci Beyin Katmani"]
        MCP["server/mcp_hub.py + plugins_host.py + brains/ (Markdown Vault)"]
    end

    subgraph L8["8. Yerel Algilama, Ses ve Donanim Katmani"]
        VIS["lunax.vision_service + lunax.face_store + lunax.game_guard"]
        BUS["devices/state_bus.py (Arc Reactor + Masa Robotu + Voice)"]
    end

    subgraph L9["9. Paketleme ve Geriye Donuk Uyumluluk Katmani"]
        PKG["Lunax.spec + lunax-setup.iss + Lunax.bat + lunax/__init__.py"]
    end

    DESK & WEB & MOB --> GW
    GW --> SEC
    SEC --> WS
    SEC --> MCP
    SEC --> BUS
    WS --> PA
    WS --> WT
    WS --> DB
    PA --> P1 & P2 & P3 & P4
    P1 & P2 & P3 & P4 --> MCP
    VIS --> BUS
    PKG -.-> DESK
```

### Katman Sorumluluk Özeti

| # | Katman | Ana Dosyalar / Modüller | Sorumluluk |
|---|---|---|---|
| **1** | Sunum & Masaüstü Kabuğu | `lunax_desktop.py`, `dashboard/`, `android/` | Native PySide6 penceresi, `LunaxTopHudOverlay`, Kazuha/Hologram maskot, Web Workspace arayüzü, Android Companion uzaktan kontrol & onay istemcisi. |
| **2** | API Ağ Geçidi & Güvenlik | `server/main.py`, `server/rei_ext.py`, `lunax.guard`, `server/web_security.py` | Loopback/LAN ayrımı, CSRF/DNS-rebinding koruması, kısa ömürlü PIN eşleştirme, en az ayrıcalıklı companion erişim listesi, `X-Lunax-Token` / `Authorization: Bearer` doğrulaması. |
| **3** | Çalışma Alanı Orkestrasyonu | `server/lunax_workspace/` | Proje kaydı, çoklu ajan oturumu yaşam döngüsü (`queued -> running -> waiting_approval -> completed/failed/cancelled`), canlı SSE/WS olay yayını, onay kuyruğu. |
| **4** | Sağlayıcı Adaptör & ACP | `server/lunax_workspace/providers/` (ve mevcut `server/*_cli.py`, `engine.py`) | Sağlayıcı yetenek keşfi, tekil akış olayı normalizasyonu, oturum devam ettirme, iptal (`SIGTERM`/process tree kill) ve kota/hata yönetimi. |
| **5** | Git Worktree İzolasyonu | `server/lunax_workspace/worktree.py` | Her ajan oturumunu ayrı dal ve worktree dizininde izole etme, canlı `git diff` çıkarma, test/onay kapısı sonrası kontrollü birleştirme ve temizlik. |
| **6** | Kalıcılık & Kurtarma | SQLite WAL depoları (`sqlite_tune.py`) | Olay kaynağı (`events` tablosu), oturum/proje/onay projeksiyonları, yeniden başlatmada yarıda kalan işlerin deterministik kurtarılması. |
| **7** | Araçlar, MCP Hub & İkinci Beyin | `server/mcp_hub.py`, `server/mcp_catalog.py`, `brains/` | 3 kademeli zorunlu araç yetki matrisi (`readonly` / `safe` / `full`), tehlike etiketli onaylar (`*share*`, `*upload*`, yıkıcı komutlar), Obsidian uyumlu Markdown bellek. |
| **8** | Yerel Algılama, Ses & Donanım | `lunax.vision_service`, `lunax.face_store`, `lunax.game_guard`, `devices/` | MediaPipe el/yüz takibi, ArcFace sahip kilidi, Oyun/Tam Ekran/OBS otomatik duraklatma, Edge TTS / faster-whisper / Vosk ve ESP32-S3 durum otobüsü. |
| **9** | Paketleme & Uyumluluk | `Lunax.spec`, `packaging/windows/lunax-setup.iss`, `Lunax.bat`, `lunax/__init__.py` | Tek tık Windows kurulumu, otomatik `.venv` keşfi, `%LOCALAPPDATA%\Rei\data` -> `Lunax\data` tek seferlik göç, `rei_desktop.py` ve `REI.bat` sarmalayıcıları. |

---

## 3. Sağlayıcı Adaptörü (`ProviderAdapter`) ve ACP Stratejisi

### Ortak Sözleşme
Her yapay zekâ motoru (CLI, SDK, yerel HTTP veya ACP) aynı asenkron arayüzü uygular:

- `probe() -> ProviderHealth`: Kurulu ikili/servis durumu, sürüm, oturum durumu ve desteklenen yetenek bayrakları (`streaming`, `tools`, `worktree_safe`, `acp`, `local_only`).
- `start_turn(session, prompt, workdir, approval_callback) -> AsyncIterator[WorkspaceEvent]`: Normalize olay akışı üretir.
- `cancel(session_id) -> None`: Alt süreç ağacını (`taskkill /T /F` / process group) sızıntı bırakmadan sonlandırır.

### Sağlayıcı Sınıflandırması ve Antigravity ACP vs IDE Ayrımı

| Sağlayıcı | Taşıma Katmanı | Lisans / ToS Sınırı | Faz 1 / Faz 2 Durumu |
|---|---|---|---|
| **Claude Code** | Yerel `claude` CLI / `claude-agent-sdk` | Proprietary (Anthropic Commercial ToS) | Faz 1 — Makinede doğrulandı (`2.1.330`, Pro aktif) |
| **Codex CLI** | Yerel `codex` CLI (`codex exec` / `app-server`) | Apache-2.0 CLI; modeller OpenAI Commercial ToS | Faz 1 — Makinede doğrulandı (`0.171.0`, ChatGPT aktif) |
| **Ollama** | Yerel HTTP API (`127.0.0.1:11434`) | MIT (tamamen yerel) | Faz 1 — İstemci `0.40.14` kurulu; servis açıldığında otomatik keşif |
| **Antigravity CLI (`agy.EXE`)** | Yerel `agy` alt süreci / `antigravity-sdk-python` | Apache-2.0 SDK; çalışma zamanı Google Antigravity ToS | Faz 1 mevcut CLI köprüsü; Faz 2 yapılandırılmış adaptör |
| **Antigravity ACP (`antigravity-acp`)** | JSON-RPC over stdio (Agent Client Protocol) | Bağımsız ACP ikilisi gerektirir | **Açık Ayrım:** `agy.EXE` veya Antigravity IDE, T3 Code'daki bağımsız `antigravity-acp` süreciyle **aynı değildir**. `probe()` PATH üzerinde `antigravity-acp` yoksa bunu açıkça `kurulu değil` olarak raporlar; sessizce sahte ACP bağlantısı kurmaz. |
| **Gemini CLI / OpenCode** | Yerel CLI / ACP | Apache-2.0 / MIT | Faz 2 — PATH'te kuruluysa dinamik etkinleştirme |

---

## 4. SQLite WAL Olay Kalıcılığı ve Çökme Kurtarma

```mermaid
sequenceDiagram
    participant UI as Masaustu / Android UI
    participant API as FastAPI Workspace API
    participant DB as SQLite WAL (workspace.sqlite3)
    participant AGT as ProviderAdapter (Worktree)

    UI->>API: POST /lunax/workspace/sessions
    API->>DB: INSERT session (queued) + event(session_created)
    API->>AGT: Oturumu izole git worktree icinde baslat
    loop Canli Akis
        AGT-->>API: delta / tool_call / diff_updated
        API->>DB: APPEND workspace_events (seq monotonic)
        API-->>UI: WebSocket / SSE olay yayini
    end
    AGT-->>API: approval_requested (yikici islem / merge)
    API->>DB: INSERT approval (pending) + UPDATE session (waiting_approval)
    API-->>UI: Masaustu + Android onay bildirimi
    UI->>API: POST /lunax/workspace/approvals/{id}/decide
    API->>DB: UPDATE approval (approved/rejected)
    API->>AGT: Karari ilet ve devam et / iptal et
```

- **Dayanıklılık Ayarları:** Tüm SQLite depolarında `PRAGMA journal_mode=WAL`, `PRAGMA synchronous=NORMAL`, `PRAGMA busy_timeout=5000` ve `PRAGMA foreign_keys=ON` kullanılır.
- **Çökme Kurtarma (Crash Recovery):** Sunucu başlangıcında `status IN ('running', 'queued')` kalmış ancak canlı alt süreci olmayan tüm oturumlar atomik bir işlemle `interrupted` durumuna geçirilir, `recovery_interrupted` olayı kaydedilir ve ilişkili worktree korunur; kullanıcı isterse diff'i inceleyip devam ettirir ya da güvenle temizler.

---

## 5. Git Worktree İzolasyonu ve Onay Kapılı Birleştirme

1. **İzolasyon:** Bir proje klasörü üzerinde yazma yetkili ajan başlatıldığında Lunax ana çalışma ağacına doğrudan yazmaz; `.lunax/worktrees/<session-id>` (veya yapılandırılmış worktree kökü) altında yeni bir dal (`lunax/agent-<id>`) açar.
2. **Salt-Okunur Keşif vs Yazma:** Yalnızca okuma/araştırma oturumları mevcut çalışma dizinini salt-okunur paylaşabilir; yazma/derleme yapan paralel ajanlar birbirini ezmemek için ayrı worktree kullanır.
3. **Onay Kapılı Birleştirme (Approval-Gated Merge):**
   - Ajan işi bitirdiğinde `git status` + `git diff --stat` + opsiyonel doğrulama testi sonucu özetlenir.
   - Birleştirme (`merge`/`cherry-pick`) veya uzak depoya `git push` **asla otomatik yapılmaz**; kullanıcı Masaüstü veya Android onay kartından açık onay verdiğinde gerçekleştirilir.
   - Reddedilen veya iptal edilen worktree'ler tek tıkla (`git worktree remove`) ana dalı kirletmeden kaldırılır.

---

## 6. Güvenlik ve Gizlilik Mimarisi

- **Sır Yönetimi (DPAPI + Fernet):** API anahtarları ve OAuth jetonları `settings.json` içinde şifreli (`enc:`) saklanır; Windows'ta anahtar malzemesi DPAPI ile kullanıcı oturumuna bağlanır. Günlüklerde, terminal çıktılarında ve istisna mesajlarında `secret_redact` / `secret_guard` maskelemesi zorunludur.
- **Ağ ve Eşleştirme Sınırı:**
  - Varsayılan dinleme localhost/LAN ile sınırlıdır; `X-Forwarded-For` / proxy başlıkları hiçbir zaman yerel ağ kontrolünü atlatmak için güvenilir kaynak kabul edilmez.
  - 6 haneli eşleştirme PIN'i kısa ömürlü ve hız sınırlıdır.
- **Android Companion En Az Ayrıcalık Sınırı:**
  - Sağlayıcı API anahtarları **hiçbir zaman** Android cihaza gönderilmez.
  - Companion yalnızca Android KeyStore (AES-256-GCM) ile şifrelenmiş eşleştirme jetonu taşır ve `Authorization: Bearer` + `X-Lunax-Token` başlıklarıyla yalnızca izinli companion ve workspace oturum/onay uçlarına erişebilir (`/ws/terminal`, keyfi dosya okuma/yazma ve `/auth/setup` kapalıdır).
- **Masaüstü WebEngine Sertleştirmesi (`lunax_desktop.py`):**
  - `LunaxWebPage.is_feature_allowed()` yalnızca `http(s)://127.0.0.1|localhost|::1` kaynakları için `MediaAudioCapture`, `MediaVideoCapture`, `MediaAudioVideoCapture` ve `Notifications` izinlerini verir; konum (`Geolocation`), ekran yakalama ve dış köken taleplerini varsayılan olarak reddeder.
  - Dış bağlantılar yalnızca `http`/`https` şemaları için OS tarayıcısına yönlendirilir.
- **Acil Durdurma (`DUR` / E-STOP) ve Oyun/OBS Koruması:**
  - Üst HUD `DUR` düğmesi (`lunax_desktop.py`) yerel jetonu güvenli sırayla (`LUNAX_TOKEN`/`REI_TOKEN` -> `~/.lunax/token`/`~/.rei/token` -> `lunax.guard.token()`) çözer, `/lunax/estop` (yedek `/rei/estop`) çağırır ve herhangi bir hata durumunda bunu sessizce yutmak yerine HUD ipucunda ve günlükte görünür kılar.
  - `lunax.game_guard` (güvenlik sertleştirme dalı) tam ekran oyun/OBS algılandığında kamera, jest imleci ve dikkati dağıtan katmanları otomatik olarak düşük güç/duraklatma moduna alır.

---

## 7. Geriye Dönük Uyumlu REI -> Lunax Geçiş Haritası

| Bileşen | Yeni Lunax Yolu / Anahtarı | Otomatik Geçiş / Yedek Davranış |
|---|---|---|
| Masaüstü Ayar & Web Profili | `%LOCALAPPDATA%\Lunax\data` | İlk çalıştırmada `%LOCALAPPDATA%\Rei\data` (`desktop_mascot.json`, `webprofile/`) bozulmadan kopyalanır ve `.migrated_from_rei` yazılır. |
| Python Sanal Ortamı | `.venv`, `%USERPROFILE%\Lunax\.venv` | Bulunamazsa otomatik olarak eski `%USERPROFILE%\Rei\.venv` ve `%LOCALAPPDATA%\Programs\REI\.venv` aranır. |
| Python Modül İçe Aktarma | `import lunax.guard`, `from lunax import android` | `lunax/__init__.py` meta-path yönlendiricisi kod çoğaltmadan `rei.*` modüllerini döndürür. |
| Masaüstü Başlatıcılar | `Lunax.bat`, `lunax_desktop.py`, `Lunax.exe`, `open-lunax.vbs`, `stop-lunax.*`, `lunax-autostart.*` | `REI.bat` -> `Lunax.bat` çağırır; `rei_desktop.py` -> `lunax_desktop.py` re-export eder. |
| Ortam Değişkenleri | `LUNAX_PORT`, `LUNAX_HOST`, `LUNAX_TOKEN`, `LUNAX_DATA_DIR`, `LUNAX_ENABLE_USER_PLUGINS` | `LUNAX_*` boşsa ilgili `REI_*` değişkeni okunur. |
| Android QR & API Başlıkları | `lunax://pair?...`, `X-Lunax-Token`, `/lunax/*` | `QrScanActivity` ve `Api.java` hem `lunax://` hem `rei://` kabul eder; `/lunax/*` 404 verirse `/rei/*` yedeğine düşer; `SharedPreferences("rei")` ve KeyStore `"rei-pairing"` korunur. |
