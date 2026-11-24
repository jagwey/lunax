# Lunax - Hızlı Başlangıç (Quick Start)

Lunax'ı (`v3.3.0-dev` / Lunax Next) Windows, macOS, Linux, Docker veya Android cihazınızda dakikalar içinde çalıştırın.

## 1. Windows Kurulumu (Önerilen)

### Tek Satırlık Yükleyici (PowerShell)

Start menüsünden **PowerShell** açın ve şu komutu çalıştırın:

```powershell
irm https://raw.githubusercontent.com/jagwey/lunax/main/packaging/windows/get-lunax.ps1 | iex
```

Bu komut `https://github.com/jagwey/lunax/releases/download/desktop/Lunax-Setup.exe` yükleyicisini indirir (yayınlandıysa SHA-256 doğrulamasını yapar) ve kurulum sihirbazını açar. Sihirbaz uygulamayı `{localappdata}\Programs\REI` klasörüne kurar. Bu klasör adı bilerek korunur: eski kurulumlar aynı yere güncellenir, beyin ve ayar verileriniz kaybolmaz.

Aynı işi yapan eski komut da çalışmaya devam eder:

```powershell
irm https://raw.githubusercontent.com/jagwey/lunax/main/packaging/windows/get-rei.ps1 | iex
```

### macOS

[Lunax-macOS.dmg](https://github.com/jagwey/lunax/releases/download/desktop/Lunax-macOS.dmg) dosyasını indirip **Lunax**'ı **Applications** klasörüne sürükleyin, ya da Terminal'de şunu çalıştırın:

```bash
curl -fsSL https://raw.githubusercontent.com/jagwey/lunax/main/packaging/macos/get-rei.sh | bash
```

### Kaynak Koddan Çalıştırma (Windows)

```powershell
git clone https://github.com/jagwey/lunax.git "$env:USERPROFILE\Lunax"
cd "$env:USERPROFILE\Lunax"
powershell -ExecutionPolicy Bypass -File install.ps1
```

Kurulum tamamlandıktan sonra:

- **Masaüstü uygulamasını aç:** `Lunax.bat` (veya `python lunax_desktop.py`)
  - `Lunax.bat` ve `lunax_desktop.py` sırasıyla `.venv`, `%USERPROFILE%\Lunax\.venv` ve geriye dönük `%USERPROFILE%\Rei\.venv` Python ortamlarını otomatik algılar.
  - Eski `%LOCALAPPDATA%\Rei\data` (`desktop_mascot.json`, `webprofile/`) ilk açılışta otomatik olarak `%LOCALAPPDATA%\Lunax\data` altına kopyalanır.
- **Arka planda çalıştır:** `wscript //nologo start-lunax.vbs` (günlük: `server\lunax.log`)
- **Durdur:** `stop-lunax.bat`
- **Otomatik başlatma:** `lunax-autostart.bat install` (kapatmak için `lunax-autostart.bat uninstall`)
- **Web arayüzü:** `http://127.0.0.1:7777`

> Eski kısayollar ve betikler için `REI.bat` ve `rei_desktop.py` geriye dönük uyumlu sarmalayıcı olarak korunur.

---

## 2. Linux / macOS (Docker Olmadan)

```bash
git clone https://github.com/jagwey/lunax.git ~/Lunax
cd ~/Lunax
chmod +x install.sh
./install.sh
```

Tarayıcıda `http://127.0.0.1:7777` adresini açın.

---

## 3. Docker ile Çalıştırma

```bash
git clone https://github.com/jagwey/lunax.git lunax && cd lunax
docker compose -f docker-compose.yml up -d
```

HTTPS gerektiğinde `-f docker-compose.https.yml` ekleyin.

---

## 4. Android Companion Bağlantısı

1. Bilgisayarda Lunax'ı açın ve **Ayarlar -> Telefon** bölümünden QR kodunu veya 6 haneli PIN'i görüntüleyin.
2. Android cihazda **Lunax** (`android/`) uygulamasını açın:
   - **Wi-Fi (aynı yerel ağ):** `QR Kodu Kamera ile Tara` düğmesi ile `lunax://pair?...` kodunu okutun veya 6 haneli PIN girin.
   - **USB kablosu (en düşük gecikme):** Telefonda USB Hata Ayıklama açıkken bilgisayarda `adb reverse tcp:7777 tcp:7777` çalışır (`lunax_desktop.py` açılışta bunu otomatik dener) ve telefon `127.0.0.1:7777` üzerinden bağlanır.
3. Sağlayıcı API anahtarları hiçbir zaman telefona gönderilmez; yalnızca Android Keystore ile şifrelenmiş eşleştirme jetonu saklanır.

---

## 5. Politikalar ve İleri Okuma

- [Code signing policy](docs/code-signing-policy.md) · [Privacy policy](PRIVACY.md) · [Security policy](SECURITY.md)
- [Faz 0 Denetim Raporu](docs/LUNAX_NEXT_AUDIT.md)
- [Lunax Next Mimarisi](docs/LUNAX_NEXT_ARCHITECTURE.md)
- [Lunax Next Yol Haritası](docs/LUNAX_NEXT_ROADMAP.md)
- [Sorun Giderme](docs/17-khac-phuc-su-co.md)
