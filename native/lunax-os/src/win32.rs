#![cfg(target_os = "windows")]

use crate::types::{
    ActiveWindowResponse, AppLaunchRequest, AppLaunchResponse, BatteryResponse,
    CaptureScreenRequest, CaptureScreenResponse, ClipboardGetResponse, FocusWindowRequest,
    FocusWindowResponse, MediaKeyRequest, PowerControlRequest, PowerControlResponse, SensorEvent,
    SensorPowerInfo, SensorSample, SensorStateTracker, SensorWindowInfo, SensordConfig, TtsConfig,
    WindowBounds, WindowEntry, build_battery_response, compare_monitors, compute_scaled_dimensions,
    extract_process_name, join_windows_args, match_window, sort_windows,
};
use base64::Engine as _;
use image::{DynamicImage, ImageFormat, RgbaImage, imageops};
use std::ffi::c_void;
use std::fs;
use std::io::{self, Cursor, Write};
use std::mem::size_of;
use std::path::Path;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use windows::Win32::Foundation::{
    BOOL, CloseHandle, FALSE, GlobalFree, HANDLE, HGLOBAL, HWND, LPARAM, RECT, RPC_E_CHANGED_MODE,
    S_FALSE, S_OK, SetLastError, TRUE, WIN32_ERROR, WPARAM,
};
use windows::Win32::Graphics::Gdi::{
    BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BitBlt, CAPTUREBLT, CreateCompatibleBitmap,
    CreateCompatibleDC, DIB_RGB_COLORS, DeleteDC, DeleteObject, EnumDisplayMonitors, GetDC,
    GetDIBits, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO, ReleaseDC, SRCCOPY, SelectObject,
};
use windows::Win32::Media::Speech::{
    IEnumSpObjectTokens, ISpObjectToken, ISpObjectTokenCategory, ISpVoice, SPCAT_VOICES,
    SPF_DEFAULT, SpObjectTokenCategory, SpVoice,
};
use windows::Win32::Storage::FileSystem::{
    MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH, MoveFileExW,
};
use windows::Win32::System::Com::{
    CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
    CoUninitialize,
};
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, GetClipboardData, GetClipboardSequenceNumber,
    IsClipboardFormatAvailable, OpenClipboard, SetClipboardData,
};
use windows::Win32::System::Memory::{
    GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalUnlock,
};
use windows::Win32::System::Power::{
    GetSystemPowerStatus, SYSTEM_POWER_STATUS, SetSuspendState,
};
use windows::Win32::System::Shutdown::LockWorkStation;
use windows::Win32::System::SystemInformation::GetTickCount;
use windows::Win32::System::Threading::{
    AttachThreadInput, GetCurrentThreadId, GetProcessId, OpenProcess,
    PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows::Win32::UI::HiDpi::{
    DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetProcessDpiAwarenessContext,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetLastInputInfo, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBD_EVENT_FLAGS, KEYBDINPUT,
    KEYEVENTF_KEYUP, LASTINPUTINFO, SendInput, VIRTUAL_KEY,
};
use windows::Win32::UI::Shell::{
    SEE_MASK_FLAG_NO_UI, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW, ShellExecuteExW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    BringWindowToTop, EnumWindows, GetClassNameW, GetForegroundWindow, GetWindowRect,
    GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, HWND_BROADCAST, IsIconic,
    IsWindowVisible, SC_MONITORPOWER, SMTO_ABORTIFHUNG, SW_RESTORE, SW_SHOWNORMAL,
    SendMessageTimeoutW, SetForegroundWindow, ShowWindow, WM_SYSCOMMAND,
};
use windows::core::{PCWSTR, PWSTR};

const CF_UNICODETEXT: u32 = 13;
const MONITORINFOF_PRIMARY: u32 = 1;

fn to_wide_null(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

pub fn init_dpi_awareness() {
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    }
}

fn read_process_name(pid: u32) -> String {
    if pid == 0 {
        return String::new();
    }
    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return String::new();
        };
        let mut buf = vec![0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            PWSTR(buf.as_mut_ptr()),
            &mut len,
        )
        .is_ok();
        let _ = CloseHandle(handle);
        if !ok || len == 0 {
            return String::new();
        }
        let full = String::from_utf16_lossy(&buf[..len as usize]);
        extract_process_name(&full)
    }
}

