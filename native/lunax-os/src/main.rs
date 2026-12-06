mod stub;
mod types;
mod win32;

#[cfg(target_os = "windows")]
use win32 as platform;

#[cfg(not(target_os = "windows"))]
use stub as platform;

use serde::Serialize;
use serde::de::DeserializeOwned;
use std::env;
use std::io::{self, Read};
use std::process::ExitCode;
use types::{
    AppLaunchRequest, CaptureScreenRequest, FocusWindowRequest, MediaKeyRequest,
    PowerControlRequest, TtsDryRunResponse, parse_sensord_args, parse_tts_config_with,
};

fn read_stdin_string() -> Result<String, String> {
    let mut buf = String::new();
    io::stdin()
        .read_to_string(&mut buf)
        .map_err(|e| format!("Failed to read stdin: {e}"))?;
    Ok(buf)
}

fn read_stdin_json<T: DeserializeOwned>() -> Result<T, String> {
    let raw = read_stdin_string()?;
    serde_json::from_str(&raw).map_err(|e| format!("Invalid JSON payload on stdin: {e}"))
}

fn print_json<T: Serialize>(value: &T) -> Result<(), String> {
    let text = serde_json::to_string(value).map_err(|e| format!("JSON serialize failed: {e}"))?;
    println!("{text}");
    Ok(())
}

fn run(args: &[String]) -> Result<(), String> {
    let Some(subcommand) = args.get(1).map(String::as_str) else {
        return Err(
            "Usage: lunax-os <list-windows|active-window|focus-window|capture-screen|clipboard-get|clipboard-set|media-key|battery|app-launch|power-control|tts-speak [--dry-run]|sensord [--interval-ms N] [--once]>"
                .to_string(),
        );
    };

    match subcommand {
        "list-windows" => {
            let windows = platform::list_windows()?;
            print_json(&windows)
        }
        "active-window" => {
            let active = platform::active_window()?;
            print_json(&active)
        }
        "focus-window" => {
            let req: FocusWindowRequest = read_stdin_json()?;
            let res = platform::focus_window(req)?;
            print_json(&res)
        }
        "capture-screen" => {
            let req: CaptureScreenRequest = read_stdin_json()?;
            let res = platform::capture_screen(req)?;
            print_json(&res)
        }
        "clipboard-get" => {
            let res = platform::clipboard_get()?;
            print_json(&res)
        }
        "clipboard-set" => {
            let text = read_stdin_string()?;
            platform::clipboard_set(&text)?;
            println!("ok");
            Ok(())
        }
        "media-key" => {
            let req: MediaKeyRequest = read_stdin_json()?;
            platform::media_key(req)?;
            println!("ok");
            Ok(())
        }
        "battery" => {
            let res = platform::battery()?;
            print_json(&res)
        }
        "app-launch" => {
            let req: AppLaunchRequest = read_stdin_json()?;
            let res = platform::app_launch(req)?;
            print_json(&res)
        }
        "power-control" => {
            let req: PowerControlRequest = read_stdin_json()?;
            let res = platform::power_control(req)?;
            print_json(&res)
        }
        "tts-speak" => {
            let dry_run = args[2..].iter().any(|a| a == "--dry-run");
            let cfg = parse_tts_config_with(|key| env::var(key).ok())?;
            if dry_run {
                print_json(&TtsDryRunResponse {
                    dry_run: true,
                    text: cfg.text,
                    voice: cfg.voice,
                    rate: cfg.rate,
                    volume: cfg.volume,
                })
            } else {
                platform::tts_speak(&cfg)
            }
        }
        "sensord" => {
            let cfg = parse_sensord_args(&args[2..])?;
            platform::sensord(&cfg)
        }
        other => Err(format!("Unknown subcommand: '{other}'")),
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().collect();
    match run(&args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("{err}");
            ExitCode::FAILURE
        }
    }
}
