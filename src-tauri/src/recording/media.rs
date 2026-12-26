//! Hands videos to the page as `recording://<id>`. Only videos in the library can be read this way,
//! and only in pieces, so jumping around in a file of several gigabytes stays quick. `<id>.jpg` is the
//! picture for the list.

use super::library::Library;
use std::io::{Read, Seek, SeekFrom};
use tauri::http::{Request, Response, StatusCode, header};

/// The most a single answer carries; the player asks for the next piece by itself.
const PIECE: u64 = 2 << 20;

pub fn serve(library: &Library, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let id = request.uri().path().trim_matches('/');
    let range = request.headers().get(header::RANGE).and_then(|v| v.to_str().ok());
    let answer = (|| -> Result<Response<Vec<u8>>, String> {
        if let Some(id) = id.strip_suffix(".jpg") {
            let picture = std::fs::read(library.picture(id)?).map_err(|e| e.to_string())?;
            return Response::builder().header(header::CONTENT_TYPE, "image/jpeg").body(picture).map_err(|e| e.to_string());
        }
        let video = library.get(id)?;
        let mut file = std::fs::File::open(&video.file).map_err(|e| e.to_string())?;
        let len = file.metadata().map_err(|e| e.to_string())?.len();
        library.watching(id);
        // The page may read the pixels: it takes the picture for the list from the video.
        let builder = Response::builder()
            .header(header::CONTENT_TYPE, "video/mp4")
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");
        let Some((from, to)) = piece(range, len) else {
            return builder.status(StatusCode::RANGE_NOT_SATISFIABLE).header(header::CONTENT_RANGE, format!("bytes */{len}")).body(Vec::new()).map_err(|e| e.to_string());
        };
        let mut data = vec![0; (to - from + 1) as usize];
        file.seek(SeekFrom::Start(from)).and_then(|_| file.read_exact(&mut data)).map_err(|e| e.to_string())?;
        builder
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_RANGE, format!("bytes {from}-{to}/{len}"))
            .body(data)
            .map_err(|e| e.to_string())
    })();
    answer.unwrap_or_else(|e| {
        crate::log_line(format_args!("[recording] video {id} not served: {e}"));
        let mut response = Response::new(Vec::new());
        *response.status_mut() = StatusCode::NOT_FOUND;
        response
    })
}

/// First and last byte to send for a range header; without one, the start of the file.
fn piece(range: Option<&str>, len: u64) -> Option<(u64, u64)> {
    let last = len.checked_sub(1)?;
    let (from, to) = match range.and_then(|r| r.strip_prefix("bytes=")).and_then(|r| r.split(',').next()?.split_once('-')) {
        None => (0, last),
        Some(("", tail)) => (len.saturating_sub(tail.trim().parse().ok()?), last),
        Some((from, "")) => (from.trim().parse().ok()?, last),
        Some((from, to)) => (from.trim().parse().ok()?, to.trim().parse::<u64>().ok()?.min(last)),
    };
    (from <= to).then(|| (from, to.min(from + PIECE - 1)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pieces_stay_inside_the_file() {
        assert_eq!(piece(None, 100), Some((0, 99)));
        assert_eq!(piece(Some("bytes=10-19"), 100), Some((10, 19)));
        assert_eq!(piece(Some("bytes=90-"), 100), Some((90, 99)));
        assert_eq!(piece(Some("bytes=-5"), 100), Some((95, 99)));
        assert_eq!(piece(Some("bytes=50-500"), 100), Some((50, 99)));
        assert_eq!(piece(Some("bytes=0-"), 10 << 30), Some((0, PIECE - 1)));
        assert_eq!(piece(Some("bytes=100-"), 100), None);
        assert_eq!(piece(Some("bytes=0-"), 0), None);
    }
}
