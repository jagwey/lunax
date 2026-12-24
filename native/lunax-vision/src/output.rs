//! Sends pointer, button and key input from its own thread.
//!
//! The camera sees the hand some thirty times a second; the pointer glides
//! between those sightings, and slow desktops never hold the camera up.

use std::sync::{Arc, Mutex, mpsc};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

pub mod vk {
    pub const TAB: u16 = 0x09;
    pub const SHIFT: u16 = 0x10;
    pub const CONTROL: u16 = 0x11;
    pub const LEFT: u16 = 0x25;
    pub const UP: u16 = 0x26;
    pub const RIGHT: u16 = 0x27;
    pub const DOWN: u16 = 0x28;
    pub const SUPER: u16 = 0x5b;
}

pub mod button {
    pub const LEFT: u8 = 0;
    pub const RIGHT: u8 = 1;
}

/// Positions run from 0 to 65535 across the whole desktop.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Input {
    Move { x: i32, y: i32 },
    Button { button: u8, down: bool },
    Wheel(i32),
    Key { vk: u16, down: bool },
}

pub trait Sink: Send {
    fn send(&mut self, input: Input) -> Result<(), String>;
}

const GLIDE_TICK: Duration = Duration::from_millis(7);
const GLIDE_TAU: f64 = 0.012;
/// About half a pixel on a 4K screen.
const ARRIVED: f64 = 8.0;

enum Command {
    Glide(i32, i32),
    Now(Vec<Input>),
}

#[derive(Default)]
struct Glide {
    at: Option<(f64, f64)>,
    to: Option<(f64, f64)>,
}

impl Glide {
    fn aim(&mut self, x: i32, y: i32) {
        self.to = Some((f64::from(x), f64::from(y)));
    }

    fn moving(&self) -> bool {
        self.to.is_some()
    }

    fn jump(&mut self, x: i32, y: i32) {
        (self.at, self.to) = (Some((f64::from(x), f64::from(y))), None);
    }

    /// The next position on the way, or `None` when already there.
    fn step(&mut self, dt: f64) -> Option<Input> {
        let to = self.to?;
        let from = self.at.unwrap_or(to);
        let part = 1.0 - (-dt / GLIDE_TAU).exp();
        let mut at = (from.0 + (to.0 - from.0) * part, from.1 + (to.1 - from.1) * part);
        if (to.0 - at.0).hypot(to.1 - at.1) <= ARRIVED {
            at = to;
            self.to = None;
        }
        self.at = Some(at);
        Some(Input::Move { x: at.0.round() as i32, y: at.1.round() as i32 })
    }

    fn finish(&mut self) -> Option<Input> {
        let (x, y) = self.to?;
        let (x, y) = (x as i32, y as i32);
        self.jump(x, y);
        Some(Input::Move { x, y })
    }
}

pub struct Output {
    queue: Option<mpsc::Sender<Command>>,
    worker: Option<JoinHandle<()>>,
    error: Arc<Mutex<Option<String>>>,
}

impl Output {
    pub fn start(sink: Box<dyn Sink>) -> Self {
        let (queue, commands) = mpsc::channel();
        let error = Arc::new(Mutex::new(None));
        let report = Arc::clone(&error);
        let worker = std::thread::Builder::new()
            .name("lunax-vision-output".into())
            .spawn(move || run(sink, &commands, &report))
            .ok();
        Self { queue: Some(queue), worker, error }
    }

    fn submit(&self, command: Command) {
        if let Some(queue) = &self.queue {
            let _ = queue.send(command);
        }
    }

    pub fn glide(&self, x: i32, y: i32) {
        self.submit(Command::Glide(x, y));
    }

    pub fn now(&self, inputs: &[Input]) {
        self.submit(Command::Now(inputs.to_vec()));
    }

    /// The last failure, reported once.
    pub fn take_error(&self) -> Option<String> {
        self.error.lock().unwrap_or_else(|e| e.into_inner()).take()
    }
}