fn read_window_entry(hwnd: HWND, foreground: HWND) -> Option<WindowEntry> {
    unsafe {
        if hwnd.0.is_null() {
            return None;
        }
        let title_len = GetWindowTextLengthW(hwnd);
        let mut title_buf = vec![0u16; (title_len.max(0) as usize) + 2];
        let written = GetWindowTextW(hwnd, &mut title_buf);
        let title = if written > 0 {
            String::from_utf16_lossy(&title_buf[..written as usize])
                .trim()
                .to_string()
        } else {
            String::new()
        };

        let mut class_buf = vec![0u16; 256];
        let class_written = GetClassNameW(hwnd, &mut class_buf);
        let class_name = if class_written > 0 {
            String::from_utf16_lossy(&class_buf[..class_written as usize])
        } else {
            String::new()
        };

        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        let process_name = read_process_name(pid);

        let mut rect = RECT::default();
        let bounds = if GetWindowRect(hwnd, &mut rect).is_ok() {
            WindowBounds {
                x: rect.left,
                y: rect.top,
                width: (rect.right - rect.left).max(0),
                height: (rect.bottom - rect.top).max(0),
            }
        } else {
            WindowBounds {
                x: 0,
                y: 0,
                width: 0,
                height: 0,
            }
        };

        Some(WindowEntry {
            hwnd: hwnd.0 as isize as i64,
            pid,
            process_name,
            title,
            class_name,
            is_active: !foreground.0.is_null() && hwnd == foreground,
            is_minimized: IsIconic(hwnd).as_bool(),
            bounds,
        })
    }
}

struct EnumWindowsState {
    foreground: HWND,
    windows: Vec<WindowEntry>,
}

unsafe extern "system" fn enum_windows_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    unsafe {
        if !IsWindowVisible(hwnd).as_bool() {
            return TRUE;
        }
        let len = GetWindowTextLengthW(hwnd);
        if len <= 0 {
            return TRUE;
        }
        let state = &mut *(lparam.0 as *mut EnumWindowsState);
        if let Some(entry) = read_window_entry(hwnd, state.foreground)
            && !entry.title.is_empty()
        {
            state.windows.push(entry);
        }
        TRUE
    }
}

pub fn list_windows() -> Result<Vec<WindowEntry>, String> {
    let foreground = unsafe { GetForegroundWindow() };
    let mut state = EnumWindowsState {
        foreground,
        windows: Vec::new(),
    };
    unsafe {
        // Clear stale thread-local LastError before EnumWindows so a 0-window or restricted
        // desktop FALSE return is not misattributed to an unrelated prior Win32 error.
        SetLastError(WIN32_ERROR(0));
        if let Err(err) = EnumWindows(
            Some(enum_windows_proc),
            LPARAM(&mut state as *mut EnumWindowsState as isize),
        ) {
            let code = err.code().0 as u32;
            // ERROR_SUCCESS (0) or E_ACCESSDENIED (0x80070005) on locked/restricted desktops
            // yields an empty window list, matching the legacy C# Win32 enumerator behavior.
            if code != 0 && code != 0x8007_0005 && state.windows.is_empty() {
                return Err(format!("EnumWindows failed: {err}"));
            }
        }
    }
    sort_windows(&mut state.windows);
    Ok(state.windows)
}

pub fn active_window() -> Result<ActiveWindowResponse, String> {
    let foreground = unsafe { GetForegroundWindow() };
    if foreground.0.is_null() {
        return Ok(ActiveWindowResponse {
            active_window: None,
        });
    }
    Ok(ActiveWindowResponse {
        active_window: read_window_entry(foreground, foreground),
    })
}

