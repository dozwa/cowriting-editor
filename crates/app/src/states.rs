//! Saved states of a document: its text as it was at earlier saves, to go back to.
//!
//! They are kept only where the author switched that on, as whole copies in the document's
//! `.queskat` folder under `states/`, named by their moment, and the oldest beyond the number the
//! author set are removed. Going back writes the document and adds one line to the AI log
//! (`RestoreEntry`): the log is never cut, and what it holds from after the state is set aside by
//! everything that reads it (`queskat_core::log::in_force`). The text as it was before going
//! back is kept as one more state, so going back can itself be taken back.

use crate::Session;
use queskat_core::host::Host;
use queskat_core::types::{LogEntry, RestoreEntry};
use queskat_core::words::{count_text_words, Format};
use serde::Serialize;
use std::sync::atomic::Ordering;

/// One state is kept in this many seconds at most: saving by itself every few seconds must not
/// make "the last ten states" mean "the last minute".
pub const APART_SECONDS: i64 = 300;

/// One saved state as the window lists it.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SavedState {
    /// The state's file, without `.md`.
    pub id: String,
    /// When it was saved.
    pub ts: String,
    pub words: usize,
}

/// What going back did.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Restored {
    /// The document as it is now.
    pub text: String,
    /// The questions to the AI that no longer count, because they were asked after the state.
    pub set_aside: usize,
}

/// A moment as a file's name: no character a file system refuses.
fn id_of(ts: &str) -> String {
    ts.replace([':', '.'], "-")
}

/// The moment a state's name stands for; None for a file that is no state.
fn ts_of(id: &str) -> Option<String> {
    let shape = "0000-00-00T00-00-00-000Z";
    let fits = id.len() == shape.len() && id.chars().zip(shape.chars()).all(|(have, want)| if want == '0' { have.is_ascii_digit() } else { have == want });
    fits.then(|| format!("{}:{}:{}.{}", &id[..13], &id[14..16], &id[17..19], &id[20..]))
}

/// Seconds since 1970 of a moment as the log writes it.
fn seconds(ts: &str) -> Option<i64> {
    let number = |from: usize, to: usize| ts.get(from..to)?.parse::<i64>().ok();
    let (year, month, day) = (number(0, 4)?, number(5, 7)?, number(8, 10)?);
    // days since 1970-01-01 from a civil date (Howard Hinnant's algorithm, as `iso_utc` has it the other way)
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let yoe = year.rem_euclid(400);
    let doy = (153 * (if month > 2 { month - 3 } else { month + 9 }) + 2) / 5 + day - 1;
    let days = era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468;
    Some(days * 86_400 + number(11, 13)? * 3600 + number(14, 16)? * 60 + number(17, 19)?)
}

/// The states in a folder, oldest first: name and moment.
fn kept(host: &dyn Host, folder: &str) -> Vec<(String, String)> {
    let mut found: Vec<(String, String)> =
        host.list(folder).unwrap_or_default().iter().filter_map(|name| name.strip_suffix(".md")).filter_map(|id| Some((id.to_string(), ts_of(id)?))).collect();
    found.sort();
    found
}

/// Keeps `text` as a state. Where `always` is not set, it is not kept when it is the newest one's
/// text already, or when the newest one is younger than `APART_SECONDS`. With a `limit`, the oldest beyond it go.
fn keep(host: &dyn Host, folder: &str, text: &str, limit: Option<usize>, always: bool) -> std::io::Result<()> {
    let states = kept(host, folder);
    let now = host.now();
    if let Some((newest, saved_at)) = states.last().filter(|_| !always) {
        let is_young = seconds(&now).zip(seconds(saved_at)).is_some_and(|(now, then)| now - then < APART_SECONDS);
        if is_young || host.read(&format!("{folder}/{newest}.md")).is_ok_and(|was| was == text) {
            return Ok(());
        }
    }
    host.write(&format!("{folder}/{}.md", id_of(&now)), text)?;
    if let Some(limit) = limit {
        let all = kept(host, folder);
        for (id, _) in all.iter().take(all.len().saturating_sub(limit.max(1))) {
            host.remove(&format!("{folder}/{id}.md"))?;
        }
    }
    Ok(())
}

impl Session {
    fn states_folder(&self) -> String {
        format!("{}/states", self.workspace.sidecar.dir())
    }

    /// How many saved states the author wants kept for a document; 0 for none. Holds from the next save on.
    pub fn set_kept_states(&self, number: u32) {
        self.kept_states.store(number, Ordering::Relaxed);
    }

    /// What a save does for the states: nothing where the author keeps none.
    pub(crate) fn keep_state(&self, text: &str) -> Result<(), String> {
        let number = self.kept_states.load(Ordering::Relaxed) as usize;
        if number == 0 {
            return Ok(());
        }
        keep(self.workspace.host.as_ref(), &self.states_folder(), text, Some(number), false)
            .map_err(|e| format!("The document is saved, but its state could not be kept to go back to: {e}"))
    }

