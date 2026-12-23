//! MP4 files without re-encoding: a recording is written as a fragmented MP4, so a crash costs only
//! the last second. `finalize` turns it into a regular one in place: it adds the table of all
//! samples at the end and declares everything before it one block of data. Nothing is copied, so
//! it takes well under a second also for several gigabytes. `cut` copies a stretch into a new file.

use std::fs::File;
use std::io::{self, BufReader, Read, Seek, SeekFrom, Write};
use std::path::Path;

/// No box but `mdat` comes near this; a larger size in the file is damage.
const MAX_BOX: u64 = 256 << 20;

type Result<T> = std::result::Result<T, String>;

fn text(e: io::Error) -> String {
    e.to_string()
}

fn be32(b: &[u8], at: usize) -> Result<u32> {
    b.get(at..at + 4).map(|s| u32::from_be_bytes([s[0], s[1], s[2], s[3]])).ok_or_else(|| "the video file is damaged".into())
}

fn be64(b: &[u8], at: usize) -> Result<u64> {
    Ok(u64::from(be32(b, at)?) << 32 | u64::from(be32(b, at + 4)?))
}

/// A box at the top level of the file.
#[derive(Clone, Copy, Debug)]
struct Top {
    kind: [u8; 4],
    start: u64,
    size: u64,
}

fn top_level(file: &mut File) -> Result<(Vec<Top>, u64)> {
    let len = file.metadata().map_err(text)?.len();
    let mut boxes = Vec::new();
    let mut at = 0;
    while at + 8 <= len {
        file.seek(SeekFrom::Start(at)).map_err(text)?;
        let mut head = [0u8; 16];
        let n = file.read(&mut head).map_err(text)?;
        let size = match be32(&head, 0)? {
            0 => len - at,
            1 if n == 16 => be64(&head, 8)?,
            size => u64::from(size),
        };
        if size < 8 {
            break;
        }
        boxes.push(Top { kind: [head[4], head[5], head[6], head[7]], start: at, size });
        at = at.saturating_add(size);
    }
    Ok((boxes, len))
}

fn read_box(file: &mut File, b: Top) -> Result<Vec<u8>> {
    if b.size > MAX_BOX {
        return Err("the video file is damaged".into());
    }
    let mut data = vec![0; b.size as usize];
    file.seek(SeekFrom::Start(b.start)).map_err(text)?;
    file.read_exact(&mut data).map_err(text)?;
    Ok(data)
}

/// The boxes inside `data`: name, whole box, content.
fn children(data: &[u8]) -> Vec<([u8; 4], &[u8], &[u8])> {
    let mut out = Vec::new();
    let mut at = 0;
    while let Ok(size) = be32(data, at) {
        let size = if size == 0 { data.len() - at } else { size as usize };
        let Some(whole) = (size >= 8).then(|| data.get(at..at + size)).flatten() else { break };
        out.push(([whole[4], whole[5], whole[6], whole[7]], whole, &whole[8..]));
        at += size;
    }
    out
}

fn child<'a>(data: &'a [u8], path: &[&[u8; 4]]) -> Option<&'a [u8]> {
    path.iter().try_fold(data, |data, kind| children(data).into_iter().find(|c| c.0 == **kind).map(|c| c.2))
}

fn need<'a>(data: &'a [u8], path: &[&[u8; 4]]) -> Result<&'a [u8]> {
    child(data, path).ok_or_else(|| format!("the video file has no {}", String::from_utf8_lossy(path[path.len() - 1])))
}

