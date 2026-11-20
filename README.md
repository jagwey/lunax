# Rei

Jagwey'in kişisel asistanı. Ses ve kamera açık gelir; el, yüz, bilgisayar ve telefon yerelde çalışır.

Sürüm **3.0.7**. Sahibi [Jagwey](https://github.com/jagwey). Rei bu makinede durur. Kamera ve mikrofon varsayılan olarak açıktır. Panel yalnızca bu bilgisayar ve aynı yerel ağdan, bir belirteçle açılır.

## Ne yapar

- Ses ve kamera açık başlar. Avuç içi ya da "Rei" uyanışı yeter.
- El hareketleri imleci, tıklamayı ve panelleri yönetir. "Rei dur" ya da yumruk motorları keser.
- Sahibin yüzünü yerelde tanır. Kayıt şifrelidir ve makineden çıkmaz.
- Bilgisayarın tamamını ve ADB ile telefonu yönetir. Her hareket için ayrı onay yoktur.
- Android eşlik uygulaması QR ile eşleşir.
- Arc reactor ve masa robotu `devices/` köprüsünden bağlanır.

## Kurulum

Güncel dosyalar `Rei-Setup-3.0.7.exe` ve taşınabilir paket `Rei-3.0.7-portable.zip`.

- [jagwey/rei v3.0.7](https://github.com/jagwey/rei/releases/tag/v3.0.7)
- İndirme deposu: [jagwey/rei-releases](https://github.com/jagwey/rei-releases/releases)

Taşınabilir paket açılınca:

```powershell
powershell -ExecutionPolicy Bypass -File .\install-rei.ps1
.\REI.bat
```

`install.ps1` kurucunun çalıştırdığı tam betiktir. Oturum açılınca kendiliğinden başlaması için `rei-autostart.bat` vardır.

## Telefon

Paneldeki telefon bölümü bir QR üretir. Android uygulaması (`com.jagwey.rei.companion`) bu kodu okur ve aynı belirteçle bu makineye bağlanır. Eşleşme adresi `rei://pair` biçimindedir ve yalnızca yerel ağ içindir.

## El hareketleri

| El | Hareket | Sonuç |
| --- | --- | --- |
| Sağ | Açık avuç | Uyan |
| Sağ | Tutam | Tıkla |
| Sağ | İşaret | İmleç |
| Sağ | Kaydır | Panel değiştir |
| Sağ | Başparmak yukarı | Onayla |
| Sağ | Başparmak aşağı | Mikrofonu kapat |
| Sol | OK işareti | Sol tık, basılı tutunca sürükle |
| Sol | V | Sağ tık |
| Sol | Yumruk | Çift tık |
| Her iki | Yumruk, "Rei dur" | Motorları durdur |

## Cihazlar

`devices/` klasörü arc reactor ve masa robotu için köprüdür. Durum aynı hatta toplanır ve paneldeki Cihazlar bölümünde görünür. Donanım yalnızca localhost ve yerel ağdan konuşur.

## Ayar

`rei/config.json` sesi, kamerayı, yüz tanımayı ve cihaz izin listesini tutar. Belirteç `REI_TOKEN` ortam değişkeninde ya da `~\.rei\token` dosyasındadır. Panel kapısı `7777` dir.

## Yol haritası

Sürüm notları ve sıradaki işler [PROGRESS.md](PROGRESS.md) içindedir.

Teşekkürler: arayüz temeli [javis-os](https://github.com/blogminhquy/javis-os) (MIT) projesinden.
