//! Linux mouse and keyboard output through a virtual `/dev/uinput` device.
//! Works the same on Wayland and X11 because the kernel sees a real device.

use std::fs::{File, OpenOptions};
use std::io::{self, Write};
use std::os::fd::AsRawFd;
use std::os::unix::fs::OpenOptionsExt;
use std::time::Duration;

use crate::output::{Input, Sink, button, vk};

const EV_SYN: u16 = 0;
const EV_KEY: u16 = 1;
const EV_REL: u16 = 2;
const EV_ABS: u16 = 3;
const ABS_X: u16 = 0;
const ABS_Y: u16 = 1;
const REL_WHEEL: u16 = 8;
const REL_WHEEL_HI_RES: u16 = 11;
const BTN_LEFT: u16 = 0x110;
const BTN_RIGHT: u16 = 0x111;
const KEYS: [(u16, u16); 8] = [
    (vk::TAB, 15),
    (vk::SHIFT, 42),
    (vk::CONTROL, 29),
    (vk::SUPER, 125),
    (vk::LEFT, 105),
    (vk::UP, 103),
    (vk::RIGHT, 106),
    (vk::DOWN, 108),
];

const BUS_VIRTUAL: u16 = 6;
const UI_DEV_CREATE: u32 = 0x5501;
const UI_DEV_SETUP: u32 = 0x405c_5503;
const UI_ABS_SETUP: u32 = 0x401c_5504;
const UI_SET_EVBIT: u32 = 0x4004_5564;
const UI_SET_KEYBIT: u32 = 0x4004_5565;
const UI_SET_RELBIT: u32 = 0x4004_5566;
const UI_SET_ABSBIT: u32 = 0x4004_5567;

#[repr(C)]
struct Setup {
    bustype: u16,
    vendor: u16,
    product: u16,
    version: u16,
    name: [u8; 80],
    ff_effects_max: u32,
}

#[repr(C)]
struct AbsSetup {
    code: u16,
    pad: u16,
    value: i32,
    minimum: i32,
    maximum: i32,
    fuzz: i32,
    flat: i32,
    resolution: i32,
}

type Event = (u16, u16, i32);

/// The desktop needs a moment to notice a new device.
const SETTLE: Duration = Duration::from_millis(300);
/// Desktops ignore a press and release that come closer together than this.
const PRESS_GAP: Duration = Duration::from_millis(28);

pub fn check() -> Result<(), String> {
    open().map(drop)
}

fn open() -> Result<File, String> {
    OpenOptions::new().write(true).custom_flags(libc::O_NONBLOCK).open("/dev/uinput").map_err(|e| {
        let why = if e.kind() == io::ErrorKind::PermissionDenied { "yazma izni yok" } else { "bulunamadı" };
        format!("Fare kontrolü açılamadı: /dev/uinput {why}. README'deki \"Linux mouse access\" adımına bakın.")
    })
}

#[derive(Default)]
pub struct Uinput {
    device: Option<File>,
    /// Hi-res wheel units not yet reported as a whole notch.
    notch: i32,
}

impl Uinput {
    fn create() -> Result<File, String> {
        let file = open()?;
        let fd = file.as_raw_fd();
        let failed = |_| format!("Sanal fare oluşturulamadı: {}", io::Error::last_os_error());
        let done = |r: libc::c_int| if r < 0 { Err(()) } else { Ok(()) };
        let set = |code: u32, bit: u16| done(unsafe { libc::ioctl(fd, code as _, libc::c_int::from(bit)) });
        for bit in [EV_KEY, EV_REL, EV_ABS] {
            set(UI_SET_EVBIT, bit).map_err(failed)?;
        }
        for key in [BTN_LEFT, BTN_RIGHT].into_iter().chain(KEYS.map(|k| k.1)) {
            set(UI_SET_KEYBIT, key).map_err(failed)?;
        }
        for bit in [REL_WHEEL, REL_WHEEL_HI_RES] {
            set(UI_SET_RELBIT, bit).map_err(failed)?;
        }
        for code in [ABS_X, ABS_Y] {
            set(UI_SET_ABSBIT, code).map_err(failed)?;
            let abs = AbsSetup { code, pad: 0, value: 0, minimum: 0, maximum: 65535, fuzz: 0, flat: 0, resolution: 0 };
            done(unsafe { libc::ioctl(fd, UI_ABS_SETUP as _, &abs) }).map_err(failed)?;
        }
        let mut name = [0_u8; 80];
        name[..12].copy_from_slice(b"Lunax Vision");
        let setup = Setup { bustype: BUS_VIRTUAL, vendor: 0x4c58, product: 1, version: 1, name, ff_effects_max: 0 };
        done(unsafe { libc::ioctl(fd, UI_DEV_SETUP as _, &setup) }).map_err(failed)?;
        done(unsafe { libc::ioctl(fd, UI_DEV_CREATE as _) }).map_err(failed)?;
        std::thread::sleep(SETTLE);
        Ok(file)
    }