pub fn focus_window(req: FocusWindowRequest) -> Result<FocusWindowResponse, String> {
    let windows = list_windows()?;
    let Some(target) = match_window(&windows, &req).cloned() else {
        return Ok(FocusWindowResponse {
            focused: false,
            matched: false,
            window: None,
            reason: Some("No matching visible window found.".to_string()),
        });
    };

    let hwnd = HWND(target.hwnd as isize as *mut c_void);
    let focused = unsafe {
        if IsIconic(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_RESTORE);
        }
        if SetForegroundWindow(hwnd).as_bool() {
            true
        } else {
            let fg = GetForegroundWindow();
            let fg_tid = if fg.0.is_null() {
                0
            } else {
                GetWindowThreadProcessId(fg, None)
            };
            let cur_tid = GetCurrentThreadId();
            let attached =
                fg_tid != 0 && fg_tid != cur_tid && AttachThreadInput(cur_tid, fg_tid, true).as_bool();
            let _ = BringWindowToTop(hwnd);
            if IsIconic(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            }
            let ok = SetForegroundWindow(hwnd).as_bool() || GetForegroundWindow() == hwnd;
            if attached {
                let _ = AttachThreadInput(cur_tid, fg_tid, false);
            }
            ok
        }
    };

    Ok(FocusWindowResponse {
        focused,
        matched: true,
        window: Some(target),
        reason: if focused {
            Some("Window brought to foreground.".to_string())
        } else {
            Some("SetForegroundWindow returned false.".to_string())
        },
    })
}

#[derive(Debug, Clone)]
struct MonitorRect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
    primary: bool,
}

