use std::io::Write;
use std::process::{Command, Stdio};

fn bin_path() -> &'static str {
    env!("CARGO_BIN_EXE_lunax-os")
}

#[test]
fn cli_tts_speak_dry_run_parses_env_without_audio() {
    let output = Command::new(bin_path())
        .args(["tts-speak", "--dry-run"])
        .env("LUNAX_TTS_TEXT", "Merhaba Lunax")
        .env("LUNAX_TTS_VOICE", "Microsoft Tolga")
        .env("LUNAX_TTS_RATE", "3")
        .env("LUNAX_TTS_VOLUME", "85")
        .output()
        .expect("failed to spawn lunax-os tts-speak --dry-run");

    assert!(
        output.status.success(),
        "stderr: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    let stdout = String::from_utf8(output.stdout).expect("utf-8 stdout");
    let parsed: serde_json::Value =
        serde_json::from_str(stdout.trim()).expect("valid dry-run json");
    assert_eq!(parsed["dryRun"], true);
    assert_eq!(parsed["text"], "Merhaba Lunax");
    assert_eq!(parsed["voice"], "Microsoft Tolga");
    assert_eq!(parsed["rate"], 3);
    assert_eq!(parsed["volume"], 85);
}

#[test]
fn cli_tts_speak_dry_run_rejects_missing_text() {
    let output = Command::new(bin_path())
        .args(["tts-speak", "--dry-run"])
        .env_remove("LUNAX_TTS_TEXT")
        .output()
        .expect("failed to spawn lunax-os");
    assert!(!output.status.success());
}

#[cfg(target_os = "windows")]
#[test]
fn cli_windows_read_subcommands_return_expected_json() {
    // list-windows
    let list_out = Command::new(bin_path())
        .arg("list-windows")
        .output()
        .expect("list-windows spawn");
    assert!(
        list_out.status.success(),
        "list-windows stderr: {}",
        String::from_utf8_lossy(&list_out.stderr)
    );
    let list_json: serde_json::Value =
        serde_json::from_slice(&list_out.stdout).expect("list-windows valid json");
    assert!(list_json.is_array());

    // active-window
    let active_out = Command::new(bin_path())
        .arg("active-window")
        .output()
        .expect("active-window spawn");
    assert!(active_out.status.success());
    let active_json: serde_json::Value =
        serde_json::from_slice(&active_out.stdout).expect("active-window valid json");
    assert!(active_json.get("activeWindow").is_some());

    // battery
    let bat_out = Command::new(bin_path())
        .arg("battery")
        .output()
        .expect("battery spawn");
    assert!(bat_out.status.success());
    let bat_json: serde_json::Value =
        serde_json::from_slice(&bat_out.stdout).expect("battery valid json");
    assert!(bat_json.get("hasBattery").and_then(|v| v.as_bool()).is_some());
    assert!(bat_json.get("status").and_then(|v| v.as_str()).is_some());

    // clipboard-get
    let clip_out = Command::new(bin_path())
        .arg("clipboard-get")
        .output()
        .expect("clipboard-get spawn");
    assert!(clip_out.status.success());
    let clip_json: serde_json::Value =
        serde_json::from_slice(&clip_out.stdout).expect("clipboard-get valid json");
    assert_eq!(clip_json["truncated"], false);
    assert!(clip_json.get("text").and_then(|v| v.as_str()).is_some());

    // capture-screen
    let mut cap_child = Command::new(bin_path())
        .arg("capture-screen")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("capture-screen spawn");
    cap_child
        .stdin
        .as_mut()
        .expect("stdin")
        .write_all(br#"{"monitorIndex":0,"maxWidth":320,"outputPath":null}"#)
        .expect("write capture stdin");
    let cap_out = cap_child.wait_with_output().expect("capture-screen output");
    if cap_out.status.success() {
        let cap_json: serde_json::Value =
            serde_json::from_slice(&cap_out.stdout).expect("capture-screen valid json");
        assert_eq!(cap_json["mimeType"], "image/png");
        assert!(cap_json["width"].as_u64().unwrap_or(0) <= 320);
        assert!(cap_json["base64"].as_str().unwrap_or("").len() > 32);
    } else {
        let stderr = String::from_utf8_lossy(&cap_out.stderr);
        assert!(
            stderr.contains("0x80070005") || stderr.contains("0x80070006"),
            "capture-screen failed with unexpected stderr: {stderr}"
        );
    }
}

#[cfg(target_os = "windows")]
#[test]
fn cli_sensord_once_emits_ndjson_ready_and_sensor_events() {
    let output = Command::new(bin_path())
        .args(["sensord", "--interval-ms", "500", "--once"])
        .output()
        .expect("failed to spawn lunax-os sensord --once");

    assert!(
        output.status.success(),
        "sensord --once stderr: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    let stdout = String::from_utf8(output.stdout).expect("utf-8 stdout");
    let lines: Vec<serde_json::Value> = stdout
        .lines()
        .filter(|line| !line.trim().is_empty())
        .map(|line| serde_json::from_str(line).expect("each sensord line must be valid json"))
        .collect();

    assert!(lines.len() >= 4, "expected sensor_ready + clipboard/idle/power events, got {lines:?}");
    assert_eq!(lines[0]["type"], "sensor_ready");
    assert_eq!(lines[0]["intervalMs"], 500);
    assert_eq!(lines[0]["once"], true);

    let types: Vec<&str> = lines
        .iter()
        .filter_map(|v| v["type"].as_str())
        .collect();
    assert!(types.contains(&"clipboard_changed"), "missing clipboard_changed in {types:?}");
    assert!(types.contains(&"idle_changed"), "missing idle_changed in {types:?}");
    assert!(types.contains(&"power_changed"), "missing power_changed in {types:?}");
}
