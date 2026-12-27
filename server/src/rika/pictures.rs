//! `GET /api/rika/pictures/<32 hex>.png|jpg`: a picture sent to Rika, from `data/rika-pictures`, where
//! `kitty.core.rika.pictures` keeps it. Rika is always on, so no module has to be.

use std::os::unix::fs::OpenOptionsExt;
use std::io::Read;
use std::path::Path;

use hyper::{Response, StatusCode};

use crate::front::{refuse, send, Body, Front, Refusal};
use crate::target::{parse_target, Target};

const PATH: &str = "/api/rika/pictures/";
/// `pictures.BYTES_MAX`.
const MOST: u64 = 4 * 1024 * 1024;

/// The content type of a picture's name; None when it names none.
fn kind(name: &str) -> Option<&'static str> {
    let (stem, end) = name.split_once('.')?;
    let kind = match end {
        "png" => "image/png",
        "jpg" => "image/jpeg",
        _ => return None,
    };
    crate::notes::is_attachment_id(stem).then_some(kind)
}

/// The file's bytes; a link, a folder or anything larger than a picture is not one.
fn read(data_dir: &Path, name: &str) -> Option<Vec<u8>> {
    let folder = data_dir.join("rika-pictures");
    if std::fs::symlink_metadata(&folder).ok()?.file_type().is_symlink() {
        return None;
    }
    let mut file = std::fs::OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW).open(folder.join(name)).ok()?;
    let meta = file.metadata().ok()?;
    if !meta.is_file() || meta.len() > MOST {
        return None;
    }
    let mut data = Vec::with_capacity(meta.len() as usize);
    file.read_to_end(&mut data).ok()?;
    Some(data)
}

pub fn route(front: &Front, target: &Target, forward_target: &str, head: bool, other: bool) -> Option<Result<Response<Body>, Refusal>> {
    let name = target.path.strip_prefix(PATH).filter(|_| !other)?;
    let kind = kind(name)?;
    Some((|| {
        if !parse_target(forward_target)?.query.is_empty() {
            return Err(refuse(400, "This route does not accept query parameters"));
        }
        let data = tokio::task::block_in_place(|| read(&front.bootstrap.root().join("data"), name));
        data.map(|data| send(StatusCode::OK, data, kind, head)).ok_or_else(|| refuse(404, "This picture is no longer here"))
    })())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_kept_pictures_name_is_one() {
        let id = "0123456789abcdef0123456789abcdef";
        assert_eq!(kind(&format!("{id}.png")), Some("image/png"));
        assert_eq!(kind(&format!("{id}.jpg")), Some("image/jpeg"));
        for other in ["", id, "x.png", &format!("{id}.svg"), &format!("{id}.png.png"), &format!("../{id}.png"), &format!("{}.png", id.to_uppercase())] {
            assert_eq!(kind(other), None, "{other}");
        }
    }

    #[test]
    fn a_link_is_not_followed() {
        let data = std::env::temp_dir().join(format!("rika-pictures-{}", std::process::id()));
        std::fs::create_dir_all(data.join("rika-pictures")).unwrap();
        std::fs::write(data.join("secret"), b"secret").unwrap();
        std::fs::write(data.join("rika-pictures/a.png"), b"\x89PNG").unwrap();
        std::os::unix::fs::symlink(data.join("secret"), data.join("rika-pictures/b.png")).unwrap();
        let found = (read(&data, "a.png"), read(&data, "b.png"), read(&data, "c.png"));
        std::fs::remove_dir_all(&data).unwrap();
        assert_eq!(found, (Some(b"\x89PNG".to_vec()), None, None));
    }
}
