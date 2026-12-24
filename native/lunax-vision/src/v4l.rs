//! Linux camera capture through V4L2 memory-mapped streaming.

use std::borrow::Cow;
use std::ffi::CString;
use std::io;
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::sync::OnceLock;

use crate::camera::FrameGrabber;
use crate::tracker::RgbImage;

const WANT_WIDTH: u32 = 640;
const WANT_HEIGHT: u32 = 480;
const BUFFERS: u32 = 4;
const FRAME_WAIT_MS: i32 = 250;
const MAX_NODES: u32 = 64;

const CAPTURE: u32 = 1;
const MEMORY_MMAP: u32 = 1;
const CAP_VIDEO_CAPTURE: u32 = 0x0000_0001;
const CAP_STREAMING: u32 = 0x0400_0000;
const CAP_DEVICE_CAPS: u32 = 0x8000_0000;
const BUF_FLAG_ERROR: u32 = 0x40;
const YUYV: u32 = u32::from_le_bytes(*b"YUYV");
const MJPG: u32 = u32::from_le_bytes(*b"MJPG");

#[repr(C)]
#[derive(Clone, Copy)]
struct Capability {
    driver: [u8; 16],
    card: [u8; 32],
    bus_info: [u8; 32],
    version: u32,
    capabilities: u32,
    device_caps: u32,
    reserved: [u32; 3],
}

#[repr(C)]
#[derive(Clone, Copy)]
struct FormatDesc {
    index: u32,
    kind: u32,
    flags: u32,
    description: [u8; 32],
    pixelformat: u32,
    mbus_code: u32,
    reserved: [u32; 3],
}

/// `v4l2_format`; only the single-plane `pix` member of its union is used.
#[repr(C, align(8))]
#[derive(Clone, Copy)]
struct Format {
    kind: u32,
    pad: u32,
    width: u32,
    height: u32,
    pixelformat: u32,
    field: u32,
    bytesperline: u32,
    sizeimage: u32,
    rest: [u32; 44],
}

#[repr(C)]
#[derive(Clone, Copy)]
struct StreamParm {
    kind: u32,
    capability: u32,
    capturemode: u32,
    numerator: u32,
    denominator: u32,
    rest: [u32; 46],
}

