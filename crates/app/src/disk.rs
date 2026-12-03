//! The document's file as it lies on disk, which others may write too: a pull, a sync, another
//! program. The window works with `\n` between lines; the file keeps the line endings it had, so
//! that a save changes the lines the author changed and no others. And a save never writes over
//! what someone else put there since the file was last read.

use crate::Session;
use serde::Serialize;

/// A text with `\n` between its lines, whatever stood there: what the window works with.
pub(crate) fn lf(text: &str) -> String {
    if text.contains('\r') {
        text.replace("\r\n", "\n").replace('\r', "\n")
    } else {
        text.to_string()
    }
}

/// The lines of a text, each with the ending it has; the last has none, and may be empty.
fn lines(text: &str) -> Vec<(&str, &str)> {
    let mut found = Vec::new();
    let mut rest = text;
    while let Some(at) = rest.find(['\n', '\r']) {
        let ending = if rest[at..].starts_with("\r\n") { "\r\n" } else { &rest[at..at + 1] };
        found.push((&rest[..at], ending));
        rest = &rest[at + ending.len()..];
    }
    found.push((rest, ""));
    found
}

/// `edited`, which has `\n` between its lines, with the line endings of `original`: a line that
/// stands as it stood, before or after what was changed, keeps its own ending; the others get the
/// one most lines of the file have.
pub(crate) fn with_endings(original: &str, edited: &str) -> String {
    // nothing to bring back; or the text comes with endings of its own, which are then meant
    if !original.contains('\r') || edited.contains('\r') {
        return edited.to_string();
    }
    let was = lines(original);
    let now: Vec<&str> = edited.split('\n').collect();
    let count = |ending: &str| was.iter().filter(|line| line.1 == ending).count();
    let usual = ["\r\n", "\n", "\r"].into_iter().max_by_key(|ending| count(ending)).unwrap_or("\n");
    let most = was.len().min(now.len());
    let head = (0..most).take_while(|&i| was[i].0 == now[i]).count();
    let tail = (0..most - head).take_while(|&i| was[was.len() - 1 - i].0 == now[now.len() - 1 - i]).count();
    let mut out = String::with_capacity(original.len().max(edited.len()) + 16);
    for (at, line) in now.iter().enumerate() {
        out.push_str(line);
        if at + 1 == now.len() {
            break;
        }
        let same = if at < head {
            Some(at)
        } else if at >= now.len() - tail {
            Some(was.len() - (now.len() - at))
        } else {
            None
        };
        out.push_str(same.map(|line| was[line].1).filter(|ending| !ending.is_empty()).unwrap_or(usual));
    }
    out
}

/// Why a file that is not UTF-8 is not opened: read loosely, a save would change every special character in it.
pub(crate) fn unreadable(path: &str, e: &std::io::Error) -> String {
    if e.kind() == std::io::ErrorKind::InvalidData {
        format!("{path} is not saved as UTF-8 text, so the editor does not open it: a save would change every special character in it. Save it as UTF-8 in the program it comes from, then open it again.")
    } else {
        format!("{path} could not be opened: {e}")
    }
}

/// The document's file, compared with what the editor last read from it or wrote to it.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", tag = "state")]
pub enum OnDisk {
    Same,
    /// Someone else wrote the file: its text now, with `\n` between the lines.
    Changed {
        text: String,
    },
    /// The file is not there; the next save writes it again.
    Gone,
}

impl Session {
    /// Whether the document's file is still what the editor last read or wrote.
    pub fn on_disk(&self) -> Result<OnDisk, String> {
        let disk = self.disk.lock().unwrap();
        match self.workspace.host.read(&self.workspace.sidecar.document) {
            Ok(now) if now == *disk => Ok(OnDisk::Same),
            Ok(now) => Ok(OnDisk::Changed { text: lf(&now) }),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(OnDisk::Gone),
            Err(e) => Err(format!("The document's file was changed outside the editor and can no longer be read: {e}")),
        }
    }

    /// Takes the file as it is on disk now for the document: what a pull or another program wrote.
    /// `unsaved` is the window's text where the author had changes that are not saved: it is kept
    /// as a saved state first, whatever the author set, so that taking the file's text can be taken back.
    /// Returns the document's text, with `\n` between the lines.
    pub fn reload(&self, unsaved: Option<&str>) -> Result<String, String> {
        let (host, sidecar) = (self.workspace.host.as_ref(), &self.workspace.sidecar);
        let raw = host.read(&sidecar.document).map_err(|e| unreadable(&sidecar.document, &e))?;
        if let Some(unsaved) = unsaved {
            self.keep_aside(unsaved).map_err(|e| format!("Your text could not be kept as a saved state, so nothing was changed: {e}"))?;
        }
        let text = lf(&raw);
        *self.disk.lock().unwrap() = raw.clone();
        *self.saved.lock().unwrap() = text.clone();
        if sidecar.info(host).is_some() {
            sidecar.ensure(host, &raw).map_err(|e| e.to_string())?;
        }
        // live review: what someone else wrote is not something the author just wrote
        let mut live = self.live.lock().unwrap();
        if live.baseline.is_some() {
            live.baseline = Some(text.clone());
        }
        Ok(text)
    }

    /// The author keeps the window's text although the file was changed outside: the file as it
    /// is now counts as seen, and the next save writes over it.
    pub fn keep_mine(&self) -> Result<(), String> {
        let mut disk = self.disk.lock().unwrap();
        match self.workspace.host.read(&self.workspace.sidecar.document) {
            Ok(now) => *disk = now,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("The document's file can no longer be read: {e}")),
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_without_carriage_returns_is_written_as_it_is_typed() {
        assert_eq!(with_endings("a\nb\n", "a\nc\nb\n"), "a\nc\nb\n");
    }

    #[test]
    fn a_file_of_one_ending_keeps_it_on_every_line() {
        assert_eq!(with_endings("a\r\nb\r\n", "a\nb\n"), "a\r\nb\r\n");
        assert_eq!(with_endings("a\r\nb\r\n", "a\nnew\nb\nlast"), "a\r\nnew\r\nb\r\nlast");
        assert_eq!(with_endings("a\r\nb", "a\nb\n"), "a\r\nb\r\n");
    }

    #[test]
    fn in_a_file_of_mixed_endings_an_untouched_line_keeps_its_own() {
        let original = "one\r\ntwo\nthree\r\nfour\r\nfive\n";
        assert_eq!(with_endings(original, &lf(original)), original);
        // the changed line takes the ending most lines have; those around it keep theirs
        assert_eq!(with_endings(original, "one\ntwo\nTHREE\nadded\nfour\nfive\n"), "one\r\ntwo\nTHREE\r\nadded\r\nfour\r\nfive\n");
        assert_eq!(with_endings(original, "two\nthree\nfour\nfive\n"), "two\nthree\r\nfour\r\nfive\n");
    }

    #[test]
    fn a_mark_of_byte_order_and_old_endings_come_through() {
        let original = "\u{feff}a\rb\r";
        assert_eq!(lf(original), "\u{feff}a\nb\n");
        assert_eq!(with_endings(original, &lf(original)), original);
    }

    #[test]
    fn a_text_that_brings_its_own_endings_is_written_with_them() {
        assert_eq!(with_endings("a\r\nb\r\n", "a\r\nb\n"), "a\r\nb\n");
    }
}
