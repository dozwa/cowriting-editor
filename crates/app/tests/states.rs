//! Saved states of a document: kept where the author wants them, gone back to with the record of
//! AI use, and never by cutting the log.

use cowriting_app::{make_backend, BackendSettings, ExportOptions, Session};
use cowriting_core::host::{Host, MemoryHost};
use cowriting_core::turn::Ask;
use serde_json::json;
use std::sync::Arc;

const DOCUMENT: &str = "/work/thesis.md";
const STATES: &str = "/work/.cowriting/thesis.md/states";
const TEXT: &str = "# Walking breaks\n\nWe recruited 48 subjects from two offices.\n";
const SENTENCE: &str = "Participants were randomly assigned to the walking or the sitting condition by a colleague who was not involved in data collection.";

/// Files in memory with a clock the test sets, under one spelling of a path: on Windows the editor
/// names a document with backslashes and what lies beside it with slashes, which a disk takes as one place.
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

fn opened() -> (Arc<Memory>, Session) {
    let host = Arc::new(Memory(MemoryHost::default()));
    host.write(DOCUMENT, TEXT).unwrap();
    let (session, _) = Session::open(host.clone(), DOCUMENT).unwrap();
    (host, session)
}

fn at(host: &MemoryHost, time: &str) {
    host.set_now(&format!("2026-11-29T{time}:00.000Z"));
}

/// A backend that gives these answers in turn; the script is a real file, which is what the scripted backend reads.
fn scripted(name: &str, answers: &[&str]) -> Box<dyn cowriting_core::backend::Backend> {
    let script = std::env::temp_dir().join(format!("cowriting-states-{name}-{}.json", std::process::id()));
    std::fs::write(&script, json!({ "replies": answers.iter().map(|text| json!({ "text": text })).collect::<Vec<_>>() }).to_string()).unwrap();
    let settings = BackendSettings { backend: format!("fake:{}", script.to_string_lossy()), model: "scripted".into(), base_url: String::new(), max_tokens: 0 };
    make_backend(&settings, None).unwrap()
}

fn ask(text: &str, document: &str) -> Ask {
    Ask { text: text.into(), document_text: document.into(), model: "scripted".into(), ..Default::default() }
}

fn log_lines(host: &MemoryHost) -> Vec<String> {
    host.files().iter().filter(|(path, _)| path.contains("/ai-log/")).flat_map(|(_, text)| text.lines().map(String::from).collect::<Vec<_>>()).collect()
}

#[test]
fn states_are_kept_only_where_the_author_wants_them_as_many_as_they_said_and_not_one_for_every_save() {
    let (host, session) = opened();
    let state_files = || host.files().keys().filter(|path| path.starts_with(STATES)).count();

    // not switched on: a save keeps nothing
    at(&host, "09:00");
    session.save("first\n").unwrap();
    assert_eq!(state_files(), 0);

    session.set_kept_states(3);
    at(&host, "10:00");
    session.save("one two\n").unwrap();
    // saving again within five minutes, as saving by itself does, keeps no further state
    at(&host, "10:02");
    session.save("one two three\n").unwrap();
    assert_eq!(state_files(), 1);
    at(&host, "10:06");
    session.save("one two three four\n").unwrap();
    // the same text once more is no new state
    at(&host, "10:15");
    session.save("one two three four\n").unwrap();
    assert_eq!(session.saved_states().iter().map(|state| (state.ts.as_str(), state.words)).collect::<Vec<_>>(), [("2026-11-29T10:06:00.000Z", 4), ("2026-11-29T10:00:00.000Z", 2)]);

    // beyond the author's number the oldest go
    at(&host, "10:30");
    session.save("five words are in here\n").unwrap();
    at(&host, "10:40");
    session.save("six words are in here now\n").unwrap();
    assert_eq!(session.saved_states().iter().map(|state| state.words).collect::<Vec<_>>(), [6, 5, 4]);
    assert_eq!(session.log_view("").unwrap().saved_states, 3);
    assert_eq!(session.saved_state(&session.saved_states()[2].id).unwrap(), "one two three four\n");

    // switched off again: what is there stays, nothing is added
    session.set_kept_states(0);
    at(&host, "11:00");
    session.save("seven\n").unwrap();
    assert_eq!(state_files(), 3);

    // states alone are no AI log: the document has none, here and where it moves to, and the states go with it
    assert!(!host.files().keys().any(|path| path.ends_with("doc.json") || path.contains("/ai-log/")), "{:?}", host.files().keys());
    session.move_document("/work/drafts/chapter.md", "seven\n").unwrap();
    let files = host.files();
    assert_eq!(files.keys().filter(|path| path.starts_with("/work/drafts/.cowriting/chapter.md/states/")).count(), 3, "{:?}", files.keys());
    assert!(!files.keys().any(|path| path.ends_with("doc.json") || path.starts_with("/work/.cowriting")), "{:?}", files.keys());
}

