<div align="center">

# Lunax

**Beyni değiştirilebilen kişisel yapay zekâ ajanı.** İşini ve hayatını bağladığın kaynaklardan okur, raporlar, senin yerine iş yapar.

[![License: MIT](https://img.shields.io/badge/license-MIT-22c55e)](LICENSE)
[![Python 3.12](https://img.shields.io/badge/python-3.12-3776ab?logo=python&logoColor=white)](requirements.txt)
[![MCP](https://img.shields.io/badge/tools-Model%20Context%20Protocol-8b5cf6)](https://modelcontextprotocol.io)

[İndir](https://github.com/jagwey/lunax/releases/latest) · [Hızlı Başlangıç](QUICKSTART.md) · [English](README.en.md) · [Tiếng Việt](docs/i18n/vi/README.md) · [Güvenlik](SECURITY.md) · [Gizlilik](PRIVACY.md)

![Lunax ana ekranı, panel stili](docs/images/hud-panel.png)

</div>

## Lunax nedir?

Lunax kendi makinende ya da sunucunda çalışan bir ajandır. Belli bir sektöre bağlı değildir: hangi kaynakları bağladıysan (satış, reklam, takvim, e-posta, notlar, finans) onlardan gerçek rakamlarla rapor verir.

- **Değiştirilebilen beyin:** ana modeli Modeller sayfasından seçersin, istediğin an değiştirirsin.
- **Her beyne aynı araç seti:** bağlı MCP'ler, dosyalar, skill'ler, görev kuyruğu, hatırlatıcılar, döngüler ve eklentiler MCP Hub üzerinden her motora açıktır.
- **İkinci Beyin:** notlar, wiki ve uzun süreli hafıza aynı kasada durur.

## 11 motor

| Abonelikle (ayrı API satın almadan) | API anahtarıyla |
|---|---|
| Claude Code | OpenRouter |
| ChatGPT (Codex üzerinden) | OpenAI API |
| Grok Build | Anthropic API |
| Antigravity CLI | Google Gemini |
| | Groq |
| | DeepSeek |
| | Ollama (Ollama Cloud) |

CLI motorlarında kabuk, web ve paralel alt ajanlar yerleşiktir. API motorları kabuk (`rei_terminal`), web araması ve kasa araçlarını Lunax üzerinden alır.

## Ana ekran (HUD)

Ana ekranın üç stili var, **Tema menüsü > Ana ekran stili** altından seçilir. Kapalı seçilirse doğrudan sohbet açılır. Dar ekranda panel önce yörüngeye (900px altı), sonra ağa (600px altı) geçer.

| Panel | Yörünge | Ağ |
|---|---|---|
| ![Panel](docs/images/hud-panel.png) | ![Yörünge](docs/images/hud-orbit.png) | ![Ağ](docs/images/hud-net.png) |

## Çalışma Alanı

Kod projelerinde ajanları yönettiğin ekran.

![Çalışma Alanı, açık bir oturumla](docs/images/workspace.png)

- **Projeler ve oturumlar:** her oturum bir motor ve model seçer, istersen ayrı Git worktree'de çalışır.
- **Kontrol noktaları:** her tur bir kontrol noktası bırakır, istediğin tura geri dönebilirsin.
- **Kalıcı terminal:** her oturuma sunucuda canlı kalan gerçek bir terminal (PTY); ekran yenilense de kapanmaz.
- **Onaylar:** Güvenli modda araç çağrıları senin onayını bekler.
- **Görsel ekleme:** mesaja en fazla 6 görsel (PNG, JPEG, GIF, WebP, 8MB'a kadar).
- **Düşünme seviyesi:** low, medium, high, max.
- **Git:** Commit ve Push düğmeleri; `gh` kuruluysa PR açma.

## Telefon

- **Eşleştirme QR'ı:** giriş ekranında, yalnızca aynı makinedeki tarayıcıya gösterilir. Android uygulamasıyla okut, eşleşsin.
- **Android uygulaması:** sunucu durumu, Çalışma Alanı oturumları, bekleyen onaylar ve acil durdurma (E-STOP).

![Giriş ekranı, QR bulanıklaştırıldı](docs/images/login-qr.png)

<sub>QR ve eşleştirme kodu bu görselde gizlenmiştir.</sub>

## Kurulum

Tüm dosyalar: **[github.com/jagwey/lunax/releases/latest](https://github.com/jagwey/lunax/releases/latest)**

### Windows

1. Son sürümden `Lunax-Setup-<sürüm>.exe` dosyasını indir ve çalıştır.
2. Sihirbaz Python ortamını kurar; istersen masaüstüne Lunax simgesi ekler.

Komut satırından tercih edersen:

```powershell
irm https://raw.githubusercontent.com/jagwey/lunax/main/packaging/windows/get-lunax.ps1 | iex
```

Kaynaktan kurmak için: depoyu klonla, sonra `powershell -ExecutionPolicy Bypass -File install.ps1`. Açmak için `Lunax.bat`, Windows açılışında başlatmak için `lunax-autostart.bat install`, durdurmak için `stop-lunax.bat`.

Sonradan yeni bir CLI motoru (örneğin Codex) kurarsan Lunax'ı yeniden başlat: çalışan süreç eski PATH'i tutar.

### Android

1. Son sürümden `Lunax-<sürüm>-android.apk` dosyasını telefona indir ve kur.
2. Bilgisayardaki giriş ekranında çıkan QR'ı uygulamayla okut.

### Linux / VPS

```bash
git clone https://github.com/jagwey/lunax.git
cd lunax
./install.sh
```

`install.sh` Python, Node ve Claude Code CLI'ı kurar, sanal ortamı hazırlar ve bir systemd servisi kaydeder (varsayılan port 7777).

### Docker

```bash
git clone https://github.com/jagwey/lunax.git
cd lunax
docker compose -f docker-compose.build.yml up -d --build
```

Ayrıntılar (macOS dahil): [QUICKSTART.md](QUICKSTART.md) · Sunucu kurulumu: [DEPLOY.md](DEPLOY.md)

## Belgeler

- [Hızlı Başlangıç](QUICKSTART.md)
- [Mimari](ARCHITECTURE.md)
- [Ortam değişkenleri](docs/en/16-env-configuration.md)
- [Katkı rehberi](CONTRIBUTING.md)

## Güvenlik, gizlilik, lisans

- Güvenlik açıklarını herkese açık Issue yerine [SECURITY.md](SECURITY.md) üzerinden bildir.
- [Code signing policy](docs/code-signing-policy.md) · [Privacy policy](PRIVACY.md)
- **MIT Lisansı** ([LICENSE](LICENSE)). Üst akış atfı [NOTICE](NOTICE) dosyasındadır.
