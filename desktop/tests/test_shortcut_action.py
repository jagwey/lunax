import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from PySide6.QtWidgets import QMessageBox
from ui.shortcut_action import handle_shortcut_request
from rei.computer_access import set_full_access

class ShortcutTests(unittest.TestCase):
    def tearDown(self):
        set_full_access(False)

    def test_only_selected_shortcut_is_recycled_after_permission_and_confirmation(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)/'CapCut.lnk'
            path.write_text('fake shortcut')
            for allowed, answer, expected in [(False,QMessageBox.Yes,False),(True,QMessageBox.No,False),(True,QMessageBox.Yes,True)]:
                with self.subTest(allowed=allowed,answer=answer):
                    set_full_access(allowed)
                    trash = Mock()
                    with patch('ui.shortcut_action.desktop_shortcuts',return_value=[path]), patch('ui.shortcut_action.QInputDialog.getItem',return_value=(str(path),True)), patch('ui.shortcut_action.QMessageBox.question',return_value=answer), patch.dict('sys.modules',{'send2trash':trash}):
                        self.assertTrue(handle_shortcut_request(Mock(),'masaüstündeki capcut kısayolunu sil'))
                    self.assertEqual(trash.send2trash.called,expected)
                    if expected: trash.send2trash.assert_called_once_with(str(path))
                    self.assertTrue(path.exists())

    def test_unrelated_request_is_not_intercepted(self):
        self.assertFalse(handle_shortcut_request(Mock(),'bir dosya oluştur'))
