# Mimari ve güven sınırları

## REI 2.0 Rebirth — Faz 1, 5 Kasım 2026

Yeni giriş `desktop/Main.py → ui/workspace_window.py → workspace_controller.py`.
Controller mevcut `TextInterfaceThread → AICommand → provider/orchestrator/tools`
ve `Hub → AgentJobs → CLI` yollarını bağlar. İş yürütücüsü çoğaltılmadı.
Eski HUD ana ekran olmaktan çıktı; ortak yöntemleri taban sınıfta tutulur.
Qt sinyalleri gerçek plan, adım, araç, onay ve bitiş durumlarını taşır.
CLI durum/çıktı kontrolü arka planda 750 ms aralıkla yapılır.

`rei/workspace_history.py` yalnızca kontrollü meta veri gözlemcisidir;
kurtarma yürütücüsü değildir. Yeniden açılış yarım işi `interrupted` yapar.
Sohbet çıktısı, komut ve kimlik bilgileri yeni SQLite geçmişine yazılmaz.
Sohbette bitiş yalnızca yanıt teslimidir; dış eylem doğrulaması olarak sunulmaz.
Oturum izinleri ve merkezi ConfirmationManager korunur. Gelecek rol/browser/
hand/serial adaptörleri mevcut izin ve controller sınırlarına bağlanmalıdır.

[Denetim, kaynak araştırması ve uygulama ayrıntısı](REBIRTH_PHASE1.md).
Aşağıdaki 1.x kararları tarihseldir; 2.0 arayüz ve 16 GB hedefi bu bölümle güncellenir.

## REI 1.2 bileşenleri

`agent/rei_hub.py` masaüstü ve telefonun ortak lazy servis köküdür;
`ui/control_hub.py` kurulum/görev/kullanım ekranıdır. Araçlar mevcut AICommand
dispatch ve LLM şema yoluna eklenir. Bağlantı modülleri Windows paketine dahildir;
eski aynı adlı bağlantı eklentisi dosyası korunup çift köprü oluşması engellenir.

`rei/agent_jobs.py`: iki işçi, bounded kuyruk/çıktı, yalnızca görev meta verisi,
ayrı worktree ve CLI protokol sonucu. `rei/usage.py`: SDK create vekili,
SQLite rezervasyon/ölçüm, içerik saklamadan sınır kontrolü.
`agent/windows_controls.py` ve `brave_session.py`: tek işçi üzerinde UIA/Selenium
nesneleri, kısa ömürlü hedef ve sonuç gözlemi. `rei/performance.py`: isteğe bağlı
yerel CSV örneklemesi; GPU yalnızca varsa nvidia-smi ile.

Android `PhoneAgent` kullanıcı tarafından açılan erişilebilirlik hizmetidir;
`rei_device_queue.py` süreli komut/sonuçları taşır. `rei_wireless.py` ayrı özel
arayüzde pinlenmiş TLS sunar; loopback USB yolu korunur. `rei_remote_commands.py`
yalnızca etkinleştirilmiş, izinli bot komutlarını kabul eder. Hesap kurulumu bu
turun dışında tutulmuştur. Alt bölümlerdeki ilk tasarım notları tarihsel bağlamdır.

## Güncel karar — 4 Kasım 2026

Mevcut Ari/PySide6 uygulaması korunur. Yeni bir asistan motoru veya ikinci bir
arayüz kurulmaz. İlk hedef Windows 11, 8 GB RAM ve RTX 3060 sınıfı dizüstüdür;
API/hibrit kullanım ve isteğe bağlı küçük yerel ses modelleri tercih edilir.
Büyük yerel LLM zorunlu değildir; mevcut kullanıcının sağlayıcı seçimi değiştirilmez.

Çalışan katmanlar:
- `desktop/agent/llm_provider.py` + `provider_config.py`: ortak sağlayıcı;
  Gemini, Anthropic, OpenAI, Groq, OpenRouter, Ollama ve özel uç noktalar.
  Mevcut rol yönlendirme ve yapılandırılmış fallback korunur. Her sağlayıcı için
  canlı hesap testi yapılmış sayılmaz; kesin istek maliyeti kaydı henüz yoktur.
- `desktop/commands/ai_command.py`: mevcut araç yürütme ve görev akışı;
  `rei/computer_access.py`: oturum erişimi ve hassas işlem onayları.
- `desktop/agent/task_queue.py`, `mcp_client.py`, `desktop/memory/` ve
  `desktop/core/plugin_loader.py`: mevcut kuyruk, MCP, hafıza ve eklentiler.