#[repr(C)]
#[derive(Clone, Copy)]
struct RequestBuffers {
    count: u32,
    kind: u32,
    memory: u32,
    capabilities: u32,
    flags: u32,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct Buffer {
    index: u32,
    kind: u32,
    bytesused: u32,
    flags: u32,
    field: u32,
    timestamp: libc::timeval,
    timecode: [u32; 4],
    sequence: u32,
    memory: u32,
    offset: libc::c_ulong,
    length: u32,
    reserved2: u32,
    request_fd: u32,
}

const fn request(dir: u32, nr: u32, size: usize) -> u32 {
    (dir << 30) | ((size as u32) << 16) | ((b'V' as u32) << 8) | nr
}
const WRITE: u32 = 1;
const READ: u32 = 2;
const QUERYCAP: u32 = request(READ, 0, size_of::<Capability>());
const ENUM_FMT: u32 = request(READ | WRITE, 2, size_of::<FormatDesc>());
const S_FMT: u32 = request(READ | WRITE, 5, size_of::<Format>());
const REQBUFS: u32 = request(READ | WRITE, 8, size_of::<RequestBuffers>());
const QUERYBUF: u32 = request(READ | WRITE, 9, size_of::<Buffer>());
const QBUF: u32 = request(READ | WRITE, 15, size_of::<Buffer>());
const DQBUF: u32 = request(READ | WRITE, 17, size_of::<Buffer>());
const STREAMON: u32 = request(WRITE, 18, size_of::<libc::c_int>());
const S_PARM: u32 = request(READ | WRITE, 22, size_of::<StreamParm>());

/// Every struct above is plain integers, for which all-zero bytes are valid.
trait Plain: Copy {
    fn zeroed() -> Self {
        unsafe { std::mem::zeroed() }
    }
}
impl Plain for Capability {}
impl Plain for FormatDesc {}
impl Plain for Format {}
impl Plain for StreamParm {}
impl Plain for RequestBuffers {}
impl Plain for Buffer {}

fn ioctl<T>(fd: &OwnedFd, code: u32, arg: &mut T) -> io::Result<()> {
    loop {
        if unsafe { libc::ioctl(fd.as_raw_fd(), code as _, arg as *mut T) } >= 0 {
            return Ok(());
        }
        let e = io::Error::last_os_error();
        if e.kind() != io::ErrorKind::Interrupted {
            return Err(e);
        }
    }
}

fn open_node(node: u32) -> io::Result<OwnedFd> {
    let path = CString::new(format!("/dev/video{node}")).map_err(io::Error::other)?;
    let fd = unsafe { libc::open(path.as_ptr(), libc::O_RDWR | libc::O_NONBLOCK | libc::O_CLOEXEC) };
    if fd < 0 { Err(io::Error::last_os_error()) } else { Ok(unsafe { OwnedFd::from_raw_fd(fd) }) }
}

fn pixel_formats(fd: &OwnedFd) -> Vec<u32> {
    (0..32)
        .map_while(|index| {
            let mut desc = FormatDesc { index, kind: CAPTURE, ..FormatDesc::zeroed() };
            ioctl(fd, ENUM_FMT, &mut desc).ok().map(|()| desc.pixelformat)
        })
        .collect()
}

/// The colour formats of a node, or `None` when it is not a colour camera
/// (metadata and infrared nodes sit next to the real one).
fn camera_formats(fd: &OwnedFd) -> Option<Vec<u32>> {
    let mut cap = Capability::zeroed();
    ioctl(fd, QUERYCAP, &mut cap).ok()?;
    let caps = if cap.capabilities & CAP_DEVICE_CAPS != 0 { cap.device_caps } else { cap.capabilities };
    if caps & CAP_VIDEO_CAPTURE == 0 || caps & CAP_STREAMING == 0 {
        return None;
    }
    let formats: Vec<u32> = pixel_formats(fd).into_iter().filter(|f| [YUYV, MJPG].contains(f)).collect();
    (!formats.is_empty()).then_some(formats)
}

fn find_camera(index: usize) -> Result<(OwnedFd, Vec<u32>), String> {
    let mut denied = false;
    let mut left = index;
    for node in 0..MAX_NODES {
        let fd = match open_node(node) {
            Ok(fd) => fd,
            Err(e) => {
                denied |= e.kind() == io::ErrorKind::PermissionDenied;
                continue;
            }
        };
        if let Some(formats) = camera_formats(&fd) {
            if left == 0 {
                return Ok((fd, formats));
            }
            left -= 1;
        }
    }
    Err(if denied { "izin yok (kullanıcı 'video' grubunda değil)".into() } else { "takılı kamera yok".into() })
}

pub fn has_camera() -> bool {
    find_camera(0).is_ok()
}

struct Mapping {
    at: *mut libc::c_void,
    len: usize,
}

impl Drop for Mapping {
    fn drop(&mut self) {
        unsafe { libc::munmap(self.at, self.len) };
    }
}

pub struct V4lCamera {
    // Unmapped before the device closes.
    buffers: Vec<Mapping>,
    fd: OwnedFd,
    format: Format,
}

fn select(fd: &OwnedFd, pixelformat: u32, fps: u32) -> io::Result<(Format, u32)> {
    let mut format = Format { kind: CAPTURE, width: WANT_WIDTH, height: WANT_HEIGHT, pixelformat, field: 1, ..Format::zeroed() };
    ioctl(fd, S_FMT, &mut format)?;
    if format.pixelformat != pixelformat {
        return Err(io::Error::other("format refused"));
    }
    let mut parm = StreamParm { kind: CAPTURE, numerator: 1, denominator: fps.max(1), ..StreamParm::zeroed() };
    let got = match ioctl(fd, S_PARM, &mut parm) {
        Ok(()) if parm.numerator > 0 => parm.denominator / parm.numerator,
        _ => 0,
    };
    Ok((format, got))
}

impl V4lCamera {
    /// Picks the fastest format; on a tie the uncompressed one, which costs less to read.
    pub fn open(index: usize, fps: u32) -> Result<Self, String> {
        let (fd, formats) = find_camera(index)?;
        let mut best: Option<(u32, u32)> = None;
        for wanted in [YUYV, MJPG].into_iter().filter(|f| formats.contains(f)) {
            match select(&fd, wanted, fps) {
                Ok((_, got)) if best.is_none_or(|b| got > b.1) => best = Some((wanted, got)),
                Err(e) if e.raw_os_error() == Some(libc::EBUSY) => return Err("kamerayı başka bir uygulama kullanıyor".into()),
                _ => {}
            }
        }
        let (wanted, _) = best.ok_or("kamera desteklenen bir görüntü biçimi vermiyor")?;
        let (format, _) = select(&fd, wanted, fps).map_err(|e| e.to_string())?;
        Ok(Self { buffers: Vec::new(), fd, format })
    }

