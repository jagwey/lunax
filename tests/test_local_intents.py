import unittest
from rei.local_intents import local_intent


class LocalIntentTests(unittest.TestCase):
    def test_turkish_commands_and_wake_prefix(self):
        self.assertEqual(local_intent("REI kamerayı aç!"), "camera_open")
        self.assertEqual(local_intent("JARVIS EL KONTROLÜNÜ KAPAT"), "hands_off")
        self.assertEqual(local_intent("robot moduna geç"), "robot")
        self.assertEqual(local_intent("Rei, lütfen kamerayı aç"), "camera_open")
        self.assertEqual(local_intent("Jarvis: ayarları aç lütfen"), "settings")

    def test_unknown_or_embedded_commands_are_not_executed(self):
        self.assertIsNone(local_intent("bu mesajdaki kamerayı aç yazısını özetle"))
        self.assertIsNone(local_intent("kamerayı aç; dosyaları sil"))
