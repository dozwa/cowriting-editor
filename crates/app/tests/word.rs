//! The layout of a Word file: it is in the styles, the page and the footer of the file itself,
//! taken from the project's layout or from a Word file the author chose as a template.

use cowriting_app::export::{find_program, Layout, PageNumbers};
use cowriting_app::{FileFormat, Paper, PdfChoice, Session};
use cowriting_core::host::DiskHost;
use std::io::Read;
use std::path::PathBuf;
use std::sync::Arc;

struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let path = std::env::temp_dir().join(format!("cowriting-word-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(&path).unwrap();
        Folder(path)
    }

    fn path(&self, relative: &str) -> String {
        self.0.join(relative).to_string_lossy().into_owned()
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// One part of a Word file, as text; empty when the file has no such part.
fn part(file: &str, name: &str) -> String {
    let mut archive = zip::ZipArchive::new(std::fs::File::open(file).unwrap()).unwrap();
    let mut text = String::new();
    if let Ok(mut found) = archive.by_name(name) {
        found.read_to_string(&mut text).unwrap();
    }
    text
}

const TEXT: &str = "---\ntitle: Walking breaks\n---\n\n# Method\n\nWe recruited 48 participants and asked them to walk.\n\nA second paragraph with `code` in it.\n\n## Sample\n\nAnd a third one.\n";

fn has_pandoc() -> bool {
    if find_program("pandoc").is_some() {
        return true;
    }
    assert!(std::env::var_os("COWRITING_NEED_TOOLS").is_none(), "pandoc is not there: run scripts/fetch-tools.py");
    eprintln!("pandoc is not installed: the Word file's layout was not tried");
    false
}

#[test]
fn a_word_file_has_the_projects_layout_in_its_styles_its_page_and_its_footer() {
    if !has_pandoc() {
        return;
    }
    let folder = Folder::new("layout");
    std::fs::write(folder.path("thesis.md"), TEXT).unwrap();
    let (session, _) = Session::open(Arc::new(DiskHost), &folder.path("thesis.md")).unwrap();
    let export = |name: &str, choice: &PdfChoice| {
        session.export_document(FileFormat::Docx, &folder.path(name), TEXT, None, choice).unwrap_or_else(|e| panic!("{name}: {e}"));
        folder.path(name)
    };

    // the standard: pandoc's styles, on the chosen paper with Word's own margins, no page numbers
    let plain = export("plain.docx", &PdfChoice::default());
    assert!(part(&plain, "word/styles.xml").contains("w:asciiTheme=\"minorHAnsi\""));
    let page = part(&plain, "word/document.xml");
    assert!(page.contains("w:w=\"11906\"") && page.contains("w:h=\"16838\"") && page.contains("w:top=\"1440\""), "A4 with an inch of margin");
    assert!(!page.contains("footerReference") && !page.contains("<w:t xml:space=\"preserve\">1 </w:t>"), "no numbers, on the pages or before the headings");
    assert!(export("letter.docx", &PdfChoice { paper: Paper::Letter, ..PdfChoice::default() }).ends_with("letter.docx"));
    assert!(part(&folder.path("letter.docx"), "word/document.xml").contains("w:w=\"12240\""));

    let layout = Layout {
        font: "Times New Roman".into(),
        heading_font: "Arial".into(),
        code_font: "Courier New".into(),
        font_size: Some(12),
        margin_cm: Some(2.5),
        margin_left_cm: Some(3.5),
        line_spacing: Some(1.5),
        two_columns: true,
        page_numbers: Some(PageNumbers::BottomCentre),
        no_number_on_first_page: true,
        indent: true,
        numbered: true,
        ..Layout::default()
    };
    let set = export("set.docx", &PdfChoice { layout: layout.clone(), ..PdfChoice::default() });
    let styles = part(&set, "word/styles.xml");
    for expected in [
        // the text's typeface and size, for every paragraph
        "<w:rFonts w:ascii=\"Times New Roman\" w:hAnsi=\"Times New Roman\" w:eastAsia=\"Times New Roman\" w:cs=\"Times New Roman\" />",
        "<w:sz w:val=\"24\" />",
        "w:line=\"360\" w:lineRule=\"auto\"",
        "<w:rFonts w:ascii=\"Arial\"",
        "<w:rFonts w:ascii=\"Courier New\"",
        "<w:ind w:firstLine=\"340\" />",
        "<w:ind w:firstLine=\"0\" />",
    ] {
        assert!(styles.contains(expected), "missing {expected} in the styles");
    }
    assert!(!styles.contains("majorHAnsi"), "no heading is left in the theme's typeface");
    let page = part(&set, "word/document.xml");
    // 2.5 cm all round, 3.5 cm on the left; two columns; a footer, and none on the first page
    for expected in ["w:top=\"1417\"", "w:right=\"1417\"", "w:bottom=\"1417\"", "w:left=\"1984\"", "<w:cols w:num=\"2\"", "<w:titlePg", "footerReference"] {
        assert!(page.contains(expected), "missing {expected} in the page: {}", &page[page.find("<w:sectPr").unwrap_or(0)..]);
    }
    // the headings are numbered in the text itself
    assert!(page.contains("1.1"), "the second heading carries its number");
    let rels = part(&set, "word/_rels/document.xml.rels");
    let footer = rels.split("Target=\"").map(|rest| rest.split('"').next().unwrap_or("")).find(|target| target.starts_with("footer")).expect("a footer among the file's parts");
    let footer = part(&set, &format!("word/{footer}"));
    assert!(footer.contains(" PAGE ") && footer.contains("w:val=\"center\""), "{footer}");

    // two-sided, the number at the top outside: a header for the right pages and one for the left, and mirrored margins
    let book = export("book.docx", &PdfChoice { layout: Layout { two_sided: true, page_numbers: Some(PageNumbers::TopOuter), ..Layout::default() }, ..PdfChoice::default() });
    let page = part(&book, "word/document.xml");
    assert!(page.matches("headerReference").count() == 2 && page.contains("w:type=\"even\""), "{}", &page[page.find("<w:sectPr").unwrap_or(0)..]);
    let settings = part(&book, "word/settings.xml");
    assert!(settings.contains("mirrorMargins") && settings.contains("evenAndOddHeaders"), "{settings}");
    assert_eq!(std::fs::read_to_string(folder.path("thesis.md")).unwrap(), TEXT, "the document is not changed by its export");
    let left: Vec<String> = std::fs::read_dir(&folder.0)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| !name.ends_with(".docx") && name != "thesis.md")
        .collect();
    assert!(left.is_empty(), "nothing else is left beside the document: {left:?}");
}

#[test]
fn a_word_file_of_the_authors_can_be_the_template_and_comes_before_the_layout() {
    if !has_pandoc() {
        return;
    }
    let folder = Folder::new("template");
    std::fs::write(folder.path("thesis.md"), TEXT).unwrap();
    let (session, _) = Session::open(Arc::new(DiskHost), &folder.path("thesis.md")).unwrap();
    // a faculty's template: here, a Word file set in Georgia with wide margins
    let faculty = Layout { font: "Georgia".into(), margin_cm: Some(4.0), ..Layout::default() };
    std::fs::write(folder.path("faculty.docx"), cowriting_app::word::reference_doc(&faculty, Paper::Letter).unwrap()).unwrap();

    let choice = PdfChoice {
        layout: Layout { font: "Arial".into(), margin_cm: Some(2.0), numbered: true, ..Layout::default() },
        word_template: folder.path("faculty.docx"),
        ..PdfChoice::default()
    };
    session.export_document(FileFormat::Docx, &folder.path("thesis.docx"), TEXT, None, &choice).unwrap();
    let (styles, page) = (part(&folder.path("thesis.docx"), "word/styles.xml"), part(&folder.path("thesis.docx"), "word/document.xml"));
    assert!(styles.contains("w:ascii=\"Georgia\"") && !styles.contains("w:ascii=\"Arial\""), "the template's typeface, not the layout's");
    assert!(page.contains("w:w=\"12240\"") && page.contains("w:top=\"2268\""), "the template's page");
    // what is no style stays the layout's: the numbers before the headings
    assert!(page.contains("1.1"));

    // a PDF does not care about the Word template
    assert!(
        session.export_document(FileFormat::Pdf, &folder.path("thesis.pdf"), TEXT, None, &PdfChoice { layout: Layout::default(), ..choice.clone() }).is_ok()
            || find_program("typst").is_none()
    );
    // a template that is gone is said, and no file is made
    std::fs::remove_file(folder.path("faculty.docx")).unwrap();
    let refused = session.export_document(FileFormat::Docx, &folder.path("second.docx"), TEXT, None, &choice).unwrap_err();
    assert!(refused.contains("faculty.docx") && refused.contains("not there any more"), "{refused}");
    assert!(!std::path::Path::new(&folder.path("second.docx")).exists());
}

/// The document of the report that asked for the check of the markdown (#48): written as the
/// editor's view accepts it, and as the check's fixes and the author's line breaks leave it.
#[test]
fn a_text_mended_as_the_export_check_says_exports_with_its_list_its_line_breaks_and_its_picture() {
    if !has_pandoc() {
        return;
    }
    let folder = Folder::new("export-check");
    std::fs::create_dir_all(folder.path("images")).unwrap();
    std::fs::copy(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/pictures/picture.png"), folder.path("images/picture.png")).unwrap();
    let written = "Ein Text zum Üben.\n- Eine Liste\n- besteht aus mehreren Punkten\n  - und Unterpunkten\n- a\nNach der Liste\n![description](images/picture.png)\nasd\nas\ndas\n";
    let mended = "Ein Text zum Üben.\n\n- Eine Liste\n- besteht aus mehreren Punkten\n  - und Unterpunkten\n- a\n\nNach der Liste\n\n![description](images/picture.png)\n\nasd\\\nas\\\ndas\n";
    std::fs::write(folder.path("thesis.md"), written).unwrap();
    let (session, _) = Session::open(Arc::new(DiskHost), &folder.path("thesis.md")).unwrap();
    let page = |name: &str, text: &str| {
        session.export_document(FileFormat::Docx, &folder.path(name), text, None, &PdfChoice::default()).unwrap_or_else(|e| panic!("{name}: {e}"));
        part(&folder.path(name), "word/document.xml")
    };

    // as written: no list, the picture inside the running text, the lines run together
    let before = page("written.docx", written);
    assert!(!before.contains("<w:numPr>"), "a list right under a line of text is none for the export");
    assert!(!before.contains("CaptionedFigure"), "a picture with text right below it is no figure");
    assert!(!before.contains("<w:br"), "single line breaks are spaces");

    // mended: four items of a list, a figure of its own, two line breaks
    let after = page("mended.docx", mended);
    assert_eq!(after.matches("<w:numPr>").count(), 4, "{after}");
    assert!(after.contains("CaptionedFigure"), "{after}");
    assert_eq!(after.matches("<w:br").count(), 2, "{after}");
}

/// The size written after a picture (#46): a share of the text's width, which the export keeps to.
#[test]
fn a_picture_with_a_width_written_after_it_is_that_share_of_the_texts_width() {
    if !has_pandoc() {
        return;
    }
    let folder = Folder::new("picture-width");
    std::fs::copy(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/pictures/picture.png"), folder.path("picture.png")).unwrap();
    let text = "A text.\n\n![whole](picture.png){width=100%}\n\n![half](picture.png){width=50%}\n";
    std::fs::write(folder.path("thesis.md"), text).unwrap();
    let (session, _) = Session::open(Arc::new(DiskHost), &folder.path("thesis.md")).unwrap();
    let made = session.export_document(FileFormat::Docx, &folder.path("thesis.docx"), text, None, &PdfChoice::default()).unwrap();
    assert!(made.warnings.is_empty(), "{:?}", made.warnings);
    let page = part(&folder.path("thesis.docx"), "word/document.xml");
    // the width of each picture as Word has it, and the attribute itself nowhere in the text
    let widths: Vec<f64> = page.split("<wp:extent cx=\"").skip(1).map(|rest| rest.split('"').next().unwrap().parse().unwrap()).collect();
    assert_eq!(widths.len(), 2, "{page}");
    assert!((widths[1] / widths[0] - 0.5).abs() < 0.01, "{widths:?}");
    assert!(!page.contains("width="), "the size is no text of the document");

    // a PDF takes the same text without a complaint about the picture or its size
    if cowriting_app::export::local_tools().pdf_engines.iter().any(|engine| engine == "typst") {
        let made = session.export_document(FileFormat::Pdf, &folder.path("thesis.pdf"), text, None, &PdfChoice::default()).unwrap();
        assert!(made.warnings.is_empty(), "{:?}", made.warnings);
    }
}

/// The words of a Word file's page, without its marks.
fn words_of(file: &str) -> String {
    let page = part(file, "word/document.xml").replace("</w:p>", "\n");
    let mut text = String::new();
    let mut is_mark = false;
    for c in page.chars() {
        match c {
            '<' => is_mark = true,
            '>' => is_mark = false,
            c if !is_mark => text.push(c),
            _ => {}
        }
    }
    text
}

/// Without a style of the author's the export uses the editor's own, Harvard, in the document's language (#45).
#[test]
fn citations_come_out_in_the_built_in_harvard_style_unless_the_author_or_the_document_names_another() {
    if !has_pandoc() {
        return;
    }
    let folder = Folder::new("built-in-style");
    std::fs::write(folder.path("refs.bib"), "@article{smith2020,\n  author = {Smith, Anna and Lee, Ben},\n  title = {Walking breaks at work},\n  journal = {Journal of Work},\n  year = {2020},\n  volume = {4},\n  pages = {1--9}\n}\n").unwrap();
    let numbers = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<style xmlns=\"http://purl.org/net/xbiblio/csl\" class=\"in-text\" version=\"1.0\">\n  <info><title>Numbers</title><id>numbers</id><updated>2026-01-01T00:00:00+00:00</updated></info>\n  <citation><layout prefix=\"[\" suffix=\"]\" delimiter=\", \"><text variable=\"citation-number\"/></layout></citation>\n  <bibliography><layout><text variable=\"citation-number\" suffix=\". \"/><text variable=\"title\"/></layout></bibliography>\n</style>\n";
    std::fs::write(folder.path("numbers.csl"), numbers).unwrap();
    let body = "@smith2020 asked people to walk. Breaks help [@smith2020].\n\n# References\n";
    let english = format!("---\nbibliography: refs.bib\nlang: en-GB\n---\n\n{body}");
    let german = format!("---\nbibliography: refs.bib\nlang: de-DE\n---\n\n{body}");
    let named = format!("---\nbibliography: refs.bib\ncsl: numbers.csl\n---\n\n{body}");
    std::fs::write(folder.path("thesis.md"), &english).unwrap();
    let (session, _) = Session::open(Arc::new(DiskHost), &folder.path("thesis.md")).unwrap();
    let words = |name: &str, text: &str| {
        session.export_document(FileFormat::Docx, &folder.path(name), text, None, &PdfChoice::default()).unwrap_or_else(|e| panic!("{name}: {e}"));
        words_of(&folder.path(name))
    };

    // one citation in the sentence and one in brackets, and the entry of the list as Harvard sets it
    let page = words("english.docx", &english);
    assert!(page.contains("Smith and Lee (2020) asked people to walk. Breaks help (Smith and Lee, 2020)."), "{page}");
    assert!(page.contains("Smith, A. and Lee, B. (2020)"), "{page}");
    // the words the style adds follow the document's language
    let page = words("german.docx", &german);
    assert!(page.contains("Smith und Lee (2020) asked people to walk. Breaks help (Smith und Lee, 2020)."), "{page}");

    // a style the document names comes first, and so does one the author chose in the editor
    assert!(words("named.docx", &named).contains("Breaks help [1]."));
    session.set_style(&folder.path("numbers.csl"), &english).unwrap();
    assert!(words("chosen.docx", &english).contains("Breaks help [1]."));
}
