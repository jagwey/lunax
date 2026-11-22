# Lunax Next — Aşamalı Yol Haritası (Roadmap)

Bu yol haritası, **Lunax Next** (`v3.3.0-dev` -> `v4.0`) dönüşümünü somut teslimatlar, teknik bağımlılıklar ve ölçülebilir **kabul kapıları (Acceptance Gates)** ile 6 faz halinde planlar.

---

## Genel Görünüm

```mermaid
flowchart LR
    F0["Faz 0: Denetim<br/>(Tamamlandi)"] --> F1["Faz 1: Workspace MVP +<br/>Guvenlik + Rebrand"]
    F1 --> F2["Faz 2: Genisletilmis<br/>Saglayicilar & ACP"]
    F2 --> F3["Faz 3: Coklu-Ajan<br/>Koordinasyonu"]
    F3 --> F4["Faz 4: Mobil Workspace<br/>& TLS/mTLS Companion"]
    F4 --> F5["Faz 5: Asistan, Ses,<br/>Goruntu & ESP32 Birlesimi"]
```

---

## Faz 0 — Teknik Denetim ve Baz Doğrulama (`Tamamlandı ✅`)

### Teslimatlar
- `3.2.1` (`2bd0293`) kod tabanı, `server/`, `dashboard/`, `rei/`, `devices/`, `android/`, `packaging/` tam envanteri.
- 7 zorunlu dış GitHub referansının (`t3code`, `codex`, `claude-code`, `gemini-cli`, `opencode`, `ollama`, `antigravity-sdk-python`) lisans ve kullanım koşulu doğrulaması.
- Yerel Windows geliştirme makinesindeki kurulu CLI ve `.venv` doğrulaması (`claude 2.1.330`, `codex 0.171.0`, `ollama 0.40.14`, `agy.EXE`).
- Baz test koşuları: üst düzey `tests/test_*.py` **14/14 PASS**, `tests/run.py coding --jobs 4` **7/7 PASS**.
- Kritik / Yüksek / Orta güvenlik açıklarının tespiti ve 4 paralel uygulama dalına bölünmesi.
- `docs/LUNAX_NEXT_AUDIT.md`, `docs/LUNAX_NEXT_ARCHITECTURE.md` ve `docs/LUNAX_NEXT_ROADMAP.md` belgelerinin hazırlanması.

### Kabul Kapısı
- Tüm bulgular doğrulanmış kanıta dayalıdır; doğrulanmayan donanım/araçlar açıkça `eksik` veya `doğrulanamadı` olarak işaretlenmiştir. ✅

---

## Faz 1 — Çoklu-Ajan Çalışma Alanı MVP + Güvenlik Sertleştirme + Tam Lunax Yeniden Adlandırma (`Aktif Faz`)

### Paralel Çalışma Akışları ve Teslimatlar
1. **Çalışma Alanı Çekirdeği (`server/lunax_workspace/`)**
   - Proje kaydı, ajan oturumları, SQLite WAL olay kalıcılığı ve çökme kurtarma.
   - Git worktree izolasyonu, canlı diff görünümü ve onay kapılı birleştirme (`/lunax/workspace/*`).
   - İlk sağlayıcı adaptörleri: **Claude Code**, **Codex CLI**, **Ollama** (yerel HTTP).
2. **Güvenlik Sertleştirme (`lunax-security-hardening`)**
   - `/pair` proxy başlık atlatmasının kapatılması ve süresi dolan tek kullanımlık 6 haneli PIN.
   - `LanOnly` ara yazılımında companion jetonu kapsamının sıkılaştırılması (`/ws/terminal` ve tam pano engeli).
   - `rei/pc.py` PowerShell ve `rei/android.py` ADB kabuk enjeksiyonlarının giderilmesi.
   - Google Workspace tehlike etiketleri (`*share*`, `*upload*`), `/auth/setup` loopback kilidi, Windows DPAPI sır sarmalama, `secret_guard`/`secret_redact` iyileştirmeleri ve `rei/game_guard.py`.
