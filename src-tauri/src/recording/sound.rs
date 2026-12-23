//! The sound of a recording: what the game plays (or everything the PC plays) and, if wanted, the
//! microphone, mixed into one track. Windows hands the sound out through its mixer. For the game
//! alone it takes the game's process id; Windows does the rest, nothing here opens the process.
//!
//! Each source says when a piece of sound was heard, so it lands at the right place in the video
//! even after silence, for which Windows hands out nothing.

use super::capture::Writer;
use super::{Options, Sound};
use std::ffi::c_void;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc;
use std::time::{Duration, Instant};
use windows::Win32::Foundation::{E_NOINTERFACE, E_POINTER, S_OK};
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
use windows::Win32::System::Com::{BLOB, CLSCTX_ALL, CoCreateInstance};
use windows::Win32::System::Performance::{QueryPerformanceCounter, QueryPerformanceFrequency};
use windows::Win32::System::Variant::VT_BLOB;
use windows::core::{GUID, HRESULT, IUnknown, Interface, Result};

const RATE: u64 = 48_000;
/// Sound is written this long after it was heard, so every source has delivered by then.
const DELAY: u64 = RATE / 5;
/// Smaller gaps are jitter of the time stamps, larger ones silence.
const JITTER: u64 = RATE / 50;
/// Pieces shorter than this wait for the next round.
const SMALLEST: u64 = RATE / 25;
const REOPEN: Duration = Duration::from_secs(3);