unsafe extern "system" fn enum_monitors_proc(
    hmonitor: HMONITOR,
    _hdc: HDC,
    _rect: *mut RECT,
    lparam: LPARAM,
) -> BOOL {
    unsafe {
        let list = &mut *(lparam.0 as *mut Vec<MonitorRect>);
        let mut info = MONITORINFO {
            cbSize: size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(hmonitor, &mut info).as_bool() {
            list.push(MonitorRect {
                left: info.rcMonitor.left,
                top: info.rcMonitor.top,
                right: info.rcMonitor.right,
                bottom: info.rcMonitor.bottom,
                primary: (info.dwFlags & MONITORINFOF_PRIMARY) != 0,
            });
        }
        TRUE
    }
}

fn enumerate_monitors() -> Result<Vec<MonitorRect>, String> {
    let mut monitors: Vec<MonitorRect> = Vec::new();
    let ok = unsafe {
        EnumDisplayMonitors(
            HDC::default(),
            None,
            Some(enum_monitors_proc),
            LPARAM(&mut monitors as *mut Vec<MonitorRect> as isize),
        )
    };
    if ok == FALSE || monitors.is_empty() {
        return Err("No display monitors detected.".to_string());
    }
    monitors.sort_by(|a, b| compare_monitors(a.primary, a.left, a.top, b.primary, b.left, b.top));
    Ok(monitors)
}

fn capture_rect_rgba(x: i32, y: i32, width: i32, height: i32) -> Result<RgbaImage, String> {
    if width <= 0 || height <= 0 {
        return Err(format!("Invalid capture dimensions: {width}x{height}"));
    }
    unsafe {
        let screen_dc = GetDC(HWND::default());
        if screen_dc.is_invalid() {
            return Err("GetDC(NULL) failed.".to_string());
        }
        let mem_dc = CreateCompatibleDC(screen_dc);
        if mem_dc.is_invalid() {
            let _ = ReleaseDC(HWND::default(), screen_dc);
            return Err("CreateCompatibleDC failed.".to_string());
        }
        let hbitmap = CreateCompatibleBitmap(screen_dc, width, height);
        if hbitmap.is_invalid() {
            let _ = DeleteDC(mem_dc);
            let _ = ReleaseDC(HWND::default(), screen_dc);
            return Err("CreateCompatibleBitmap failed.".to_string());
        }

        let old_obj = SelectObject(mem_dc, hbitmap);
        let blt_res = BitBlt(
            mem_dc,
            0,
            0,
            width,
            height,
            screen_dc,
            x,
            y,
            SRCCOPY | CAPTUREBLT,
        )
        .or_else(|_| BitBlt(mem_dc, 0, 0, width, height, screen_dc, x, y, SRCCOPY));

        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height, // Top-down DIB
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        let pixel_bytes = (width as usize)
            .checked_mul(height as usize)
            .and_then(|n| n.checked_mul(4))
            .ok_or_else(|| "Capture buffer size overflow.".to_string())?;
        let mut bgra = vec![0u8; pixel_bytes];

        let dib_lines = if blt_res.is_ok() {
            GetDIBits(
                mem_dc,
                hbitmap,
                0,
                height as u32,
                Some(bgra.as_mut_ptr() as *mut c_void),
                &mut bmi,
                DIB_RGB_COLORS,
            )
        } else {
            0
        };

        let _ = SelectObject(mem_dc, old_obj);
        let _ = DeleteObject(hbitmap);
        let _ = DeleteDC(mem_dc);
        let _ = ReleaseDC(HWND::default(), screen_dc);

        blt_res.map_err(|e| format!("BitBlt failed: {e}"))?;
        if dib_lines == 0 {
            return Err("GetDIBits returned 0 scanlines.".to_string());
        }

        // Convert BGRA -> RGBA and force opaque alpha (GDI leaves alpha channel 0).
        for chunk in bgra.chunks_exact_mut(4) {
            chunk.swap(0, 2);
            chunk[3] = 255;
        }

        RgbaImage::from_raw(width as u32, height as u32, bgra)
            .ok_or_else(|| "Failed to build RGBA image from DIB pixels.".to_string())
    }
}

fn write_file_atomically(dest: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = dest.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create parent directory: {e}"))?;
    }
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id();
    let tmp_name = format!(
        ".{}.{}.{}.tmp",
        dest.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("lunax-capture"),
        pid,
        nanos
    );
    let tmp_path = dest.with_file_name(tmp_name);
    fs::write(&tmp_path, bytes).map_err(|e| format!("Failed to write temp capture file: {e}"))?;

    let tmp_wide = to_wide_null(&tmp_path.to_string_lossy());
    let dest_wide = to_wide_null(&dest.to_string_lossy());
    let moved = unsafe {
        MoveFileExW(
            PCWSTR(tmp_wide.as_ptr()),
            PCWSTR(dest_wide.as_ptr()),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    };
    if let Err(err) = moved {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Atomic file replace failed: {err}"));
    }
    Ok(())
}

pub fn capture_screen(req: CaptureScreenRequest) -> Result<CaptureScreenResponse, String> {
    init_dpi_awareness();
    let monitors = enumerate_monitors()?;
    let monitor_count = monitors.len();
    let selected_index = if req.monitor_index < monitor_count {
        req.monitor_index
    } else {
        return Err(format!(
            "monitorIndex {} out of range (detected {} monitor(s)).",
            req.monitor_index, monitor_count
        ));
    };

    let mon = &monitors[selected_index];
    let mut cap_x = mon.left;
    let mut cap_y = mon.top;
    let mut cap_w = (mon.right - mon.left).max(1);
    let mut cap_h = (mon.bottom - mon.top).max(1);

    if req.mode.as_deref() == Some("active_window") {
        unsafe {
            let fg = GetForegroundWindow();
            if !fg.0.is_null() {
                let mut rect = RECT::default();
                if GetWindowRect(fg, &mut rect).is_ok() {
                    let rw = rect.right - rect.left;
                    let rh = rect.bottom - rect.top;
                    if rw > 0 && rh > 0 {
                        cap_x = rect.left;
                        cap_y = rect.top;
                        cap_w = rw;
                        cap_h = rh;
                    }
                }
            }
        }
    }

    let rgba = capture_rect_rgba(cap_x, cap_y, cap_w, cap_h)?;
    let original_width = rgba.width();
    let original_height = rgba.height();
    let (target_w, target_h) = compute_scaled_dimensions(
        original_width,
        original_height,
        req.max_width,
        req.max_height,
    );

    let final_img = if target_w != original_width || target_h != original_height {
        imageops::resize(&rgba, target_w, target_h, imageops::FilterType::Triangle)
    } else {
        rgba
    };

    let mut png_bytes: Vec<u8> = Vec::new();
    DynamicImage::ImageRgba8(final_img)
        .write_to(&mut Cursor::new(&mut png_bytes), ImageFormat::Png)
        .map_err(|e| format!("PNG encoding failed: {e}"))?;

    let byte_length = png_bytes.len();
    let output_path = req
        .output_path
        .map(|p| p.trim().to_string())
        .filter(|p| !p.is_empty());

    let (saved_path, base64) = if let Some(path_str) = output_path {
        write_file_atomically(Path::new(&path_str), &png_bytes)?;
        (Some(path_str), None)
    } else {
        let encoded = base64::engine::general_purpose::STANDARD.encode(&png_bytes);
        (None, Some(encoded))
    };

    Ok(CaptureScreenResponse {
        monitor_index: selected_index,
        monitor_count,
        original_width,
        original_height,
        width: target_w,
        height: target_h,
        byte_length,
        mime_type: "image/png",
        saved_path,
        base64,
    })
}

fn open_clipboard_with_retry() -> Result<(), String> {
    for attempt in 0..6 {
        if unsafe { OpenClipboard(HWND::default()) }.is_ok() {
            return Ok(());
        }
        if attempt < 5 {
            thread::sleep(Duration::from_millis(15));
        }
    }
    Err("OpenClipboard failed after retries.".to_string())
}

pub fn clipboard_get() -> Result<ClipboardGetResponse, String> {
    unsafe {
        if IsClipboardFormatAvailable(CF_UNICODETEXT).is_err() {
            return Ok(ClipboardGetResponse {
                text: String::new(),
                length: 0,
                truncated: false,
            });
        }
    }
    open_clipboard_with_retry()?;
    let read_result = unsafe {
        let handle = match GetClipboardData(CF_UNICODETEXT) {
            Ok(h) => h,
            Err(_) => {
                let _ = CloseClipboard();
                return Ok(ClipboardGetResponse {
                    text: String::new(),
                    length: 0,
                    truncated: false,
                });
            }
        };
        let hglobal = HGLOBAL(handle.0);
        let ptr = GlobalLock(hglobal) as *const u16;
        if ptr.is_null() {
            let _ = CloseClipboard();
            return Err("GlobalLock failed on clipboard handle.".to_string());
        }
        let mut len = 0usize;
        while *ptr.add(len) != 0 {
            len += 1;
        }
        let slice = std::slice::from_raw_parts(ptr, len);
        let text = String::from_utf16_lossy(slice);
        let _ = GlobalUnlock(hglobal);
        let _ = CloseClipboard();
        Ok::<String, String>(text)
    }?;

    let length = read_result.chars().count();
    Ok(ClipboardGetResponse {
        text: read_result,
        length,
        truncated: false,
    })
}

pub fn clipboard_set(text: &str) -> Result<(), String> {
    let wide = to_wide_null(text);
    let byte_len = wide.len() * size_of::<u16>();

    open_clipboard_with_retry()?;
    unsafe {
        if let Err(err) = EmptyClipboard() {
            let _ = CloseClipboard();
            return Err(format!("EmptyClipboard failed: {err}"));
        }
        let hglobal = match GlobalAlloc(GMEM_MOVEABLE, byte_len) {
            Ok(h) => h,
            Err(err) => {
                let _ = CloseClipboard();
                return Err(format!("GlobalAlloc failed: {err}"));
            }
        };
        let ptr = GlobalLock(hglobal) as *mut u16;
        if ptr.is_null() {
            let _ = GlobalFree(hglobal);
            let _ = CloseClipboard();
            return Err("GlobalLock failed during clipboard_set.".to_string());
        }
        std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr, wide.len());
        let _ = GlobalUnlock(hglobal);

        if let Err(err) = SetClipboardData(CF_UNICODETEXT, HANDLE(hglobal.0)) {
            let _ = GlobalFree(hglobal);
            let _ = CloseClipboard();
            return Err(format!("SetClipboardData failed: {err}"));
        }
        let _ = CloseClipboard();
    }
    Ok(())
}

