//! The document's file belongs to others too: a pull, a sync, another program. A save changes
//! the lines the author changed and no other byte, and never writes over what came from outside.

use queskat_app::disk::OnDisk;
use queskat_app::{make_backend, BackendSettings, Session};
use queskat_core::host::{Host, MemoryHost};
use queskat_core::review::LiveOutcome;
use serde_json::json;
use std::sync::Arc;

const DOCUMENT: &str = "/work/paper.tex";
const STATES: &str = "/work/.queskat/paper.tex/states";

/// Files in memory under one spelling of a path (see `states.rs`).
struct Memory(MemoryHost);

impl std::ops::Deref for Memory {
    type Target = MemoryHost;
    fn deref(&self) -> &MemoryHost {
        &self.0
    }
}

fn one(path: &str) -> String {
    path.replace('\\', "/")
}

impl Host for Memory {
    fn read(&self, path: &str) -> std::io::Result<String> {
        self.0.read(&one(path))
    }
    fn write(&self, path: &str, text: &str) -> std::io::Result<()> {
        self.0.write(&one(path), text)
    }
    fn append(&self, path: &str, text: &str) -> std::io::Result<()> {
        self.0.append(&one(path), text)
    }
    fn remove(&self, path: &str) -> std::io::Result<()> {
        self.0.remove(&one(path))
    }
    fn exists(&self, path: &str) -> bool {
        self.0.exists(&one(path))
    }
    fn list(&self, path: &str) -> std::io::Result<Vec<String>> {
        self.0.list(&one(path))
    }
    fn folders(&self, path: &str) -> std::io::Result<Vec<String>> {
        self.0.folders(&one(path))
    }
    fn rename(&self, from: &str, to: &str) -> std::io::Result<()> {
        self.0.rename(&one(from), &one(to))
    }
    fn now(&self) -> String {
        self.0.now()
    }
    fn new_id(&self) -> String {
        self.0.new_id()
    }
}

fn opened(text: &str) -> (Arc<Memory>, Session, String) {
    let host = Arc::new(Memory(MemoryHost::default()));
    host.write(DOCUMENT, text).unwrap();
    let (session, opened) = Session::open(host.clone(), DOCUMENT).unwrap();
    (host, session, opened.text)
}

fn on_disk(host: &Memory) -> String {
    host.read(DOCUMENT).unwrap()
}

#[test]
fn a_file_with_windows_line_endings_keeps_them_and_a_save_changes_only_the_line_that_was_edited() {
    let (host, session, text) = opened("\\section{One}\r\n\r\nFirst line.\r\nSecond line.\r\n");
    // the window works with plain line breaks
    assert_eq!(text, "\\section{One}\n\nFirst line.\nSecond line.\n");
    // saved as it was opened: not one byte is another
    session.save(&text).unwrap();
    assert_eq!(on_disk(&host), "\\section{One}\r\n\r\nFirst line.\r\nSecond line.\r\n");
    session.save("\\section{One}\n\nFirst line, edited.\nA new line.\nSecond line.\n").unwrap();
    assert_eq!(on_disk(&host), "\\section{One}\r\n\r\nFirst line, edited.\r\nA new line.\r\nSecond line.\r\n");
    // and again from what was just written
    session.save("\\section{One}\n\nFirst line, edited.\nSecond line.\n").unwrap();
    assert_eq!(on_disk(&host), "\\section{One}\r\n\r\nFirst line, edited.\r\nSecond line.\r\n");
}

#[test]
fn mixed_line_endings_and_a_mark_of_byte_order_come_through_a_save() {
    let original = "\u{feff}one\r\ntwo\nthree\r\nfour\r\n";
    let (host, session, text) = opened(original);
    session.save(&text).unwrap();
    assert_eq!(on_disk(&host), original);
    session.save(&text.replace("three", "THREE")).unwrap();
    assert_eq!(on_disk(&host), "\u{feff}one\r\ntwo\nTHREE\r\nfour\r\n");
}

#[test]
fn a_file_with_plain_line_endings_is_written_as_it_is_typed() {
    let (host, session, _) = opened("one\ntwo\n");
    session.save("one\ntwo\nthree").unwrap();
    assert_eq!(on_disk(&host), "one\ntwo\nthree");
}

