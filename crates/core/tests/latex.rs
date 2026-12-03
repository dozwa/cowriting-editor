//! A LaTeX document as the editor reads it: counted as Overleaf counts it, with its sections, its
//! sources and its bibliography found in the source, and nothing of it changed.

use queskat_core::contract::contract_text;
use queskat_core::host::{Host, MemoryHost};
use queskat_core::scope::{parse_scope, scope_progress};
use queskat_core::sidecar::Sidecar;
use queskat_core::sources::{cited_keys, load_bibliography, load_style};
use queskat_core::words::{changed_paragraphs, count_chars, count_selection, count_text_words, count_words, figures, Format, SectionCount};

/// An article with what such a file has: a preamble, a title block, comments, a footnote, a list,
/// a figure, a table, mathematics, citations and a bibliography written out in the document.
const ARTICLE: &str = include_str!("latex/article.tex");

#[test]
fn the_format_follows_the_files_name() {
    assert_eq!(Format::of("paper.tex"), Format::Latex);
    assert_eq!(Format::of("C:\\work\\Paper.TEX"), Format::Latex);
    assert_eq!(Format::of("thesis.md"), Format::Markdown);
    assert_eq!(Format::of("notes.text"), Format::Markdown);
    assert_eq!(serde_json::to_string(&Format::Latex).unwrap(), "\"latex\"");
}

#[test]
fn the_words_are_counted_as_texcount_counts_them() {
    // `texcount article.tex` gives 155 words in the text, 15 in headings and 28 outside the text
    // (captions, footnotes): the count in the window is their sum, which is what Overleaf shows.
    assert_eq!(count_text_words(ARTICLE, Format::Latex), 155 + 15 + 28);
    let chars = count_chars(ARTICLE, Format::Latex);
    assert!(chars.without_spaces > 900 && chars.with_spaces > chars.without_spaces, "{chars:?}");
    // the count for the log and the disclosure is the plugin's, and stays as it was
    assert_eq!(count_words("One \\emph{two} % three\n\\cite{k} four.", Format::Latex), 3);
}

#[test]
fn the_detail_names_the_sections_and_what_else_the_document_holds() {
    let found = figures(ARTICLE, Format::Latex);
    let titles: Vec<(&str, usize)> = found.sections.iter().map(|section| (section.title.as_str(), section.level)).collect();
    assert_eq!(titles, [("", 0), ("Introduction", 1), ("Method", 1), ("Participants", 2), ("Procedure and Measures", 2), ("Results", 1)]);
    // the sections' words, their headings' (7), the title's (7) and the note of thanks' (5) add up to the document's
    let under: usize = found.sections.iter().map(|section| section.words).sum();
    assert_eq!(under + 7 + 7 + 5, count_text_words(ARTICLE, Format::Latex));
    assert_eq!((found.pictures, found.tables, found.cited, found.footnotes), (1, 1, 2, 1));
    assert_eq!(figures("Only this.", Format::Latex).sections, [SectionCount { title: String::new(), level: 0, words: 2 }]);
}

#[test]
fn a_selection_is_counted_by_the_documents_rules() {
    let units = |text: &str| text.encode_utf16().count();
    let at = |part: &str| units(&ARTICLE[..ARTICLE.find(part).unwrap()]);
    let selected = |part: &str| count_selection(ARTICLE, at(part), at(part) + units(part), Format::Latex);
    assert_eq!(selected("Sitting for hours is the rule in office work~\\cite{smith2020}.").words, 9);
    // a comment, the preamble and mathematics hold no words
    assert_eq!(selected("% TODO sharpen this").words, 0);
    assert_eq!(selected("\\usepackage{graphicx}").words, 0);
    assert_eq!(selected("y_{ij} = \\beta_0").words, 0);
    // all of it is the document's count
    assert_eq!(count_selection(ARTICLE, 0, units(ARTICLE), Format::Latex).words, count_text_words(ARTICLE, Format::Latex));
}

#[test]
fn cited_keys_leave_out_what_is_commented_out() {
    assert_eq!(cited_keys(ARTICLE, Format::Latex).into_iter().collect::<Vec<_>>(), ["lee2021", "smith2020"]);
}

#[test]
fn the_bibliography_is_what_the_document_writes_out_and_the_files_it_names() {
    let host = MemoryHost::default();
    let sidecar = Sidecar::for_document("/work/article.tex");
    let written = load_bibliography(&host, &sidecar, ARTICLE);
    assert_eq!(written.files.len(), 1);
    assert_eq!(
        (written.files[0].name.as_str(), written.files[0].format.as_str(), written.files[0].entries, written.files[0].is_from_document),
        ("article.tex", "thebibliography", 2, true)
    );
    let smith = &written.entries[0];
    assert_eq!((smith.key.as_str(), smith.year.as_str(), smith.doi.as_str(), smith.derived), ("smith2020", "2020", "10.1234/jor.2020.114", false));
    assert_eq!(smith.title, "J. Smith, Sitting and attention, Journal of Office Research 12 (2020), 114–119. doi:10.1234/jor.2020.114");
    assert_eq!(written.entries[1].key, "lee2021");

    // a file the document names is read from beside it; one that is commented out is not asked for
    host.write("/work/refs.bib", "@article{nova2022, title={A new one}, author={Nova, N.}, year={2022}}\n").unwrap();
    let named = load_bibliography(&host, &sidecar, "Text \\cite{nova2022}.\n\\bibliography{refs}\n% \\bibliography{old}\n");
    assert_eq!(named.files.iter().map(|file| (file.name.as_str(), file.format.as_str(), file.error.is_none())).collect::<Vec<_>>(), [("refs.bib", "BibTeX", true)]);
    assert_eq!(named.entries[0].key, "nova2022");
    // a reference style is LaTeX's own matter
    assert!(load_style(&host, &sidecar, ARTICLE).is_none());
}

#[test]
fn the_plan_finds_its_sections_by_the_documents_headings() {
    let plan = parse_scope("## Targets\n- Figures: 2\n- Tables: 1\n- References: 4\n\n## Sections\n- Introduction: 100\n- Method: 200\n- Discussion: 100\n");
    let progress = scope_progress(&plan, ARTICLE, Format::Latex, &Default::default(), None, "2026-12-03");
    let sections: Vec<(&str, bool, usize)> = progress.sections.iter().map(|section| (section.name.as_str(), section.is_found, section.markers)).collect();
    assert_eq!(sections, [("Introduction", true, 0), ("Method", true, 0), ("Discussion", false, 0)]);
    // a section's words are those under it, its subsections' too; a comment's marker is none
    assert!(progress.sections[1].words > progress.sections[0].words);
    assert_eq!((progress.figures.done, progress.tables.done, progress.references.done), (1, 1, 2));
}

#[test]
fn a_changed_paragraph_is_found_in_latex_as_in_markdown() {
    let after = ARTICLE.replace("We ask one question:", "We ask one plain question here:");
    let changed = changed_paragraphs(ARTICLE, &after, Format::Latex);
    assert_eq!(changed.len(), 1);
    assert!(changed[0].text.starts_with("Sitting for hours"));
}

#[test]
fn the_ai_is_told_that_the_document_is_latex_source() {
    let latex = contract_text("article.tex", "en");
    assert!(latex.contains("Active document: \"article.tex\" (LaTeX source, English)."));
    assert!(latex.contains("line numbers are those of the .tex file"));
    let markdown = contract_text("thesis.md", "en");
    assert!(markdown.contains("Active document: \"thesis.md\" (markdown, English)."));
    assert!(!markdown.contains("LaTeX"));
}
