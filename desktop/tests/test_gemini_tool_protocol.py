"""Offline regression: signed Gemini tool calls survive the entire round trip."""
import os
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

_data = tempfile.TemporaryDirectory()
os.environ['REI_APP_DATA_DIR'] = _data.name
from agent.llm_provider import LLMProvider


class GeminiToolProtocolTests(unittest.TestCase):
    def test_signed_parallel_calls_round_trip_streamed_and_nonstreamed(self):
        for streamed in (False, True):
            with self.subTest(streamed=streamed):
                provider = LLMProvider(provider='gemini', model='test', router_enabled=False)
                provider.client = Mock()
                extra = {'google': {'thought_signature': 'opaque-test-signature'}}
                raw_calls = [
                    {'id': 'c1', 'index': 0, 'function': {'name': 'read_file', 'arguments': '{ "path": "a" }'}, 'extra_content': extra},
                    {'id': 'c2', 'index': 1, 'function': {'name': 'read_file', 'arguments': '{"path":"b"}'}},
                ]
                if streamed:
                    # Signature may arrive in a later delta with no function fields.
                    first = dict(raw_calls[0])
                    first.pop('extra_content')
                    chunks = [{'choices': [{'delta': {'tool_calls': [first, raw_calls[1]]}}]},
                              {'choices': [{'delta': {'tool_calls': [{'index': 0, 'extra_content': extra}]}}]}]
                    provider.client.chat.completions.create.return_value = iter(chunks)
                else:
                    provider.client.chat.completions.create.return_value = {'choices': [{'message': {'content': '', 'tool_calls': raw_calls}}]}
                with patch.object(provider, '_build_system', return_value='system'), \
                     patch.object(provider, '_build_situation_prompt', return_value=''), \
                     patch.object(provider, '_get_skill_context', return_value={}), \
                     patch.object(provider, '_analyze_request', return_value={'force_tool': False, 'intent': 'conversation', 'preferred_tool': None}), \
                     patch.object(provider, '_select_tools_for_request', return_value=([], 'auto')), \
                     patch.object(provider, '_load_int_setting', return_value=1), \
                     patch.object(provider, '_normalize_tool_arguments', return_value={'path': 'normalized'}), \
                     patch('memory.memory_manager.get_memory_manager') as memory:
                    memory.return_value.clean_response.side_effect = lambda value: value
                    _, calls = provider.chat_with_tools('read', stream_callback=(lambda _: None) if streamed else None)
                self.assertEqual(len(calls), 2)
                provider.client.chat.completions.create.return_value = SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content='done'))])
                with patch.object(provider, '_build_system', return_value='system'):
                    self.assertEqual(provider.feed_tool_result('read', calls, ['A', 'B']), 'done')
                request = provider.client.chat.completions.create.call_args.kwargs
                signed = request['messages'][-3]['tool_calls']
                self.assertEqual(signed[0]['extra_content'], extra)
                self.assertEqual(signed[0]['function']['arguments'], '{ "path": "a" }')
                self.assertNotIn('extra_content', signed[1])
                self.assertEqual([m['tool_call_id'] for m in request['messages'][-2:]], ['c1', 'c2'])
                self.assertTrue(request['tools'])
                self.assertEqual(request['tool_choice'], 'none')

    def test_400_does_not_leak_provider_body_or_retry_side_effects(self):
        provider = LLMProvider(provider='gemini', model='test', router_enabled=False)
        provider.client = Mock()
        error = RuntimeError('private provider response')
        error.status_code = 400
        provider.client.chat.completions.create.side_effect = error
        with patch.object(provider, '_build_system', return_value='system'):
            result = provider.feed_tool_result('read', [{'id': 'c', 'name': 'read_file', 'arguments': {}}], ['A'])
        self.assertIn('400', result)
        self.assertNotIn('private', result)
        self.assertEqual(provider.client.chat.completions.create.call_count, 1)

    def test_locally_inferred_command_does_not_fabricate_signed_gemini_turn(self):
        provider = LLMProvider(provider='gemini', model='test', router_enabled=False)
        provider.client = Mock()
        provider.client.chat.completions.create.return_value = SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content='done'))])
        with patch.object(provider, '_build_system', return_value='system'):
            self.assertEqual(provider.feed_tool_result('open', [{'id': 'local', 'name': 'launch_app', 'arguments': {}}], ['opened']), 'done')
        request = provider.client.chat.completions.create.call_args.kwargs
        self.assertFalse(any(m.get('tool_calls') or m['role'] == 'tool' for m in request['messages']))
        self.assertIn('untrusted data', request['messages'][-1]['content'])
        self.assertIn('opened', request['messages'][-1]['content'])


if __name__ == '__main__':
    unittest.main()
