#![cfg(not(target_os = "windows"))]

use crate::types::{
    ActiveWindowResponse, AppLaunchRequest, AppLaunchResponse, BatteryResponse,
    CaptureScreenRequest, CaptureScreenResponse, ClipboardGetResponse, FocusWindowRequest,
    FocusWindowResponse, MediaKeyRequest, PowerControlRequest, PowerControlResponse, SensordConfig,
    TtsConfig, WindowEntry,
};

const UNSUPPORTED_MSG: &str = "lunax-os Win32 subcommands are only supported on Windows.";

pub fn list_windows() -> Result<Vec<WindowEntry>, String> {
    Err(UNSUPPORTED_MSG.to_string())
}

pub fn active_window() -> Result<ActiveWindowResponse, String> {
    Err(UNSUPPORTED_MSG.to_string())
}

pub fn focus_window(_req: FocusWindowRequest) -> Result<FocusWindowResponse, String> {
    Err(UNSUPPORTED_MSG.to_string())
}

pub fn capture_screen(_req: CaptureScreenRequest) -> Result<CaptureScreenResponse, String> {
    Err(UNSUPPORTED_MSG.to_string())
}

pub fn clipboard_get() -> Result<ClipboardGetResponse, String> {
    Err(UNSUPPORTED_MSG.to_string())
}

pub fn clipboard_set(_text: &str) -> Result<(), String> {
    Err(UNSUPPORTED_MSG.to_string())
}

pub fn media_key(_req: MediaKeyRequest) -> Result<(), String> {
    Err(UNSUPPORTED_MSG.to_string())
}

pub fn battery() -> Result<BatteryResponse, String> {
    Err(UNSUPPORTED_MSG.to_string())
}

pub fn app_launch(_req: AppLaunchRequest) -> Result<AppLaunchResponse, String> {
    Err(UNSUPPORTED_MSG.to_string())
}

pub fn power_control(_req: PowerControlRequest) -> Result<PowerControlResponse, String> {
    Err(UNSUPPORTED_MSG.to_string())
}

pub fn tts_speak(_cfg: &TtsConfig) -> Result<(), String> {
    Err(UNSUPPORTED_MSG.to_string())
}

pub fn sensord(_cfg: &SensordConfig) -> Result<(), String> {
    Err(UNSUPPORTED_MSG.to_string())
}