    /// Keeps a text the author is about to give up as one more state, whatever the author set.
    pub(crate) fn keep_aside(&self, text: &str) -> std::io::Result<()> {
        let limit = Some(self.kept_states.load(Ordering::Relaxed) as usize).filter(|number| *number > 0);
        keep(self.workspace.host.as_ref(), &self.states_folder(), text, limit, true)
    }

    /// How many states there are to go back to.
    pub fn saved_state_count(&self) -> usize {
        kept(self.workspace.host.as_ref(), &self.states_folder()).len()
    }

    /// The saved states, newest first.
    pub fn saved_states(&self) -> Vec<SavedState> {
        let (host, folder) = (self.workspace.host.as_ref(), self.states_folder());
        let words = |id: &str| host.read(&format!("{folder}/{id}.md")).map_or(0, |text| count_text_words(&text, Format::Markdown));
        kept(host, &folder).into_iter().rev().map(|(id, ts)| SavedState { words: words(&id), id, ts }).collect()
    }

    /// The text of one saved state, to compare with the present one.
    pub fn saved_state(&self, id: &str) -> Result<String, String> {
        // only a name from the list is read: what the window sends is never a path
        let folder = self.states_folder();
        if !kept(self.workspace.host.as_ref(), &folder).iter().any(|(known, _)| known == id) {
            return Err("That saved state is no longer there.".into());
        }
        self.workspace.host.read(&format!("{folder}/{id}.md")).map_err(|e| format!("The saved state could not be read: {e}"))
    }

    /// Sets the document back to a saved state. `present` is the text in the window, saved or not:
    /// it is kept as one more state first, whatever the author set, so that going back can be
    /// taken back. The log gets one line that says so and loses none.
    pub fn restore_state(&self, id: &str, present: &str) -> Result<Restored, String> {
        let host = self.workspace.host.as_ref();
        let text = self.saved_state(id)?;
        let to = ts_of(id).ok_or("That is no saved state.")?;
        // going back is for a text that went wrong: with nothing to bring back it would only take questions out of the count
        if text == present {
            return Err("That saved state is the text as it is now: there is nothing to go back to.".into());
        }
        // kept even where it is the newest state's text already: its moment is what taking this back sets the log to
        let limit = Some(self.kept_states.load(Ordering::Relaxed) as usize).filter(|number| *number > 0);
        keep(host, &self.states_folder(), present, limit, true).map_err(|e| format!("The present text could not be kept, so nothing was changed: {e}"))?;
        let questions = |entries: &[LogEntry]| entries.iter().filter(|e| matches!(e, LogEntry::Prompt(_))).count();
        let all = self.workspace.log.read_all().map_err(|e| e.to_string())?;
        let before = questions(&self.workspace.log.read().map_err(|e| e.to_string())?);
        // a document that never asked the AI has no log, and gets none for this
        if !all.is_empty() {
            let entry =
                RestoreEntry { id: host.new_id(), ts: host.now(), session: self.workspace.session.clone(), paper: self.workspace.sidecar.name.clone(), to, ..Default::default() };
            self.workspace.log.append(&LogEntry::Restore(entry)).map_err(|e| format!("The AI log could not be written, so nothing was changed: {e}"))?;
        }
        // the file keeps its line endings, as with a save
        let written = crate::disk::with_endings(&self.disk.lock().unwrap(), &text);
        host.write(&self.workspace.sidecar.document, &written).map_err(|e| format!("The document could not be written: {e}"))?;
        *self.disk.lock().unwrap() = written.clone();
        *self.saved.lock().unwrap() = text.clone();
        if self.workspace.sidecar.info(host).is_some() {
            self.workspace.sidecar.ensure(host, &written).map_err(|e| e.to_string())?;
        }
        // live review: the text gone back to is not something the author just wrote
        let mut live = self.live.lock().unwrap();
        if live.baseline.is_some() {
            live.baseline = Some(text.clone());
        }
        drop(live);
        let after = questions(&self.workspace.log.read().map_err(|e| e.to_string())?);
        Ok(Restored { text, set_aside: before.saturating_sub(after) })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_states_name_is_its_moment_and_nothing_else_is_a_state() {
        let ts = "2026-11-29T10:15:00.123Z";
        assert_eq!(id_of(ts), "2026-11-29T10-15-00-123Z");
        assert_eq!(ts_of(&id_of(ts)).as_deref(), Some(ts));
        for other in ["notes", "../../thesis", "2026-11-29T10-15-00-123", "2026-11-29T10:15:00.123Z", "2026-11-29T10-15-00-12xZ"] {
            assert_eq!(ts_of(other), None, "{other}");
        }
    }

    #[test]
    fn moments_are_counted_in_seconds_across_days_and_years() {
        assert_eq!(seconds("1970-01-01T00:00:00.000Z"), Some(0));
        assert_eq!(seconds("2026-11-29T10:15:00.123Z"), Some(1_795_947_300));
        assert_eq!(seconds("2027-01-01T00:00:10.000Z").unwrap() - seconds("2026-12-31T23:59:50.000Z").unwrap(), 20);
        assert_eq!(seconds("2028-03-01T00:00:00.000Z").unwrap() - seconds("2028-02-28T00:00:00.000Z").unwrap(), 2 * 86_400);
        assert_eq!(seconds("soon"), None);
    }
}
