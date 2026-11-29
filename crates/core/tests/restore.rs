//! A document set back to an earlier saved state: the log keeps every line, and what was logged
//! between that state and the setting back does not count for the text as it is now.

use cowriting_core::disclosure::{disclosure, DocFormat, Lang, Profile};
use cowriting_core::host::{Host, MemoryHost};
use cowriting_core::log::{in_force, parse_log, Log};
use cowriting_core::types::LogEntry;
use std::sync::Arc;

fn asked(id: &str, minute: u32) -> String {
    format!(
        "{{\"type\":\"prompt\",\"id\":\"{id}\",\"ts\":\"2026-11-29T10:{minute:02}:00.000Z\",\"text\":\"q {id}\"}}\n{{\"type\":\"response\",\"ref\":\"{id}\",\"ts\":\"2026-11-29T10:{minute:02}:30.000Z\",\"answer\":\"a {id}\"}}\n"
    )
}

fn set_back(minute: u32, to_minute: u32) -> String {
    format!("{{\"type\":\"restore\",\"id\":\"r{minute}\",\"ts\":\"2026-11-29T10:{minute:02}:00.000Z\",\"to\":\"2026-11-29T10:{to_minute:02}:00.000Z\"}}\n")
}

fn questions(entries: &[LogEntry]) -> Vec<String> {
    entries.iter().filter_map(|e| if let LogEntry::Prompt(p) = e { Some(p.id.clone()) } else { None }).collect()
}

#[test]
fn a_log_without_a_setting_back_reads_as_it_always_did() {
    let entries = parse_log(&(asked("a", 1) + &asked("b", 2)));
    assert_eq!(in_force(entries.clone()), entries);
}

#[test]
fn what_was_logged_after_the_restored_state_is_set_aside_and_what_comes_later_counts_again() {
    // asked at 10:01, a state saved at 10:05, asked at 10:10 and classified, set back at 10:20, asked at 10:25
    let classified = "{\"type\":\"annotation\",\"ref\":\"a\",\"ts\":\"2026-11-29T10:12:00.000Z\",\"use\":\"adopted\"}\n";
    let entries = parse_log(&(asked("a", 1) + &asked("b", 10) + classified + &set_back(20, 5) + &asked("c", 25)));
    let now = in_force(entries);
    assert_eq!(questions(&now), ["a", "c"]);
    // the classification made after the state is gone with it: the answer waits for the author again
    assert!(!now.iter().any(|e| matches!(e, LogEntry::Annotation(_))));
    // the note of the setting back stays, for the disclosure
    assert_eq!(now.iter().filter(|e| matches!(e, LogEntry::Restore(_))).count(), 1);
}

#[test]
fn setting_back_to_the_state_kept_before_a_setting_back_undoes_it() {
    // set back at 10:20 to 10:05; the state kept just before is of 10:20 as well; then back to that one at 10:30
    let log = asked("a", 1) + &asked("b", 10) + &set_back(20, 5) + &asked("c", 25) + &set_back(30, 20);
    let now = in_force(parse_log(&log));
    assert_eq!(questions(&now), ["a", "b"]);
    assert_eq!(now.iter().filter(|e| matches!(e, LogEntry::Restore(_))).count(), 2);
    // and forward again, to a state saved at 10:27: the first setting back holds again, and what was asked after it
    let now = in_force(parse_log(&(log + &asked("d", 40) + &set_back(50, 27))));
    assert_eq!(questions(&now), ["a", "c"]);
}

#[test]
fn many_settings_back_are_read_in_one_pass_each() {
    let mut log = String::new();
    for round in 0..40u32 {
        log += &format!("{{\"type\":\"prompt\",\"id\":\"p{round}\",\"ts\":\"2026-11-29T{:02}:00:00.000Z\",\"text\":\"q\"}}\n", round % 24);
        log += &format!("{{\"type\":\"restore\",\"id\":\"r{round}\",\"ts\":\"2026-11-29T{:02}:30:00.000Z\",\"to\":\"2026-11-29T{:02}:10:00.000Z\"}}\n", round % 24, round % 24);
    }
    assert_eq!(in_force(parse_log(&log)).iter().filter(|e| matches!(e, LogEntry::Restore(_))).count(), 40);
}

#[test]
fn the_log_reads_what_holds_now_and_its_file_keeps_every_line() {
    let host = Arc::new(MemoryHost::default());
    let text = asked("a", 1) + &asked("b", 10) + &set_back(20, 5);
    host.write("doc/ai-log/2026-11.jsonl", &text).unwrap();
    let log = Log::new(host.clone(), "doc/ai-log", "doc/log-rewrites");
    assert_eq!(questions(&log.read().unwrap()), ["a"]);
    assert_eq!(questions(&log.read_all().unwrap()), ["a", "b"]);
    assert_eq!(host.read("doc/ai-log/2026-11.jsonl").unwrap(), text);
    // an entry written again as a line is what it was read from
    let restore = log.read().unwrap().into_iter().find(|e| matches!(e, LogEntry::Restore(_))).unwrap();
    assert_eq!(
        format!("{}\n", restore.to_line()),
        set_back(20, 5).replace("\"id\":\"r20\",\"ts\":\"2026-11-29T10:20:00.000Z\",", "\"id\":\"r20\",\"ts\":\"2026-11-29T10:20:00.000Z\",\"session\":\"\",\"paper\":\"\",")
    );
}

#[test]
fn the_register_counts_what_holds_now_and_says_that_the_document_was_set_back() {
    let entries = in_force(parse_log(&(asked("a", 1) + &asked("b", 10) + &set_back(20, 5))));
    let english = disclosure(&entries, "thesis.md", Lang::En, DocFormat::Md, Profile::Editor);
    assert!(english.contains("| 1 request, 2026-11-29 |"), "{english}");
    assert!(english.contains("## Earlier saved states restored\n\n- 2026-11-29 10:20: the state of 2026-11-29 10:05 was restored\n"), "{english}");
    assert!(english.contains("The AI log keeps every entry."), "{english}");
    let german = disclosure(&entries, "thesis.md", Lang::De, DocFormat::Tex, Profile::Editor);
    assert!(
        german.contains("\\subsection*{\\raggedright Auf einen früheren Stand zurückgesetzt}")
            && german.contains("\\item 2026-11-29 10:20: zurückgesetzt auf den Stand vom 2026-11-29 10:05"),
        "{german}"
    );
    // a document that was never set back has no such section, and the plugin's register never has it
    let never = disclosure(&parse_log(&asked("a", 1)), "thesis.md", Lang::En, DocFormat::Md, Profile::Editor);
    assert!(!never.contains("restored"), "{never}");
    assert!(!disclosure(&entries, "thesis.md", Lang::En, DocFormat::Md, Profile::Plugin).contains("Earlier saved states"));
}
