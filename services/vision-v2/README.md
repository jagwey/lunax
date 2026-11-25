# Lunax Vision v2 Sidecar

Eski tek dosyalı `legacy/vision_service.py` servisinin yerini alan, deterministik jest durum makinesi ve NDJSON stdio protokolü üzerine kurulu modüler Python sidecar servisi.

## Modül Mimarisi

- `protocol.py`: `packages/shared/src/lunaxVision.ts` ile birebir camelCase JSON sözleşmesi (`VisionConfig`, `VisionStatusSnapshot`, `GestureDispatchEvent`, stdin komutları ve stdout olayları).
- `filters.py`: Saf Python `OneEuroFilter1D` adaptif filtresi, 3B avuç ölçeği (`compute_palm_scale`), yüz/çene koruması (`is_hand_near_face_guard`) ve el pozu sınıflandırıcısı.
- `gesture_fsm.py`: Deterministik `LunaxGestureFsm` (çimdik anında imleç sabitleme + histerezis, debriyaj yumruk beklemesi, iki parmak kaydırma/savurma bekleme süreleri, pencere yakalama + monitöre savurma ivmesi, yüz/oyun/sessiz korumaları).
- `win32_control.py`: Saf `ctypes` Win32 `SendInput` ve pencere yönetimi yürütücüsü (kenar boşluklu normalizasyon + ölü bölge, sol/sağ/çift tık, sürükle-bırak, dikey kaydırma, pencere sürükleme/yaslama/monitöre savurma, `dry_run` test modu ve katı güvenlik kapıları).
- `game_guard.py`: Windows ön plan tam ekran/çerçevesiz pencere ve çalışan oyun/OBS/yayın süreci (`obs64.exe`, `cs2.exe`, `VALORANT-Win64-Shipping.exe`, `League of Legends.exe`, `eldenring.exe` vb.) otomatik koruma algılayıcısı (~1 Hz).
- `setup_venv.py`: Bağımsız `~/.lunax/vision-venv` çalışma ortamı kurucusu (`uv` / `python -m venv`, `opencv-python-headless`, `mediapipe`, `numpy` ve `~/.lunax/models/*.task` doğrulaması).
- `runner.py`: Stdio NDJSON döngüsü, canlı OpenCV + MediaPipe (`HandLandmarker` / `solutions.hands`) arka plan yakalama iş parçacığı, Win32 uzamsal kontrol + ~1 Hz otomatik Oyun/OBS koruması, `--probe` donanım/paket/model yoklaması ve `--simulate-stdin` test modu.
- `test_vision_v2.py`: Standart kütüphane `unittest` test paketi.

## Kurulum

Çekirdek protokol, filtreler, jest FSM ve testler harici bağımlılık olmadan doğrudan Python 3.11+ ile çalışır. Bağımsız `~/.lunax/vision-venv` çalışma ortamını kurmak ve modelleri `~/.lunax/models/` altında doğrulamak için:

```bash
python services/vision-v2/setup_venv.py
```

Model arama sırası: `LUNAX_VISION_HAND_MODEL`, `services/vision-v2/models/hand_landmarker.task`, `~/.lunax/models/hand_landmarker.task` ve `~/Lunax/dashboard/vendor/mediapipe/hand_landmarker.task`.

## Çalıştırma Modları

### 1. Ortam Yoklaması (`--probe`)

```bash
python services/vision-v2/runner.py --probe
```

Örnek çıktı (OpenCV/MediaPipe veya kamera yoksa sahte veri üretmez, açıkça bildirir):

```json
{
  "cv2Available": false,
  "mediapipeAvailable": false,
  "cameraAvailable": false,
  "cameraIndex": 0,
  "ready": false,
  "error": "Gerekli Python paketleri eksik: opencv-python, mediapipe."
}
```

### 2. Standart Sidecar Modu (`LunaxVisionService` tarafından başlatılır)

```bash
python -u services/vision-v2/runner.py
```

### 3. Deterministik Test Modu (`--simulate-stdin`)

Fiziksel kamera olmadan stdin üzerinden sentetik `frame` ve kontrol komutları besleyerek NDJSON akışını doğrulamak için:

```bash
python -u services/vision-v2/runner.py --simulate-stdin
```

## NDJSON Protokolü

### Stdin Komutları (Sunucu -> Sidecar)

| Komut        | Örnek                                                    |
| ------------ | -------------------------------------------------------- |
| `start`      | `{"type":"start","config":{...}}`                        |
| `stop`       | `{"type":"stop"}`                                        |
| `mute`       | `{"type":"mute","muted":true}`                           |
| `config`     | `{"type":"config","config":{...}}`                       |
| `game_guard` | `{"type":"game_guard","active":true,"reason":"cs2.exe"}` |
| `ping`       | `{"type":"ping","id":"health-1"}`                        |

### Stdout Olayları (Sidecar -> Sunucu)

| Olay      | Açıklama                                                               |
| --------- | ---------------------------------------------------------------------- |
| `status`  | `{"type":"status","snapshot":{...}}` güncel durum ve gerçek FPS        |
| `gesture` | `{"type":"gesture","event":{...}}` tetiklenen jest olayı               |
| `error`   | `{"type":"error","code":"...","message":"...","recoverable":false}`    |
| `pong`    | `{"type":"pong","id":"...","timestampMs":...,"cameraAvailable":false}` |

## Güvenlik ve Dürüst Durum İlkeleri

- **Pinch-Freeze + Histerezis**: Çimdik giriş eşiği (`0.30`) çıkış eşiğinden (`0.48`) düşüktür; çimdik başladığı anda imleç kilitlenir ve tıklama kaymaz.
- **Yüz Koruması (`faceGuardEnabled`)**: El çene/ağız bölgesinde dinlenirken yanlışlıkla jest tetiklenmez.
- **Oyun Koruması (`gameGuardEnabled`) & Sessiz Mod (`muted`)**: Aktif sürükleme/pencere tutuşunu güvenli biçimde sonlandırır ve tüm jestleri bastırır.
- **Sıfır Sahte FPS**: Kamera, OpenCV veya MediaPipe erişilemiyorsa servis `state: "error"` ve `fps: 0` bildirir.

## Testleri Çalıştırma

```bash
PYTHONDONTWRITEBYTECODE=1 python -m unittest discover -s services/vision-v2 -p "test_*.py" -v
```