#[tokio::test(flavor = "current_thread")]
async fn going_back_brings_back_the_text_and_its_record_cuts_nothing_from_the_log_and_can_be_taken_back() {
    let (host, session) = opened();
    session.set_kept_states(10);
    let backend = scripted("back", &["Who are the subjects?", "Say how they were chosen."]);

    // asked once and classified, then the state of 10:00 is saved
    at(&host, "09:50");
    let first = session.ask(backend.as_ref(), ask("Is line 3 clear?", TEXT), &mut |_| {}).await.unwrap();
    session.annotate(&first.id, "adopted", "").unwrap();
    at(&host, "10:00");
    session.save(TEXT).unwrap();

    // an afternoon that went wrong: asked again, classified, the text rewritten and saved
    at(&host, "10:10");
    let second = session.ask(backend.as_ref(), ask("And now?", TEXT), &mut |_| {}).await.unwrap();
    session.annotate(&second.id, "rejected", "").unwrap();
    let worse = format!("{TEXT}\nA paragraph the author regrets.\n");
    at(&host, "10:20");
    session.save(&worse).unwrap();
    assert_eq!(session.log_view(&worse).unwrap().stats.turns, 2);
    let lines_before = log_lines(&host);

    // back to the state of 10:00, from a text that has unsaved changes
    let unsaved = format!("{worse}\nAnd one more line, not saved yet.\n");
    at(&host, "10:30");
    let states = session.saved_states();
    let morning = states.iter().find(|state| state.ts.contains("T10:00")).unwrap();
    let back = session.restore_state(&morning.id, &unsaved).unwrap();
    assert_eq!((back.text.as_str(), back.set_aside), (TEXT, 1));
    assert_eq!(host.read(DOCUMENT).unwrap(), TEXT);

    // the record is that of the morning: one question, classified as it was then
    let view = session.log_view(TEXT).unwrap();
    assert_eq!((view.stats.turns, view.stats.rejected, view.stats.unannotated), (1, 0, 0));
    assert_eq!(view.turns.iter().map(|turn| turn.id.as_str()).collect::<Vec<_>>(), [first.id.as_str()]);
    // the log lost no line and got one that says what happened
    let lines = log_lines(&host);
    assert_eq!(lines[..lines_before.len()], lines_before[..]);
    assert_eq!(lines.len(), lines_before.len() + 1);
    let note: serde_json::Value = serde_json::from_str(lines.last().unwrap()).unwrap();
    assert_eq!((note["type"].as_str(), note["to"].as_str(), note["ts"].as_str()), (Some("restore"), Some("2026-11-29T10:00:00.000Z"), Some("2026-11-29T10:30:00.000Z")));

    // the disclosure counts the one question and says that the document was set back
    let register = session.export(&ExportOptions { language: "en".into(), format: "md".into(), ..Default::default() }).unwrap().register;
    assert!(register.contains("| 1 request, 2026-11-29 |") && register.contains("## Earlier saved states restored"), "{register}");

    // the text as it was, unsaved line and all, is the newest state: going back to it takes the going back back
    let states = session.saved_states();
    assert_eq!(states[0].ts, "2026-11-29T10:30:00.000Z");
    assert_eq!(session.saved_state(&states[0].id).unwrap(), unsaved);
    at(&host, "10:40");
    let again = session.restore_state(&states[0].id, TEXT).unwrap();
    assert_eq!((again.text.as_str(), again.set_aside), (unsaved.as_str(), 0));
    let view = session.log_view(&unsaved).unwrap();
    assert_eq!((view.stats.turns, view.stats.rejected), (2, 1));
    assert_eq!(log_lines(&host).len(), lines_before.len() + 2);
}

