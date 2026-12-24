//! Automatic fullscreen game & OBS guard detector (1:1 port of game_guard.py).

use std::collections::HashSet;

pub const DEFAULT_CAPTURE_PROCESSES: &[&str] = &[
    "obs64.exe",
    "obs32.exe",
    "streamlabs obs.exe",
    "xsplit.broadcaster.exe",
    "nvidia share.exe",
    "bandicam.exe",
    "action.exe",
];

pub const DEFAULT_GAME_PROCESSES: &[&str] = &[
    "valorant-win64-shipping.exe",
    "valorant.exe",
    "cs2.exe",
    "csgo.exe",
    "league of legends.exe",
    "eldenring.exe",
    "dota2.exe",
    "overwatch.exe",
    "r5apex.exe",
    "fortniteclient-win64-shipping.exe",
    "cyberpunk2077.exe",
    "gta5.exe",
    "rocketleague.exe",
    "tslgame.exe",
    "destiny2.exe",
    "helldivers2.exe",
    "bg3.exe",
    "bg3_dx11.exe",
    "witcher3.exe",
    "rdr2.exe",
    "cod.exe",
    "rainbowsix.exe",
    "minecraft.windows.exe",
];

const IGNORED_SHELL_CLASSES: &[&str] = &[
    "Progman",
    "WorkerW",
    "Shell_TrayWnd",
    "Shell_SecondaryTrayWnd",
    "NotifyIconOverflowWindow",
    "Windows.UI.Core.CoreWindow",
];

