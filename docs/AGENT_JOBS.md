# Kodlama ajanları

Yönetim merkezi → Ajanlar ve projeler → Proje klasörü ekle. CLI kurulumu ve
girişi ayrı yapılır; “kurulu” etiketi girişin doğrulandığı anlamına gelmez.
PATH dışında kurulan Codex/Claude için bilinen kullanıcı klasörleri de taranır.
Bulunamayan ajanı “program dosyasını göster” düğmesiyle seçebilirsin; bu işlem
hesap bağlamaz ve başka bir ajana sessiz geçiş yapmaz.
Görev, proje ve kip gösterilerek başlatılır; sağlayıcının kendi kullanım koşulları
geçerlidir. Aynı anda iki görev çalışır; kuyruk en fazla sekiz aktif/bekleyen iştir.

Codex inceleme read-only; düzenleme workspace-write. Claude incelemede Read/Glob/Grep,
düzenlemede bunlara Edit/Write ekler; shell aracı açılmaz. Düzenleme ayrı detached
Git worktree'dedir. Ana proje, kirli/untracked dosyaları ve dalı korunur.
Düzenleme alanı son committen başlar; kaydedilmemiş değişiklikler bu alana otomatik aktarılmaz.
Cursor yalnızca öneri, OpenCode plan kipi; otomatik izin atlama bayrağı verilmez.
Desteklenmeyen CLI sürümünde başarısızlık açıkça görünür, başka ajana sessiz geçilmez.

Süre sınırı 30–3600 saniye; varsayılan 900 saniye. İptal Windows'ta görev alt süreç
ağacına iletilir. Çalışma alanı ve yapılmış değişiklikler korunur; iptal geri alma
değildir. Proje klasöründen işi inceleyip normal Git akışınla birleştirebilirsin.

SQLite'a istem/prompt/çıktı yazılmaz. Çıktı sınırlı RAM'dedir; yeniden başlatma
yarım işi interrupted yapar ve otomatik tekrar çalıştırmaz. “Ajan yanıt verdi”
testlerin geçtiği anlamına gelmez; CLI'nin yapılandırılmış sonucu alınmıştır.
Tamamlanması doğrulanamayan protokol unverified olarak kalır.

Sözleşme kaynakları:
[Codex exec](https://learn.chatgpt.com/docs/cli/reference),
[Claude headless](https://code.claude.com/docs/en/headless),
[Cursor headless](https://cursor.com/docs/cli/headless),
[OpenCode CLI](https://opencode.ai/docs/cli/).
Antigravity için bu sürümde doğrulanmış bir programatik adaptör eklenmemiştir;
genel uygulama başlatma, desteklenmeyen bir ajan API'si varmış gibi sunulmaz.
