import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from rei.agent_jobs import AgentJobs, Job, protocol_summary

class AgentJobTests(unittest.TestCase):
    def test_two_real_child_jobs_keep_output_and_identity_separate(self):
        import time
        with tempfile.TemporaryDirectory() as tmp:
            jobs=AgentJobs(Path(tmp)/'jobs')
            def fixture_command(provider, executable, project, prompt, mode):
                code='import time; print('+repr(prompt)+',flush=True); time.sleep(.3); print(\'{"type":"turn.completed"}\')'
                return [sys.executable,'-u','-c',code],None
            try:
                with patch('rei.agent_jobs.discover',return_value={'codex':{'available':True,'path':sys.executable}}), patch('rei.agent_jobs.command',side_effect=fixture_command):
                    a=jobs.submit('codex',tmp,'first-job-marker')
                    b=jobs.submit('codex',tmp,'second-job-marker')
                    deadline=time.monotonic()+8
                    while time.monotonic()<deadline and any(jobs.detail(i)['state']!='completed' for i in (a,b)):time.sleep(.02)
                self.assertNotEqual(a,b)
                for identity,own,other in ((a,'first-job-marker','second-job-marker'),(b,'second-job-marker','first-job-marker')):
                    detail=jobs.detail(identity)
                    self.assertEqual(detail['state'],'completed')
                    self.assertIn(own,detail['untrusted_output']);self.assertNotIn(other,detail['untrusted_output'])
            finally:jobs.close()

    def test_multiline_protocol_and_usage(self):
        complete,usage=protocol_summary(json.dumps({'type':'result','subtype':'success','usage':{'input_tokens':2,'output_tokens':3}},indent=2))
        self.assertTrue(complete);self.assertEqual(usage,5)
        self.assertEqual(protocol_summary('{"type":"turn.completed","usage":{"input_tokens":4,"output_tokens":1}}'),(True,5))
        self.assertFalse(protocol_summary('all done!')[0])
        self.assertFalse(protocol_summary('{"type":"result","subtype":"success","is_error":true}')[0])
    def test_real_process_transport_is_not_task_verification(self):
        with tempfile.TemporaryDirectory() as tmp:
            jobs=AgentJobs(Path(tmp)/'jobs'); job=Job('one','codex',tmp,'private task')
            jobs.jobs[job.id]=job
            try:
                code='import json; print(json.dumps({"type":"turn.completed","usage":{"input_tokens":1,"output_tokens":2}}))'
                with patch('rei.agent_jobs.command',return_value=([sys.executable,'-c',code],None)):
                    jobs.run(job,sys.executable,5)
                result=jobs.detail('one');self.assertEqual(result['state'],'completed');self.assertFalse(result['verified'])
                self.assertEqual(result['usage_tokens'],3);self.assertEqual(result['verification']['tests'],'not_run')
                self.assertFalse(job.prompt)
                self.assertNotIn(b'private task',(Path(tmp)/'jobs/jobs.sqlite').read_bytes())
            finally: jobs.close()
    @unittest.skipUnless(shutil.which('git'),'Git required')
    def test_edit_worktree_preserves_user_checkout_and_reports_diff(self):
        with tempfile.TemporaryDirectory() as tmp:
            project=Path(tmp)/'project';project.mkdir()
            def git(*args): return subprocess.run(['git','-C',str(project),*args],check=True,capture_output=True)
            git('init');git('config','user.email','test@example.invalid');git('config','user.name','Test')
            (project/'file.txt').write_text('base\n');git('add','.');git('commit','-m','base')
            (project/'file.txt').write_text('user dirty\n');(project/'untracked.txt').write_text('keep')
            jobs=AgentJobs(Path(tmp)/'jobs');job=Job('edit','codex',str(project),'private','edit');jobs.jobs[job.id]=job
            try:
                code="from pathlib import Path; Path('file.txt').write_text('agent edit\\n'); print('{\"type\":\"turn.completed\"}')"
                with patch('rei.agent_jobs.command',return_value=([sys.executable,'-c',code],None)):
                    jobs.run(job,sys.executable,5)
                self.assertEqual(job.state,'completed');self.assertEqual((project/'file.txt').read_text(),'user dirty\n')
                self.assertEqual((project/'untracked.txt').read_text(),'keep');self.assertTrue(job.changed_files)
                self.assertIn('agent edit',job.diff_preview);self.assertTrue(job.verification['diff_check'])
                self.assertNotEqual(Path(job.workspace),project)
            finally: jobs.close()

class HubGraphTests(unittest.TestCase):
    def test_direct_operation_rechecks_authorization(self):
        sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'desktop'))
        from agent.rei_hub import OperationGraphAdapter
        from types import SimpleNamespace
        from unittest.mock import Mock
        import time
        target=Mock();hub=SimpleNamespace(windows=target)
        adapter=OperationGraphAdapter(hub,'rei_windows','windows')
        try:
            with patch('rei.computer_access.authorize_tool',return_value=False), patch('rei.computer_access.full_access_enabled',return_value=True):
                identity=adapter.start({'action':'invoke'},10)
                for _ in range(100):
                    status=adapter.status(identity)
                    if status['state']!='running':break
                    time.sleep(.01)
                self.assertEqual(status['state'],'failed');target.call.assert_not_called()
        finally:adapter.close()
    def test_llm_cannot_approve_and_registration_api(self):
        sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'desktop'))
        from agent.rei_hub import Hub
        from rei.task_graph import TaskGraph
        with tempfile.TemporaryDirectory() as tmp:
            hub=object.__new__(Hub);hub.lock=__import__('threading').RLock();hub._task_graph=TaskGraph(tmp)
            try:
                with self.assertRaises(ValueError):hub.graph_control({'task_id':'missing','action':'approve'})
                self.assertFalse(hub.graph_status({})['roles']['robot'])
                class Adapter:
                    def permission(self,p):return 'ASK'
                hub.register_graph_executor('robot',Adapter())
                result=hub.graph_start({'nodes':[{'agent':'robot','payload':{'action':'move','token':'not-visible'}}]})
                node=hub.graph_status({})['graphs'][0]['nodes'][0]
                self.assertEqual(node['state'],'waiting_approval')
                self.assertNotIn('not-visible',result['nodes'][0]['approval_request'])
                with self.assertRaises(ValueError):hub.graph_control({'task_id':result['id'],'action':'approve'},trusted_ui=True)
                result=hub.graph_control({'task_id':node['id'],'action':'approve'},trusted_ui=True)
                self.assertTrue(result['changed'])
            finally: hub._task_graph.close()

if __name__=='__main__':unittest.main()