    fn start(&mut self) -> io::Result<()> {
        let mut req = RequestBuffers { count: BUFFERS, kind: CAPTURE, memory: MEMORY_MMAP, ..RequestBuffers::zeroed() };
        ioctl(&self.fd, REQBUFS, &mut req)?;
        for index in 0..req.count {
            let mut buf = Buffer { index, kind: CAPTURE, memory: MEMORY_MMAP, ..Buffer::zeroed() };
            ioctl(&self.fd, QUERYBUF, &mut buf)?;
            let len = buf.length as usize;
            let at = unsafe {
                libc::mmap(std::ptr::null_mut(), len, libc::PROT_READ, libc::MAP_SHARED, self.fd.as_raw_fd(), buf.offset as libc::off_t)
            };
            if at == libc::MAP_FAILED {
                return Err(io::Error::last_os_error());
            }
            self.buffers.push(Mapping { at, len });
            ioctl(&self.fd, QBUF, &mut buf)?;
        }
        ioctl(&self.fd, STREAMON, &mut (CAPTURE as libc::c_int))
    }

    fn dequeue(&self) -> io::Result<Option<Buffer>> {
        let mut buf = Buffer { kind: CAPTURE, memory: MEMORY_MMAP, ..Buffer::zeroed() };
        match ioctl(&self.fd, DQBUF, &mut buf) {
            Ok(()) => Ok(Some(buf)),
            Err(e) if e.kind() == io::ErrorKind::WouldBlock => Ok(None),
            Err(e) => Err(e),
        }
    }

    fn give_back(&self, mut buf: Buffer) -> io::Result<()> {
        ioctl(&self.fd, QBUF, &mut buf)
    }

    /// Waits for a frame, then skips to the newest one already queued.
    fn newest(&self) -> io::Result<Option<Buffer>> {
        let mut poll = libc::pollfd { fd: self.fd.as_raw_fd(), events: libc::POLLIN, revents: 0 };
        if unsafe { libc::poll(&mut poll, 1, FRAME_WAIT_MS) } <= 0 {
            return Ok(None);
        }
        let mut newest = self.dequeue()?;
        while let Some(next) = self.dequeue()? {
            if let Some(old) = newest.replace(next) {
                self.give_back(old)?;
            }
        }
        Ok(newest)
    }
}

impl FrameGrabber for V4lCamera {
    fn grab(&mut self) -> Result<Option<RgbImage>, String> {
        if self.buffers.is_empty() {
            self.start().map_err(|e| e.to_string())?;
        }
        let Some(buf) = self.newest().map_err(|e| e.to_string())? else { return Ok(None) };
        let picture = self.buffers.get(buf.index as usize).and_then(|map| {
            let used = (buf.bytesused as usize).min(map.len);
            let bytes = unsafe { std::slice::from_raw_parts(map.at.cast::<u8>(), used) };
            let whole = buf.flags & BUF_FLAG_ERROR == 0;
            whole.then(|| decode(&self.format, bytes)).flatten()
        });
        self.give_back(buf).map_err(|e| e.to_string())?;
        Ok(picture)
    }
}

/// The Huffman table segments in a JPEG's header.
fn huffman_tables(jpeg: &[u8]) -> Vec<u8> {
    let (mut tables, mut at) = (Vec::new(), 2);
    while let Some(&[0xff, marker, hi, lo]) = jpeg.get(at..at + 4)
        && marker != 0xda
    {
        let end = at + 2 + usize::from(u16::from_be_bytes([hi, lo]));
        if marker == 0xc4 {
            tables.extend_from_slice(jpeg.get(at..end).unwrap_or_default());
        }
        at = end;
    }
    tables
}

/// Many webcams leave the standard tables out of every frame.
fn with_huffman_tables(jpeg: &[u8]) -> Cow<'_, [u8]> {
    static STANDARD: OnceLock<Vec<u8>> = OnceLock::new();
    if jpeg.len() < 4 || !huffman_tables(jpeg).is_empty() {
        return Cow::Borrowed(jpeg);
    }
    let standard = STANDARD.get_or_init(|| {
        let mut sample = Vec::new();
        let _ = image::codecs::jpeg::JpegEncoder::new(&mut sample).encode(&[0; 8 * 8 * 3], 8, 8, image::ExtendedColorType::Rgb8);
        huffman_tables(&sample)
    });
    Cow::Owned([&jpeg[..2], standard, &jpeg[2..]].concat())
}

