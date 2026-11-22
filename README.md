<div align="center">

# Lunax

### Yerel Çoklu-Ajan Çalışma Alanı ve Kişisel Yapay Zekâ Asistanı (`v3.3.0-dev` · Lunax Next)

Lunax; **Claude Code, Codex CLI, Ollama, Antigravity CLI** ve API modellerini tek bir yerel çalışma alanında birleştiren, kendi makinenizde çalışan, **PySide6 Masaüstü + FastAPI + İkinci Beyin + Android Companion** platformudur.

[![License: MIT](https://img.shields.io/badge/license-MIT-22c55e)](LICENSE)
[![Python 3.12](https://img.shields.io/badge/python-3.12-3776ab?logo=python&logoColor=white)](requirements.txt)
[![MCP](https://img.shields.io/badge/tools-Model%20Context%20Protocol-8b5cf6)](https://modelcontextprotocol.io)

[Hızlı Başlangıç](QUICKSTART.md) · [Denetim Raporu](docs/LUNAX_NEXT_AUDIT.md) · [Mimari](docs/LUNAX_NEXT_ARCHITECTURE.md) · [Yol Haritası](docs/LUNAX_NEXT_ROADMAP.md) · [Güvenlik](SECURITY.md) · [Gizlilik](PRIVACY.md)

</div>

---

## Lunax Next (`v3.3.0-dev`) Neler Getiriyor?

Temel sürüm `3.2.1` üzerine inşa edilen **Lunax Next**, eski `REI` adlandırmasını geriye dönük tam uyumlulukla **Lunax** markasına taşır ve yerel çoklu-ajan kodlama / asistan platformunu birleştirir:

- **Native Masaüstü Kabuğu (`lunax_desktop.py` / `Lunax.exe`)**: `PySide6 + QWebEngineView + QSystemTrayIcon`, otomatik yerel sunucu yönetimi (`127.0.0.1:7777`), `Ctrl+Alt+Space` global kısayolu, 5 sn sağlık watchdog'u, `LunaxTopHudOverlay` üst komuta çubuğu ve **Kaedehara Kazuha** / **Hologram Çekirdek** masaüstü maskotu.
- **Sıfır Veri Kaybı ile Geçiş**: Masaüstü ayarları `%LOCALAPPDATA%\Lunax\data` altında tutulur ve ilk açılışta eski `%LOCALAPPDATA%\Rei\data` (`desktop_mascot.json` ve `webprofile/`) otomatik kopyalanır. Mevcut `.venv`, `%USERPROFILE%\Lunax\.venv` ve eski `%USERPROFILE%\Rei\.venv` ortamları otomatik bulunur.
- **Çoklu-Ajan Çalışma Alanı (Lunax Workspace)**: Proje klasörü, Git worktree izolasyonu, SQLite WAL olay kaydı, onay kapılı diff/merge akışı ve sağlayıcı adaptörleri (Claude Code, Codex CLI, Ollama, Antigravity CLI/ACP).
- **Sertleştirilmiş Güvenlik & Gizlilik**: Localhost/LAN sınırı, kısa ömürlü eşleştirme PIN'i, daraltılmış `QWebEnginePage` izin listesi (yalnızca localhost mikrofon/kamera/bildirim), yerel API anahtarı saklama (telefonlara asla API anahtarı gönderilmez), `DUR` (E-STOP) ve yüz/el gizlilik koruması.
- **Android Companion (`android/`)**: `lunax://pair` (ve geriye dönük `rei://pair`) QR tarama, 6 haneli PIN, USB `adb reverse`, canlı telemetri, uzaktan ses/ekran/E-STOP kontrolü ve **Lunax Workspace** aktif ajan / onay yönetimi.

---

## Hızlı Başlangıç (Windows)

```powershell
git clone https://github.com/jagwey/lunax.git Lunax
cd Lunax
powershell -ExecutionPolicy Bypass -File install.ps1
```

Kurulumdan sonra başlatma ve yönetim komutları:

| İşlem | Komut | Not |
|---|---|---|
| **Masaüstü Uygulamasını Aç** | `Lunax.bat` veya `python lunax_desktop.py` | `Lunax.exe` varsa doğrudan onu, yoksa PySide6 kabuğunu başlatır (eski `REI.bat` geriye dönük sarmalayıcıdır) |
| **Arka Planda Başlat** | `wscript //nologo start-lunax.vbs` | Günlük dosyası: `server\lunax.log` |
| **Pencereyi Aç (Sunucuyu Yeniden Başlatmadan)** | `wscript //nologo open-lunax.vbs` | Masaüstü / Başlat menüsü kısayol hedefi |
| **Durdur** | `stop-lunax.bat` | Masaüstü kabuğu + yerel sunucuyu güvenli kapatır |
| **Windows Açılışında Başlat** | `lunax-autostart.bat install` | Kapatmak için `lunax-autostart.bat uninstall` (eski `rei-autostart.bat` yerine geçer) |

Tek satırlık Windows yükleyici (PowerShell):

```powershell
irm https://raw.githubusercontent.com/jagwey/lunax/main/packaging/windows/get-lunax.ps1 | iex
```

Ayrıntılı kurulum (Windows, macOS, Linux, Docker, Android): [QUICKSTART.md](QUICKSTART.md).

---

## Yapılandırma (`.env` ve Değişken Geçişi)

`env.example` dosyasını `.env` olarak kopyalayıp ihtiyacınız olan değerleri düzenleyebilirsiniz. Tüm değişkenlerin ayrıntılı referansı [docs/en/16-env-configuration.md](docs/en/16-env-configuration.md) dosyasındadır.

Lunax Next birincil olarak `LUNAX_*` değişkenlerini kullanır ve mevcut kurulumların bozulmaması için eski `REI_*` değişkenlerini geriye dönük yedek olarak destekler:

| Birincil (`LUNAX_*`) | Geriye Dönük Yedek (`REI_*`) | Açıklama | Varsayılan |
|---|---|---|---|
| `LUNAX_HOST` | `REI_HOST` | Dinleme adresi (`127.0.0.1` yerel, `0.0.0.0` LAN) | `127.0.0.1` |
| `LUNAX_PORT` | `REI_PORT` | HTTP / WebSocket portu | `7777` |
| `LUNAX_TOKEN` | `REI_TOKEN` | Yerel / Companion API jetonu (`~/.lunax/token` veya `~/.rei/token`) | *(otomatik)* |
| `LUNAX_DATA_DIR` | — | Masaüstü profil/maskot veri dizini | `%LOCALAPPDATA%\Lunax\data` |
| `LUNAX_STATE_DIR` | `REI_STATE_DIR` | Sunucu ayarları, oturumlar ve şifreleme anahtarı | `server/` |
| `LUNAX_REQUIRE_LOGIN` | `REI_REQUIRE_LOGIN` | Oturum kapısını zorla (`1`/`0`) | *(otomatik)* |
| `LUNAX_ENABLE_USER_PLUGINS` | `REI_ENABLE_USER_PLUGINS` | Kullanıcı Python eklentileri (`false` kapatır) | *(açık)* |
| `WORKSPACE_NAME` / `LUNAX_WORKSPACE_NAME` | — | Çalışma alanı görünen adı | `Lunax` |
| `TTS_VOICE` / `TTS_RATE` | — | Edge TTS sesi ve hızı | `tr-TR-EmelNeural` / `+5%` |

---

## Teknik Belgeler (Lunax Next)

- **[Faz 0 Denetim Raporu](docs/LUNAX_NEXT_AUDIT.md)**: Mevcut kod tabanı envanteri, özellik olgunluk matrisi, doğrulanmış CLI/lisans tablosu, güvenlik bulguları ve REI -> Lunax geçiş matrisi.
- **[Lunax Next Mimarisi](docs/LUNAX_NEXT_ARCHITECTURE.md)**: 9 katmanlı modüler Python/PySide6/FastAPI mimarisi, ProviderAdapter + ACP stratejisi, SQLite WAL olay kalıcılığı, Git worktree izolasyonu ve güvenlik modeli.
- **[Yol Haritası](docs/LUNAX_NEXT_ROADMAP.md)**: Faz 0'dan Faz 5'e aşamalı teslimatlar ve kabul kriterleri.
- **[Genel Kod Mimarisi](ARCHITECTURE.md)**: Sunucu modül haritası ve mevcut bileşenlerin özeti.

---

## Güvenlik, Gizlilik ve Lisans

- **Güvenlik açıkları**: Lütfen herkese açık Issue açmak yerine [SECURITY.md](SECURITY.md) adımlarını izleyin.
- **Politikalar**: [Code signing policy](docs/code-signing-policy.md) · [Privacy policy](PRIVACY.md)
- **Lisans & Atıf**: **MIT Lisansı** altında açık kaynaklıdır ([LICENSE](LICENSE)). Üst akış MIT atfı [NOTICE](NOTICE) dosyasında korunmaktadır.
