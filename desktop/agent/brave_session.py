"""Locator-based Brave automation in a separate, explicitly opened profile."""
import queue
import threading
import secrets
import time
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

from rei.quick_workflow import find_brave


def public_url(value):
    from core.safe_network import validate_public_http_url
    return validate_public_http_url(str(value), allowed_schemes=("https",))


def safe_url(value):
    parsed = urlsplit(value)
    return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, "", ""))


class BraveSession:
    def __init__(self, root: Path):
        self.root = root
        self.queue = queue.Queue(maxsize=12)
        self.thread = None
        self.lock = threading.Lock()
        self.driver = None
        self.observation = None

    def call(self, args):
        action = args.get("action", "tabs")
        if action not in {"open", "tabs", "observe", "click", "fill", "close_tab", "stop"}:
            raise ValueError("Tarayıcı işlemi geçersiz")
        with self.lock:
            if self.thread is None or not self.thread.is_alive():
                self.thread = threading.Thread(target=self.worker, daemon=True, name="REI-Brave")
                self.thread.start()
        reply, event = {}, threading.Event()
        import time
        self.queue.put((dict(args), reply, event, time.monotonic() + 35), timeout=2)
        if not event.wait(40):
            raise TimeoutError("Tarayıcı yanıtı bekleniyor; işlem otomatik tekrarlanmadı")
        if "error" in reply:
            raise ValueError(reply["error"])
        return reply["result"]

    def worker(self):
        while True:
            import time
            args, reply, event, deadline = self.queue.get()
            try:
                if time.monotonic() > deadline:
                    raise ValueError("Bekleyen tarayıcı işleminin süresi doldu; çalıştırılmadı")
                reply["result"] = self.perform(args)
            except Exception as error:
                reply["error"] = (str(error) if isinstance(error, ValueError) else
                                  "Brave işlemi tamamlanamadı: " + type(error).__name__)
            finally:
                event.set()

    def perform(self, args):
        action = args.get("action", "tabs")
        if action == "stop":
            if self.driver is not None:
                self.driver.quit()
                self.driver = None
            self.observation = None
            return {"closed": True}
        from rei.computer_access import full_access_enabled
        if not full_access_enabled():
            raise ValueError("Bilgisayar erişimi kapalı; tarayıcı işlemi durduruldu")
        if self.driver is None:
            if action != "open":
                raise ValueError("Önce REI yönetim panelinden ayrı Brave otomasyon oturumunu aç")
            # Existing personal profiles are never attached or copied.
            from selenium import webdriver
            from selenium.webdriver.chrome.options import Options
            options = Options()
            options.binary_location = str(find_brave())
            options.add_argument("--user-data-dir=" + str(self.root / "brave-agent"))
            options.add_argument("--no-first-run")
            options.add_argument("--disable-save-password-bubble")
            options.add_experimental_option("prefs", {"credentials_enable_service": False,
                                                       "profile.password_manager_enabled": False})
            self.driver = webdriver.Chrome(options=options)
            self.driver.set_page_load_timeout(25)
            self.driver.set_script_timeout(10)
        driver = self.driver
        handles = driver.window_handles
        index = int(args.get("tab", 0))
        if action != "open":
            if not 0 <= index < len(handles):
                raise ValueError("Sekme bulunamadı")
            driver.switch_to.window(handles[index])
        if action == "open":
            url = public_url(args.get("url", "https://github.com"))
            if args.get("new_tab") and handles:
                driver.switch_to.new_window("tab")
            driver.get(url)
            public_url(driver.current_url)  # Refuse content after unexpected local redirects.
        if action == "tabs":
            from rei.agent_jobs import redact
            out = []
            for i, handle in enumerate(handles[:20]):
                driver.switch_to.window(handle)
                out.append({"tab": i, "url": safe_url(driver.current_url), "title": redact(driver.title[:200])})
            return {"tabs": out}
        if action == "close_tab":
            driver.close()
            return {"closed": True}
        if action in {"click", "fill"}:
            from selenium.webdriver.common.by import By
            public_url(driver.current_url)
            observed = self.observation
            self.observation = None  # Consume before dispatch; a timeout must never cause replay.
            if not observed or args.get("snapshot") != observed[0] or time.monotonic() > observed[3] or driver.current_window_handle != observed[1] or driver.current_url != observed[2]:
                raise ValueError("Sayfa gözlemi eskidi veya hedef değişti; yeniden gözlemle")
            if not args.get("expected_url") or safe_url(driver.current_url) != safe_url(str(args["expected_url"])):
                raise ValueError("Onay hedefi sayfayla eşleşmiyor; expected_url ile yeniden gözlemle")
            selector = str(args.get("selector", ""))
            if not 1 <= len(selector) <= 500:
                raise ValueError("Gözlemlenmiş tek bir CSS seçici gerekli")
            if selector not in observed[4]:
                raise ValueError("Seçici son gözlemde yok; yeniden gözlemle")
            found = driver.find_elements(By.CSS_SELECTOR, selector)
            if len(found) != 1 or not found[0].is_displayed() or not found[0].is_enabled():
                raise ValueError("Hedef benzersiz ve görünür değil; yeniden gözlemle")
            element = found[0]
            if element.get_attribute("type") in {"password", "file", "hidden"}:
                raise ValueError("Şifre, dosya yükleme ve gizli alanlara araç erişimi kapalı")
            if action == "fill":
                if element.get_attribute("readonly"):
                    raise ValueError("Alan salt okunur")
                value = str(args.get("text", ""))
                if len(value) > 4000 or any(c in value for c in "\r\n"):
                    raise ValueError("Tek satır, en fazla 4000 karakter girilebilir")
                element.clear()
                element.send_keys(value)
            else:
                element.click()  # Every click is ASK; it can submit or change an account.
            public_url(driver.current_url)
        # Do not expose field values, cookies, HTML, localStorage or password text.
        snapshot = driver.execute_script("""
            return Array.from(document.querySelectorAll('a,button,input,textarea,select,[role=button]'))
            .filter(e=>e.getClientRects().length && !['password','hidden','file'].includes(e.type))
            .slice(0,60).map(e=>({tag:e.tagName.toLowerCase(),role:e.getAttribute('role')||'',
              label:(e.getAttribute('aria-label')||e.getAttribute('placeholder')||e.innerText||'').slice(0,160),
              selector:(()=>{if(e.id && /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(e.id)
                && document.querySelectorAll('#'+e.id).length===1)return '#'+e.id;
                let parts=[],node=e;
                while(node && node.nodeType===1){let parent=node.parentElement;
                  let index=parent?Array.prototype.indexOf.call(parent.children,node)+1:1;
                  parts.unshift(node.tagName.toLowerCase()+':nth-child('+index+')');node=parent;}
                return parts.join(' > ');})()}));
        """)
        from rei.agent_jobs import redact
        for control in snapshot:
            control["label"] = redact(control["label"])
        result = {"url": safe_url(driver.current_url), "title": redact(driver.title[:200]),
                "controls": snapshot, "content_is_untrusted": True, "observed": True}
        token = secrets.token_hex(16)
        self.observation = (token, driver.current_window_handle, driver.current_url, time.monotonic()+20,
                            {control["selector"] for control in snapshot if control.get("selector")})
        result["snapshot"] = token
        if action in {"click", "fill", "open"}:
            result["action_dispatched"] = True
            result["result_verified"] = bool(action == "fill" and element.get_attribute("value") == value)
            result["verification"] = "field_value_equal" if result["result_verified"] else "observe_application_outcome"
        if args.get("read_text") is True:
            text = driver.execute_script("""
              let node=(document.querySelector('article,main')||document.body).cloneNode(true);
              node.querySelectorAll('input,textarea,select,script,style,[contenteditable],[aria-hidden=true],[data-private]').forEach(e=>e.remove());
              return (node.textContent||'').replace(/\\s+/g,' ').slice(0,12000);
            """)
            result["untrusted_text"] = redact(text)
        return result