/// Time in 100 ns units of the clock Windows stamps sound with.
fn clock() -> u64 {
    let (mut now, mut frequency) = (0i64, 1i64);
    // SAFETY: both write to locals and cannot fail since Windows XP.
    unsafe {
        let _ = QueryPerformanceCounter(&mut now);
        let _ = QueryPerformanceFrequency(&mut frequency);
    }
    (i128::from(now) * 10_000_000 / i128::from(frequency)) as u64
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum What {
    Game(u32),
    Everything,
    Microphone,
}

struct Source {
    what: What,
    open: Option<(IAudioClient, IAudioCaptureClient)>,
    error: Option<String>,
    tried: Instant,
    /// Stereo frames from `Mixer::written` on.
    waiting: Vec<[f32; 2]>,
    heard: bool,
}

impl Source {
    fn new(what: What) -> Self {
        let mut source = Self { what, open: None, error: None, tried: Instant::now(), waiting: Vec::new(), heard: false };
        source.reopen();
        source
    }

    fn reopen(&mut self) {
        self.tried = Instant::now();
        match open(self.what) {
            Ok(open) => (self.open, self.error) = (Some(open), None),
            Err(e) => (self.open, self.error) = (None, Some(e.to_string())),
        }
    }

    /// Takes what Windows has and places it by its time stamp. `written` is the first frame that
    /// is not in the file yet.
    fn collect(&mut self, start: u64, written: u64) {
        let Some((_, capture)) = &self.open else {
            if self.tried.elapsed() > REOPEN {
                self.reopen();
            }
            return;
        };
        let result = (|| -> Result<()> {
            loop {
                let (mut data, mut frames, mut flags, mut stamp) = (std::ptr::null_mut(), 0, 0, 0);
                // SAFETY: the buffer is read within its length and then given back.
                unsafe {
                    if capture.GetNextPacketSize()? == 0 {
                        return Ok(());
                    }
                    capture.GetBuffer(&mut data, &mut frames, &mut flags, None, Some(&mut stamp))?;
                    let at = (stamp.saturating_sub(start) as u128 * u128::from(RATE) / 10_000_000) as u64;
                    let mut end = written + self.waiting.len() as u64;
                    // Without a usable stamp it simply follows.
                    if stamp > start && at > end + JITTER && at < end + RATE * 60 {
                        self.waiting.resize((at - written) as usize, [0.0; 2]);
                        end = at;
                    }
                    let silent = flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0;
                    let from_before = stamp != 0 && stamp + 10_000_000 / 100 < start && end == 0;
                    if silent || data.is_null() {
                        self.waiting.resize(self.waiting.len() + frames as usize, [0.0; 2]);
                    } else if !from_before {
                        self.heard = true;
                        self.waiting.extend_from_slice(std::slice::from_raw_parts(data.cast::<[f32; 2]>(), frames as usize));
                    }
                    capture.ReleaseBuffer(frames)?;
                }
            }
        })();
        if let Err(e) = result {
            // The device is gone, for example the headset was unplugged.
            self.open = None;
            self.error = Some(e.to_string());
            self.tried = Instant::now();
        }
    }
}

pub struct Mixer {
    sources: Vec<Source>,
    start: u64,
    began: Instant,
    written: u64,
}

impl Mixer {
    pub fn new(options: &Options, process_id: u32, began: Instant) -> Self {
        let mut sources = Vec::new();
        match options.sound {
            Sound::Game => sources.push(Source::new(What::Game(process_id))),
            Sound::Everything => sources.push(Source::new(What::Everything)),
            Sound::Off => {}
        }
        if options.microphone {
            sources.push(Source::new(What::Microphone));
        }
        let start = clock() - (began.elapsed().as_nanos() / 100) as u64;
        Self { sources, start, began, written: 0 }
    }

    /// Moves what was heard into the file. While the game is not in front it stays silent.
    pub fn pump(&mut self, writer: &Writer, in_front: bool) -> Result<()> {
        if self.sources.is_empty() {
            return Ok(());
        }
        let now = (self.began.elapsed().as_nanos() * u128::from(RATE) / 1_000_000_000) as u64;
        let until = now.saturating_sub(DELAY);
        if until < self.written + SMALLEST {
            return Ok(());
        }
        let frames = (until - self.written) as usize;
        let mut mix = vec![[0f32; 2]; frames];
        for source in &mut self.sources {
            source.collect(self.start, self.written);
            let ready = source.waiting.len().min(frames);
            if in_front {
                for (to, from) in mix.iter_mut().zip(&source.waiting[..ready]) {
                    to[0] += from[0];
                    to[1] += from[1];
                }
            }
            source.waiting.drain(..ready);
        }
        let pcm: Vec<i16> = mix.iter().flatten().map(|v| (v.clamp(-1.0, 1.0) * 32767.0) as i16).collect();
        writer.sound(self.written, &pcm)?;
        self.written = until;
        Ok(())
    }

    /// How the sources went, for the log.
    pub fn describe(&self) -> String {
        if self.sources.is_empty() {
            return "off".into();
        }
        let one = |s: &Source| match (&s.error, s.heard) {
            (Some(e), _) => format!("{:?} failed ({e})", s.what),
            (None, true) => format!("{:?} ok", s.what),
            (None, false) => format!("{:?} silent", s.what),
        };
        self.sources.iter().map(one).collect::<Vec<_>>().join(", ")
    }
}

fn open(what: What) -> Result<(IAudioClient, IAudioCaptureClient)> {
    let block = 8;
    // `WAVE_FORMAT_IEEE_FLOAT`
    let format = WAVEFORMATEX { wFormatTag: 3, nChannels: 2, nSamplesPerSec: RATE as u32, nAvgBytesPerSec: RATE as u32 * 8, nBlockAlign: block, wBitsPerSample: 32, cbSize: 0 };
    let convert = AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
    // SAFETY: calls on objects created here; `format` is read during the call.
    unsafe {
        let (client, flags) = match what {
            What::Game(process_id) => (game_client(process_id)?, AUDCLNT_STREAMFLAGS_LOOPBACK | convert),
            _ => {
                let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
                let microphone = what == What::Microphone;
                let device = devices.GetDefaultAudioEndpoint(if microphone { eCapture } else { eRender }, eConsole)?;
                (device.Activate(CLSCTX_ALL, None)?, if microphone { convert } else { AUDCLNT_STREAMFLAGS_LOOPBACK | convert })
            }
        };
        client.Initialize(AUDCLNT_SHAREMODE_SHARED, flags, 10_000_000, 0, &format, None)?;
        let capture = client.GetService()?;
        client.Start()?;
        Ok((client, capture))
    }
}

/// The mixer's output of one process and what it started. Windows finds the process by its id.
fn game_client(process_id: u32) -> Result<IAudioClient> {
    let mut parameters = AUDIOCLIENT_ACTIVATION_PARAMS {
        ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
        Anonymous: AUDIOCLIENT_ACTIVATION_PARAMS_0 {
            ProcessLoopbackParams: AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
                TargetProcessId: process_id,
                ProcessLoopbackMode: PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE,
            },
        },
    };
    let mut variant = PROPVARIANT::default();
    let (done, answer) = mpsc::channel();
    // SAFETY: the variant points at `parameters`, which outlives the wait below, and is not cleared
    // because the memory is not the variant's. The handler keeps itself alive by its count.
    unsafe {
        let inner = &mut *variant.Anonymous.Anonymous;
        inner.vt = VT_BLOB;
        inner.Anonymous.blob = BLOB { cbSize: size_of_val(&parameters) as u32, pBlobData: (&raw mut parameters).cast() };
        let handler = Handler::create(done);
        let started = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, &IAudioClient::IID, Some(&variant), &handler);
        std::mem::forget(variant);
        let operation = started?;
        // The parameters must not go while Windows may still read them.
        let _ = answer.recv();
        let (mut result, mut client) = (HRESULT(0), None);
        operation.GetActivateResult(&mut result, &mut client)?;
        result.ok()?;
        client.ok_or(windows::core::Error::empty())?.cast()
    }
}

