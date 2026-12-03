//! LaTeX source, read as far as the editor needs it: what is commented out, the headings, the
//! sources it cites and where its bibliography is, and which of its words a reader reads.
//! Nothing here writes LaTeX or changes a document; the source is the author's, byte for byte.

use crate::text::squash;
use regex::Regex;
use std::sync::LazyLock;

/// Whether the character at `at` has an odd number of backslashes before it.
fn is_escaped(text: &str, at: usize) -> bool {
    text.as_bytes()[..at].iter().rev().take_while(|b| **b == b'\\').count() % 2 == 1
}

/// Where the group that opens at `open` (a `{`) closes: the place of its `}`.
pub fn group_end(text: &str, open: usize) -> Option<usize> {
    let mut depth = 0usize;
    for (i, c) in text[open..].char_indices() {
        match c {
            '{' if !is_escaped(text, open + i) => depth += 1,
            '}' if !is_escaped(text, open + i) => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return Some(open + i);
                }
            }
            _ => {}
        }
    }
    None
}

/// Puts a space where something was taken out, and after it the marks that stood in it: a
/// selection's two ends go through the counting with the text (`words::count_selection`).
fn cut(out: &mut String, taken: &str, marks: &[char]) {
    out.push(' ');
    out.extend(taken.chars().filter(|c| marks.contains(c)));
}

/// Where a line's comment begins: at the first `%` that is neither escaped nor inside `\verb`.
fn comment_start(line: &str) -> usize {
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' => {
                if line[i..].starts_with("\\verb") {
                    let delimiter = i + 5 + usize::from(bytes.get(i + 5) == Some(&b'*'));
                    let closed = bytes.get(delimiter).filter(|d| d.is_ascii() && !d.is_ascii_alphabetic() && **d != b' ').and_then(|d| line[delimiter + 1..].find(*d as char));
                    if let Some(length) = closed {
                        i = delimiter + 1 + length + 1;
                        continue;
                    }
                }
                // an address is written as it is, with its percent signs
                if let Some(length) = ["\\url{", "\\href{", "\\nolinkurl{", "\\path{"].iter().find(|command| line[i..].starts_with(**command)).and_then(|_| line[i..].find('}')) {
                    i += length + 1;
                    continue;
                }
                // a backslash and what it escapes
                i += 2;
            }
            b'%' => return i,
            _ => i += 1,
        }
    }
    line.len()
}

fn without_comments_keeping(text: &str, marks: &[char]) -> String {
    let mut out = String::with_capacity(text.len());
    let mut in_comment = false;
    for (n, line) in text.split('\n').enumerate() {
        if n > 0 {
            out.push('\n');
        }
        // a line of the `comment` environment, its first and its last too, is no text
        let kept = if in_comment || line.trim_start().starts_with("\\begin{comment}") {
            in_comment = !line.contains("\\end{comment}");
            0
        } else {
            comment_start(line)
        };
        out.push_str(&line[..kept]);
        out.extend(line[kept..].chars().filter(|c| marks.contains(c)));
    }
    out
}

/// LaTeX without what is commented out: from a `%` to the end of its line, and the `comment`
/// environment. Every line keeps its number.
pub fn without_comments(text: &str) -> String {
    without_comments_keeping(text, &[])
}

/// What stands between `\begin{document}` and `\end{document}`, with the place it begins at; a
/// file without them (a chapter that another file takes in) is all body.
pub fn body(text: &str) -> (usize, &str) {
    let from = text.find("\\begin{document}").map_or(0, |at| at + "\\begin{document}".len());
    let to = text[from..].find("\\end{document}").map_or(text.len(), |at| from + at);
    (from, &text[from..to])
}

