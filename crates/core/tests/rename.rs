//! What was written before the editor was called QuesKat (until 2026-11) is still found: the
//! sidecars in `.cowriting/` and projects' files named `*.cowriting.json`.

use queskat_core::host::{Host, MemoryHost};
use queskat_core::project_file::{is_project_file, ProjectFile};
use queskat_core::sidecar::Sidecar;

fn host_with(files: &[(&str, &str)]) -> MemoryHost {
    let host = MemoryHost::default();
    for (path, text) in files {
        host.write(path, text).unwrap();
    }
    host
}

#[test]
fn the_sidecars_in_cowriting_are_copied_to_queskat_and_stay_where_they_were() {
    let host = host_with(&[
        ("/w/thesis.md", "# Thesis"),
        ("/w/.cowriting/thesis.md/doc.json", "{\"id\":\"a\"}"),
        ("/w/.cowriting/thesis.md/ai-log/2026-11.jsonl", "{}\n"),
        ("/w/.cowriting/renamed.md/doc.json", "{\"id\":\"b\"}"),
        ("/w/.cowriting/book.cowriting.json/party.md", "experts"),
        // the plugin's own files in the same folder are not the editor's to take
        ("/w/.cowriting/game.json", "{}"),
        ("/w/.cowriting/plugin-stuff/x.txt", "x"),
    ]);
    let before = host.files();
    let copied = Sidecar::for_document("/w/thesis.md").bring_legacy(&host).unwrap();
    assert_eq!(copied, ["book.cowriting.json", "renamed.md", "thesis.md"]);

    let after = host.files();
    for (path, text) in &before {
        assert_eq!(after.get(path), Some(text), "{path} was changed or removed");
    }
    assert_eq!(after["/w/.queskat/thesis.md/doc.json"], "{\"id\":\"a\"}");
    assert_eq!(after["/w/.queskat/thesis.md/ai-log/2026-11.jsonl"], "{}\n");
    assert_eq!(after["/w/.queskat/renamed.md/doc.json"], "{\"id\":\"b\"}");
    assert_eq!(after["/w/.queskat/book.cowriting.json/party.md"], "experts");
    assert!(!after.keys().any(|p| p.starts_with("/w/.queskat/plugin-stuff") || p == "/w/.queskat/game.json"));
    assert!(!after.keys().any(|p| p.contains(".queskat-copy-")), "the copy under another name is gone");
}

#[test]
fn nothing_is_copied_once_queskat_is_there_or_when_there_is_no_cowriting() {
    let host = host_with(&[("/w/.cowriting/thesis.md/doc.json", "old"), ("/w/.queskat/other.md/doc.json", "new")]);
    assert!(Sidecar::for_document("/w/thesis.md").bring_legacy(&host).unwrap().is_empty());
    assert!(!host.exists("/w/.queskat/thesis.md"));

    let host = host_with(&[("/w/thesis.md", "# Thesis")]);
    assert!(Sidecar::for_document("/w/thesis.md").bring_legacy(&host).unwrap().is_empty());
    assert!(!host.exists("/w/.queskat"), "a folder without an old record gets nothing new");
}

#[test]
fn a_projects_file_from_before_the_rename_is_still_a_projects_file() {
    assert!(is_project_file("/w/book.queskat.json") && is_project_file("/w/book.cowriting.json") && is_project_file("/w/Book.CoWriting.JSON"));
    assert!(!is_project_file("/w/book.json"));
    assert_eq!(ProjectFile::name_of("/w/book.cowriting.json"), "book");
    assert_eq!(ProjectFile::name_of("/w/book.queskat.json"), "book");
}