/// Told by Windows when the mixer's output is ready. Written out by hand: the macro for it needs one
/// more package.
#[repr(C)]
struct Handler {
    functions: &'static IActivateAudioInterfaceCompletionHandler_Vtbl,
    count: AtomicU32,
    done: mpsc::Sender<()>,
}

/// `IAgileObject`: may be called from any thread. Windows insists on it here.
const AGILE: GUID = GUID::from_u128(0x94ea2b94_e9cc_49e0_c0ff_ee64ca8f5b90);

impl Handler {
    const FUNCTIONS: IActivateAudioInterfaceCompletionHandler_Vtbl = IActivateAudioInterfaceCompletionHandler_Vtbl {
        base__: windows::core::IUnknown_Vtbl { QueryInterface: Self::query, AddRef: Self::add, Release: Self::release },
        ActivateCompleted: Self::completed,
    };

    fn create(done: mpsc::Sender<()>) -> IActivateAudioInterfaceCompletionHandler {
        let handler = Box::new(Self { functions: &Self::FUNCTIONS, count: AtomicU32::new(1), done });
        // SAFETY: the box starts with the function table, as COM expects, and is freed by `release`.
        unsafe { IActivateAudioInterfaceCompletionHandler::from_raw(Box::into_raw(handler).cast()) }
    }

    unsafe extern "system" fn query(this: *mut c_void, iid: *const GUID, out: *mut *mut c_void) -> HRESULT {
        // SAFETY: COM passes this object and valid pointers.
        unsafe {
            if iid.is_null() || out.is_null() {
                return E_POINTER;
            }
            if ![IUnknown::IID, IActivateAudioInterfaceCompletionHandler::IID, AGILE].contains(&*iid) {
                *out = std::ptr::null_mut();
                return E_NOINTERFACE;
            }
            Self::add(this);
            *out = this;
            S_OK
        }
    }

    unsafe extern "system" fn add(this: *mut c_void) -> u32 {
        // SAFETY: COM passes this object.
        unsafe { (*this.cast::<Self>()).count.fetch_add(1, Ordering::Relaxed) + 1 }
    }

    unsafe extern "system" fn release(this: *mut c_void) -> u32 {
        // SAFETY: COM passes this object; the last reference frees it.
        unsafe {
            let left = (*this.cast::<Self>()).count.fetch_sub(1, Ordering::AcqRel) - 1;
            if left == 0 {
                drop(Box::from_raw(this.cast::<Self>()));
            }
            left
        }
    }

    unsafe extern "system" fn completed(this: *mut c_void, _operation: *mut c_void) -> HRESULT {
        // SAFETY: COM passes this object.
        let _ = unsafe { (*this.cast::<Self>()).done.send(()) };
        S_OK
    }
}