const IGNORED_SHELL_PROCESSES: &[&str] = &[
    "explorer.exe",
    "dwm.exe",
    "shellexperiencehost.exe",
    "searchhost.exe",
    "startmenuexperiencehost.exe",
    "lockapp.exe",
];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct Rect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl Rect {
    pub const fn new(left: i32, top: i32, right: i32, bottom: i32) -> Self {
        Self { left, top, right, bottom }
    }
    pub fn width(&self) -> i32 {
        (self.right - self.left).max(0)
    }
    pub fn height(&self) -> i32 {
        (self.bottom - self.top).max(0)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct ForegroundWindowInfo {
    pub hwnd: isize,
    pub title: String,
    pub class_name: String,
    pub process_name: String,
    pub pid: u32,
    pub window_rect: Rect,
    pub monitor_rect: Rect,
    pub work_rect: Rect,
    pub is_minimized: bool,
    pub has_caption: bool,
    pub has_thick_frame: bool,
    pub d3d_fullscreen: bool,
}

impl ForegroundWindowInfo {
    pub fn new(class_name: &str, process_name: &str, window_rect: Rect, monitor_rect: Rect, work_rect: Rect) -> Self {
        Self {
            hwnd: 0,
            title: String::new(),
            class_name: class_name.into(),
            process_name: process_name.into(),
            pid: 0,
            window_rect,
            monitor_rect,
            work_rect,
            is_minimized: false,
            has_caption: true,
            has_thick_frame: true,
            d3d_fullscreen: false,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Default)]
pub struct GameGuardDecision {
    pub paused: bool,
    pub reason: Option<String>,
    pub match_kind: Option<&'static str>,
    pub process_name: Option<String>,
}

pub fn is_fullscreen_window(info: &ForegroundWindowInfo) -> bool {
    let tol = 2;
    if info.is_minimized || IGNORED_SHELL_CLASSES.contains(&info.class_name.as_str()) {
        return false;
    }
    let proc_lower = info.process_name.trim().to_lowercase();
    if IGNORED_SHELL_PROCESSES.contains(&proc_lower.as_str()) {
        return false;
    }
    if info.d3d_fullscreen {
        return true;
    }
    let (mon, win) = (info.monitor_rect, info.window_rect);
    if mon.width() <= 0 || mon.height() <= 0 {
        return false;
    }
    let covers = win.left <= mon.left + tol
        && win.top <= mon.top + tol
        && win.right >= mon.right - tol
        && win.bottom >= mon.bottom - tol;
    if !covers {
        return false;
    }
    if mon != info.work_rect {
        return true;
    }
    !info.has_caption || !info.has_thick_frame
}

/// Python `os.path.basename` (handles both separators on Windows).
pub fn basename(s: &str) -> &str {
    s.rsplit(['\\', '/']).next().unwrap_or(s)
}

fn normalize_blocklist<'a>(entries: impl IntoIterator<Item = &'a str>) -> HashSet<String> {
    entries
        .into_iter()
        .map(|e| basename(e.trim()).to_lowercase())
        .filter(|e| !e.is_empty())
        .collect()
}

pub type ForegroundProbe = Box<dyn FnMut() -> Option<ForegroundWindowInfo> + Send>;
pub type ProcessListProbe = Box<dyn FnMut() -> Vec<String> + Send>;

pub struct GameGuardDetector {
    base_blocklist: HashSet<String>,
    pub min_poll_interval_sec: f64,
    foreground_probe: ForegroundProbe,
    process_list_probe: ProcessListProbe,
    last_poll_mono: Option<f64>,
    last_decision: Option<GameGuardDecision>,
}

impl GameGuardDetector {
    pub fn new(
        blocklist: Option<Vec<String>>,
        min_poll_interval_sec: f64,
        foreground_probe: Option<ForegroundProbe>,
        process_list_probe: Option<ProcessListProbe>,
    ) -> Self {
        let base_blocklist = match &blocklist {
            Some(list) => normalize_blocklist(list.iter().map(String::as_str)),
            None => normalize_blocklist(DEFAULT_CAPTURE_PROCESSES.iter().chain(DEFAULT_GAME_PROCESSES).copied()),
        };
        Self {
            base_blocklist,
            min_poll_interval_sec: min_poll_interval_sec.max(0.0),
            foreground_probe: foreground_probe.unwrap_or_else(|| Box::new(win::probe_foreground_window)),
            process_list_probe: process_list_probe.unwrap_or_else(|| Box::new(win::probe_running_processes)),
            last_poll_mono: None,
            last_decision: None,
        }
    }

    pub fn system() -> Self {
        Self::new(None, 1.0, None, None)
    }

    pub fn reset(&mut self) {
        self.last_poll_mono = None;
        self.last_decision = None;
    }

    pub fn evaluate(&mut self, extra_blocklist: &[String]) -> GameGuardDecision {
        let mut effective = self.base_blocklist.clone();
        effective.extend(normalize_blocklist(extra_blocklist.iter().map(String::as_str)));

        if let Some(fg) = (self.foreground_probe)() {
            let proc = fg.process_name.trim().to_string();
            let proc_lower = proc.to_lowercase();
            if is_fullscreen_window(&fg) {
                let label = if !proc.is_empty() {
                    proc.clone()
                } else if !fg.class_name.is_empty() {
                    fg.class_name.clone()
                } else {
                    "window".into()
                };
                return GameGuardDecision {
                    paused: true,
                    reason: Some(format!("fullscreen:{label}")),
                    match_kind: Some("fullscreen"),
                    process_name: (!proc.is_empty()).then_some(proc),
                };
            }
            if !proc_lower.is_empty() && effective.contains(&proc_lower) {
                return GameGuardDecision {
                    paused: true,
                    reason: Some(format!("process:{proc}")),
                    match_kind: Some("foreground_process"),
                    process_name: Some(proc),
                };
            }
        }

        for raw in (self.process_list_probe)() {
            let proc = basename(raw.trim()).to_string();
            let lower = proc.to_lowercase();
            if !lower.is_empty() && effective.contains(&lower) {
                return GameGuardDecision {
                    paused: true,
                    reason: Some(format!("process:{proc}")),
                    match_kind: Some("running_process"),
                    process_name: Some(proc),
                };
            }
        }
        GameGuardDecision::default()
    }

    pub fn poll(&mut self, now_monotonic: f64, extra_blocklist: &[String], force: bool) -> GameGuardDecision {
        if !force {
            if let (Some(d), Some(last)) = (&self.last_decision, self.last_poll_mono) {
                if now_monotonic - last < self.min_poll_interval_sec {
                    return d.clone();
                }
            }
        }
        let decision = self.evaluate(extra_blocklist);
        self.last_poll_mono = Some(now_monotonic);
        self.last_decision = Some(decision.clone());
        decision
    }
}

#[cfg(windows)]
pub mod win {
    use super::{ForegroundWindowInfo, Rect, basename};
    use windows::Win32::Foundation::{CloseHandle, HWND, RECT};
    use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow};
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
    };
    use windows::Win32::UI::Shell::{QUNS_RUNNING_D3D_FULL_SCREEN, SHQueryUserNotificationState};
    use windows::Win32::UI::WindowsAndMessaging::{
        GWL_STYLE, GetClassNameW, GetForegroundWindow, GetWindowLongW, GetWindowRect, GetWindowTextW,
        GetWindowThreadProcessId, IsIconic,
    };
    use windows::core::PWSTR;

    const WS_CAPTION: u32 = 0x00C0_0000;
    const WS_THICKFRAME: u32 = 0x0004_0000;

    fn wide_to_string(buf: &[u16]) -> String {
        let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        String::from_utf16_lossy(&buf[..end])
    }

    pub fn process_name_for_pid(pid: u32) -> String {
        if pid == 0 {
            return String::new();
        }
        unsafe {
            let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
                return String::new();
            };
            let mut buf = [0u16; 1024];
            let mut size = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut size).is_ok();
            let _ = CloseHandle(handle);
            if ok {
                return basename(&String::from_utf16_lossy(&buf[..size as usize])).to_string();
            }
        }
        String::new()
    }

    pub fn probe_running_processes() -> Vec<String> {
        let mut names = Vec::new();
        unsafe {
            let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
                return names;
            };
            let mut entry = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
            if Process32FirstW(snap, &mut entry).is_ok() {
                loop {
                    let name = wide_to_string(&entry.szExeFile);
                    if !name.is_empty() {
                        names.push(name);
                    }
                    if Process32NextW(snap, &mut entry).is_err() {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snap);
        }
        names
    }

    fn rect(r: RECT) -> Rect {
        Rect::new(r.left, r.top, r.right, r.bottom)
    }

    pub fn foreground_hwnd() -> HWND {
        unsafe { GetForegroundWindow() }
    }

    pub fn probe_foreground_window() -> Option<ForegroundWindowInfo> {
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.0.is_null() {
                return None;
            }
            let is_minimized = IsIconic(hwnd).as_bool();
            let mut class_buf = [0u16; 256];
            let n = GetClassNameW(hwnd, &mut class_buf);
            let class_name = if n > 0 { String::from_utf16_lossy(&class_buf[..n as usize]) } else { String::new() };
            let mut title_buf = [0u16; 512];
            let n = GetWindowTextW(hwnd, &mut title_buf);
            let title = if n > 0 { String::from_utf16_lossy(&title_buf[..n as usize]) } else { String::new() };
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            let process_name = process_name_for_pid(pid);

            let mut wr = RECT::default();
            GetWindowRect(hwnd, &mut wr).ok()?;
            let window_rect = rect(wr);

            let hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            let mut mi = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
            let (monitor_rect, work_rect) = if !hmon.0.is_null() && GetMonitorInfoW(hmon, &mut mi).as_bool() {
                (rect(mi.rcMonitor), rect(mi.rcWork))
            } else {
                (window_rect, window_rect)
            };

            let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
            let has_caption = style & WS_CAPTION == WS_CAPTION;
            let has_thick_frame = style & WS_THICKFRAME != 0;
            let d3d_fullscreen = matches!(SHQueryUserNotificationState(), Ok(s) if s == QUNS_RUNNING_D3D_FULL_SCREEN);

            Some(ForegroundWindowInfo {
                hwnd: hwnd.0 as isize,
                title,
                class_name,
                process_name,
                pid,
                window_rect,
                monitor_rect,
                work_rect,
                is_minimized,
                has_caption,
                has_thick_frame,
                d3d_fullscreen,
            })
        }
    }
}