    /// One report per input, so a press and its release never merge.
    fn encode(&mut self, input: Input) -> Vec<Event> {
        match input {
            Input::Move { x, y } => vec![(EV_ABS, ABS_X, x), (EV_ABS, ABS_Y, y)],
            Input::Button { button, down } => {
                let code = if button == button::RIGHT { BTN_RIGHT } else { BTN_LEFT };
                vec![(EV_KEY, code, i32::from(down))]
            }
            Input::Key { vk, down } => {
                KEYS.iter().find(|k| k.0 == vk).map(|k| (EV_KEY, k.1, i32::from(down))).into_iter().collect()
            }
            Input::Wheel(units) => {
                self.notch += units;
                let whole = self.notch / 120;
                self.notch -= whole * 120;
                let mut events = vec![(EV_REL, REL_WHEEL_HI_RES, units)];
                if whole != 0 {
                    events.push((EV_REL, REL_WHEEL, whole));
                }
                events
            }
        }
    }
}

fn to_bytes(events: &[Event]) -> Vec<u8> {
    let mut out = Vec::new();
    for &(kind, code, value) in events.iter().chain(&[(EV_SYN, 0, 0)]) {
        // The kernel stamps the time itself.
        out.extend_from_slice(&[0; size_of::<libc::timeval>()]);
        out.extend_from_slice(&kind.to_ne_bytes());
        out.extend_from_slice(&code.to_ne_bytes());
        out.extend_from_slice(&value.to_ne_bytes());
    }
    out
}

impl Sink for Uinput {
    fn send(&mut self, input: Input) -> Result<(), String> {
        if self.device.is_none() {
            self.device = Some(Self::create()?);
        }
        let report = to_bytes(&self.encode(input));
        if let Some(device) = &mut self.device {
            device.write_all(&report).map_err(|e| format!("Sanal fareye yazılamadı: {e}"))?;
        }
        if matches!(input, Input::Button { .. } | Input::Key { .. }) {
            std::thread::sleep(PRESS_GAP);
        }
        Ok(())
    }
}

/// Screens that are plugged in and switched on.
pub fn monitor_count() -> usize {
    let Ok(outputs) = std::fs::read_dir("/sys/class/drm") else { return 1 };
    let on = |dir: &std::path::Path| {
        let is = |file: &str, want: &str| std::fs::read_to_string(dir.join(file)).is_ok_and(|s| s.trim() == want);
        is("status", "connected") && is("enabled", "enabled")
    };
    outputs.flatten().filter(|o| on(&o.path())).count().max(1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn struct_sizes_match_the_kernel_requests() {
        assert_eq!((size_of::<Setup>(), size_of::<AbsSetup>()), (0x5c, 0x1c));
    }

    #[test]
    fn small_wheel_steps_add_up_to_a_notch() {
        let mut u = Uinput::default();
        assert_eq!(u.encode(Input::Wheel(50)), [(EV_REL, REL_WHEEL_HI_RES, 50)]);
        assert_eq!(u.encode(Input::Wheel(50)).len(), 1);
        assert_eq!(u.encode(Input::Wheel(50)), [(EV_REL, REL_WHEEL_HI_RES, 50), (EV_REL, REL_WHEEL, 1)]);
        assert_eq!(u.encode(Input::Wheel(-150)), [(EV_REL, REL_WHEEL_HI_RES, -150), (EV_REL, REL_WHEEL, -1)]);
    }

    #[test]
    fn every_report_ends_with_a_sync() {
        let bytes = to_bytes(&[(EV_KEY, BTN_LEFT, 1)]);
        let one = size_of::<libc::timeval>() + 8;
        assert_eq!(bytes.len(), 2 * one);
        assert!(bytes[one..].iter().all(|b| *b == 0));
    }
}