#[tokio::test(flavor = "current_thread")]
async fn text_taken_from_an_answer_that_was_set_aside_is_still_found_as_the_ais() {
    let (host, session) = opened();
    session.set_kept_states(10);
    let backend = scripted("aside", &["Who are the subjects?", &format!("[AI-TEXT] {SENTENCE}")]);
    at(&host, "09:50");
    session.ask(backend.as_ref(), ask("Is line 3 clear?", TEXT), &mut |_| {}).await.unwrap();
    at(&host, "10:00");
    session.save(TEXT).unwrap();
    // the author lets the AI write a sentence, then sets the document back to before they asked
    at(&host, "10:05");
    session.ask(backend.as_ref(), ask("Write me a sentence on assignment.", TEXT), &mut |_| {}).await.unwrap();
    at(&host, "10:10");
    let state = session.saved_states()[0].id.clone();
    // not while the text is what it was then: that would only take the question out of the count
    assert!(session.restore_state(&state, TEXT).unwrap_err().contains("nothing to go back to"));
    assert_eq!(session.log_view(TEXT).unwrap().stats.turns, 2);
    assert_eq!(session.restore_state(&state, &format!("{TEXT}\nA line written since.\n")).unwrap().set_aside, 1);
    assert_eq!(session.log_view(TEXT).unwrap().stats.turns, 1);

    // the sentence comes into the text all the same: it is found, and the record has it again
    at(&host, "10:20");
    let with_it = format!("{TEXT}\n{SENTENCE}\n");
    let found = session.report_paste(SENTENCE, 5, &with_it).unwrap();
    assert_eq!(found.len(), 1, "{found:?}");
    // the question is not among those that count, so the entry says itself what was asked and leads to no turn
    assert_eq!((found[0].turn.as_str(), found[0].asked.as_str()), ("", "Write me a sentence on assignment."));
    let view = session.log_view(&with_it).unwrap();
    assert_eq!((view.ai_text.len(), view.stats.turns), (1, 1));
    // found once: saving the text does not log it a second time
    at(&host, "10:30");
    assert_eq!(session.save(&with_it).unwrap(), []);
    let register = session.export(&ExportOptions { language: "en".into(), format: "md".into(), ..Default::default() }).unwrap().register;
    assert!(register.contains("(pasted, 21 words, word for word; from the answer to “Write me a sentence on assignment.”"), "{register}");
}

#[test]
fn a_document_that_never_asked_the_ai_goes_back_without_getting_a_log_and_only_to_a_state_there_is() {
    let (host, session) = opened();
    session.set_kept_states(5);
    at(&host, "10:00");
    session.save(TEXT).unwrap();
    at(&host, "10:10");
    session.save("Something else entirely.\n").unwrap();
    let morning = session.saved_states()[1].id.clone();

    for no_state in ["../../thesis", "2026-11-29T09-00-00-000Z", ""] {
        assert!(session.restore_state(no_state, "x").is_err(), "{no_state}");
    }
    assert_eq!(host.read(DOCUMENT).unwrap(), "Something else entirely.\n");

    at(&host, "10:20");
    let back = session.restore_state(&morning, "Something else entirely.\n").unwrap();
    assert_eq!((back.text.as_str(), back.set_aside), (TEXT, 0));
    assert_eq!(host.read(DOCUMENT).unwrap(), TEXT);
    assert!(!host.files().keys().any(|path| path.ends_with("doc.json") || path.contains("/ai-log/")), "{:?}", host.files().keys());
}
