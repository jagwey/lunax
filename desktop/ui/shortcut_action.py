"""Explicit desktop shortcut removal; never deletes the shortcut target."""
import re
from pathlib import Path
from PySide6.QtWidgets import QMessageBox, QInputDialog


def desktop_shortcuts():
    import winreg
    import os
    roots = []
    for hive, key, value in [
        (winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders", "Desktop"),
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders", "Common Desktop")]:
        try:
            with winreg.OpenKey(hive, key) as handle:
                roots.append(Path(os.path.expandvars(winreg.QueryValueEx(handle, value)[0])))
        except OSError:
            pass
    return sorted({p for root in roots for p in root.glob('*') if p.suffix.lower() in {'.lnk', '.url'} and p.is_file()}, key=lambda p: p.name.casefold())


def handle_shortcut_request(parent, text):
    if not (re.search(r'k[ıi]sayol', text, re.I) and re.search(r'\bsil(?:er misin|ebilir misin)?[.!?]*$', text.strip(), re.I)):
        return False
    from rei.computer_access import full_access_enabled
    parent.transcript.appendPlainText('Sen: ' + text + '\n')
    try:
        choices = desktop_shortcuts()
        labels = [str(p) for p in choices]
        if not labels:
            parent.receive_response('Masaüstünde silinebilecek kısayol bulunamadı.')
            return True
        # Always ask for the exact file: misspelled app names must not delete another shortcut.
        selected, ok = QInputDialog.getItem(parent, 'Masaüstü kısayolunu seç', 'Yalnızca kısayol silinir; uygulama kaldırılmaz:', labels, 0, False)
        if not ok:
            parent.receive_response('Kısayol silme iptal edildi.')
            return True
        path = choices[labels.index(selected)]
        if not full_access_enabled():
            parent.receive_response('Silme izni verilmedi. Ayarlar → Entegrasyonlar bölümündeki bilgisayar erişimini kontrol et.')
            return True
        if QMessageBox.question(parent, 'Kısayolu geri dönüşüm kutusuna taşı', str(path), QMessageBox.Yes | QMessageBox.No, QMessageBox.No) != QMessageBox.Yes:
            return True
        from send2trash import send2trash
        if not path.is_file() or path.suffix.lower() not in {'.lnk', '.url'}:
            raise ValueError('Seçilen kısayol artık mevcut değil.')
        send2trash(str(path))
        parent.receive_response('Kısayol geri dönüşüm kutusuna taşındı: ' + path.name)
    except Exception as error:
        parent.receive_response('Kısayol silinemedi: ' + str(error))
    return True