#[cfg(not(windows))]
pub mod win {
    use super::ForegroundWindowInfo;

    /// Games under Proton keep their `.exe` name; native ones get it added so
    /// that one list of names serves every system.
    pub fn as_exe_name(command: &str) -> String {
        let name = super::basename(command.trim());
        match name.to_lowercase().as_str() {
            "" => String::new(),
            "obs" => "obs64.exe".into(),
            lower if lower.ends_with(".exe") => name.into(),
            _ => format!("{name}.exe"),
        }
    }

    pub fn probe_running_processes() -> Vec<String> {
        let Ok(entries) = std::fs::read_dir("/proc") else { return Vec::new() };
        entries
            .flatten()
            .filter(|e| e.file_name().as_encoded_bytes().iter().all(u8::is_ascii_digit))
            .filter_map(|e| std::fs::read(e.path().join("cmdline")).ok())
            .filter_map(|line| line.split(|b| *b == 0).next().map(|c| as_exe_name(&String::from_utf8_lossy(c))))
            .filter(|name| !name.is_empty())
            .collect()
    }

    /// Wayland does not tell one app which window another has in front.
    pub fn probe_foreground_window() -> Option<ForegroundWindowInfo> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    pub fn fullscreen_cs2() -> ForegroundWindowInfo {
        let mon = Rect::new(0, 0, 1920, 1080);
        let work = Rect::new(0, 0, 1920, 1040);
        ForegroundWindowInfo { has_caption: false, has_thick_frame: false, ..ForegroundWindowInfo::new("SDL_app", "cs2.exe", mon, mon, work) }
    }

