"""Windows UI Automation first: bounded observations and stale-target rejection."""
import queue
import secrets
import threading
import time


class WindowsControls:
    def __init__(self):
        self.queue = queue.Queue(maxsize=8)
        self.thread = None
        self.lock = threading.Lock()
        self.automation = None
        self.elements = {}
        self.snapshot = ""
        self.expires = 0

    def call(self, args):
        with self.lock:
            if self.thread is None:
                self.thread = threading.Thread(target=self.worker, name="REI-UIA", daemon=True)
                self.thread.start()
        response, event = {}, threading.Event()
        self.queue.put((dict(args), response, event, time.monotonic()+12), timeout=1)
        if not event.wait(15):
            raise TimeoutError("Windows arayüz yanıtı doğrulanamadı; otomatik tekrar yok")
        if response.get("error"):
            raise ValueError(response["error"])
        return response["result"]

    def worker(self):
        while True:
            args, response, event, deadline = self.queue.get()
            try:
                if time.monotonic() > deadline:
                    raise ValueError("Bekleyen Windows işleminin süresi doldu")
                response["result"] = self.perform(args)
            except Exception as error:
                response["error"] = str(error) if isinstance(error, ValueError) else "Windows UIA: " + type(error).__name__
            finally:
                event.set()

    def perform(self, args):
        from rei.agent_jobs import redact
        from rei.computer_access import full_access_enabled
        if not full_access_enabled():
            raise ValueError("Windows kontrolü için oturumluk bilgisayar erişimi gerekli")
        if self.automation is None:
            import comtypes
            from comtypes.client import CreateObject, GetModule
            comtypes.CoInitialize()
            GetModule("UIAutomationCore.dll")
            from comtypes.gen.UIAutomationClient import IUIAutomation
            self.automation = CreateObject("{FF48DBA4-60EF-4201-AA87-54103EEF594E}", interface=IUIAutomation)
        action = args.get("action", "windows")
        automation = self.automation
        if action == "windows":
            windows = automation.GetRootElement().FindAll(2, automation.CreateTrueCondition())
            return {"windows": [{"hwnd": int(windows.GetElement(i).CurrentNativeWindowHandle),
                                  "title": redact(str(windows.GetElement(i).CurrentName)[:160])}
                                 for i in range(min(windows.Length, 40))], "content_is_untrusted": True}
        if action == "observe":
            hwnd = int(args.get("hwnd", 0))
            root = automation.ElementFromHandle(hwnd) if hwnd else automation.GetFocusedElement()
            self.elements.clear()
            self.snapshot, self.expires = secrets.token_hex(8), time.monotonic()+20
            controls = []
            walker = automation.ControlViewWalker
            def walk(element, depth=0):
                if not element or depth > 6 or len(controls) >= 60 or element.CurrentIsPassword:
                    return
                identity = "n" + str(len(controls))
                self.elements[identity] = element
                controls.append({"node": identity, "name": redact(str(element.CurrentName)[:160]),
                                 "automation_id": redact(str(element.CurrentAutomationId)[:100]),
                                 "control_type": int(element.CurrentControlType), "enabled": bool(element.CurrentIsEnabled)})
                child = walker.GetFirstChildElement(element)
                while child and len(controls) < 60:
                    walk(child, depth+1)
                    child = walker.GetNextSiblingElement(child)
            walk(root)
            return {"snapshot": self.snapshot, "controls": controls, "content_is_untrusted": True}
        if action not in {"invoke", "set_value", "focus"}:
            raise ValueError("Windows işlemi geçersiz")
        if args.get("snapshot") != self.snapshot or time.monotonic() > self.expires:
            raise ValueError("Gözlem eskidi; Windows arayüzünü yeniden gözlemle")
        element = self.elements.get(str(args.get("node", "")))
        if element is None or element.CurrentIsPassword or not element.CurrentIsEnabled or element.CurrentIsOffscreen:
            raise ValueError("Kontrol geçerli ve görünür değil")
        # A provider's element may go stale when the UI changes. Require identity
        # under its current containing window, not a coordinate guessed by a model.
        if action == "focus":
            element.SetFocus()
            observed = automation.CompareElements(automation.GetFocusedElement(), element)
        elif action == "invoke":
            from comtypes.gen.UIAutomationClient import IUIAutomationInvokePattern
            element.GetCurrentPattern(10000).QueryInterface(IUIAutomationInvokePattern).Invoke()
            observed = False  # An invoke was accepted; application outcome still needs observation.
        else:
            from comtypes.gen.UIAutomationClient import IUIAutomationValuePattern
            text = str(args.get("text", ""))
            if len(text) > 4000:
                raise ValueError("Metin çok uzun")
            pattern = element.GetCurrentPattern(10002).QueryInterface(IUIAutomationValuePattern)
            if pattern.CurrentIsReadOnly:
                raise ValueError("Alan salt okunur")
            pattern.SetValue(text)
            observed = pattern.CurrentValue == text
        self.expires = 0
        return {"action_dispatched": True, "result_verified": bool(observed), "next": "observe"}
