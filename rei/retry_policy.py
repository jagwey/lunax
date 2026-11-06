"""Conservative retry policy: unknown executable code is not replay-safe."""
import ast

READ_CALLS = frozenset({'print','len','str','int','float','bool','sum','min','max','sorted','range','list','dict','set','tuple','abs','round','enumerate','zip','get_browser_state','get_browser_current_url','get_desktop_state','get_active_window_title','list_open_windows','is_image_visible','get_runtime_state','get_execution_history','get_last_execution','get_planning_snapshot','get_planning_snapshot_summary'})

def retry_safe_step(step):
    if getattr(step, 'writes', None):
        return False
    kind = getattr(step, 'step_type', '')
    if kind == 'think':
        return True
    if kind != 'python':
        return False
    try:
        tree = ast.parse(getattr(step, 'content', '') or '')
    except (SyntaxError, ValueError):
        return False
    # Imports, arbitrary methods, rebinding builtins, user functions and dynamic
    # calls cannot prove read-only behavior. Use explicit observation helpers.
    allowed = (ast.Module, ast.Expr, ast.Call, ast.Name, ast.Load, ast.Constant,
               ast.List, ast.Tuple, ast.Set, ast.Dict, ast.keyword, ast.UnaryOp,
               ast.UAdd, ast.USub, ast.Not, ast.BinOp, ast.Add, ast.Sub,
               ast.Mult, ast.Div, ast.FloorDiv, ast.Mod, ast.Compare, ast.Eq,
               ast.NotEq, ast.Lt, ast.LtE, ast.Gt, ast.GtE, ast.BoolOp, ast.And,
               ast.Or, ast.Subscript, ast.Slice, ast.IfExp, ast.Pass)
    for node in ast.walk(tree):
        if not isinstance(node, allowed):
            return False
        if isinstance(node, ast.Call) and (not isinstance(node.func, ast.Name) or node.func.id not in READ_CALLS):
            return False
        if isinstance(node, ast.Name) and node.id not in READ_CALLS | {'step_outputs'}:
            return False
    return True

def retry_safe_results(results):
    return all(retry_safe_step(result.step) for result in results)
