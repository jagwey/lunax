# Üçüncü taraf kaynaklar

Yeni özgün REI geliştirmeleri kapalı kaynak olarak tutulur. Bu tercih üçüncü
taraf lisanslarını veya daha önce MIT ile dağıtılmış materyalin izinlerini
değiştirmez. Önceki REI MIT bildirimi
`third_party/REI-PREVIOUS-MIT-LICENSE.txt` içinde korunur.

`desktop/` altındaki Ari kaynakları **DO0OG/Ari-VoiceCommand** projesinden,
`766807a68e6552000dc15df3abc0ed67830e3ddf` commit'inden alınmıştır.
Kaynak: https://github.com/DO0OG/Ari-VoiceCommand

MIT License — Copyright (c) 2023 [MAD_DOGGO].
Tam lisans metni [third_party/ari/LICENSE](third_party/ari/LICENSE) içinde korunur.
Orijinal dosya hash'leri [kaynak kaydında](third_party/ari/source.json), REI için
değiştirilen dosyalar [değişiklik kaydında](third_party/ari/modified-files.json) bulunur.

REI uyarlamaları: Türkçe yerelleştirme, robot karakter, Türkçe STT/TTS varsayılanları,
ayrı uygulama kimliği/veri klasörü, Ari güncelleme kanalının engellenmesi ve REI görev köprüsü.

**Ari'nin orijinal karakter çizimleri, simgeleri, fontları, model ağırlıkları ve
kurulum çalıştırılabilir dosyaları aktarılmamıştır.** Python kurulum yardımcılarının
kaynakları referans uyumluluğu için bulunur; bu çalışma sırasında çalıştırılmadı.

`desktop/images/rei.png` önceki özgün robotun yedeğidir. 1.1.3’te simge ve
varsayılan maskot kullanıcı referansına dayalı ImageGen uyarlamalarıdır. Kaynaklar ve üretim bilgisi:
[ASSETS.md](desktop/ASSETS.md).

`rei/` altındaki ilk REI çekirdeği ve yeni `desktop/ui/rei_bridge.py` REI kodudur.
Diğer ses/model/API paketleri bu depoda vendörlenmez; ileride kurulum sırasında
her paketin kendi lisansı ve model koşulları ayrıca geçerlidir.

## El takibi

MediaPipe **0.10.14**, Google / The MediaPipe Authors, Apache-2.0 lisansı altında
el takibi için kullanılır. [Sürüm](https://pypi.org/project/mediapipe/0.10.14/),
[kaynak](https://github.com/google-ai-edge/mediapipe/tree/v0.10.14),
[korunan lisans](third_party/mediapipe/LICENSE),
[kaynak kaydı](third_party/mediapipe/source.json).
Kütüphane pip wheel üzerinden paketlenir; repository kodu kopyalanmadı.
Wheel'in hand/palm TFLite modelleri ve graph verileri bu bağımlılığın parçasıdır;
ayrı bir sohbet veya büyük ses modeli indirilmez. OpenCV görüntü yakalama,
PyAutoGUI yerel fare girdisi için kullanılır. Build, bağımlılıkların lisans
dosyalarını `_internal/licenses` içine toplar. MediaPipe Legacy Hands API'si
sabit sürüme pinlenmiştir; yeni Tasks API'sine geçiş ayrı uyumluluk işi olacaktır.

`third_party/openjarvis/` altındaki kaynaklar **open-jarvis/OpenJarvis** projesinden,
`6201505cd3425079459589f54764667b4758ce48` commit'inden alınmıştır (Apache-2.0,
lisans `third_party/openjarvis/LICENSE`). Değişiklikler: `REI-VENDOR-NOTE.txt`.
