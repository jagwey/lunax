import tempfile
import unittest
from pathlib import Path
from rei.task_graph import TaskGraph

class Adapter:
    retry_safe = False
    def __init__(self, permission='SAFE'):
        self.level=permission; self.started=[]; self.states={}; self.cancelled=[]
    def permission(self,p): return self.level
    def start(self,p,timeout):
        key=str(len(self.started)); self.started.append(p); self.states[key]={'state':'running'}; return key
    def status(self,key): return self.states[key]
    def cancel(self,key): self.cancelled.append(key)

class GraphTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); self.a=Adapter(); self.now=100
        self.g=TaskGraph(self.tmp.name,{'coding':self.a},clock=lambda:self.now)
    def tearDown(self): self.g.close();self.tmp.cleanup()
    def submit(self,nodes,**limits): return self.g.submit(nodes,limits=limits)
    def node(self,id='a',**kw): return {'id':id,'agent':'coding','payload':{'prompt':'secret-prompt'},**kw}
    def test_dependencies_and_concurrency(self):
        identity=self.submit([self.node(),self.node('b',dependencies=['a'])],max_concurrent=1)
        self.g.tick();self.assertEqual(len(self.a.started),1)
        self.a.states['0']={'state':'completed','verified':False,'usage_tokens':3}
        self.g.tick();self.assertEqual(len(self.a.started),2)
        self.a.states['1']={'state':'completed','usage_tokens':4};self.g.tick()
        detail=self.g.detail(identity);self.assertEqual(detail['state'],'completed');self.assertEqual(detail['usage_tokens'],7)
        self.assertFalse(detail['nodes'][0]['verified'])
    def test_approval_cannot_be_supplied_in_spec_and_block_cannot_downgrade(self):
        self.a.level='ASK'; identity=self.submit([self.node(permission='SAFE',approved=True)])
        self.g.tick();node=self.g.detail(identity)['nodes'][0]
        self.assertEqual(node['state'],'waiting_approval');self.assertFalse(self.a.started)
        self.g.approve(node['id'],True);self.g.tick();self.assertEqual(len(self.a.started),1)
        self.a.level='BLOCK';identity=self.submit([self.node(permission='SAFE')]);self.g.tick()
        self.assertEqual(self.g.detail(identity)['state'],'failed')
    def test_cancel_waits_for_executor_and_pause_only_scheduling(self):
        identity=self.submit([self.node(),self.node('b',dependencies=['a'])]);self.g.tick()
        self.g.pause(identity);self.a.states['0']={'state':'completed'};self.g.tick()
        self.assertEqual(len(self.a.started),1);self.g.resume(identity);self.g.tick()
        self.g.cancel(identity);self.assertEqual(self.g.detail(identity)['nodes'][1]['state'],'running')
        self.a.states['1']={'state':'cancelled'};self.g.tick();self.assertEqual(self.g.detail(identity)['state'],'cancelled')
    def test_no_side_effect_retry(self):
        identity=self.submit([self.node(max_retries=2)]);self.g.tick();self.a.states['0']={'state':'failed'};self.g.tick()
        self.assertEqual(len(self.a.started),1);self.assertEqual(self.g.detail(identity)['state'],'failed')
    def test_retry_usage_accumulates_only_safe_adapter(self):
        self.a.retry_safe=True;identity=self.submit([self.node(max_retries=1)],max_tokens=5)
        self.g.tick();self.a.states['0']={'state':'failed','usage_tokens':3};self.g.tick()
        self.a.states['1']={'state':'completed','usage_tokens':3};self.g.tick()
        self.assertEqual(self.g.detail(identity)['state'],'failed');self.assertEqual(self.g.detail(identity)['usage_tokens'],6)
    def test_cycles_depth_budget_and_invalid_input(self):
        for nodes in ([self.node(dependencies=['b']),self.node('b',dependencies=['a'])], [None], [self.node(token_reservation=16001)]):
            with self.assertRaises(ValueError): self.submit(nodes)
        with self.assertRaises(ValueError): self.submit([self.node(parent_id='b'),self.node('b',parent_id='a')])
    def test_restart_is_interrupted_no_payload_written(self):
        identity=self.submit([self.node()]);self.g.tick()
        recovered=TaskGraph(self.tmp.name,{'coding':self.a})
        try:
            self.assertEqual(recovered.detail(identity)['state'],'interrupted');self.assertFalse(recovered.payloads)
            self.assertNotIn(b'secret-prompt',(Path(self.tmp.name)/'task-graph.sqlite').read_bytes())
            recovered.tick();self.assertEqual(len(self.a.started),1)
        finally: recovered.close()
    def test_timeout_and_failed_dependencies_cancel_waiting_approval(self):
        identity=self.submit([self.node(timeout=1),self.node('b',dependencies=['a'],permission='ASK')]);self.g.tick()
        self.now+=2;self.g.tick();self.assertEqual(self.a.cancelled,['0'])
        self.a.states['0']={'state':'cancelled'};self.g.tick()
        nodes=self.g.detail(identity)['nodes'];self.assertEqual(nodes[0]['state'],'failed');self.assertEqual(nodes[1]['error'],'dependency_failed')
    def test_delegation_fresh_approval_and_bounds(self):
        identity=self.submit([self.node()],max_steps=2,max_depth=1);self.g.tick()
        parent=self.g.detail(identity)['nodes'][0]['id'];self.a.level='ASK'
        child=self.g.delegate(parent,[self.node()])[0]
        self.assertEqual(self.g.detail(child)['state'],'waiting_approval')
        with self.assertRaises(ValueError):self.g.delegate(parent,[self.node()])
        with self.assertRaises(ValueError):self.g.register('coding',Adapter())
    def test_status_failure_still_requests_timeout(self):
        identity=self.submit([self.node(timeout=1)]);self.g.tick()
        del self.a.states['0'];self.now+=2;self.g.tick()
        self.assertEqual(self.a.cancelled,['0'])
        self.assertEqual(self.g.detail(identity)['nodes'][0]['state'],'running')
    def test_unregistered_roles_are_blocked(self):
        identity=self.submit([{'agent':'robot','payload':{}}]);self.g.tick()
        self.assertEqual(self.g.detail(identity)['state'],'failed')
    def test_no_disk_write_on_idle_tick(self):
        from unittest.mock import patch
        with patch.object(self.g,'_save') as save: self.g.tick();save.assert_not_called()

if __name__=='__main__': unittest.main()