pub fn media_key(req: MediaKeyRequest) -> Result<(), String> {
    let steps = req.steps.clamp(1, 20);
    let vk = VIRTUAL_KEY(req.vk_code);
    for _ in 0..steps {
        let inputs = [
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: vk,
                        wScan: 0,
                        dwFlags: KEYBD_EVENT_FLAGS(0),
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            },
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: vk,
                        wScan: 0,
                        dwFlags: KEYEVENTF_KEYUP,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            },
        ];
        let sent = unsafe { SendInput(&inputs, size_of::<INPUT>() as i32) };
        if sent != inputs.len() as u32 {
            return Err(format!(
                "SendInput dispatched {sent}/{} events for vkCode {}.",
                inputs.len(),
                req.vk_code
            ));
        }
    }
    Ok(())
}

pub fn battery() -> Result<BatteryResponse, String> {
    let mut status = SYSTEM_POWER_STATUS::default();
    unsafe {
        GetSystemPowerStatus(&mut status)
            .map_err(|e| format!("GetSystemPowerStatus failed: {e}"))?;
    }
    Ok(build_battery_response(
        status.ACLineStatus,
        status.BatteryFlag,
        status.BatteryLifePercent,
        status.SystemStatusFlag,
        status.BatteryLifeTime,
        status.BatteryFullLifeTime,
    ))
}

