# Rei

Jagwey'in kişisel asistanı: ses ve kamera açık gelir, eli ve yüzü tanır, bilgisayarı ve telefonu yerelde yönetir.

Sahibi [Jagwey](https://github.com/jagwey). Rei, evdeki makinede çalışır. Kamera ve mikrofon varsayılan olarak açıktır. Ağ dışına çıkmaz; panel yalnızca bu bilgisayar ve aynı yerel ağdan, bir belirteçle açılır.

## Neler yapar

- Ses ve kamera açık başlar. Avuç içi ya da "Rei" uyanışı yeter.
- El hareketleri imleci, tıklamayı ve panelleri yönetir. Yumruk motorları durdurur.
- Sahibin yüzünü yerelde tanır. Kayıt şifrelidir ve makineden çıkmaz.
- Bilgisayarın tamamını ve ADB ile telefonu yönetir. Her hareket için ayrı onay yoktur.
- Android eşlik uygulaması QR ile eşleşir.
- Arc reactor ve masa robotu `devices/` köprüsünden bağlanır.

## Kurulum

Windows kurucusu `Rei-Setup-<sürüm>.exe` dosyasıdır. Yayınlar: [jagwey/rei-releases](https://github.com/jagwey/rei-releases/releases).

Taşınabilir kurulum, bu klasörde:

```powershell
powershell -ExecutionPolicy Bypass -File .\install-rei.ps1
.\REI.bat
```

`install-rei.ps1` bağımlılıkları kurar. `REI.bat` paneli açar. Oturum açılınca kendiliğinden başlaması için `rei-autostart.bat` vardır. Kurucunun çalıştırdığı tam betik `install.ps1` dosyasıdır. Yeni bir komut satırı aracı eklediyseniz Rei'yi yeniden başlatın.

## Telefon

Paneldeki telefon bölümü bir QR üretir. Android uygulaması bu kodu okur ve aynı belirteçle bu makineye bağlanır. Eşleşme adresi `rei://pair` biçimindedir ve yalnızca yerel ağ içindir.

## El hareketleri

| El | Hareket | Sonuç |
| --- | --- | --- |
| Sağ | Avuç içi | Uyan |
| Sağ | Tutam | Tıkla |
| Sağ | İşaret | İmleç |
| Sağ | Kaydır | Panel değiştir |
| Sağ | Başparmak yukarı | Onayla |
| Sağ | Başparmak aşağı | Mikrofonu kapat |
| Sol | OK işareti | Sol tık, basılı tutunca sürükle |
| Sol | V | Sağ tık |
| Sol | Yumruk | Çift tık |
| Her iki | Yumruk (dur emri) | Motorları durdur |

## Cihazlar

`devices/` klasörü arc reactor ve masa robotu için köprüdür. Durum aynı veriyolunda toplanır ve paneldeki Cihazlar bölümünde görünür. Donanım yalnızca localhost ve yerel ağdan konuşur. "Rei dur" ya da yumruk motorları keser.

## Ayar

`rei/config.json` sesi, kamerayı, yüz tanımayı ve cihaz izin listesini tutar. Belirteç `REI_TOKEN` ortam değişkeninde ya da `~\.rei\token` dosyasındadır. Panel kapısı `7777` dir.

## Yol haritası

Sürüm notları ve sıradaki işler [PROGRESS.md](PROGRESS.md) içindedir.

Teşekkürler: arayüz temeli [javis-os](https://github.com/blogminhquy/javis-os) (MIT) projesinden.