fn boxed(kind: &[u8; 4], content: &[&[u8]]) -> Vec<u8> {
    let size = 8 + content.iter().map(|c| c.len()).sum::<usize>();
    let mut out = Vec::with_capacity(size);
    out.extend((size as u32).to_be_bytes());
    out.extend(kind);
    content.iter().for_each(|c| out.extend(*c));
    out
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Sample {
    offset: u64,
    size: u32,
    duration: u32,
    /// Display time minus decode time.
    shift: i32,
    key: bool,
}

#[derive(Clone, Debug)]
struct Track {
    id: u32,
    video: bool,
    timescale: u32,
    /// Boxes copied as they are: the header with the id and picture size, language, codec setup.
    tkhd: Vec<u8>,
    mdhd: Vec<u8>,
    hdlr: Vec<u8>,
    media_header: Vec<u8>,
    dinf: Vec<u8>,
    stsd: Vec<u8>,
    /// Ticks to take off the display times (edit list), and an empty stretch before the first one.
    skip: i64,
    samples: Vec<Sample>,
}

impl Track {
    fn ticks(&self) -> u64 {
        self.samples.iter().map(|s| u64::from(s.duration)).sum()
    }

    fn seconds(&self) -> f64 {
        self.ticks() as f64 / f64::from(self.timescale)
    }
}

/// Reads everything about a track but its samples.
fn parse_track(trak: &[u8], movie_timescale: u32) -> Result<Track> {
    let whole = |data: &[u8], kind: &[u8; 4]| children(data).into_iter().find(|c| c.0 == *kind).map(|c| c.1.to_vec());
    let mdia = need(trak, &[b"mdia"])?;
    let minf = need(mdia, &[b"minf"])?;
    let missing = || "the video file is damaged".to_string();
    let tkhd = whole(trak, b"tkhd").ok_or_else(missing)?;
    let mdhd = whole(mdia, b"mdhd").ok_or_else(missing)?;
    let hdlr = whole(mdia, b"hdlr").ok_or_else(missing)?;
    let long = |b: &[u8]| b.get(8) == Some(&1);
    let id = be32(&tkhd, if long(&tkhd) { 28 } else { 20 })?;
    let timescale = be32(&mdhd, if long(&mdhd) { 28 } else { 20 })?.max(1);
    let mut skip = 0;
    if let Some(elst) = child(trak, &[b"edts", b"elst"]) {
        let v1 = elst.first() == Some(&1);
        let step = if v1 { 20 } else { 12 };
        for i in 0..be32(elst, 4)?.min(8) as usize {
            let at = 8 + i * step;
            let (length, start) =
                if v1 { (be64(elst, at)?, be64(elst, at + 8)? as i64) } else { (u64::from(be32(elst, at)?), i64::from(be32(elst, at + 4)? as i32)) };
            if start >= 0 {
                skip += start;
                break;
            }
            skip -= (length as f64 / f64::from(movie_timescale) * f64::from(timescale)) as i64;
        }
    }
    Ok(Track {
        id,
        video: hdlr.get(16..20) == Some(b"vide"),
        timescale,
        media_header: [b"vmhd", b"smhd", b"nmhd"].iter().find_map(|k| whole(minf, k)).unwrap_or_default(),
        dinf: whole(minf, b"dinf").ok_or_else(missing)?,
        stsd: whole(need(minf, &[b"stbl"])?, b"stsd").ok_or_else(missing)?,
        tkhd,
        mdhd,
        hdlr,
        skip,
        samples: Vec::new(),
    })
}

fn movie_timescale(moov: &[u8]) -> Result<u32> {
    let mvhd = need(moov, &[b"mvhd"])?;
    Ok(be32(mvhd, if mvhd.first() == Some(&1) { 20 } else { 12 })?.max(1))
}

fn tracks(moov: &[u8]) -> Result<Vec<Track>> {
    let scale = movie_timescale(moov)?;
    children(moov).into_iter().filter(|c| c.0 == *b"trak").map(|c| parse_track(c.2, scale)).collect()
}

/// Defaults for a track's samples in the fragments (`trex`).
#[derive(Clone, Copy, Default)]
struct Defaults {
    duration: u32,
    size: u32,
    flags: u32,
}

/// `sample_is_non_sync_sample`
const NON_KEY: u32 = 0x10000;

/// Adds the samples of one fragment; `totals` are the lengths of the tracks so far, in ticks. Samples
/// whose data did not make it to the disk are left out.
fn read_fragment(moof: &[u8], start: u64, len: u64, tracks: &mut [Track], totals: &mut [u64], defaults: &[Defaults]) -> Result<()> {
    let mut end = start;
    for (_, _, traf) in children(&moof[8..]).into_iter().filter(|c| c.0 == *b"traf") {
        let tfhd = need(traf, &[b"tfhd"])?;
        let flags = be32(tfhd, 0)? & 0xff_ffff;
        let id = be32(tfhd, 4)?;
        let Some(i) = tracks.iter().position(|t| t.id == id) else { continue };
        let (track, mut d) = (&mut tracks[i], defaults[i]);
        let mut at = 8;
        let mut base = if flags & 0x2_0000 != 0 { start } else { end.max(start) };
        if flags & 0x1 != 0 {
            base = be64(tfhd, at)?;
            at += 8;
        }
        at += if flags & 0x2 != 0 { 4 } else { 0 };
        for (bit, field) in [(0x8, &mut d.duration), (0x10, &mut d.size), (0x20, &mut d.flags)] {
            if flags & bit != 0 {
                *field = be32(tfhd, at)?;
                at += 4;
            }
        }
        // The fragment knows when it starts; the sample before it lasts until then.
        if let Some(tfdt) = child(traf, &[b"tfdt"]) {
            let begins = if tfdt.first() == Some(&1) { be64(tfdt, 4)? } else { u64::from(be32(tfdt, 4)?) };
            let so_far = totals[i];
            if let Some(last) = track.samples.last_mut() {
                let wanted = i64::from(last.duration) + begins as i64 - so_far as i64;
                let fixed = u32::try_from(wanted).unwrap_or(last.duration);
                totals[i] = so_far - u64::from(last.duration) + u64::from(fixed);
                last.duration = fixed;
            } else {
                track.skip -= begins as i64;
            }
        }
        let mut offset = base;
        for (_, _, trun) in children(traf).into_iter().filter(|c| c.0 == *b"trun") {
            let flags = be32(trun, 0)? & 0xff_ffff;
            let count = be32(trun, 4)?;
            let mut at = 8;
            if flags & 0x1 != 0 {
                offset = base.wrapping_add_signed(i64::from(be32(trun, at)? as i32));
                at += 4;
            }
            let mut first_flags = None;
            if flags & 0x4 != 0 {
                first_flags = Some(be32(trun, at)?);
                at += 4;
            }
            for n in 0..count {
                let mut field = |bit: u32, default: u32| -> Result<u32> {
                    if flags & bit == 0 {
                        return Ok(default);
                    }
                    at += 4;
                    be32(trun, at - 4)
                };
                let duration = field(0x100, d.duration)?;
                let size = field(0x200, d.size)?;
                let sample_flags = field(0x400, if n == 0 { first_flags.unwrap_or(d.flags) } else { d.flags })?;
                let shift = field(0x800, 0)? as i32;
                if offset + u64::from(size) > len {
                    return Ok(());
                }
                track.samples.push(Sample { offset, size, duration, shift, key: !track.video || sample_flags & NON_KEY == 0 });
                totals[i] += u64::from(duration);
                offset += u64::from(size);
            }
        }
        end = offset;
    }
    Ok(())
}

/// The table of one track's samples (`trak`) for a regular MP4.
fn build_track(t: &Track, movie_scale: u32) -> Vec<u8> {
    let runs = |values: &mut dyn Iterator<Item = u32>| {
        let mut out: Vec<(u32, u32)> = Vec::new();
        for v in values {
            match out.last_mut() {
                Some((count, last)) if *last == v => *count += 1,
                _ => out.push((1, v)),
            }
        }
        out
    };
    let table = |kind: &[u8; 4], version: u32, count: usize, rows: Vec<u8>| {
        boxed(kind, &[&(version << 24).to_be_bytes(), &(count as u32).to_be_bytes(), &rows])
    };
    let pairs = |rows: &[(u32, u32)]| rows.iter().flat_map(|(a, b)| [a.to_be_bytes(), b.to_be_bytes()]).flatten().collect::<Vec<u8>>();

    let durations = runs(&mut t.samples.iter().map(|s| s.duration));
    let mut stbl = t.stsd.clone();
    stbl.extend(table(b"stts", 0, durations.len(), pairs(&durations)));
    if t.samples.iter().any(|s| s.shift != 0) {
        let shifts = runs(&mut t.samples.iter().map(|s| s.shift as u32));
        stbl.extend(table(b"ctts", 1, shifts.len(), pairs(&shifts)));
    }
    if t.video {
        let keys: Vec<u8> = t.samples.iter().enumerate().filter(|(_, s)| s.key).flat_map(|(i, _)| (i as u32 + 1).to_be_bytes()).collect();
        stbl.extend(table(b"stss", 0, keys.len() / 4, keys));
    }
    // Samples that follow each other in the file form a chunk.
    let mut chunks: Vec<(u64, u32)> = Vec::new();
    let mut end = None;
    for s in &t.samples {
        match chunks.last_mut() {
            Some((_, count)) if end == Some(s.offset) => *count += 1,
            _ => chunks.push((s.offset, 1)),
        }
        end = Some(s.offset + u64::from(s.size));
    }
    let mut per_chunk: Vec<u8> = Vec::new();
    let (mut groups, mut last) = (0, 0);
    for (i, (_, count)) in chunks.iter().enumerate() {
        if *count != last {
            [i as u32 + 1, *count, 1].iter().for_each(|v| per_chunk.extend(v.to_be_bytes()));
            (groups, last) = (groups + 1, *count);
        }
    }
    stbl.extend(table(b"stsc", 0, groups, per_chunk));
    let sizes: Vec<u8> = t.samples.iter().flat_map(|s| s.size.to_be_bytes()).collect();
    stbl.extend(boxed(b"stsz", &[&[0; 8], &(t.samples.len() as u32).to_be_bytes(), &sizes]));
    let offsets: Vec<u8> = chunks.iter().flat_map(|(offset, _)| offset.to_be_bytes()).collect();
    stbl.extend(table(b"co64", 0, chunks.len(), offsets));

    let shown = (t.ticks() as i64 - t.skip.max(0)).max(0) as f64 / f64::from(t.timescale);
    let in_movie = |ticks: f64| (ticks * f64::from(movie_scale)).round() as u64;
    let empty = if t.skip < 0 { in_movie(-t.skip as f64 / f64::from(t.timescale)) } else { 0 };
    let mut edits = Vec::new();
    if empty > 0 {
        edits.push((empty, -1i64));
    }
    edits.push((in_movie(shown), t.skip.max(0)));
    let mut rows = Vec::new();
    for (length, start) in &edits {
        rows.extend(length.to_be_bytes());
        rows.extend(start.to_be_bytes());
        rows.extend((1u32 << 16).to_be_bytes());
    }
    let edts = boxed(b"edts", &[&table(b"elst", 1, edits.len(), rows)]);

    let minf = boxed(b"minf", &[&t.media_header, &t.dinf, &boxed(b"stbl", &[&stbl])]);
    let mdia = boxed(b"mdia", &[&with_duration(&t.mdhd, 24, t.ticks()), &t.hdlr, &minf]);
    let tkhd = with_duration(&t.tkhd, 28, empty + in_movie(shown));
    boxed(b"trak", &[&tkhd, if t.skip == 0 { &[] } else { &edts }, &mdia])
}

/// A header box with its duration replaced. `at` is where a version 0 box keeps it.
fn with_duration(header: &[u8], at: usize, duration: u64) -> Vec<u8> {
    let mut out = header.to_vec();
    if header.get(8) == Some(&1) {
        // The two dates before it take four bytes more each.
        if let Some(field) = out.get_mut(at + 8..at + 16) {
            field.copy_from_slice(&duration.to_be_bytes());
        }
    } else if let Some(field) = out.get_mut(at..at + 4) {
        field.copy_from_slice(&u32::try_from(duration).unwrap_or(u32::MAX).to_be_bytes());
    }
    out
}

fn build_moov(old: &[u8], tracks: &[Track]) -> Result<Vec<u8>> {
    let scale = movie_timescale(old)?;
    let mvhd = children(old).into_iter().find(|c| c.0 == *b"mvhd").map(|c| c.1.to_vec()).unwrap_or_default();
    let longest = tracks.iter().map(Track::seconds).fold(0.0, f64::max);
    let mvhd = with_duration(&mvhd, 24, (longest * f64::from(scale)).round() as u64);
    let traks: Vec<u8> = tracks.iter().flat_map(|t| build_track(t, scale)).collect();
    Ok(boxed(b"moov", &[&mvhd, &traks]))
}

/// Turns a fragmented recording into a regular MP4 in place and returns its length in seconds.
/// Safe to repeat: a finished file is left as it is, and one whose recording or finishing was cut
/// short is completed.
pub fn finalize(path: &Path) -> Result<f64> {
    let mut file = File::options().read(true).write(true).open(path).map_err(text)?;
    let (boxes, len) = top_level(&mut file)?;
    let first = boxes.iter().find(|b| b.kind == *b"moov" && b.start + b.size <= len).copied().ok_or("nothing was recorded")?;
    if !boxes.iter().any(|b| b.kind == *b"moof") {
        return info(path);
    }
    let moov = read_box(&mut file, first)?;
    let moov = &moov[8..];
    let mut tracks = tracks(moov)?;
    let defaults: Vec<Defaults> = tracks
        .iter()
        .map(|t| {
            let trex = child(moov, &[b"mvex"]).into_iter().flat_map(children).find(|c| c.0 == *b"trex" && be32(c.2, 4) == Ok(t.id));
            let at = |i| trex.and_then(|c| be32(c.2, i).ok()).unwrap_or(0);
            Defaults { duration: at(12), size: at(16), flags: at(20) }
        })
        .collect();
    let mut totals = vec![0; tracks.len()];
    let mut data_end = first.start + first.size;
    for b in boxes.iter().filter(|b| b.start > first.start) {
        if b.kind == *b"moof" {
            if b.start + b.size > len {
                break;
            }
            read_fragment(&read_box(&mut file, *b)?, b.start, len, &mut tracks, &mut totals, &defaults)?;
        }
        // A table from an attempt that did not get to the last step is not data.
        if matches!(&b.kind, b"moof" | b"mdat") {
            data_end = (b.start + b.size).min(len);
        }
    }
    tracks.retain(|t| !t.samples.is_empty());
    if !tracks.iter().any(|t| t.video) {
        return Err("nothing was recorded".into());
    }
    let table = build_moov(moov, &tracks)?;
    // The table first, then the one small write that makes it count: whatever happens in between,
    // the file is still the fragmented one.
    file.set_len(data_end).map_err(text)?;
    file.seek(SeekFrom::Start(data_end)).map_err(text)?;
    file.write_all(&table).map_err(text)?;
    file.sync_data().map_err(text)?;
    let mut head = [0u8; 16];
    head[3] = 1;
    head[4..8].copy_from_slice(b"mdat");
    head[8..].copy_from_slice(&(data_end - first.start).to_be_bytes());
    file.seek(SeekFrom::Start(first.start)).map_err(text)?;
    file.write_all(&head).map_err(text)?;
    file.sync_data().map_err(text)?;
    Ok(tracks.iter().map(Track::seconds).fold(0.0, f64::max))
}

/// Length of a video from its header; fails for anything that is not an MP4.
pub fn info(path: &Path) -> Result<f64> {
    let mut file = File::open(path).map_err(text)?;
    let (boxes, _) = top_level(&mut file)?;
    let moov = *boxes.iter().find(|b| b.kind == *b"moov").ok_or("not an MP4 video")?;
    let moov = read_box(&mut file, moov)?;
    let mvhd = need(&moov[8..], &[b"mvhd"])?;
    let duration = if mvhd.first() == Some(&1) { be64(mvhd, 24)? } else { u64::from(be32(mvhd, 16)?) };
    Ok(duration as f64 / f64::from(movie_timescale(&moov[8..])?))
}

/// The samples of a regular MP4's track.
fn read_samples(stbl: &[u8], video: bool) -> Result<Vec<Sample>> {
    let rows = |kind: &[u8; 4]| child(stbl, &[kind]);
    let stsz = need(stbl, &[b"stsz"])?;
    let (fixed, count) = (be32(stsz, 4)?, be32(stsz, 8)? as usize);
    if count > MAX_BOX as usize / 4 {
        return Err("the video file is damaged".into());
    }
    let mut samples = Vec::with_capacity(count);
    for i in 0..count {
        let size = if fixed != 0 { fixed } else { be32(stsz, 12 + i * 4)? };
        samples.push(Sample { offset: 0, size, duration: 0, shift: 0, key: !video || rows(b"stss").is_none() });
    }
    let spread = |table: &[u8], set: &mut dyn FnMut(usize, u32)| -> Result<()> {
        let mut i = 0;
        for row in 0..be32(table, 4)? as usize {
            for _ in 0..be32(table, 8 + row * 8)? {
                if i >= count {
                    return Ok(());
                }
                set(i, be32(table, 12 + row * 8)?);
                i += 1;
            }
        }
        Ok(())
    };
    spread(need(stbl, &[b"stts"])?, &mut |i, v| samples[i].duration = v)?;
    if let Some(ctts) = rows(b"ctts") {
        spread(ctts, &mut |i, v| samples[i].shift = v as i32)?;
    }
    if let (true, Some(stss)) = (video, rows(b"stss")) {
        for row in 0..be32(stss, 4)? as usize {
            if let Some(s) = samples.get_mut((be32(stss, 8 + row * 4)? as usize).wrapping_sub(1)) {
                s.key = true;
            }
        }
    }
    let (chunks, wide) = match rows(b"co64") {
        Some(table) => (table, true),
        None => (need(stbl, &[b"stco"])?, false),
    };
    let stsc = need(stbl, &[b"stsc"])?;
    let groups = be32(stsc, 4)? as usize;
    let (mut group, mut i) = (0, 0);
    for chunk in 0..be32(chunks, 4)? as usize {
        while group + 1 < groups && be32(stsc, 8 + (group + 1) * 12)? as usize <= chunk + 1 {
            group += 1;
        }
        let mut offset = if wide { be64(chunks, 8 + chunk * 8)? } else { u64::from(be32(chunks, 8 + chunk * 4)?) };
        for _ in 0..be32(stsc, 12 + group * 12)? {
            let Some(s) = samples.get_mut(i) else { return Ok(samples) };
            s.offset = offset;
            offset += u64::from(s.size);
            i += 1;
        }
    }
    Ok(samples)
}

/// Copies the stretch from `from_s` to `to_s` into a new file, without re-encoding. It starts at the
/// last full picture before `from_s`. Returns where it starts and ends in the original.
pub fn cut(source: &Path, target: &Path, from_s: f64, to_s: f64) -> Result<(f64, f64)> {
    let mut file = File::open(source).map_err(text)?;
    let (boxes, len) = top_level(&mut file)?;
    let moov = *boxes.iter().find(|b| b.kind == *b"moov").ok_or("not an MP4 video")?;
    let ftyp = boxes.iter().find(|b| b.kind == *b"ftyp").copied();
    let ftyp = ftyp.map(|b| read_box(&mut file, b)).transpose()?.unwrap_or_default();
    let moov = read_box(&mut file, moov)?;
    let moov = &moov[8..];
    let mut all = tracks(moov)?;
    let traks: Vec<&[u8]> = children(moov).into_iter().filter(|c| c.0 == *b"trak").map(|c| c.2).collect();
    for (t, trak) in all.iter_mut().zip(&traks) {
        t.samples = read_samples(need(trak, &[b"mdia", b"minf", b"stbl"])?, t.video)?;
    }
    all.retain(|t| !t.samples.is_empty() && (t.video || t.hdlr.get(16..20) == Some(b"soun")));
    if all.iter().flat_map(|t| &t.samples).any(|s| s.offset + u64::from(s.size) > len) {
        return Err("the video file is damaged".into());
    }

    // Display time in seconds of every sample.
    let times = |t: &Track| {
        let mut at = 0i64;
        t.samples
            .iter()
            .map(|s| {
                let shown = at + i64::from(s.shift) - t.skip;
                at += i64::from(s.duration);
                shown as f64 / f64::from(t.timescale)
            })
            .collect::<Vec<f64>>()
    };
    let video = all.iter().find(|t| t.video).ok_or("the file has no video")?;
    let video_times = times(video);
    let start = video.samples.iter().zip(&video_times).filter(|(s, at)| s.key && **at <= from_s.max(0.0) + 0.001).map(|(_, at)| *at).next_back().unwrap_or(0.0);
    let end = to_s.min(video_times.iter().copied().fold(0.0, f64::max) + 1.0);
    if end - start < 0.2 {
        return Err("the clip is too short".into());
    }
    for t in &mut all {
        let shown = times(t);
        let first = if t.video {
            t.samples.iter().zip(&shown).position(|(s, at)| s.key && *at >= start - 0.001)
        } else {
            shown.iter().position(|at| *at >= start - 0.001)
        };
        let Some(first) = first else {
            t.samples.clear();
            continue;
        };
        let last = shown.iter().rposition(|at| *at < end).map_or(first, |i| (i + 1).max(first));
        let picked = &t.samples[first..last];
        let earliest = {
            let mut at = 0i64;
            picked.iter().map(|s| { let v = at + i64::from(s.shift); at += i64::from(s.duration); v }).min().unwrap_or(0)
        };
        // Sound rarely starts exactly with the picture: the gap stays, or the two drift apart.
        let gap = ((shown[first] - start) * f64::from(t.timescale)).round() as i64;
        t.skip = if t.video { earliest } else { -gap };
        t.samples = picked.to_vec();
    }
    all.retain(|t| !t.samples.is_empty());

    // Half a second of each track after the other, as players expect it.
    let mut order: Vec<(f64, usize, usize)> = Vec::new();
    for (ti, t) in all.iter().enumerate() {
        let mut at = 0u64;
        for (si, s) in t.samples.iter().enumerate() {
            order.push(((at as f64 / f64::from(t.timescale) * 2.0).floor(), ti, si));
            at += u64::from(s.duration);
        }
    }
    order.sort_by(|a, b| a.0.total_cmp(&b.0).then((a.1, a.2).cmp(&(b.1, b.2))));
    let sources: Vec<(u64, u32)> = order.iter().map(|(_, t, s)| (all[*t].samples[*s].offset, all[*t].samples[*s].size)).collect();
    // The table comes first in the file, and its length does not depend on the offsets in it.
    let place = |all: &mut Vec<Track>, mut at: u64| {
        for (_, t, s) in &order {
            all[*t].samples[*s].offset = at;
            at += u64::from(all[*t].samples[*s].size);
        }
    };
    place(&mut all, 0);
    let head = ftyp.len() as u64 + build_moov(moov, &all)?.len() as u64 + 16;
    place(&mut all, head);
    let table = build_moov(moov, &all)?;
    let data: u64 = sources.iter().map(|(_, size)| u64::from(*size)).sum();

    let mut out = io::BufWriter::with_capacity(1 << 20, File::create_new(target).map_err(text)?);
    let mut input = BufReader::with_capacity(1 << 20, file);
    let copy = (|| -> io::Result<()> {
        out.write_all(&ftyp)?;
        out.write_all(&table)?;
        out.write_all(&1u32.to_be_bytes())?;
        out.write_all(b"mdat")?;
        out.write_all(&(data + 16).to_be_bytes())?;
        let mut buffer = Vec::new();
        for (offset, size) in sources {
            let here = input.stream_position()?;
            input.seek_relative(offset as i64 - here as i64)?;
            buffer.resize(size as usize, 0);
            input.read_exact(&mut buffer)?;
            out.write_all(&buffer)?;
        }
        out.flush()
    })();
    if let Err(e) = copy {
        drop(out);
        let _ = std::fs::remove_file(target);
        return Err(e.to_string());
    }
    Ok((start, end))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn u32s(values: &[u32]) -> Vec<u8> {
        values.iter().flat_map(|v| v.to_be_bytes()).collect()
    }

    /// A header box of version 0 with the id or timescale at its place.
    fn header(kind: &[u8; 4], len: usize, fields: &[(usize, u32)]) -> Vec<u8> {
        let mut content = vec![0; len];
        fields.iter().for_each(|(at, v)| content[*at..at + 4].copy_from_slice(&v.to_be_bytes()));
        boxed(kind, &[&content])
    }

    fn trak(id: u32, handler: &[u8; 4], timescale: u32) -> Vec<u8> {
        let hdlr = boxed(b"hdlr", &[&[0; 8], handler, &[0; 13]]);
        let minf = boxed(b"minf", &[&boxed(b"vmhd", &[&[0; 12]]), &boxed(b"dinf", &[]), &boxed(b"stbl", &[&boxed(b"stsd", &[&[0; 8]])])]);
        boxed(b"trak", &[&header(b"tkhd", 84, &[(12, id)]), &boxed(b"mdia", &[&header(b"mdhd", 24, &[(12, timescale)]), &hdlr, &minf])])
    }

    /// The bytes of sample `n`: easy to recognise, and every one of another length.
    fn sample(track: u32, n: u32) -> Vec<u8> {
        vec![(track * 100 + n) as u8; 10 + n as usize]
    }

    /// A recording as Media Foundation writes it: one fragment per second, ten pictures (the first of
    /// every second fragment is a full one) and four pieces of sound each.
    fn fragmented(seconds: u32) -> Vec<u8> {
        let trex = |id| boxed(b"trex", &[&u32s(&[0, id, 1, 0, 0, 0])]);
        let moov = boxed(b"moov", &[&header(b"mvhd", 100, &[(12, 1000)]), &trak(1, b"vide", 1000), &trak(2, b"soun", 800), &boxed(b"mvex", &[&trex(1), &trex(2)])]);
        let mut out = [boxed(b"ftyp", &[b"isom"]), moov].concat();
        for s in 0..seconds {
            let traf = |id: u32, per: u32, ticks: u32, offset: u32| {
                let rows: Vec<u8> = (0..per)
                    .flat_map(|i| {
                        let key = id == 2 || (i == 0 && s % 2 == 0);
                        u32s(&[ticks, sample(id, s * per + i).len() as u32, if key { 0 } else { NON_KEY }])
                    })
                    .collect();
                boxed(b"traf", &[&boxed(b"tfhd", &[&u32s(&[0x2_0000, id])]), &boxed(b"tfdt", &[&u32s(&[0, s * per * ticks])]), &boxed(b"trun", &[&u32s(&[0x701, per, offset]), &rows])])
            };
            let video: Vec<u8> = (0..10).flat_map(|i| sample(1, s * 10 + i)).collect();
            let sound: Vec<u8> = (0..4).flat_map(|i| sample(2, s * 4 + i)).collect();
            let moof = |at: u32| boxed(b"moof", &[&traf(1, 10, 100, at), &traf(2, 4, 200, at + video.len() as u32)]);
            let data_at = moof(0).len() as u32 + 8;
            out.extend(moof(data_at));
            out.extend(boxed(b"mdat", &[&video, &sound]));
        }
        out
    }

    fn file(name: &str, content: &[u8]) -> PathBuf {
        let path = std::env::temp_dir().join(format!("deadlock-stats-{}-{name}.mp4", std::process::id()));
        std::fs::write(&path, content).unwrap();
        path
    }

    /// The samples of a finished file, as (bytes, full picture).
    fn read(path: &Path, track: usize) -> Vec<(Vec<u8>, bool)> {
        let mut f = File::open(path).unwrap();
        let (boxes, _) = top_level(&mut f).unwrap();
        let moov = read_box(&mut f, *boxes.iter().find(|b| b.kind == *b"moov").unwrap()).unwrap();
        let trak = children(&moov[8..]).into_iter().filter(|c| c.0 == *b"trak").nth(track).unwrap().2.to_vec();
        let samples = read_samples(need(&trak, &[b"mdia", b"minf", b"stbl"]).unwrap(), track == 0).unwrap();
        let all = std::fs::read(path).unwrap();
        samples.iter().map(|s| (all[s.offset as usize..][..s.size as usize].to_vec(), s.key)).collect()
    }

    #[test]
    fn a_recording_becomes_a_regular_file() {
        let path = file("finalize", &fragmented(6));
        assert_eq!(finalize(&path), Ok(6.0));
        let pictures = read(&path, 0);
        assert_eq!(pictures.len(), 60);
        assert!(pictures.iter().enumerate().all(|(i, (bytes, key))| *bytes == sample(1, i as u32) && *key == (i % 20 == 0)));
        assert_eq!(read(&path, 1).into_iter().map(|s| s.0).collect::<Vec<_>>(), (0..24).map(|i| sample(2, i)).collect::<Vec<_>>());
        // Again: nothing changes.
        let before = std::fs::read(&path).unwrap();
        assert_eq!(finalize(&path), Ok(6.0));
        assert_eq!(std::fs::read(&path).unwrap(), before);
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn a_recording_cut_short_keeps_what_was_written() {
        let whole = fragmented(6);
        // Torn off in the middle of the last second's data.
        let path = file("torn", &whole[..whole.len() - 200]);
        let seconds = finalize(&path).unwrap();
        assert!((5.0..6.0).contains(&seconds), "{seconds}");
        assert!(read(&path, 0).len() >= 50);
        // The finishing itself was interrupted: the new table is there, half of it, but not in use.
        std::fs::write(&path, [&whole[..], &boxed(b"moov", &[&[1; 400]])[..200]].concat()).unwrap();
        assert_eq!(finalize(&path), Ok(6.0));
        assert_eq!(read(&path, 0).len(), 60);
        std::fs::write(&path, b"nothing").unwrap();
        assert!(finalize(&path).is_err());
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn a_clip_starts_at_a_full_picture_and_keeps_the_sound_in_step() {
        let path = file("source", &fragmented(8));
        finalize(&path).unwrap();
        let target = path.with_extension("clip.mp4");
        std::fs::remove_file(&target).ok();
        assert_eq!(cut(&path, &target, 3.5, 5.0), Ok((2.0, 5.0)));
        let pictures = read(&target, 0);
        assert_eq!((pictures.len(), &pictures[0]), (30, &(sample(1, 20), true)));
        assert_eq!(read(&target, 1).first().map(|s| s.0.clone()), Some(sample(2, 8)));
        assert_eq!(info(&target), Ok(3.0));
        // A file that is there is never replaced.
        assert!(cut(&path, &target, 3.5, 5.0).is_err());
        assert!(cut(&path, &path.with_extension("short.mp4"), 3.0, 1.0).is_err());
        [path, target].iter().for_each(|p| drop(std::fs::remove_file(p)));
    }
}