3. **Web Çalışma Alanı Arayüzü (`dashboard/`)**
   - Proje/oturum/diff/onay görünümü, `Lunax` marka bütünlüğü, canlı ajan akışı.
4. **Masaüstü Kabuğu, Başlatıcılar, Paketleme ve Android Companion (`bu dal`)**
   - `lunax_desktop.py` (`APP_NAME="Lunax"`, `Jagwey.Lunax.Desktop.4`, `Lunax_Desktop_SingleInstance_v4_*`, `%LOCALAPPDATA%\Lunax\data` otomatik tek seferlik göç, daraltılmış `QWebEnginePage` izinleri, düzeltilmiş HUD `DUR`/`Dinle` jeton akışı).
   - `rei_desktop.py` ve `REI.bat` geriye dönük sarmalayıcıları; `lunax/__init__.py` paket ad alanı yönlendiricisi.
   - `Lunax.bat`, `start-lunax.vbs`, `open-lunax.vbs`, `stop-lunax.*`, `lunax-autostart.*`, `Lunax.spec`, `packaging/windows/lunax-setup.iss`, `packaging/windows/get-lunax.ps1`.
   - Android Companion: `Lunax` markası, `Updates.java` -> `jagwey/lunax`, `lunax://pair` + `rei://pair` QR desteği, `BuildConfig`/`PackageManager` sürüm senkronu, `privacy.camera` telemetri düzeltmesi, `op: "volume"` adım düzeltmesi ve **Lunax Workspace** aktif ajan / onay kartı.

### Kabul Kapıları
- 4 dalın birleşimi sonrası tüm üst düzey `tests/test_*.py` (`test_kazuha_motion.py` dahil) ve `tests/run.py` hedef paketleri %100 yeşil.
- Güvenlik regresyon testleri: proxy atlatma, companion `/ws/terminal` erişimi, PowerShell/ADB enjeksiyonu ve localhost dışı WebEngine izin talepleri reddedilir.
- Eski `rei_desktop.py` ve `REI.bat` ile başlatma, mevcut `%LOCALAPPDATA%\Rei\data` verilerini kaybetmeden çalışır.
- Nihai entegre test raporu (`docs/LUNAX_NEXT_TEST_REPORT.md`) Verifier tarafından gerçek koşu çıktılarıyla üretilir.

---

## Faz 2 — Genişletilmiş Sağlayıcılar, ACP ve Kullanım/Maliyet Telemetrisi

### Teslimatlar
- **Gemini CLI** (`google-gemini/gemini-cli`, Apache-2.0) ve **OpenCode** (`anomalyco/opencode`, MIT) için `ProviderAdapter` implementasyonları (yalnızca PATH üzerinde kuruluysa otomatik görünür).
- **Antigravity ACP (`antigravity-acp`)** JSON-RPC stdio adaptörü ve `agy.EXE` / `antigravity-sdk-python` ile açık yetenek ayrımı.
- **Ollama Yerel Model Yöneticisi:** Servis durum algılama, yerel model listesi/indirme, donanım RAM/VRAM uyarıları (8 GB RAM profilleri için otomatik nicemlenmiş model önerisi).
- **Birleşik Kullanım & Maliyet Panosu:** Oturum, proje ve sağlayıcı bazında token/süre/kota izleme ve hız sınırı (`limit_resume`) uyumu.

### Kabul Kapıları
- Her yeni adaptör için sahte süreçli birim testi + kuruluysa canlı smoke testi geçer; kurulu olmayan CLI'lar kullanıcıya net kurulum yönergesi ile `kurulu değil` olarak görünür.
- Sağlayıcı değiştirildiğinde proje bağlamı, olay geçmişi ve onay akışı kesintisiz devam eder.

---

## Faz 3 — Çoklu-Ajan Koordinasyonu ve Otonom Kalite Hattı

