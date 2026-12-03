//! A LaTeX document open in the editor: read by LaTeX's rules where the editor reads it, and
//! refused in words where the editor's work is markdown's alone.

use queskat_app::{ExportOptions, FileFormat, PdfChoice, Session};
use queskat_core::host::{Host, MemoryHost};
use queskat_core::words::Format;
use std::sync::Arc;

const DOCUMENT: &str = "/work/paper.tex";
const TEXT: &str = "\\documentclass{article}\n\\title{Walking Breaks}\n\\begin{document}\n\\maketitle\n\n\\section{Method}\n\nWe recruited 48 subjects~\\cite{smith2020,ghost1999}. % \\cite{old}\n\n\\begin{thebibliography}{9}\n\\bibitem{smith2020} J.~Smith, Sitting, 2020.\n\\end{thebibliography}\n\\end{document}\n";

fn opened() -> (Arc<MemoryHost>, Session) {
    let host = Arc::new(MemoryHost::default());
    host.write(DOCUMENT, TEXT).unwrap();
    let (session, opened) = Session::open(host.clone(), DOCUMENT).unwrap();
    assert_eq!(opened.format, Format::Latex);
    assert_eq!(serde_json::to_value(&opened).unwrap()["format"], "latex");
    (host, session)
}

#[test]
fn a_tex_file_opens_as_latex_and_is_counted_and_cited_by_its_rules() {
    let (_, session) = opened();
    // title (2), heading (1), "We recruited 48 subjects" (4)
    assert_eq!(session.log_view(TEXT).unwrap().words, 7);
    let sources = session.sources_view(TEXT);
    assert_eq!((sources.entries, sources.cited, sources.missing.clone()), (1, 2, vec!["ghost1999".to_string()]));
    assert_eq!(sources.files[0].format, "thebibliography");
    assert!(sources.style.is_none());
}

#[test]
fn a_markdown_file_is_what_it_was() {
    let host = Arc::new(MemoryHost::default());
    host.write("/work/thesis.md", "# Thesis\n\nWe cite @smith2020.\n").unwrap();
    let (session, opened) = Session::open(host.clone(), "/work/thesis.md").unwrap();
    assert_eq!(opened.format, Format::Markdown);
    assert_eq!(session.sources_view(&opened.text).cited, 1);
}

#[test]
fn the_export_refuses_latex_in_words_and_a_move_keeps_the_document_latex() {
    let (host, session) = opened();
    let refused = session.export_document(FileFormat::Pdf, "/work/paper.pdf", TEXT, None, &PdfChoice::default()).unwrap_err();
    assert!(refused.contains("its PDF is made by LaTeX itself"), "{refused}");
    assert!(session.move_document("/work/paper.md", TEXT).unwrap_err().contains("ends in .tex"));
    session.move_document("/work/chapters/intro.tex", TEXT).unwrap();
    assert_eq!(host.read("/work/chapters/intro.tex").unwrap(), TEXT);
    assert!(!host.exists(DOCUMENT));
}

#[test]
fn the_disclosure_beside_a_tex_file_is_named_after_it_without_its_ending() {
    let (_, session) = opened();
    let targets = session.disclosure_targets(&ExportOptions { format: "tex".into(), language: "en".into(), ..Default::default() }).unwrap();
    assert_eq!(targets[0].replace('\\', "/"), "/work/paper.ai-register.en.tex");
}

#[test]
fn a_new_latex_document_starts_with_what_latex_needs_and_a_markdown_one_empty() {
    assert_eq!(queskat_app::new_document_text("/work/new.tex"), "\\documentclass{article}\n\n\\begin{document}\n\n\n\n\\end{document}\n");
    assert_eq!(queskat_app::new_document_text("/work/new.md"), "");
}