    #[test]
    fn fullscreen_game_obs_and_normal_desktop_detection() {
        let mon = Rect::new(0, 0, 1920, 1080);
        let work = Rect::new(0, 0, 1920, 1040);
        let normal = ForegroundWindowInfo::new("Chrome_WidgetWin_1", "Code.exe", work, mon, work);
        assert!(!is_fullscreen_window(&normal));
        let shell = ForegroundWindowInfo { has_caption: false, has_thick_frame: false, ..ForegroundWindowInfo::new("Progman", "explorer.exe", mon, mon, work) };
        assert!(!is_fullscreen_window(&shell));
        assert!(is_fullscreen_window(&fullscreen_cs2()));

        let state = Arc::new(Mutex::new((normal.clone(), vec!["Code.exe".to_string(), "explorer.exe".to_string()])));
        let (s1, s2) = (state.clone(), state.clone());
        let mut det = GameGuardDetector::new(
            None,
            1.0,
            Some(Box::new(move || Some(s1.lock().unwrap().0.clone()))),
            Some(Box::new(move || s2.lock().unwrap().1.clone())),
        );
        let d0 = det.poll(10.0, &[], false);
        assert!(!d0.paused && d0.reason.is_none());

        *state.lock().unwrap() = (fullscreen_cs2(), vec!["Code.exe".into(), "cs2.exe".into()]);
        assert!(!det.poll(10.5, &[], false).paused);
        let d = det.poll(11.1, &[], false);
        assert!(d.paused);
        assert_eq!(d.reason.as_deref(), Some("fullscreen:cs2.exe"));

        *state.lock().unwrap() = (normal.clone(), vec!["Code.exe".into(), "obs64.exe".into()]);
        assert_eq!(det.poll(12.2, &[], false).reason.as_deref(), Some("process:obs64.exe"));

        state.lock().unwrap().1 = vec!["Code.exe".into()];
        let d = det.poll(13.3, &[], false);
        assert!(!d.paused && d.reason.is_none());

        state.lock().unwrap().1 = vec!["Code.exe".into(), "CustomCapture.exe".into()];
        let d = det.poll(14.5, &["customcapture.exe".into()], false);
        assert_eq!(d.reason.as_deref(), Some("process:CustomCapture.exe"));
    }

    #[cfg(windows)]
    #[test]
    fn live_probes_do_not_crash() {
        let procs = win::probe_running_processes();
        assert!(!procs.is_empty());
        let _ = win::probe_foreground_window();
    }

    #[cfg(not(windows))]
    #[test]
    fn native_and_proton_games_share_one_list() {
        assert_eq!(win::as_exe_name("/home/a/steam/game/bin/linuxsteamrt64/cs2"), "cs2.exe");
        assert_eq!(win::as_exe_name("Z:\\games\\EldenRing.exe"), "EldenRing.exe");
        assert_eq!(win::as_exe_name("/usr/bin/obs"), "obs64.exe");
    }
}