pub fn app_launch(req: AppLaunchRequest) -> Result<AppLaunchResponse, String> {
    let target = req.target.trim().to_string();
    if target.is_empty() {
        return Err("target must not be empty.".to_string());
    }
    let file_wide = to_wide_null(&target);
    let params_str = join_windows_args(&req.args);
    let params_wide = if params_str.is_empty() {
        None
    } else {
        Some(to_wide_null(&params_str))
    };
    let dir_wide = req
        .working_directory
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(to_wide_null);

    let mut sei = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_FLAG_NO_UI,
        hwnd: HWND::default(),
        lpVerb: PCWSTR::null(),
        lpFile: PCWSTR(file_wide.as_ptr()),
        lpParameters: params_wide
            .as_ref()
            .map_or(PCWSTR::null(), |v| PCWSTR(v.as_ptr())),
        lpDirectory: dir_wide
            .as_ref()
            .map_or(PCWSTR::null(), |v| PCWSTR(v.as_ptr())),
        nShow: SW_SHOWNORMAL.0,
        ..Default::default()
    };

    unsafe {
        ShellExecuteExW(&mut sei)
            .map_err(|e| format!("ShellExecuteExW failed for '{target}': {e}"))?;
        let pid = if !sei.hProcess.is_invalid() && !sei.hProcess.0.is_null() {
            let p = GetProcessId(sei.hProcess);
            let _ = CloseHandle(sei.hProcess);
            if p > 0 { Some(p) } else { None }
        } else {
            None
        };
        Ok(AppLaunchResponse {
            launched: true,
            target,
            pid,
        })
    }
}

pub fn power_control(req: PowerControlRequest) -> Result<PowerControlResponse, String> {
    let action = req.action.trim().to_string();
    match action.as_str() {
        "lock" | "lock_screen" => unsafe {
            LockWorkStation().map_err(|e| format!("LockWorkStation failed: {e}"))?;
        },
        "sleep" => unsafe {
            let ok = SetSuspendState(false, false, false);
            if !ok.as_bool() {
                return Err("SetSuspendState returned false.".to_string());
            }
        },
        "display_off" => unsafe {
            let mut result = 0usize;
            let ret = SendMessageTimeoutW(
                HWND_BROADCAST,
                WM_SYSCOMMAND,
                WPARAM(SC_MONITORPOWER as usize),
                LPARAM(2),
                SMTO_ABORTIFHUNG,
                2000,
                Some(&mut result),
            );
            if ret.0 == 0 {
                return Err("SendMessageTimeoutW(SC_MONITORPOWER) failed or timed out.".to_string());
            }
        },
        other => {
            return Err(format!(
                "Unsupported power action '{other}'. Expected: lock, sleep, display_off."
            ));
        }
    }
    Ok(PowerControlResponse {
        executed: true,
        action,
    })
}

fn select_matching_sapi_voice(voice: &ISpVoice, query: &str) {
    let query_lower = query.to_lowercase();
    unsafe {
        let Ok(category) =
            CoCreateInstance::<_, ISpObjectTokenCategory>(&SpObjectTokenCategory, None, CLSCTX_ALL)
        else {
            return;
        };
        if category.SetId(SPCAT_VOICES, false).is_err() {
            return;
        }
        let Ok(enum_tokens): windows::core::Result<IEnumSpObjectTokens> =
            category.EnumTokens(PCWSTR::null(), PCWSTR::null())
        else {
            return;
        };
        loop {
            let mut slot: [Option<ISpObjectToken>; 1] = [None];
            let mut fetched = 0u32;
            if enum_tokens
                .Next(1, slot.as_mut_ptr(), Some(&mut fetched))
                .is_err()
                || fetched == 0
            {
                break;
            }
            let Some(token) = slot[0].take() else {
                break;
            };
            let matched = if let Ok(pwstr) = token.GetStringValue(PCWSTR::null()) {
                let name = pwstr.to_string().unwrap_or_default();
                CoTaskMemFree(Some(pwstr.0 as *const c_void));
                name.to_lowercase().contains(&query_lower)
            } else {
                false
            };
            if matched {
                let _ = voice.SetVoice(&token);
                break;
            }
        }
    }
}