### Teslimatlar
- Aynı proje üzerinde paralel çalışan worktree ajanları için **dosya çakışma erken uyarısı** (`git merge-tree` tabanlı ön kontrol).
- **Rol Tabanlı Ajan Aktarımı (Handoff):** Araştırmacı (salt-okunur) -> Uygulayıcı (worktree) -> Doğrulayıcı (test + diff inceleme) ardışık akışları.
- Oturum başına otomatik test komutu tanımlama ve birleştirme öncesi zorunlu doğrulama kapısı.
- Kanban görev kuyruğu (`tasks.py`) ile Lunax Workspace oturumları arasında çift yönlü bağlama.

### Kabul Kapıları
- En az 2 paralel worktree ajanının birbirinin dosyalarını bozmadan çalışıp çakışma kontrolünden geçerek onaylı birleştirme yapması otomatik entegrasyon testiyle doğrulanır.

---

## Faz 4 — Mobil Çalışma Alanı ve TLS/mTLS Companion (Android & Galaxy Tab S11 Ultra)

### Teslimatlar
- **Galaxy Tab S11 Ultra & Tablet Geniş Ekran Düzeni:** İki sütunlu çalışma alanı görünümü (sol: proje/oturum listesi ve canlı onay kuyruğu; sağ: canlı terminal/diff akışı ve komut girişi).
- **Aktarım Güvenliği (TLS / mTLS):** Yerel sertifika otoritesi (self-signed LAN CA + QR içinde sertifika parmak izi sabitleme / certificate pinning) ile düz HTTP LAN trafiğinin sonlandırılması.
- **Anlık Diff İnceleme ve Bildirim Eylemleri:** Android bildirim çubuğundan doğrudan onay detayını açma, tek dokunuşla ajan durdurma (`cancel`) ve sesli görev başlatma.
- **Unicode Yol Sorunu Olmayan CI APK Hattı:** Android derlemesini ASCII geçici dizinde çalıştırıp imzalı `Lunax-Android-<sürüm>.apk` + SHA-256 yayınlayan otomatik paketleme.

### Kabul Kapıları
- Gerçek Android telefon/tablet üzerinde Wi-Fi (TLS sertifika sabitlemeli) ve USB (`adb reverse`) üzerinden oturum oluşturma, canlı durum izleme, onay/red ve `DUR` (E-STOP) uçtan uca doğrulanır.
- Ağ yakalama testinde düz metin jeton veya API anahtarı trafiği sıfırdır.

---

## Faz 5 — Kişisel Asistan, Ses, Görüntü ve ESP32-S3 Robotik Birleşimi

### Teslimatlar
- **Tekil Durum Otobüsü (`StateBus`):** Çalışma alanı ajan durumlarının (`running`, `waiting_approval`, `error`, `estop`) masaüstü Kazuha/Hologram maskotu, Üst HUD, Android Companion ve ESP32-S3 cihazlarına tek merkezden yansıtılması.
- **Düşük Gecikmeli Sesli Kodlama & Brifing:** Yerel `faster-whisper` / `Vosk` ile eller serbest ajan yönetimi, sabah/akşam çalışma alanı özeti.
- **Oyun / Tam Ekran / OBS Akıllı Profilleri:** Tam ekran oyun veya yayın sırasında otomatik sessiz/düşük CPU modu; çıkışta kesintisiz geri dönüş.
- **ESP32-S3 Donanım Doğrulaması:** `firmware/arc_reactor` (WS2812B LED halkası) ve `firmware/desk_robot` (2x MG90S servo + GC9A01 ekran) için fiziksel donanım entegrasyonu ve <150 ms E-STOP tepki ölçümü.

### Kabul Kapıları
- Fiziksel kamera + mikrofon + ESP32-S3 donanım üzerinde gecikme (<150 ms E-STOP), sahip yüz kilidi güvenliği ve tam ekran oyun sırasında sıfır istenmeyen jest tetiklemesi canlı kabul testiyle doğrulanır.