- `rei/quick_workflow.py`: tam eşleşen yerel çok adımlı komut; hedef ön kontrolü,
  sabit argüman listesi, iptal ve kısmi hata. `desktop/ui/quick_workflow_action.py`
  HUD'a bağlar; CLI aynı planı varsayılan olarak yalnızca önizler.
- `rei/core.py`: bağımsız hafif çekirdek ve SQLite meta veri/outbox;
  `Tool.permission` SAFE/MONITOR/ASK/BLOCK. Eski consent sözleşmesi korunur.
  Bu çekirdek bütün masaüstü araçlarını henüz yönetmez.
- Android köprüsü seçili PC ajanını çağırır; anahtarlar PC'de kalır.
  Ayrıntı [ANDROID.md](ANDROID.md).

Öncelik Windows API/UIA → uygulama API'si → görsel kontrol; koordinatlar son
seçenektir. Yeni açma akışı yalnızca işletim sistemine istek gönderir, CDP veya
oturum paylaşımı başlatmaz. Dönen `dispatched` sayfa/pencere doğrulaması değildir.

Sonraki ortak politika adaptörü mevcut onayları zayıflatmadan araçları aynı
sözleşmeye taşımalı. Kodlama ajanı adaptörleri seçilmiş proje, sınırlı izin,
zaman aşımı, iptal ve doğrulanmış sonuçla çalışmalı. Büyük referans projeler
tümden gömülmeyecek. [Güvenlik](SECURITY.md), [ilerleme](PROGRESS.md),
[kaynak kararları](OPEN_SOURCE_REFERENCES.md).

## Önceki çekirdek tasarımı ve tarihsel notlar

Aşağıdaki ilk tasarımın “ileride” ifadeleri ilk çekirdek aşamasına aittir;
güncel kapsam için yukarıdaki katmanlar ve PROGRESS esas alınır.

Güncelleme: Ari tabanlı masaüstü `desktop/` altında eklendi. Bu belge ilk REI
çekirdeğini anlatır; tüm masaüstü araçlarının bu çekirdeğin izin kapısından geçtiği
varsayılmamalı. Güncel bütünleşme: [ARI_INTEGRATION.md](ARI_INTEGRATION.md).

Masaüstü katmanı: `Main.py` → `JarvisWindow` / `CharacterWidget` → mevcut
`TextInterfaceThread` → `AICommand` → oturumluk erişim denetimi → araç yürütücüsü.
Yerel tam eşleşen panel komutları `rei.local_intents` üzerinden model kullanmadan
çalışır. Kamera işçisi → MediaPipe → `HandController` → izinle PyAutoGUI girdisi.
Kamera, el kontrolü ve tam erişim başlangıçta kapalıdır. Görev sonuçları
`ReiBridge` ile REI günlük/outbox'ına aktarılır.

Güncelleme: GitHub Releases metadata → sürüm/asset/URL/boyut/hash denetimi →
geçici indirme → atomik taşıma → boşta bekleme → ayrı updater EXE → ana süreç
kapanışı → yeniden hash denetimi → per-user installer → REI yeniden başlatma.
Portable kopyalar bu kurulum akışına katılmaz.

1.1.2 sunum katmanı: `hud_layout.py` yalnızca mevcut komut/kamera/izin/görev
işlevlerini yerleştirir; yürütücüyü değiştirmez. `hud_components.py` statik şehir
arka planını pencere boyutunda önbelleğe alır, HUD panellerini Qt ile çizer ve
psutil ile saniyede bir yerel ölçüm yapar. Kamera kareleri arka plana dahil değildir.
Animasyon oyun modunda 50 ms'den 180 ms aralığına düşer; sistem ölçümleri bloklamaz.

## Akış

Türkçe metin veya ileride STT → planlayıcı → yapılandırılmış `Action` →
güvenilen araç kaydı → izin denetimi → görev işçisi → adaptör → sonuç → bildirim.
Planlayıcı, ekran içeriği ve mail mesajları izin veremez; araç riskini değiştiremez.
Şu an CLI örneği Action'ı doğrudan oluşturur; serbest Türkçeden araç planlama henüz yoktur.

## Modüller