impl Drop for Output {
    /// Lets queued releases out before the process goes away.
    fn drop(&mut self) {
        self.queue = None;
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

fn run(mut sink: Box<dyn Sink>, commands: &mpsc::Receiver<Command>, error: &Mutex<Option<String>>) {
    let mut glide = Glide::default();
    let mut last = Instant::now();
    let mut failing = false;
    let mut send = |input: Input| match sink.send(input) {
        Ok(()) => failing = false,
        Err(e) if !failing => {
            failing = true;
            *error.lock().unwrap_or_else(|e| e.into_inner()) = Some(e);
        }
        Err(_) => {}
    };
    loop {
        let command = if glide.moving() {
            match commands.recv_timeout(GLIDE_TICK) {
                Ok(c) => Some(c),
                Err(mpsc::RecvTimeoutError::Timeout) => None,
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
        } else {
            let Ok(c) = commands.recv() else { return };
            last = Instant::now();
            Some(c)
        };
        match command {
            Some(Command::Glide(x, y)) => glide.aim(x, y),
            Some(Command::Now(inputs)) => {
                if !matches!(inputs.first(), Some(Input::Move { .. }))
                    && let Some(arrive) = glide.finish()
                {
                    send(arrive);
                }
                for input in inputs {
                    if let Input::Move { x, y } = input {
                        glide.jump(x, y);
                    }
                    send(input);
                }
            }
            None => {}
        }
        let now = Instant::now();
        let dt = now.duration_since(last);
        if dt >= GLIDE_TICK || glide.at.is_none() {
            last = now;
            if let Some(step) = glide.step(dt.as_secs_f64()) {
                send(step);
            }
        }
    }
}

#[cfg(test)]
pub mod test_support {
    use super::{Input, Sink};
    use std::sync::{Arc, Mutex};

    #[derive(Clone, Default)]
    pub struct Tape(pub Arc<Mutex<Vec<Input>>>);

    impl Sink for Tape {
        fn send(&mut self, input: Input) -> Result<(), String> {
            self.0.lock().unwrap().push(input);
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::Tape;
    use super::*;

    #[test]
    fn a_glide_moves_steadily_and_arrives() {
        let mut g = Glide::default();
        g.jump(0, 0);
        g.aim(10_000, 5_000);
        let mut last = 0;
        let mut steps = 0;
        while let Some(Input::Move { x, y }) = g.step(0.007) {
            assert!(x > last && (x / 2 - y).abs() <= 1, "{x},{y} after {last}");
            last = x;
            steps += 1;
        }
        assert_eq!(last, 10_000);
        assert!((3..=15).contains(&steps), "{steps} steps");
    }

    #[test]
    fn a_click_waits_for_the_pointer_to_arrive_and_nothing_is_lost_on_exit() {
        let tape = Tape::default();
        let out = Output::start(Box::new(tape.clone()));
        out.now(&[Input::Move { x: 0, y: 0 }]);
        out.glide(30_000, 30_000);
        let press = [Input::Button { button: button::LEFT, down: true }, Input::Button { button: button::LEFT, down: false }];
        out.now(&press);
        drop(out);
        let sent = tape.0.lock().unwrap().clone();
        assert_eq!(sent[sent.len() - 3], Input::Move { x: 30_000, y: 30_000 });
        assert_eq!(sent[sent.len() - 2..], press);
    }

    #[test]
    fn a_broken_device_is_reported_once() {
        struct Broken;
        impl Sink for Broken {
            fn send(&mut self, _: Input) -> Result<(), String> {
                Err("no device".into())
            }
        }
        let mut out = Output::start(Box::new(Broken));
        out.now(&[Input::Wheel(1), Input::Wheel(1)]);
        out.queue = None;
        out.worker.take().unwrap().join().unwrap();
        assert_eq!(out.take_error().as_deref(), Some("no device"));
        assert_eq!(out.take_error(), None);
    }
}
