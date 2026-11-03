import unittest
from rei.response_text import display_text

class ResponseTextTests(unittest.TestCase):
    def test_internal_tags_are_removed(self):
        self.assertEqual(display_text('(평온) Merhaba'), 'Merhaba')
        self.assertEqual(display_text('(진지) (걱정) İzin gerekli.'), 'İzin gerekli.')
    def test_ordinary_parentheses_and_korean_are_preserved(self):
        self.assertEqual(display_text('(örnek) metin'), '(örnek) metin')
        self.assertEqual(display_text('Çeviri: 평온'), 'Çeviri: 평온')