pub fn tts_speak(cfg: &TtsConfig) -> Result<(), String> {
    unsafe {
        let hr = CoInitializeEx(None, COINIT_MULTITHREADED);
        let should_uninit = hr == S_OK || hr == S_FALSE;
        if !should_uninit && hr != RPC_E_CHANGED_MODE {
            return Err(format!("CoInitializeEx failed: 0x{:08X}", hr.0 as u32));
        }

        let speak_res = (|| -> Result<(), String> {
            let voice: ISpVoice = CoCreateInstance(&SpVoice, None, CLSCTX_ALL)
                .map_err(|e| format!("CoCreateInstance(SpVoice) failed: {e}"))?;

            if let Some(ref query) = cfg.voice {
                select_matching_sapi_voice(&voice, query);
            }
            voice
                .SetRate(cfg.rate.clamp(-10, 10))
                .map_err(|e| format!("ISpVoice::SetRate failed: {e}"))?;
            voice
                .SetVolume(cfg.volume.clamp(0, 100))
                .map_err(|e| format!("ISpVoice::SetVolume failed: {e}"))?;

            let wide_text = to_wide_null(&cfg.text);
            voice
                .Speak(PCWSTR(wide_text.as_ptr()), SPF_DEFAULT.0 as u32, None)
                .map_err(|e| format!("ISpVoice::Speak failed: {e}"))?;
            Ok(())
        })();

        if should_uninit {
            CoUninitialize();
        }
        speak_res
    }
}

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn read_idle_seconds() -> u32 {
    unsafe {
        let mut info = LASTINPUTINFO {
            cbSize: size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        if GetLastInputInfo(&mut info).as_bool() {
            let now_ticks = GetTickCount();
            now_ticks.wrapping_sub(info.dwTime) / 1_000
        } else {
            0
        }
    }
}

pub fn sample_sensors() -> SensorSample {
    let timestamp_ms = now_epoch_ms();
    let window = active_window()
        .ok()
        .and_then(|res| res.active_window)
        .map(|w| SensorWindowInfo {
            hwnd: w.hwnd,
            process_name: w.process_name,
            title: w.title,
        });
    let clipboard_seq = unsafe { GetClipboardSequenceNumber() };
    let idle_seconds = read_idle_seconds();
    let power = match battery() {
        Ok(b) => SensorPowerInfo {
            has_battery: b.has_battery,
            ac_power_connected: b.ac_power_connected,
            charge_percent: b.charge_percent,
            status: b.status,
        },
        Err(_) => SensorPowerInfo {
            has_battery: false,
            ac_power_connected: None,
            charge_percent: None,
            status: "unknown".to_string(),
        },
    };
    SensorSample {
        timestamp_ms,
        window,
        clipboard_seq,
        idle_seconds,
        power,
    }
}

fn write_ndjson_event(event: &SensorEvent) -> Result<bool, String> {
    let line = serde_json::to_string(event)
        .map_err(|e| format!("Failed to serialize sensor event: {e}"))?;
    let mut stdout = io::stdout().lock();
    match writeln!(stdout, "{line}").and_then(|()| stdout.flush()) {
        Ok(()) => Ok(true),
        Err(err) if err.kind() == io::ErrorKind::BrokenPipe => Ok(false),
        Err(err) => Err(format!("Failed to write sensor event to stdout: {err}")),
    }
}

pub fn sensord(cfg: &SensordConfig) -> Result<(), String> {
    let ready = SensorEvent::SensorReady {
        timestamp_ms: now_epoch_ms(),
        interval_ms: cfg.interval_ms,
        once: cfg.once,
    };
    if !write_ndjson_event(&ready)? {
        return Ok(());
    }

    if cfg.once {
        let sample = sample_sensors();
        for event in SensorStateTracker::emit_snapshot(&sample) {
            if !write_ndjson_event(&event)? {
                break;
            }
        }
        return Ok(());
    }

    let mut tracker = SensorStateTracker::new(cfg.focus_debounce_ms);
    let sleep_dur = Duration::from_millis(cfg.interval_ms);
    loop {
        let sample = sample_sensors();
        for event in tracker.observe(sample) {
            if !write_ndjson_event(&event)? {
                return Ok(());
            }
        }
        thread::sleep(sleep_dur);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn win32_list_windows_returns_sorted_visible_entries() {
        let windows = list_windows().expect("list_windows should succeed on Windows");
        // Verify sort invariant: active windows (if any) precede inactive ones.
        if let Some(first_inactive) = windows.iter().position(|w| !w.is_active) {
            assert!(
                windows[first_inactive..].iter().all(|w| !w.is_active),
                "active window must sort before inactive windows"
            );
        }
    }

    #[test]
    fn win32_active_window_succeeds() {
        let res = active_window().expect("active_window should succeed on Windows");
        if let Some(win) = res.active_window {
            assert_ne!(win.hwnd, 0);
        }
    }

    #[test]
    fn win32_battery_returns_valid_status() {
        let bat = battery().expect("battery should succeed on Windows");
        assert!(
            matches!(
                bat.status.as_str(),
                "not_present" | "charging" | "full" | "discharging"
            ),
            "unexpected battery status: {}",
            bat.status
        );
        if let Some(pct) = bat.charge_percent {
            assert!(pct <= 100);
        }
    }

    #[test]
    fn win32_clipboard_get_succeeds() {
        let clip = clipboard_get().expect("clipboard_get should succeed on Windows");
        assert!(!clip.truncated);
        assert_eq!(clip.length, clip.text.chars().count());
    }

    #[test]
    fn win32_capture_screen_produces_valid_png_base64() {
        // Verify monitor enumeration always works and atomic PNG write works deterministically.
        let monitors = enumerate_monitors().expect("at least one display monitor should exist");
        assert!(!monitors.is_empty());

        match capture_screen(CaptureScreenRequest {
            monitor_index: 0,
            max_width: 320,
            max_height: None,
            mode: None,
            output_path: None,
        }) {
            Ok(res) => {
                assert_eq!(res.monitor_index, 0);
                assert!(res.monitor_count >= 1);
                assert_eq!(res.mime_type, "image/png");
                assert!(res.width <= 320);
                assert!(res.width >= 1 && res.height >= 1);
                assert!(res.saved_path.is_none());
                let b64 = res.base64.expect("base64 output expected");
                let bytes = base64::engine::general_purpose::STANDARD
                    .decode(b64)
                    .expect("valid base64");
                assert!(bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]));
            }
            Err(err) if err.contains("0x80070005") || err.contains("0x80070006") => {
                // Locked / non-interactive Windows desktop denies GDI screen BitBlt (E_ACCESSDENIED / E_HANDLE).
                eprintln!("Skipping live BitBlt pixel check on locked/restricted desktop: {err}");
            }
            Err(err) => panic!("capture_screen failed unexpectedly: {err}"),
        }
    }

    #[test]
    fn win32_png_resize_encode_and_atomic_write_roundtrip() {
        let mut img = RgbaImage::new(64, 32);
        for (x, y, px) in img.enumerate_pixels_mut() {
            *px = image::Rgba([(x * 4) as u8, (y * 8) as u8, 200, 255]);
        }
        let resized = imageops::resize(&img, 32, 16, imageops::FilterType::Triangle);
        let mut png_bytes = Vec::new();
        DynamicImage::ImageRgba8(resized)
            .write_to(&mut Cursor::new(&mut png_bytes), ImageFormat::Png)
            .expect("png encode");
        assert!(png_bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]));

        let tmp = std::env::temp_dir().join(format!(
            "lunax-os-atomic-test-{}.png",
            std::process::id()
        ));
        write_file_atomically(&tmp, &png_bytes).expect("atomic write");
        let read_back = fs::read(&tmp).expect("read written png");
        assert_eq!(read_back, png_bytes);
        let _ = fs::remove_file(&tmp);
    }
}
