# REI 1.2.0

REI yönetim merkezi artık ajan görevlerini, hesap/telefon kurulumunu, model
kullanımını, hafızayı ve izinleri bir araya getiriyor. Hesap bağlamak zorunlu
değildir; kurulum yerleri hazırdır.

- Codex, Claude Code, Cursor ve OpenCode için mevcut CLI kurulumunu kullanan
  görevler. Kuyruk, iki paralel iş, iptal ve süre sınırı. Codex/Claude düzenlemeleri
  ayrı Git çalışma alanında tutulur; otomatik merge yoktur.
- Windows UI Automation ile gözlem ve hedefli denetim işlemleri; ayrı Brave
  otomasyon profilinde locator, sekme, sayfa metni ve hedef doğrulaması.
- Salt okunur, rutin, onay gerektiren ve engellenen işlemler ortak masaüstü
  kapısında sınıflandırılır. Bilinmeyen araç onay ister.
- İçerik saklamayan token/kullanım kaydı ve ayarlanabilir günlük sınırlar.
  USD tutarları kullanıcı fiyatlarına dayanan tahmindir; fatura garantisi değildir.
- İsteğe bağlı kaynak ölçümü, yerel model boşaltma ve acil durdurma.
- Google, Spotify, Telegram, Discord, WhatsApp ve Android bağlantı paneli dahili.
  Telegram/Discord gelen komutları isteğe bağlıdır ve başlangıçta kapalıdır.
- Android 1.1.0 ile sertifika eşleştirmeli kablosuz bağlantı ve telefonda somut
  onay isteyen erişilebilirlik ajanı. Ayrı Android APK gerekir.

Yeni kurulumda OpenRouter free profili seçilir; anahtar girilmeden çağrı yapmaz.
Mevcut sağlayıcı, model ve hesap ayarları korunur. Büyük yerel model indirilmez.

Son kullanıcı ve gerçek hesap/donanım testleri kullanıcıya bırakılmıştır.
Paketin temel derleme/açılış kontrolleri, tüm özelliklerin uçtan uca doğrulandığı
anlamına gelmez. CLI ajanları kendi oturum/kota koşullarını kullanır.
