use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use serialport::{SerialPort, SerialPortType};
use std::env;
use std::io::{self, BufRead, BufReader, BufWriter, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

const PROTOCOL_VERSION: u32 = 1;
const DEFAULT_BAUD: u32 = 115_200;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct SerialPortEntry {
    port: String,
    description: String,
    chip: String,
    vid: Option<u16>,
    pid: Option<u16>,
    esp_likely: bool,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
enum StdinCommand {
    ListPorts {
        #[serde(default, rename = "requestId")]
        request_id: Option<String>,
    },
    Connect {
        port: String,
        #[serde(default = "default_baud")]
        baud: u32,
        #[serde(default, rename = "deviceId")]
        device_id: Option<String>,
        #[serde(default, rename = "autoReconnect")]
        auto_reconnect: bool,
    },
    Send {
        frame: Value,
    },
    Estop,
    Disconnect,
    Shutdown,
}

fn default_baud() -> u32 {
    DEFAULT_BAUD
}

/// Classify a USB serial adapter by VID/PID so ESP32-S3 and common UART bridges stand out.
fn classify_usb_chip(vid: u16, pid: u16) -> (&'static str, bool) {
    match (vid, pid) {
        (0x303A, 0x1001) => ("Espressif ESP32-S3 JTAG/Serial", true),
        (0x303A, _) => ("Espressif ESP32", true),
        (0x1A86, 0x55D3) => ("WCH CH343 USB Serial", true),
        (0x1A86, 0x7523) => ("WCH CH340 USB Serial", true),
        (0x1A86, _) => ("WCH USB Serial", true),
        (0x10C4, _) => ("Silicon Labs CP210x", true),
        (0x0403, _) => ("FTDI USB Serial", true),
        (0x2341, _) => ("Arduino USB Serial", true),
        _ => ("USB Serial", false),
    }
}

fn list_serial_ports() -> Vec<SerialPortEntry> {
    let Ok(ports) = serialport::available_ports() else {
        return Vec::new();
    };
    let mut out: Vec<SerialPortEntry> = ports
        .into_iter()
        .map(|info| match info.port_type {
            SerialPortType::UsbPort(usb) => {
                let (chip, esp_likely) = classify_usb_chip(usb.vid, usb.pid);
                let desc = usb
                    .product
                    .or(usb.manufacturer)
                    .unwrap_or_else(|| chip.to_string());
                SerialPortEntry {
                    port: info.port_name,
                    description: desc,
                    chip: chip.to_string(),
                    vid: Some(usb.vid),
                    pid: Some(usb.pid),
                    esp_likely,
                }
            }
            SerialPortType::PciPort => SerialPortEntry {
                port: info.port_name,
                description: "PCI Serial Port".to_string(),
                chip: "PCI Serial".to_string(),
                vid: None,
                pid: None,
                esp_likely: false,
            },
            SerialPortType::BluetoothPort => SerialPortEntry {
                port: info.port_name,
                description: "Bluetooth Serial".to_string(),
                chip: "Bluetooth".to_string(),
                vid: None,
                pid: None,
                esp_likely: false,
            },
            SerialPortType::Unknown => SerialPortEntry {
                port: info.port_name,
                description: "Serial Port".to_string(),
                chip: "Unknown".to_string(),
                vid: None,
                pid: None,
                esp_likely: false,
            },
        })
        .collect();
    out.sort_by(|a, b| b.esp_likely.cmp(&a.esp_likely).then(a.port.cmp(&b.port)));
    out
}

fn estop_frame_json() -> Value {
    json!({
        "v": PROTOCOL_VERSION,
        "type": "estop",
        "hard_mute": true,
        "relay": false,
        "pose": {
            "pan": 90,
            "tilt": 90,
            "stopped": true
        }
    })
}

fn encode_line(frame: &Value) -> Result<String, serde_json::Error> {
    let mut text = serde_json::to_string(frame)?;
    text.push('\n');
    Ok(text)
}

fn emit_event(out: &Arc<Mutex<BufWriter<io::Stdout>>>, event: &Value) {
    if let Ok(mut w) = out.lock() {
        if let Ok(line) = encode_line(event) {
            let _ = w.write_all(line.as_bytes());
            let _ = w.flush();
        }
    }
}

struct BridgeState {
    writer: Option<Box<dyn SerialPort>>,
    connected: bool,
    port_name: Option<String>,
    baud: u32,
    device_id: String,
    auto_reconnect: bool,
    stop_flag: Arc<AtomicBool>,
}

fn open_serial_no_reset(port_name: &str, baud: u32) -> Result<Box<dyn SerialPort>, serialport::Error> {
    let mut port = serialport::new(port_name, baud)
        .timeout(Duration::from_millis(80))
        .open()?;
    // Prevent CH340/ESP32-S3 EN/IO0 auto-reset strap glitch on Windows open.
    let _ = port.write_data_terminal_ready(false);
    let _ = port.write_request_to_send(false);
    Ok(port)
}

fn write_serial_frame(
    state: &Arc<Mutex<BridgeState>>,
    out: &Arc<Mutex<BufWriter<io::Stdout>>>,
    frame: &Value,
) {
    let Ok(raw) = encode_line(frame) else {
        return;
    };
    let mut guard = match state.lock() {
        Ok(g) => g,
        Err(_) => return,
    };
    if let Some(port) = guard.writer.as_mut() {
        match port.write_all(raw.as_bytes()).and_then(|_| port.flush()) {
            Ok(()) => {
                let port_name = guard.port_name.clone();
                drop(guard);
                emit_event(
                    out,
                    &json!({
                        "type": "tx",
                        "port": port_name,
                        "raw": raw.trim_end(),
                    }),
                );
            }
            Err(err) => {
                guard.writer = None;
                guard.connected = false;
                let port_name = guard.port_name.clone();
                drop(guard);
                emit_event(
                    out,
                    &json!({
                        "type": "error",
                        "port": port_name,
                        "message": err.to_string(),
                    }),
                );
            }
        }
    }
}

fn spawn_session_loop(
    state: Arc<Mutex<BridgeState>>,
    out: Arc<Mutex<BufWriter<io::Stdout>>>,
    port_name: String,
    baud: u32,
    device_id: String,
    auto_reconnect: bool,
    stop_flag: Arc<AtomicBool>,
) {
    thread::spawn(move || {
        while !stop_flag.load(Ordering::Relaxed) {
            match open_serial_no_reset(&port_name, baud) {
                Ok(mut port) => {
                    let reader_port = match port.try_clone() {
                        Ok(cloned) => cloned,
                        Err(err) => {
                            emit_event(
                                &out,
                                &json!({
                                    "type": "error",
                                    "port": port_name,
                                    "message": err.to_string(),
                                }),
                            );
                            break;
                        }
                    };
                    let _ = port.write_all(
                        encode_line(&json!({ "v": PROTOCOL_VERSION, "type": "info" }))
                            .unwrap_or_default()
                            .as_bytes(),
                    );
                    let _ = port.flush();
                    {
                        if let Ok(mut g) = state.lock() {
                            if stop_flag.load(Ordering::Relaxed) {
                                break;
                            }
                            g.writer = Some(port);
                            g.connected = true;
                            g.port_name = Some(port_name.clone());
                            g.baud = baud;
                            g.device_id = device_id.clone();
                        }
                    }
                    emit_event(
                        &out,
                        &json!({
                            "type": "connected",
                            "port": port_name,
                            "baud": baud,
                            "deviceId": device_id,
                        }),
                    );

                    let mut reader = BufReader::new(reader_port);
                    let mut line = String::new();
                    while !stop_flag.load(Ordering::Relaxed) {
                        line.clear();
                        match reader.read_line(&mut line) {
                            Ok(0) => break,
                            Ok(_) => {
                                let trimmed = line.trim();
                                if trimmed.is_empty() {
                                    continue;
                                }
                                let parsed: Value = serde_json::from_str(trimmed)
                                    .unwrap_or_else(|_| json!({ "rawText": trimmed }));
                                emit_event(
                                    &out,
                                    &json!({
                                        "type": "rx",
                                        "port": port_name,
                                        "deviceId": device_id,
                                        "raw": trimmed,
                                        "frame": parsed,
                                    }),
                                );
                            }
                            Err(err) if err.kind() == io::ErrorKind::TimedOut => continue,
                            Err(err) => {
                                emit_event(
                                    &out,
                                    &json!({
                                        "type": "error",
                                        "port": port_name,
                                        "message": err.to_string(),
                                    }),
                                );
                                break;
                            }
                        }
                    }

                    if let Ok(mut g) = state.lock() {
                        g.writer = None;
                        g.connected = false;
                    }
                    emit_event(
                        &out,
                        &json!({
                            "type": "disconnected",
                            "port": port_name,
                            "reconnecting": auto_reconnect && !stop_flag.load(Ordering::Relaxed),
                        }),
                    );
                }
                Err(err) => {
                    emit_event(
                        &out,
                        &json!({
                            "type": "error",
                            "port": port_name,
                            "message": err.to_string(),
                        }),
                    );
                }
            }

            if !auto_reconnect || stop_flag.load(Ordering::Relaxed) {
                break;
            }
            for _ in 0..20 {
                if stop_flag.load(Ordering::Relaxed) {
                    break;
                }
                thread::sleep(Duration::from_millis(100));
            }
        }
    });
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.iter().any(|a| a == "--list-ports") {
        let payload = json!({
            "ok": true,
            "ports": list_serial_ports(),
        });
        println!("{}", serde_json::to_string(&payload).unwrap_or_else(|_| "{\"ok\":false,\"ports\":[]}".to_string()));
        return;
    }

    let out = Arc::new(Mutex::new(BufWriter::new(io::stdout())));
    let state = Arc::new(Mutex::new(BridgeState {
        writer: None,
        connected: false,
        port_name: None,
        baud: DEFAULT_BAUD,
        device_id: "robot-1".to_string(),
        auto_reconnect: false,
        stop_flag: Arc::new(AtomicBool::new(true)),
    }));

    emit_event(&out, &json!({ "type": "ready", "version": PROTOCOL_VERSION }));

    let stdin = io::stdin();
    for line in stdin.lock().lines() {
        let Ok(raw) = line else {
            break;
        };
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(cmd) = serde_json::from_str::<StdinCommand>(trimmed) else {
            emit_event(
                &out,
                &json!({
                    "type": "error",
                    "message": "Invalid bridge command JSON",
                }),
            );
            continue;
        };
        match cmd {
            StdinCommand::ListPorts { request_id } => {
                emit_event(
                    &out,
                    &json!({
                        "type": "ports",
                        "requestId": request_id,
                        "ports": list_serial_ports(),
                    }),
                );
            }
            StdinCommand::Connect {
                port,
                baud,
                device_id,
                auto_reconnect,
            } => {
                let new_stop = Arc::new(AtomicBool::new(false));
                if let Ok(mut g) = state.lock() {
                    g.stop_flag.store(true, Ordering::Relaxed);
                    g.writer = None;
                    g.connected = false;
                    g.auto_reconnect = auto_reconnect;
                    g.stop_flag = Arc::clone(&new_stop);
                }
                spawn_session_loop(
                    Arc::clone(&state),
                    Arc::clone(&out),
                    port,
                    baud,
                    device_id.unwrap_or_else(|| "robot-1".to_string()),
                    auto_reconnect,
                    new_stop,
                );
            }
            StdinCommand::Send { frame } => {
                write_serial_frame(&state, &out, &frame);
            }
            StdinCommand::Estop => {
                write_serial_frame(&state, &out, &estop_frame_json());
            }
            StdinCommand::Disconnect => {
                if let Ok(mut g) = state.lock() {
                    g.stop_flag.store(true, Ordering::Relaxed);
                    g.writer = None;
                    g.connected = false;
                }
            }
            StdinCommand::Shutdown => {
                if let Ok(mut g) = state.lock() {
                    g.stop_flag.store(true, Ordering::Relaxed);
                    g.writer = None;
                    g.connected = false;
                }
                break;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_esp_chips_and_generic_usb() {
        assert_eq!(
            classify_usb_chip(0x303A, 0x1001),
            ("Espressif ESP32-S3 JTAG/Serial", true)
        );
        assert_eq!(classify_usb_chip(0x1A86, 0x55D3), ("WCH CH343 USB Serial", true));
        assert_eq!(classify_usb_chip(0x10C4, 0xEA60), ("Silicon Labs CP210x", true));
        assert_eq!(classify_usb_chip(0x0403, 0x6001), ("FTDI USB Serial", true));
        assert_eq!(classify_usb_chip(0x9999, 0x0001), ("USB Serial", false));
    }

    #[test]
    fn estop_forces_relay_off_and_centers_servos() {
        let frame = estop_frame_json();
        assert_eq!(frame["v"], 1);
        assert_eq!(frame["type"], "estop");
        assert_eq!(frame["hard_mute"], true);
        assert_eq!(frame["relay"], false);
        assert_eq!(frame["pose"]["pan"], 90);
        assert_eq!(frame["pose"]["tilt"], 90);
        assert_eq!(frame["pose"]["stopped"], true);
    }

    #[test]
    fn encode_line_appends_single_newline() {
        let encoded = encode_line(&json!({ "v": 1, "type": "ping" })).expect("valid json");
        assert!(encoded.ends_with('\n'));
        assert!(!encoded.ends_with("\n\n"));
        let decoded: Value = serde_json::from_str(encoded.trim()).expect("roundtrip");
        assert_eq!(decoded["type"], "ping");
    }
}
