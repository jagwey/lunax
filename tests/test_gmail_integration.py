import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'desktop'))
from services.gmail_service import GmailService


class GmailIntegrationTests(unittest.TestCase):
    def test_read_fetches_useful_headers_and_rejects_invalid_ids(self):
        listing = Mock()
        listing.json.return_value = {'messages': [{'id': 'abc123'}, {'id': '../unsafe'}]}
        message = Mock()
        message.json.return_value = {'snippet': 'Merhaba', 'payload': {'headers': [
            {'name': 'From', 'value': 'example@example.com'},
            {'name': 'Subject', 'value': 'Selam'}, {'name': 'Date', 'value': 'Bugün'}]}}
        with patch('services.gmail_service.google_auth.request_with_auth', side_effect=[listing, message]) as call:
            results = GmailService().read_emails(50)
        self.assertEqual(call.call_count, 2)
        self.assertEqual(call.call_args_list[0].kwargs['params']['maxResults'], 20)
        self.assertEqual(results[0]['subject'], 'Selam')
        self.assertEqual(results[0]['snippet'], 'Merhaba')

    def test_send_uses_gmail_send_endpoint(self):
        response = Mock()
        response.json.return_value = {'id': '123'}
        with patch('services.gmail_service.google_auth.request_with_auth', return_value=response) as call:
            self.assertEqual(GmailService().send_email('user@example.com', 'Selam', 'Merhaba'), {'id': '123'})
        self.assertTrue(call.call_args.args[1].endswith('/messages/send'))
        self.assertIn('raw', call.call_args.kwargs['json'])