- `core.py`: görev durum makinesi, tek kullanımlık onay, SQLite günlük ve outbox.
- `runtime.py`: host tarafından seçilmiş adaptörlerin merkezi kaydı.
- `files.py`: çalışma alanı sınırında okuma.
- `models.py`: gizlilik/oyun/görsel yetenek yönlendirmesi ve metin API taşıması.
- `claude.py`: doğrudan işlem çağrısı ve doğrulanmış tamamlanma.
- `perception.py`: ses/ekran portları ve donanımdan bağımsız el filtresi.
- `voice.py`, `windows.py`, `github.py`: isteğe bağlı gerçek bağlantı kodları.
- `mail.py`: gerçek sağlayıcılar için port, açıkça demo olan posta kutusu.

`Router` bir seçim bileşenidir; runtime görevleri otomatik başka modele taşımaz.
Uygulama katmanı seçilen sağlayıcının aracını açıkça çağırmalıdır.

## İzinler

Araç tanımındaki `consent` varsayılanı true'dur. Bilinen çalışma alanında dosya
adlarını listeleme açıkça ön izinlidir. Dosya içeriği, ekran/pencere başlığı,
ağ bağlantısı ve Claude devri görev bazında onay ister. Gelecekte rutin işler için
kalıcı, kapsamlı, geri alınabilir izinler eklenebilir; bu sürümde kapsam genişletme yoktur.
Bilinmeyen araç reddedilir. Onay görev kimliği ve Action değerine bağlıdır;
argüman değişirse önceki onay kullanılamaz. Tamamlanan görev yeniden çalışmaz.
Host API'si güvenilendir; bu Python nesnelerini aynı süreçteki kötü niyetli koddan
izole eden bir sandbox tasarlanmamıştır.

Dosya silme, ödeme, mail gönderme veya genel shell aracı kayıtlı değildir.
Sonraki silme adaptörü önce önizleme ve geri dönüşüm kutusu kullanmalı;
kalıcı silme ayrı, somut hedefe bağlı bir onay gerektirmelidir.

## Claude ve bitiş bildirimi

Süreç yalnızca sabit argüman listesiyle `shell=False` başlatılır; görev stdin'den geçer.
`--bare`, proje hook/MCP keşfini engellemek için kullanılır; araç listesi boştur.
Süreç 0 ile çıksa bile yapılandırılmış başarı yoksa görev başarılı sayılmaz.
Bu, alt ajanın iddiasını doğrular; teslim ettiği işin doğruluğunu ayrıca test etmek gerekir.
İlk sürümde süreç işçisi seri ve bloklayıcıdır; gerçek eşzamanlı görev takibi sonraki aşamadır.
Zaman aşımı alt süreci durdurur; keyfi torun süreçleri yönetme iddiası yoktur.
Kod düzenleme devri için önce SDK izin callback'i ve izole çalışma alanı eklenmelidir.

SQLite'a yalnızca görev kimliği, araç adı ve durum yazılır. Sonuç/prompt bellektedir.
Terminal durum ve bildirim aynı işlemde kaydedilir. Bildirim alıcısı çökerse yeniden
denenir; teslimden sonra süreç çökerse tekrar olabilir. UI görev kimliğiyle tekilleştirmeli.
Yarım işler yeniden başlatmada interrupted olur; kullanıcı yeniden göndermelidir.

## Oyun ve gizlilik

`engine.gaming=True`, yeni ağır görevleri erteler; çalışan bir modeli unload etmez.
El filtresi de oyun modunda çıktı üretmez. Otomatik süreç algılama ve kaynak bütçesi
henüz yoktur. Oyun sırasında API yalnızca özel olmayan, ayrıca izinli isteklerde seçilebilir;
özel veri yerel model müsait değilse bekler. Görseller metin Qwen'e verilmez.
Ekran ve mail içeriği talimat değil veri olarak işlenmelidir. VLM ve mail henüz bağlı
olmadığından uçtan uca prompt injection dayanıklılığı doğrulanmış değildir.

## Hedef ses ve ekran tasarımı

Gelecekteki ses worker'ı: uyandırma → kayıt göstergesi → STT(tr) → aynı izinli
görev yolu → TTS(tr-TR). Oyun modu dinleme/kamera worker'larını kapatmalı.
Model, ses dosyası ve kamera sürücüsü ayrı worker'larda olmalı; çekirdek ithalatı
donanım başlatmamalı. UFO'dan alınan tasarım yönü: önce uygulama API/UIA,
sonra görsel gözlem, en son koordinat; her yan etki sonrası yeniden gözlem.
Bu sıralama tasarımdır; UFO kodu veya UIA motoru bu depoya alınmamıştır.
