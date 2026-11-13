# Rei 3.0.0

Jagwey'in kişisel asistanı. Arayüz [Rei](https://github.com/blogminhquy/rei-os) panosunun aynısıdır ve her yerde **Rei** yazar. Eski AionUi masaüstü arayüzü bu dalda yoktur; `legacy-2.0.1` etiketi ve `legacy/aionui` dalı 2.0.1 ağacını tutar.

Based on the imported assistant (MIT). See [NOTICE](NOTICE) and [LICENSE](LICENSE). Durum ve sıradaki iş: [PROGRESS.md](PROGRESS.md).

## Windows 11

Makine: i5-12500H, RTX 3060 Ti, 8 GB RAM. `uv` kuruluysa onu kullanın. MediaPipe lite model, 15 fps, CPU. Kamera ve mikrofon açılışta açıktır. Kırmızı nokta kamera açıkken durur. `Ctrl+Shift+M` ikisini de keser. `Ctrl+Shift+H` kamerayı açıp kapatır.

```bat
powershell -ExecutionPolicy Bypass -File install-rei.ps1
REI.bat
```

`REI.bat` sunucuyu `0.0.0.0:7777` üzerinde açar (bu PC ve LAN). Genel internet adresleri reddedilir. Jeton `%USERPROFILE%\.rei\token` dosyasındadır. Tarayıcı bu bilgisayarda jetonu kendisi alır. Başka bir cihaz için adrese bir kez `?rei_token=` ekleyin.

Herkese açmak (varsayılan değil):

```bat
set REI_EXPOSE_PUBLIC=1
```

Uyumluluk başlatıcıları duruyor: `REI.bat` ve `rei-autostart.bat`. Günlük kullanım `REI.bat`.

## Ne açık gelir

- Ses: uyandırma sözcüğü **Rei** ve konuşma tanıma (Türkçe ağırlıklı, her dört oturumdan biri İngilizce). Avuç **veya** "Rei" dinlemeyi başlatır. İkisi birden gerekmez.
- El hareketleri: yumruk iptal, sıkıştırma tıklama, işaret parmağı imleç, iki parmak kaydırma sekme, başparmak onay, başparmak aşağı sessiz. Eşik yaklaşık 300 ms. `dashboard/gestures.json`.
- Bilgisayar: kabuk, dosya, uygulama, klavye/fare, ekran görüntüsü, pano, ses, güç. Onay sorulmaz. `rei/config.json` içinde `confirm_actions` bunu geri açar.
- Telefon: USB hata ayıklama veya `adb connect`. Bilgi, ekran görüntüsü, dokunma, kaydırma, yazı, uygulama, bildirim (`dumpsys`), push/pull, apk kur/kaldır, `scrcpy` varsa yansıtma.
- Güncelleme: `REI_AUTO_UPDATE=1` iken `jagwey/rei-releases` içindeki `android-v*` paketini indirip `adb install -r` çalıştırır. `v*` Windows paketini de kontrol eder.
- Motorlar: yalnızca "Rei dur" ve yumruk, ya da paneldeki E-stop. Servolar ortaya döner, halka söner.

Ayrıntı: [docs/devices.md](docs/devices.md), [docs/ROADMAP.md](docs/ROADMAP.md).

## English

Rei 3.0.0 is Jagwey's assistant. The UI is the Rei dashboard, branded Rei. The old AionUi app is on tag `legacy-2.0.1` and branch `legacy/aionui`.

On Windows 11, with uv installed:

```bat
powershell -ExecutionPolicy Bypass -File install-rei.ps1
REI.bat
```

`REI.bat` binds `0.0.0.0` and rejects public peers. The token is `%USERPROFILE%\.rei\token`. Set `REI_EXPOSE_PUBLIC=1` only if you mean to publish it. The upstream launchers `REI.bat` and `rei-autostart.bat` still start the same server.

Voice and the camera start on. Either an open palm or the wake word "Rei" starts listening. PC and phone commands do not ask first; `confirm_actions` in `rei/config.json` turns the questions back on. Motors stop only on "Rei dur" plus a fist. This PC has 8 GB of RAM, so the hand model is the lite file at 15 fps on the CPU.

## Geliştirme

```bash
uv venv .venv && uv pip install -r requirements.txt
cd server && ../.venv/bin/python main.py
```

```bash
node tests/js/test_rei_gesture.js
python tests/python/test_rei_devices.py
python tests/run.py rei_devices
```