static LOGO: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\\(LaTeX|BibTeX|TeX)\b").unwrap());
static ACCENT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"\\['"`^~=.]"#).unwrap());
static ESCAPED: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\\([%&#_$])").unwrap());
static SPACE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\\\\(?:\[[^\]\n]*\])?|\\[ ,;:!]|~").unwrap());
static COMMAND: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\\[A-Za-z@]+\*?").unwrap());

/// A piece of LaTeX as a reader sees it, nearly: commands and braces gone, their text left. For a
/// heading in a list or an entry of a bibliography; not for typesetting.
pub fn plain(text: &str) -> String {
    let t = LOGO.replace_all(text, "$1");
    let t = t.replace("\\-", "");
    let t = ACCENT.replace_all(&t, "");
    let t = SPACE.replace_all(&t, " ");
    // a character that was escaped is set aside while the commands go, so that `\%` is no command
    let t = ESCAPED.replace_all(&t, "\u{E002}$1");
    let t = COMMAND.replace_all(&t, " ");
    let t = t.replace(['{', '}', '$', '\\'], "").replace('\u{E002}', "").replace("---", "—").replace("--", "–").replace("``", "“").replace("''", "”");
    squash(&t)
}

/// A heading of the document.
#[derive(Debug, Clone, PartialEq)]
pub struct Heading {
    /// 1-based.
    pub line: usize,
    /// 0 for `\part`, 1 for `\chapter`, 2 for `\section`, and so on down to 6 for `\subparagraph`.
    pub rank: usize,
    pub title: String,
    /// Where the command begins in the text, and where its title's group ends.
    pub from: usize,
    pub to: usize,
}

const RANKS: [&str; 7] = ["part", "chapter", "section", "subsection", "subsubsection", "paragraph", "subparagraph"];
static HEADING: LazyLock<Regex> = LazyLock::new(|| Regex::new(&format!(r"\\({})\*?\s*(?:\[[^\]]*\]\s*)?\{{", RANKS.join("|"))).unwrap());

/// The headings of a text from which the comments are taken out already.
pub fn headings(text: &str) -> Vec<Heading> {
    let mut found = Vec::new();
    for heading in HEADING.captures_iter(text) {
        let whole = heading.get(0).unwrap();
        let Some(close) = group_end(text, whole.end() - 1) else { continue };
        found.push(Heading {
            line: text[..whole.start()].matches('\n').count() + 1,
            rank: RANKS.iter().position(|name| *name == &heading[1]).unwrap_or(2),
            title: plain(&text[whole.end()..close]),
            from: whole.start(),
            to: close + 1,
        });
    }
    found
}

static CITE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\\([A-Za-z]*[Cc]ite[A-Za-z]*)\*?").unwrap());
static OPTIONS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\A(?:\s*\[[^\]]*\]){0,2}\s*\{").unwrap());

/// Whether a command with "cite" in its name cites: `\cite`, `\citep`, `\parencite`, `\nocite`;
/// not `\bibcite`, `\setcitestyle`, `\defcitealias`.
fn is_citing(name: &str) -> bool {
    let name = name.to_lowercase();
    !(name.contains("style") || ["bib", "def", "new", "renew", "provide", "declare", "set"].iter().any(|start| name.starts_with(start)))
}

/// The groups of keys a citing command at `at` has, each as (where it begins, the keys as written):
/// one for `\cite[p.~3]{a,b}`, several for `\cites{a}{b}`. `end` is where the command is over.
fn cite_groups<'a>(text: &'a str, name: &str, mut at: usize) -> (Vec<&'a str>, usize) {
    let mut groups = Vec::new();
    while let Some(options) = OPTIONS.find(&text[at..]) {
        let open = at + options.end() - 1;
        let Some(close) = text[open..].find('}').map(|i| open + i) else { break };
        groups.push(&text[open + 1..close]);
        at = close + 1;
        if !name.ends_with("cites") {
            break;
        }
    }
    (groups, at)
}

/// The keys the text cites, each once, in the order they first appear. The text is taken as it is:
/// give it without its comments, so that a key that is only commented out is none.
pub fn cite_keys(text: &str) -> Vec<String> {
    let mut keys: Vec<String> = Vec::new();
    for command in CITE.captures_iter(text).filter(|command| is_citing(&command[1])) {
        let (groups, _) = cite_groups(text, &command[1], command.get(0).unwrap().end());
        for key in groups.iter().flat_map(|group| group.split(',')).map(str::trim).filter(|key| !key.is_empty() && *key != "*") {
            if !keys.iter().any(|known| known == key) {
                keys.push(key.to_string());
            }
        }
    }
    keys
}

static BIBLIOGRAPHY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\\(bibliography|addbibresource)\s*(?:\[[^\]]*\]\s*)?\{([^}]*)\}").unwrap());

/// The bibliography files the text names, as written but with the `.bib` that `\bibliography` leaves out.
pub fn bibliography_files(text: &str) -> Vec<String> {
    let mut files: Vec<String> = Vec::new();
    for named in BIBLIOGRAPHY.captures_iter(text) {
        for file in named[2].split(',').map(str::trim).filter(|file| !file.is_empty()) {
            let file = if &named[1] == "bibliography" && !file.to_lowercase().ends_with(".bib") { format!("{file}.bib") } else { file.to_string() };
            if !files.contains(&file) {
                files.push(file);
            }
        }
    }
    files
}

static BIBITEM: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\\bibitem\s*(?:\[[^\]]*\]\s*)?\{([^}]*)\}").unwrap());

/// The entries of a bibliography written into the document itself (`thebibliography`): each key
/// with its entry as a reader sees it.
pub fn bibitems(text: &str) -> Vec<(String, String)> {
    let Some(from) = text.find("\\begin{thebibliography}") else { return Vec::new() };
    let list = &text[from..text[from..].find("\\end{thebibliography}").map_or(text.len(), |at| from + at)];
    let items: Vec<_> = BIBITEM.captures_iter(list).collect();
    items
        .iter()
        .enumerate()
        .map(|(n, item)| {
            let to = items.get(n + 1).map_or(list.len(), |next| next.get(0).unwrap().start());
            (item[1].trim().to_string(), plain(&list[item.get(0).unwrap().end()..to]))
        })
        .filter(|(key, _)| !key.is_empty())
        .collect()
}

// ------------------------------------------------------------ what counts as a word

/// What an environment's content is for the count.
#[derive(PartialEq)]
enum Content {
    Text,
    /// Nothing in it is counted: mathematics, code, a drawing, the cells of a table, the list of references.
    None,
    /// A figure or a table: its caption is read, the rest is not text.
    Float,
}

fn content_of(environment: &str) -> Content {
    match environment.trim_end_matches('*') {
        "figure" | "table" | "sidewaysfigure" | "sidewaystable" | "wrapfigure" | "subfigure" => Content::Float,
        "equation" | "align" | "alignat" | "flalign" | "gather" | "multline" | "eqnarray" | "displaymath" | "math" | "verbatim" | "Verbatim" | "lstlisting" | "minted"
        | "comment" | "tikzpicture" | "thebibliography" | "filecontents" | "tabular" | "tabularx" | "longtable" | "array" => Content::None,
        _ => Content::Text,
    }
}

static BEGIN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\\begin\{([A-Za-z]+\*?)\}").unwrap());
static CAPTION: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\\caption\*?\s*(?:\[[^\]]*\]\s*)?\{").unwrap());

fn without_environments(text: &str, marks: &[char]) -> String {
    let mut out = String::with_capacity(text.len());
    let (mut copied, mut search) = (0, 0);
    while let Some(begin) = BEGIN.captures_at(text, search) {
        let whole = begin.get(0).unwrap();
        let content = content_of(&begin[1]);
        if content == Content::Text {
            search = whole.end();
            continue;
        }
        let end = format!("\\end{{{}}}", &begin[1]);
        let (inner_end, after) = text[whole.end()..].find(&end).map_or((text.len(), text.len()), |at| (whole.end() + at, whole.end() + at + end.len()));
        out.push_str(&text[copied..whole.start()]);
        let inner = &text[whole.end()..inner_end];
        if content == Content::Float {
            let mut at = 0;
            for caption in CAPTION.find_iter(inner) {
                if caption.start() < at {
                    continue;
                }
                let close = group_end(inner, caption.end() - 1).unwrap_or(inner.len());
                cut(&mut out, &inner[at..caption.end()], marks);
                out.push_str(&inner[caption.end()..close]);
                at = (close + 1).min(inner.len());
            }
            cut(&mut out, &inner[at..], marks);
        } else {
            cut(&mut out, inner, marks);
        }
        (copied, search) = (after, after);
    }
    out.push_str(&text[copied..]);
    out
}

/// Without mathematics: `$…$`, `$$…$$`, `\(…\)`, `\[…\]`.
fn without_math(text: &str, marks: &[char]) -> String {
    let bytes = text.as_bytes();
    let mut out = String::with_capacity(text.len());
    let (mut copied, mut i) = (0, 0);
    while i < bytes.len() {
        let (open, close): (usize, &str) = match bytes[i] {
            b'$' if !is_escaped(text, i) => {
                if bytes.get(i + 1) == Some(&b'$') {
                    (2, "$$")
                } else {
                    (1, "$")
                }
            }
            b'\\' if !is_escaped(text, i) && bytes.get(i + 1) == Some(&b'[') => (2, "\\]"),
            b'\\' if !is_escaped(text, i) && bytes.get(i + 1) == Some(&b'(') => (2, "\\)"),
            _ => {
                i += 1;
                continue;
            }
        };
        // where it closes: the next closing mark that is not escaped
        let mut end = i + open;
        let closed = loop {
            match text[end..].find(close) {
                Some(at) if close == "$" && is_escaped(text, end + at) => end += at + 1,
                Some(at) => break Some(end + at + close.len()),
                None => break None,
            }
        };
        // a mark that is never closed is left as a character, not taken for the start of mathematics to the end of the text
        let Some(closed) = closed else {
            i += open;
            continue;
        };
        out.push_str(&text[copied..i]);
        cut(&mut out, &text[i..closed], marks);
        (copied, i) = (closed, closed);
    }
    out.push_str(&text[copied..]);
    out
}

/// How many of a command's groups in braces are no text: a key, a file, a length, a name.
fn ignored_groups(name: &str) -> usize {
    match name {
        "ref" | "eqref" | "pageref" | "autoref" | "cref" | "Cref" | "nameref" | "vref" | "label" | "includegraphics" | "input" | "include" | "includeonly" | "bibliography"
        | "bibliographystyle" | "addbibresource" | "usepackage" | "RequirePackage" | "documentclass" | "begin" | "end" | "url" | "vspace" | "hspace" | "pagestyle"
        | "thispagestyle" | "color" | "bibitem" | "hypersetup" | "graphicspath" | "pagenumbering" | "href" | "textcolor" | "fontsize" | "selectlanguage" | "nolinkurl"
        | "linespread" | "enlargethispage" | "newcounter" | "newtheorem" | "author" => 1,
        "setcounter" | "addtocounter" | "setlength" | "addtolength" | "newcommand" | "renewcommand" | "providecommand" | "rule" | "DeclareMathOperator" => 2,
        "newenvironment" | "renewenvironment" | "definecolor" => 3,
        _ => 0,
    }
}

/// How many groups after `\begin{name}` are the environment's settings and no text.
fn settings_of(environment: &str) -> usize {
    match environment.trim_end_matches('*') {
        "minipage" | "multicols" | "subfigure" | "wrapfigure" | "spacing" | "otherlanguage" => 1,
        "list" => 2,
        _ => 0,
    }
}

static BRACKETS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\[([^\]]*)\]").unwrap());
static NAMED: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\\([A-Za-z@]+)\*?").unwrap());
static OPTION: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\A\[[^\]\n]{0,200}\]").unwrap());
static NEXT_GROUP: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\A\s*(?:\[[^\]]*\]\s*)*\{").unwrap());

/// Without the commands and what of theirs is no text. A command the editor does not know is
/// taken out by its name alone, and what stands in its braces is read as text: `\emph{so}`.
fn without_commands(text: &str, marks: &[char]) -> String {
    let mut out = String::with_capacity(text.len());
    let mut copied = 0;
    let mut search = 0;
    while let Some(command) = NAMED.captures_at(text, search) {
        let whole = command.get(0).unwrap();
        if is_escaped(text, whole.start()) {
            search = whole.start() + 1;
            continue;
        }
        let name = &command[1];
        let mut end = whole.end();
        if name == "verb" {
            let delimiter = text[end..].chars().next().filter(|c| !c.is_alphabetic() && !c.is_whitespace());
            if let Some(length) = delimiter.and_then(|d| text[end + d.len_utf8()..].find(d).map(|at| d.len_utf8() + at + d.len_utf8())) {
                end += length;
            }
        } else if name.to_lowercase().contains("cite") && is_citing(name) {
            let from = end;
            end = cite_groups(text, name, end).1;
            // the keys are no words; what is said with them in brackets is: "p. 12"
            out.push_str(&text[copied..whole.start()]);
            cut(&mut out, &text[whole.start()..end], marks);
            // as `texcount` has it: of two notes in brackets, natbib's commands give the first, biblatex's both
            let notes = if name.to_lowercase().starts_with("cite") { 1 } else { usize::MAX };
            for said in BRACKETS.captures_iter(&text[from..end]).take(notes) {
                out.extend(said[1].chars().filter(|c| !marks.contains(c)));
                out.push(' ');
            }
            (copied, search) = (end, end);
            continue;
        } else {
            let mut groups = ignored_groups(name);
            let mut settings = None;
            let mut said = "";
            while groups > 0 {
                let Some(open) = NEXT_GROUP.find(&text[end..]).map(|found| end + found.end() - 1) else { break };
                let Some(close) = group_end(text, open) else { break };
                if name == "begin" && settings.is_none() {
                    settings = Some(settings_of(&text[open + 1..close]));
                    // the abstract's heading is a word the reader reads, though nobody typed it
                    if &text[open + 1..close] == "abstract" {
                        said = "Abstract";
                    }
                    groups += settings.unwrap_or(0);
                }
                end = close + 1;
                groups -= 1;
            }
            // what a command is given in brackets right behind its name is a setting, not text; an item's is its label
            if let Some(option) = OPTION.find(&text[end..]).filter(|_| name != "item") {
                end += option.end();
            }
            // the two names that are set as words; an address is one word, however long
            if name == "LaTeX" || name == "TeX" {
                said = name;
            } else if name == "url" || name == "nolinkurl" {
                said = "URL";
            }
            out.push_str(&text[copied..whole.start()]);
            cut(&mut out, &text[whole.start()..end], marks);
            out.push_str(said);
            out.push(' ');
            (copied, search) = (end, end);
            continue;
        }
        out.push_str(&text[copied..whole.start()]);
        cut(&mut out, &text[whole.start()..end], marks);
        (copied, search) = (end, end);
    }
    out.push_str(&text[copied..]);
    out
}

/// The text a reader reads, for counting: comments, the preamble, mathematics, code, the list of
/// references, the authors' names, commands and keys are out; headings, captions and footnotes
/// are in. The rules are those of `texcount`, which Overleaf counts with, as far as they are
/// known here: its words in the text, in headings and outside the text, taken together. `marks` are
/// characters that are kept wherever they stand, also in what is taken out.
pub(crate) fn prose(text: &str, marks: &[char]) -> String {
    let t = without_comments_keeping(text, marks);
    let (from, inner) = body(&t);
    let mut out = String::with_capacity(inner.len());
    // of the preamble, the title is read, and the note of thanks that goes under it
    let preamble = &t[..from];
    let mut at = 0;
    for shown in SHOWN.find_iter(preamble) {
        if shown.start() < at {
            continue;
        }
        let close = group_end(preamble, shown.end() - 1).unwrap_or(preamble.len());
        cut(&mut out, &preamble[at..shown.end()], marks);
        out.push_str(&preamble[shown.end()..close]);
        at = (close + 1).min(preamble.len());
    }
    cut(&mut out, &preamble[at..], marks);
    out.push_str(inner);
    cut(&mut out, &t[from + inner.len()..], marks);
    let t = without_environments(&out, marks);
    let t = without_math(&t, marks);
    let t = without_commands(&t, marks);
    // a place where a word may be broken parts it in two for `texcount`, and so it does here
    let t = t.replace("\\-", " ");
    let t = ACCENT.replace_all(&t, "");
    let t = SPACE.replace_all(&t, " ");
    let t = ESCAPED.replace_all(&t, "$1");
    t.replace(['{', '}'], "").replace('\\', " ")
}

static SHOWN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\\(?:title|thanks)\s*(?:\[[^\]]*\]\s*)?\{").unwrap());
static WORD: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[\p{L}\p{N}]+(?:[-'’.][\p{L}\p{N}]+)*").unwrap());

/// How many words a text from `prose` has: letters and digits, with a hyphen, an apostrophe or a
/// point inside a word, as the usual count for LaTeX takes them (`texcount`).
pub(crate) fn words_in(prose: &str) -> usize {
    WORD.find_iter(prose).count()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_comment_ends_its_line_and_keeps_the_lines_number() {
        let text = "one % a comment\n% a whole line\n10\\% of it \\verb|%| stays % not this\n\\begin{comment}\ngone\n\\end{comment}\nlast";
        assert_eq!(without_comments(text), "one \n\n10\\% of it \\verb|%| stays \n\n\n\nlast");
    }

    #[test]
    fn headings_are_found_with_their_line_rank_and_plain_title() {
        let text = "\\section*{Introduction}\ntext\n\\subsection[Short]{The \\LaTeX{} way: 10\\% \\emph{more}}\n\\paragraphs{no}\n\\chapter{One {nested} group}";
        let found: Vec<(usize, usize, String)> = headings(text).into_iter().map(|h| (h.line, h.rank, h.title)).collect();
        assert_eq!(found, [(1, 2, "Introduction".into()), (3, 3, "The LaTeX way: 10% more".into()), (5, 1, "One nested group".into())]);
    }

    #[test]
    fn cited_keys_come_from_every_citing_command_once_and_in_order() {
        let text = "\\cite{r1} \\citep[see][p.~3]{b, a} \\parencite*{c} \\cites{d}{e} \\nocite{*} \\textcite[12]{r1} \\setcitestyle{round} \\bibcite{x}{1} \\Citeauthor{f}";
        assert_eq!(cite_keys(text), ["r1", "b", "a", "c", "d", "e", "f"]);
    }

    #[test]
    fn the_bibliography_is_the_files_named_and_the_entries_written_in_the_document() {
        assert_eq!(
            bibliography_files("\\bibliography{refs, more.bib}\n\\addbibresource[glob]{lit/own.bib}\\addbibresource{own.json}"),
            ["refs.bib", "more.bib", "lit/own.bib", "own.json"]
        );
        let text = "\\begin{thebibliography}{99}\n\\bibitem{r1} A. Author, \\textit{Omnes} \\textbf{13} (1916), 114--119.\n\n\\bibitem[Bo(20)]{r2}\nB. Other, Title.\n\\end{thebibliography}\n\\bibitem{no} outside";
        assert_eq!(bibitems(text), [("r1".to_string(), "A. Author, Omnes 13 (1916), 114–119.".to_string()), ("r2".to_string(), "B. Other, Title.".to_string())]);
    }

    fn counted(text: &str) -> usize {
        words_in(&prose(text, &[]))
    }

    #[test]
    fn the_words_a_reader_reads_are_counted_and_no_others() {
        // the preamble is no text
        assert_eq!(counted("\\documentclass{article}\n\\usepackage{some}\n\\newcommand{\\x}{not these}\n\\begin{document}\nThree words here.\n\\end{document}\nnothing"), 3);
        // but its title is read, and the note of thanks; the authors' names are not
        assert_eq!(counted("\\title{A Title\\\\ of Four}\n\\author{Ada Example\\thanks{Two words.}}\n\\begin{document}\n\\maketitle\nOne.\n\\end{document}"), 7);
        // a file without a document environment is all text
        assert_eq!(counted("\\section{A heading}\nTwo words. % and no comment"), 4);
        // keys, files and settings are no words; what a command sets off is
        assert_eq!(counted("See \\cite{key1,key2} and Figure~\\ref{fig:one}\\label{sec:x} in \\emph{this} \\textbf{bold claim}."), 7);
        // what a citation says in brackets is read: "p. 3"
        assert_eq!(counted("See \\cite[p.~3]{key1}."), 3);
        assert_eq!(counted("\\includegraphics[width=3cm]{pictures/plot.pdf} \\input{chapter2} \\url{https://example.org/a%20b}"), 1);
        assert_eq!(counted("\\citep[see][p.~3]{a} \\textcite[see][12]{b} \\href{https://example.org}{two words}"), 5);
        // mathematics is none, an escaped dollar is a character
        assert_eq!(counted("It costs \\$5 or $x^2 + y$ and \\[ a = b \\] or \\(c\\), also $$d$$."), 7);
        assert_eq!(counted("before\n\\begin{equation}\na word = b\n\\end{equation}\nafter"), 2);
        // a float gives its caption, a table's cells are no running text
        assert_eq!(counted("\\begin{figure}[ht]\n\\centering\n\\includegraphics{a.png}\n\\caption[Short]{A caption of \\emph{five} words}\n\\label{f}\n\\end{figure}"), 5);
        // a list of references is none
        assert_eq!(counted("Text.\n\\begin{thebibliography}{99}\n\\bibitem{r1} Many words here.\n\\end{thebibliography}"), 1);
        // footnotes are read; hyphens, apostrophes and soft hyphens leave a word whole
        assert_eq!(counted("A well-known type\\-writer\\footnote{It's here.} costs 10\\% more, Poincar\\'e said."), 11);
        assert_eq!(counted("\\begin{tabular}{lcr}\none & two \\\\\n\\end{tabular} \\verb|not text| \\LaTeX{} and/or \\TeX."), 4);
        // the abstract's heading counts, an item's label too, the authors' names do not
        assert_eq!(counted("\\begin{abstract}\nTwo words.\n\\end{abstract}\n\\begin{itemize}\n\\item[Label] one\n\\end{itemize}\n\\author[A]{\\fnms{Ada} \\snm{Lovelace}\\thanks{Corresponding author.}}"), 5);
    }

    #[test]
    fn marks_come_through_whatever_is_taken_out_around_them() {
        let text = "% a \u{E000}comment\nword \\cite{k\u{E001}ey} more";
        let prose = prose(text, &['\u{E000}', '\u{E001}']);
        let (from, to) = (prose.find('\u{E000}').unwrap(), prose.find('\u{E001}').unwrap());
        assert_eq!(words_in(&prose[from..to]), 1);
    }
}
