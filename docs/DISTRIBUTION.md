# Kaynak ve dağıtım düzeni

5 Kasım 2026 itibarıyla ana geliştirme klasörü:
`C:\Users\Osman\OneDrive\Desktop\Projects プロジェクト\Y.U.R.E.İ`.
Ana dal `main`; kaynak yedeği **özel** `jagwey/rei` deposudur.
Eski `Documents\Codex\rei-rebirth` checkout'unda yeni geliştirme yapılmamalıdır.

Herkese açık [jagwey/rei-releases](https://github.com/jagwey/rei-releases)
yalnızca dağıtım belgelerini ve EXE/ZIP/APK sürümlerini içerir. Uygulama kodu,
kaynak arşivi, kullanıcı ayarları ve anahtarlar bu depoya gönderilmez.
GitHub'ın otomatik Source code arşivleri bu dağıtım deposunun belgelerini kapsar.
Geçmişte açık dağıtılmış kod kopyaları veya geçmiş MIT izinleri geri alınmış sayılmaz.
Üçüncü taraf lisansları korunur; yeni özgün geliştirmeler için kök LICENSE geçerlidir.

## Windows sürümü yayımlama

1. Özel depodaki Windows installer build akışını elle çalıştır. Başarılı kaynak,
   arayüz ve gerçek paket kontrollerinden sonra `rei-windows-build` artifact'ini indir.
2. Aynı başarılı run ve commit ile Prepare verified Windows distribution akışı
   kaynak içermeyen paket ve doğrulama kayıtlarını hazırlayabilir. Akış başka bir
   depoya yetki aktarmak için kullanıcı token'ı saklamaz ve kendiliğinden yayımlamaz.
3. Oturum açılmış yerel GitHub CLI ile:

```powershell
py -3.13 scripts/publish_distribution.py --files-dir C:\REI-release --version 2.0.0 --tag v2.0.0-alpha.3 --notes-file docs/RELEASE-2.0.0-alpha.2.md --plan
```

`--plan` yalnızca dosya listesini gösterir. Gönderilecek sürüm notlarını ilgili
sürüm için güncelle; aynı komutta `--plan` yerine `--publish` kullanarak yükle.
Yalnızca sürüme uygun installer ve portable dosyası, verification.txt ve yeni
üretilen SHA256SUMS.txt kabul edilir. Kaynak ZIP'i seçilmez. Dosya özetleri
GitHub ile eşleşmeden taslak yayımlanmaz. Kararlı sürümü latest yapmak için
ayrıca `--latest` gerekir; ön sürümler latest olamaz.

## Mevcut paketler

Alpha.2 mevcut kontrol edilmiş ikili dosyaların yeni dağıtım deposuna kopyasıdır;
bu düzenleme nedeniyle yeniden derlenmedi. Paket içindeki önceki güncelleme
adresi değişmez. Yeni `main` kaynakları `rei-releases` adresini kullanır; eski
kurulumların bu kanala geçmesi için sonraki paketin elle kurulması gerekir.
Kararlı Windows ve Android geçmiş sürümleri özel depoda korunur; hepsinin yeni
dağıtım deposuna taşındığı iddia edilmez. Sonraki APK'lar yalnızca dağıtım varlığı
olarak yayımlanır; mevcut Android paketleri bu değişiklikle güncellenmez.
