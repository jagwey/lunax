import threading
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch
from agent.agent_planner import ActionStep
from agent.autonomous_executor import ExecutionResult
from agent.execution_engine import ExecutionEngine, StepResult
from agent.agent_orchestrator import AgentOrchestrator

class ActionRetrySafetyTests(unittest.TestCase):
    def step(self,content="send_message('hi')"):
        return ActionStep(1,'python',content,'operation')
    def engine(self,step):
        engine=ExecutionEngine.__new__(ExecutionEngine)
        engine.executor=SimpleNamespace(restore_last_backup=Mock())
        engine._estimate_step_timeout=lambda s:999
        engine._run_step=Mock(return_value=ExecutionResult(False,error='No module named dependency'))
        engine._auto_install_if_needed=Mock(return_value=True)
        engine._apply_recovery_strategy=Mock(return_value=step)
        engine._say=lambda s:None
        return engine
    def test_partial_side_effect_never_retries_fixes_installs_or_rolls_back(self):
        step=self.step();engine=self.engine(step);context={}
        result,attempt,fixed=engine.execute_step_with_retry(step,'goal',context)
        self.assertFalse(result.success);self.assertEqual(attempt,1);self.assertFalse(fixed)
        engine._run_step.assert_called_once();engine._auto_install_if_needed.assert_not_called()
        engine._apply_recovery_strategy.assert_not_called();engine.executor.restore_last_backup.assert_not_called()
        self.assertEqual(context['retry_blocked'],'side_effect_result_requires_review')
    def test_safe_observation_keeps_retry_but_fix_cannot_introduce_mutation(self):
        step=self.step("print(get_browser_state())");engine=self.engine(step)
        engine._run_step.side_effect=[ExecutionResult(False,error='first'),ExecutionResult(True,output='observed')]
        engine._apply_recovery_strategy.return_value=self.step("print(get_desktop_state())")
        self.assertTrue(engine.execute_step_with_retry(step,'goal',{})[0].success)
        self.assertEqual(engine._run_step.call_count,2)
        engine=self.engine(step);engine._run_step.return_value=ExecutionResult(False,error='first')
        engine._apply_recovery_strategy.return_value=self.step()
        self.assertFalse(engine.execute_step_with_retry(step,'goal',{})[0].success)
        engine._run_step.assert_called_once()
    def orchestrator(self,result,all_success):
        obj=AgentOrchestrator.__new__(AgentOrchestrator)
        obj._interrupt_requested=threading.Event();obj._context_lock=threading.Lock()
        obj._should_prefer_template_over_skill=lambda g:True
        obj._estimate_goal_difficulty=lambda g:0
        obj._is_timeout_exceeded=lambda d:False
        obj.planner=SimpleNamespace(decompose=Mock(return_value=[result.step]),get_last_learning_signals=lambda:{})
        obj._prevalidate_steps=lambda s:[];obj._log_plan=lambda s:None
        obj._emit_progress=lambda *a,**k:None;obj._say=lambda *a:None
        obj._execute_plan=Mock(return_value=(all_success,[result]))
        obj._verify_engine=SimpleNamespace(verify=Mock(return_value=(False,'goal not achieved')))
        return obj
    def test_failure_replan_and_failed_verification_do_not_replay_mutation(self):
        for success in (False,True):
            sr=StepResult(self.step(),ExecutionResult(success,error='' if success else 'timeout'))
            obj=self.orchestrator(sr,success);result=obj._run_loop('goal')
            self.assertFalse(result.achieved);obj._execute_plan.assert_called_once();obj.planner.decompose.assert_called_once()
    def test_compiled_side_effect_failure_cannot_fall_back(self):
        obj=AgentOrchestrator.__new__(AgentOrchestrator);obj._interrupt_requested=threading.Event()
        optimizer=SimpleNamespace(load_compiled=Mock(return_value="send_message('hi')"),run_compiled=Mock(return_value=(False,'timeout')))
        skill=SimpleNamespace(skill_id='one',name='test')
        with patch('agent.skill_optimizer.get_skill_optimizer',return_value=optimizer),patch('agent.skill_library.get_skill_library',return_value=Mock()):
            result=obj._run_compiled_skill(skill,'goal')
        self.assertIsNotNone(result);self.assertTrue(result.verification_unavailable)
        optimizer.run_compiled.assert_called_once()

if __name__=='__main__':unittest.main()