#[test]
fn a_save_does_not_write_over_what_was_changed_outside_until_the_author_says_so() {
    let (host, session, _) = opened("one\r\ntwo\r\n");
    assert_eq!(session.on_disk().unwrap(), OnDisk::Same);
    // a pull writes the file
    host.write(DOCUMENT, "one\r\ntwo\r\nfrom a colleague\r\n").unwrap();
    assert_eq!(session.on_disk().unwrap(), OnDisk::Changed { text: "one\ntwo\nfrom a colleague\n".into() });

    let saved = session.save_checked("one\ntwo\nmine\n").unwrap();
    assert!(saved.changed_outside);
    assert!(session.save("one\ntwo\nmine\n").unwrap_err().contains("changed outside the editor"));
    assert_eq!(on_disk(&host), "one\r\ntwo\r\nfrom a colleague\r\n", "nothing was written");

    // "keep mine": the file as it is now counts as seen, and the save goes through
    session.keep_mine().unwrap();
    assert_eq!(session.on_disk().unwrap(), OnDisk::Same);
    assert!(!session.save_checked("one\ntwo\nmine\n").unwrap().changed_outside);
    assert_eq!(on_disk(&host), "one\r\ntwo\r\nmine\r\n");
}

#[test]
fn a_file_that_was_taken_away_is_written_again_by_a_save() {
    let (host, session, _) = opened("one\n");
    host.remove(DOCUMENT).unwrap();
    assert_eq!(session.on_disk().unwrap(), OnDisk::Gone);
    session.save("one\ntwo\n").unwrap();
    assert_eq!(on_disk(&host), "one\ntwo\n");
}

#[test]
fn taking_the_files_text_keeps_the_unsaved_one_as_a_state_and_later_saves_go_through() {
    let (host, session, _) = opened("one\r\ntwo\r\n");
    let states = || host.files().into_iter().filter(|(path, _)| path.starts_with(STATES)).map(|(_, text)| text).collect::<Vec<_>>();
    host.write(DOCUMENT, "one\ntwo\ntheirs\n").unwrap();

    // nothing unsaved in the window: the file's text is taken, and nothing is kept
    assert_eq!(session.reload(None).unwrap(), "one\ntwo\ntheirs\n");
    assert!(states().is_empty());
    assert_eq!(session.on_disk().unwrap(), OnDisk::Same);

    // with unsaved changes, those are kept to go back to, though the author keeps no states
    host.write(DOCUMENT, "one\ntwo\ntheirs again\n").unwrap();
    assert_eq!(session.reload(Some("one\ntwo\nmine, unsaved\n")).unwrap(), "one\ntwo\ntheirs again\n");
    assert_eq!(states(), ["one\ntwo\nmine, unsaved\n"]);

    // the file has plain endings now, and a save writes those
    session.save("one\ntwo\ntheirs again\nand on\n").unwrap();
    assert_eq!(on_disk(&host), "one\ntwo\ntheirs again\nand on\n");
}

#[tokio::test(flavor = "current_thread")]
async fn what_came_from_outside_is_not_reviewed_as_something_the_author_just_wrote() {
    let (host, session, text) = opened("# Walking breaks\n\nWe recruited 48 subjects from two offices.\n");
    session.set_live(true, &["architect".to_string()], &text).unwrap();
    let theirs = format!("{text}\nA colleague added this whole paragraph in another program, and it is theirs to answer for.\n");
    host.write(DOCUMENT, &theirs).unwrap();
    assert_eq!(session.reload(None).unwrap(), theirs);

    // a backend whose script is empty: asked, it would fail the test's expectation below
    let script = std::env::temp_dir().join(format!("queskat-disk-{}.json", std::process::id()));
    std::fs::write(&script, json!({ "replies": [] }).to_string()).unwrap();
    let settings = BackendSettings { backend: format!("fake:{}", script.to_string_lossy()), model: "scripted".into(), base_url: String::new(), max_tokens: 0 };
    let backend = make_backend(&settings, None).unwrap();
    assert_eq!(session.live_review(backend.as_ref(), "scripted", &theirs).await.unwrap(), LiveOutcome::Unchanged);
    let _ = std::fs::remove_file(script);
}

#[test]
fn a_file_that_is_not_utf8_is_refused_in_words_and_left_as_it_is() {
    let folder = std::env::temp_dir().join(format!("queskat-disk-latin1-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    let path = folder.join("paper.tex");
    // "Größe" in Latin-1
    let bytes = b"Gr\xf6\xdfe\n";
    std::fs::write(&path, bytes).unwrap();
    let error = Session::open(Arc::new(queskat_core::host::DiskHost), &path.to_string_lossy()).err().unwrap();
    assert!(error.contains("is not saved as UTF-8 text"), "{error}");
    assert_eq!(std::fs::read(&path).unwrap(), bytes);
    let _ = std::fs::remove_dir_all(folder);
}