fn decode(format: &Format, bytes: &[u8]) -> Option<RgbImage> {
    if format.pixelformat == MJPG {
        let picture = image::load_from_memory_with_format(&with_huffman_tables(bytes), image::ImageFormat::Jpeg).ok()?.into_rgb8();
        return Some(RgbImage { width: picture.width(), height: picture.height(), data: picture.into_raw() });
    }
    let stride = if format.bytesperline > 0 { format.bytesperline as usize } else { format.width as usize * 2 };
    yuyv_to_rgb(bytes, format.width, format.height, stride)
}

fn yuyv_to_rgb(bytes: &[u8], width: u32, height: u32, stride: usize) -> Option<RgbImage> {
    let (w, h) = (width as usize, height as usize);
    if w < 2 || h == 0 || stride < w * 2 || bytes.len() < stride * (h - 1) + w * 2 {
        return None;
    }
    let mut data = vec![0_u8; w * h * 3];
    for (row, out) in bytes.chunks(stride).zip(data.chunks_exact_mut(w * 3)) {
        for (pair, rgb) in row.chunks_exact(4).zip(out.chunks_exact_mut(6)) {
            let (u, v) = (i32::from(pair[1]) - 128, i32::from(pair[3]) - 128);
            let shade = [409 * v + 128, -100 * u - 208 * v + 128, 516 * u + 128];
            for (y, px) in [pair[0], pair[2]].into_iter().zip(rgb.chunks_exact_mut(3)) {
                let light = 298 * (i32::from(y) - 16);
                for (c, s) in px.iter_mut().zip(shade) {
                    *c = ((light + s) >> 8).clamp(0, 255) as u8;
                }
            }
        }
    }
    Some(RgbImage { width, height, data })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requests_match_the_kernel_headers() {
        assert_eq!(QUERYCAP, 0x8068_5600);
        assert_eq!(ENUM_FMT, 0xc040_5602);
        assert_eq!(REQBUFS, 0xc014_5608);
        assert_eq!(STREAMON, 0x4004_5612);
        assert_eq!(S_PARM, 0xc0cc_5616);
        #[cfg(target_pointer_width = "64")]
        assert_eq!([S_FMT, QUERYBUF, QBUF, DQBUF], [0xc0d0_5605, 0xc058_5609, 0xc058_560f, 0xc058_5611]);
    }

    #[test]
    fn yuyv_colours_come_out_right() {
        // White, black | red, red, with four bytes of padding per row.
        let row = [235, 128, 16, 128, 81, 90, 81, 240, 9, 9, 9, 9];
        let picture = yuyv_to_rgb(&[row, row].concat(), 4, 2, 12).unwrap();
        assert_eq!(&picture.data[..6], &[255, 255, 255, 0, 0, 0]);
        assert!(picture.data[6] > 250 && picture.data[7] < 5 && picture.data[8] < 5, "{:?}", &picture.data[6..9]);
        assert_eq!(picture.data[..12], picture.data[12..]);
        assert!(yuyv_to_rgb(&row, 4, 2, 12).is_none(), "a cut-off frame is dropped");
    }

    #[test]
    fn camera_jpegs_without_huffman_tables_decode() {
        let mut jpeg = Vec::new();
        let grey: Vec<u8> = (0..64 * 48 * 3).map(|i| (i % 251) as u8).collect();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 90).encode(&grey, 64, 48, image::ExtendedColorType::Rgb8).unwrap();
        // Drop every DHT segment, as many webcams do.
        let (mut bare, mut i) = (jpeg[..2].to_vec(), 2);
        while jpeg[i + 1] != 0xda {
            let len = 2 + usize::from(u16::from_be_bytes([jpeg[i + 2], jpeg[i + 3]]));
            if jpeg[i + 1] != 0xc4 {
                bare.extend_from_slice(&jpeg[i..i + len]);
            }
            i += len;
        }
        bare.extend_from_slice(&jpeg[i..]);
        assert!(bare.len() < jpeg.len());
        let format = Format { pixelformat: MJPG, ..Format::zeroed() };
        let (full, stripped) = (decode(&format, &jpeg).unwrap(), decode(&format, &bare).unwrap());
        assert_eq!(full.data, stripped.data);
        assert!(decode(&format, &bare[..40]).is_none());
    }
}
