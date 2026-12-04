//! The repository a document lies in, through the `git` installed on the computer: so the
//! author's own sign-in (credential helper, SSH agent) and identity hold, and the editor keeps
//! none of them. What git says is read by pure functions; there is one way a command is run.
//!
//! The editor commits the files the author chose, pulls where that only moves the branch
//! forward, merges where both sides have commits (the author says which side holds where they
//! changed the same lines, and can stop the merge at any point), and pushes. It never forces a push, rewrites a commit, resets, stashes, cleans, adds
//! everything, changes the branch, passes over a hook, or writes an identity or a token.

use crate::export::find_program;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;

/// The endings of files LaTeX makes while it builds: not the author's work, and never offered for a commit.
const BUILD_ENDINGS: &[&str] =
    &[".aux", ".log", ".fls", ".fdb_latexmk", ".synctex.gz", ".synctex", ".out", ".toc", ".lof", ".lot", ".blg", ".bcf", ".run.xml", ".nav", ".snm", ".vrb", ".xdv"];
/// What the editor keeps beside a document, as lines of an ignore file.
const SIDECAR_PATTERNS: &[&str] = &[".queskat/", ".cowriting/", "*.queskat.json"];
/// The setting of the repository that holds the author's answer about those files.
const SIDECAR_SETTING: &str = "queskat.sidecar";

/// What the author decided about the editor's own files in this repository.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Sidecar {
    /// Left out on this computer only (`.git/info/exclude`): nothing of it reaches anyone.
    Exclude,
    /// Left out by the repository's `.gitignore`, which is itself committed and shared.
    Ignore,
    /// Committed along with the document.
    Commit,
}

impl Sidecar {
    fn name(self) -> &'static str {
        match self {
            Sidecar::Exclude => "exclude",
            Sidecar::Ignore => "ignore",
            Sidecar::Commit => "commit",
        }
    }
    fn of(name: &str) -> Option<Sidecar> {
        [Sidecar::Exclude, Sidecar::Ignore, Sidecar::Commit].into_iter().find(|choice| choice.name() == name.trim())
    }
}

/// A file that differs from the last commit, as the commit dialog lists it.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Changed {
    /// From the repository's folder, with `/`.
    pub path: String,
    /// `new`, `changed`, `deleted` or `conflict`.
    pub what: String,
    /// `document` (the open one), `named` (the document names it: a bibliography, a picture, an
    /// included file), `disclosure`, `sidecar` (the editor's own files) or `other`.
    pub kind: String,
    /// Whether the dialog starts with it ticked.
    pub is_ticked: bool,
}

/// The repository as the window shows it.
#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct GitState {
    pub root: String,
    /// None with a detached HEAD.
    pub branch: Option<String>,
    /// The branch on the server this one follows, as `origin/main`.
    pub upstream: Option<String>,
    pub has_remote: bool,
    /// Commits here that the server does not have, and the other way round, as of the last fetch.
    pub ahead: usize,
    pub behind: usize,
    /// What the author can commit, the document first.
    pub changed: Vec<Changed>,
    /// Build files that differ or are new: counted, never offered.
    pub build_files: usize,
    /// Build files the repository versions: the editor offers to take them out.
    pub tracked_build: Vec<String>,
    /// Files staged outside the editor: a commit here leaves them as they are.
    pub staged_elsewhere: usize,
    /// What the author answered about the editor's own files; None when they were not asked yet.
    pub sidecar: Option<Sidecar>,
    /// Why the editor does not commit, pull or push here, in words; None when it does.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub refused: Option<String>,
    /// When the document was last committed, as UTC (`2026-12-03T10:00:00Z`); None when never.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub document_committed: Option<String>,
    /// How often the AI was asked about this document since then, by its log: the commit's message says so.
    pub ai_turns: usize,
    /// A merge is under way: the author solves its conflicts and finishes it, or stops it.
    pub is_merging: bool,
}

/// How the author solves one place where both sides changed the same lines, or one file.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Take {
    Mine,
    Theirs,
    /// Mine, then theirs: for a place in a text only.
    Both,
}

/// One place in a file where both sides changed the same lines.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Hunk {
    /// The line in the file as it lies in the folder now, where git's marks begin.
    pub line: usize,
    pub mine: String,
    pub theirs: String,
}

/// A file the merge could not put together by itself.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Conflict {
    pub path: String,
    pub is_document: bool,
    /// `both` (changed on both sides), `deletedHere`, `deletedThere` or `deletedBoth`.
    pub what: String,
    /// The places, for a text changed on both sides; empty where the file is taken whole
    /// (not a text, or deleted on one side).
    pub hunks: Vec<Hunk>,
}

/// What a pull or a push came to.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", tag = "outcome")]
pub enum Synced {
    /// Nothing to do.
    UpToDate,
    /// The branch moved forward by this many commits.
    Done { commits: usize },
    /// Both sides have commits the other lacks: nothing was changed.
    Diverged { ahead: usize, behind: usize },
    /// The server has commits this computer lacks: pull first.
    Rejected,
    /// The server did not accept the sign-in git has.
    NoSignIn { said: String },
    /// The merge is begun and waits for the author: this many files hold conflicts.
    Conflicts { files: usize },
}

/// What a command of git gave back.
struct Ran {
    ok: bool,
    out: String,
    err: String,
}

/// The command that talks to a server now, so that it can be stopped.
static RUNNING: Mutex<Option<u32>> = Mutex::new(None);

/// Addresses with a name or a token in them, with that part taken out: what git says is shown to the author and may be copied on.
pub fn without_secrets(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find("://") {
        let (before, after) = rest.split_at(at + 3);
        out.push_str(before);
        let end = after.find(|c: char| c.is_whitespace() || c == '/' || c == '\'' || c == '"').unwrap_or(after.len());
        match after[..end].rfind('@') {
            Some(sign) => {
                out.push_str("…@");
                rest = &after[sign + 1..];
            }
            None => rest = after,
        }
    }
    out.push_str(rest);
    out
}

fn git() -> Result<PathBuf, String> {
    find_program("git")
        .ok_or_else(|| "git is not installed on this computer, so the editor cannot commit or sync. Install it from git-scm.com, then open the document again.".to_string())
}

/// Runs git in a folder. It never asks at a terminal, and answers in English whatever the computer's language is.
fn run_in(folder: &Path, args: &[&str], is_stoppable: bool) -> Result<Ran, String> {
    let mut command = Command::new(git()?);
    // a repository's own settings may name programs to run for a status; the editor only looks
    command.args(["-c", "core.fsmonitor=false", "-c", "core.quotepath=false"]).args(args).current_dir(folder);
    command.env("GIT_TERMINAL_PROMPT", "0").env("LC_ALL", "C").env("LANGUAGE", "C").env("GIT_OPTIONAL_LOCKS", "0");
    command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // no console window
    }
    let child = command.spawn().map_err(|e| format!("git could not be started: {e}"))?;
    if is_stoppable {
        *RUNNING.lock().unwrap() = Some(child.id());
    }
    let output = child.wait_with_output();
    if is_stoppable {
        *RUNNING.lock().unwrap() = None;
    }
    let output = output.map_err(|e| format!("git did not finish: {e}"))?;
    Ok(Ran { ok: output.status.success(), out: String::from_utf8_lossy(&output.stdout).into_owned(), err: without_secrets(String::from_utf8_lossy(&output.stderr).trim()) })
}

fn run(root: &str, args: &[&str]) -> Result<Ran, String> {
    run_in(Path::new(root), args, false)
}

/// Stops the pull or push that is talking to the server.
pub fn stop() {
    if let Some(id) = *RUNNING.lock().unwrap() {
        let mut command = if cfg!(windows) { Command::new("taskkill") } else { Command::new("kill") };
        if cfg!(windows) {
            command.args(["/PID", &id.to_string(), "/T", "/F"]);
        } else {
            command.arg(id.to_string());
        }
        let _ = command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status();
    }
}

/// The folder of the repository a file lies in; None when it lies in none, or git is not there.
pub fn root_of(document: &str) -> Option<String> {
    let folder = Path::new(document).parent()?;
    let ran = run_in(folder, &["rev-parse", "--show-toplevel"], false).ok()?;
    ran.ok.then(|| ran.out.trim().to_string()).filter(|root| !root.is_empty())
}

/// A path as git names it: from the repository's folder, with `/`.
fn inside(root: &str, path: &str) -> Option<String> {
    let (root, path) = (std::fs::canonicalize(root).ok()?, std::fs::canonicalize(path).ok()?);
    Some(path.strip_prefix(&root).ok()?.to_string_lossy().replace('\\', "/"))
}

pub fn is_build_file(path: &str) -> bool {
    let lower = path.to_lowercase();
    BUILD_ENDINGS.iter().any(|ending| lower.ends_with(ending))
}

fn is_sidecar(path: &str) -> bool {
    path.split('/').any(|part| part == ".queskat" || part == ".cowriting") || path.ends_with(".queskat.json")
}

fn is_disclosure(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    name.contains(".ai-register.") || name.contains(".ai-disclosure.") || name.contains(".ai-statement.")
}

/// What `git status --porcelain=v2 -z --branch` said.
#[derive(Debug, Default, PartialEq)]
pub struct Status {
    pub branch: Option<String>,
    pub upstream: Option<String>,
    pub ahead: usize,
    pub behind: usize,
    /// Path, what happened to it in the working folder against the last commit, whether the index holds a change of it.
    pub files: Vec<(String, &'static str, bool)>,
}

pub fn parse_status(text: &str) -> Status {
    let mut status = Status::default();
    let mut records = text.split('\0');
    while let Some(record) = records.next() {
        if let Some(head) = record.strip_prefix("# branch.head ") {
            status.branch = (head != "(detached)").then(|| head.to_string());
        } else if let Some(upstream) = record.strip_prefix("# branch.upstream ") {
            status.upstream = Some(upstream.to_string());
        } else if let Some(counts) = record.strip_prefix("# branch.ab ") {
            let mut parts = counts.split(' ');
            status.ahead = parts.next().and_then(|n| n.trim_start_matches('+').parse().ok()).unwrap_or(0);
            status.behind = parts.next().and_then(|n| n.trim_start_matches('-').parse().ok()).unwrap_or(0);
        } else if let Some(path) = record.strip_prefix("? ") {
            status.files.push((path.to_string(), "new", false));
        } else if record.starts_with("1 ") || record.starts_with("2 ") {
            let is_renamed = record.starts_with("2 ");
            let fields: Vec<&str> = record.splitn(if is_renamed { 10 } else { 9 }, ' ').collect();
            let (Some(xy), Some(path)) = (fields.get(1), fields.last()) else { continue };
            if is_renamed {
                // the name it had comes as a record of its own
                records.next();
            }
            let (x, y) = (xy.as_bytes()[0], xy.as_bytes().get(1).copied().unwrap_or(b'.'));
            let what = if y == b'D' || (x == b'D' && y == b'.') {
                "deleted"
            } else if x == b'A' {
                "new"
            } else {
                "changed"
            };
            status.files.push((path.to_string(), what, x != b'.'));
        } else if record.starts_with("u ") {
            if let Some(path) = record.splitn(11, ' ').last() {
                status.files.push((path.to_string(), "conflict", true));
            }
        }
    }
    status
}

/// The files of the repository that the document's text names, each as a path from the
/// repository's folder: with its ending or without, as LaTeX and markdown both allow.
fn is_named(text: &str, document_folder: &str, path: &str) -> bool {
    let from_document = match document_folder {
        "" => path,
        folder => match path.strip_prefix(folder).and_then(|rest| rest.strip_prefix('/')) {
            Some(rest) => rest,
            None => return false,
        },
    };
    let without_ending = from_document.rsplit_once('.').map_or(from_document, |(stem, _)| stem);
    // the name stands by itself: no longer name around it, and no other ending after it
    let is_whole = |found: usize, len: usize| {
        let is_part = |c: char| c.is_alphanumeric() || c == '_' || c == '-' || c == '/';
        let mut after = text[found + len..].chars();
        let is_longer = match after.next() {
            Some('.') => after.next().is_some_and(char::is_alphanumeric),
            Some(c) => is_part(c),
            None => false,
        };
        !text[..found].chars().next_back().is_some_and(is_part) && !is_longer
    };
    [from_document, without_ending].iter().filter(|name| name.len() > 2).any(|name| text.match_indices(name).any(|(found, _)| is_whole(found, name.len())))
}

/// Whether git's own folder holds this file: its mark that something is under way.
fn is_there(root: &str, name: &str) -> bool {
    run(root, &["rev-parse", "--absolute-git-dir"]).is_ok_and(|ran| ran.ok && Path::new(ran.out.trim()).join(name).exists())
}

pub fn is_merging(root: &str) -> bool {
    is_there(root, "MERGE_HEAD")
}

const MERGE_FIRST: &str =
    "A merge is under way in this repository. Solve its conflicts and finish it, or stop it, in the Sync dialog; after that the editor commits and syncs again.";

/// Why the editor keeps its hands off this repository for now.
fn refusal(root: &str, status: &Status, has_remote: bool) -> Option<String> {
    let is_there = |name: &str| is_there(root, name);
    if is_there("rebase-merge") || is_there("rebase-apply") || is_there("CHERRY_PICK_HEAD") || is_there("REVERT_HEAD") || is_there("BISECT_LOG") {
        return Some("Something was started in this repository outside the editor and is not finished (a rebase, a cherry-pick, a revert or a bisect). Finish it there first; the editor does not touch a repository in that state.".into());
    }
    if run(root, &["rev-parse", "--show-superproject-working-tree"]).is_ok_and(|ran| !ran.out.trim().is_empty()) {
        return Some(
            "This folder is a submodule of another repository. The editor does not commit or sync in submodules: what is recorded there concerns the repository around it too."
                .into(),
        );
    }
    if status.branch.is_none() {
        return Some("This repository is not on a branch (a \"detached HEAD\"): a commit made here would belong to none. Switch to a branch with git first.".into());
    }
    let _ = has_remote;
    None
}

/// The repository of a document; None when it lies in none. `text` is the document as the window has it.
pub fn state(document: &str, text: &str) -> Result<Option<GitState>, String> {
    let Some(root) = root_of(document) else { return Ok(None) };
    let listed = run(&root, &["status", "--porcelain=v2", "-z", "--branch", "--untracked-files=all"])?;
    if !listed.ok {
        return Err(format!("git could not say how the repository stands: {}", listed.err));
    }
    let status = parse_status(&listed.out);
    let has_remote = run(&root, &["remote"])?.out.lines().any(|line| !line.trim().is_empty());
    let sidecar = run(&root, &["config", "--local", "--get", SIDECAR_SETTING]).ok().and_then(|ran| Sidecar::of(&ran.out));
    let document_path = inside(&root, document).unwrap_or_default();
    let document_folder = document_path.rsplit_once('/').map_or("", |(folder, _)| folder);
    let tracked = run(&root, &["ls-files", "-z"])?;
    let all: Vec<&str> = tracked.out.split('\0').filter(|path| !path.is_empty()).collect();
    // a PDF beside a LaTeX file of the same name is that file's build
    let is_built_pdf = |path: &str| path.to_lowercase().ends_with(".pdf") && all.contains(&format!("{}.tex", &path[..path.len() - 4]).as_str());
    let mut changed = Vec::new();
    let (mut build_files, mut staged_elsewhere) = (0, 0);
    for (path, what, is_staged) in &status.files {
        if *is_staged {
            staged_elsewhere += 1;
        }
        if is_build_file(path) || is_built_pdf(path) {
            build_files += 1;
            continue;
        }
        let kind = if *path == document_path {
            "document"
        } else if is_sidecar(path) {
            "sidecar"
        } else if is_disclosure(path) {
            "disclosure"
        } else if is_named(text, document_folder, path) {
            "named"
        } else {
            "other"
        };
        // the editor's own files are offered only where the author said they are committed along
        if kind == "sidecar" && sidecar != Some(Sidecar::Commit) {
            continue;
        }
        changed.push(Changed { path: path.clone(), what: what.to_string(), kind: kind.into(), is_ticked: *what != "conflict" && matches!(kind, "document" | "named" | "sidecar") });
    }
    let rank = |kind: &str| ["document", "named", "sidecar", "other", "disclosure"].iter().position(|known| *known == kind).unwrap_or(9);
    changed.sort_by(|a, b| rank(&a.kind).cmp(&rank(&b.kind)).then_with(|| a.path.cmp(&b.path)));
    let tracked_build = all.iter().filter(|path| is_build_file(path) || is_built_pdf(path)).map(|path| path.to_string()).collect();
    let document_committed = match document_path.as_str() {
        "" => None,
        path => run_utc(&root, &["log", "-1", "--date=format-local:%Y-%m-%dT%H:%M:%SZ", "--format=%cd", "--", path]).filter(|when| !when.is_empty()),
    };
    let is_merging = is_merging(&root);
    Ok(Some(GitState {
        refused: refusal(&root, &status, has_remote),
        root,
        branch: status.branch,
        upstream: status.upstream,
        has_remote,
        ahead: status.ahead,
        behind: status.behind,
        changed,
        build_files,
        tracked_build,
        staged_elsewhere,
        sidecar,
        document_committed,
        ai_turns: 0,
        is_merging,
    }))
}

/// A command whose dates are wanted in UTC.
fn run_utc(root: &str, args: &[&str]) -> Option<String> {
    let mut command = Command::new(git().ok()?);
    command.args(args).current_dir(root).env("TZ", "UTC").env("LC_ALL", "C").env("GIT_OPTIONAL_LOCKS", "0").stdin(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let output = command.output().ok()?;
    output.status.success().then(|| String::from_utf8_lossy(&output.stdout).trim().to_string())
}

/// Adds lines to an ignore file, each once, and leaves what stands there as it stands.
fn add_lines(file: &Path, lines: &[&str]) -> Result<(), String> {
    let was = std::fs::read_to_string(file).unwrap_or_default();
    let missing: Vec<&str> = lines.iter().copied().filter(|line| !was.lines().any(|known| known.trim() == *line)).collect();
    if missing.is_empty() {
        return Ok(());
    }
    let ending = if was.contains("\r\n") { "\r\n" } else { "\n" };
    let mut now = was.clone();
    if !now.is_empty() && !now.ends_with('\n') {
        now.push_str(ending);
    }
    for line in missing {
        now.push_str(line);
        now.push_str(ending);
    }
    if let Some(folder) = file.parent() {
        std::fs::create_dir_all(folder).map_err(|e| format!("{} could not be made: {e}", folder.display()))?;
    }
    std::fs::write(file, now).map_err(|e| format!("{} could not be written: {e}", file.display()))
}

/// Keeps the author's answer about the editor's own files, and does what it says.
pub fn set_sidecar(root: &str, choice: Sidecar) -> Result<(), String> {
    match choice {
        Sidecar::Exclude => {
            let path = run(root, &["rev-parse", "--git-path", "info/exclude"])?;
            if !path.ok {
                return Err(format!("git did not say where its list of left-out files is: {}", path.err));
            }
            add_lines(&Path::new(root).join(path.out.trim()), SIDECAR_PATTERNS)?;
        }
        Sidecar::Ignore => add_lines(&Path::new(root).join(".gitignore"), SIDECAR_PATTERNS)?,
        Sidecar::Commit => {}
    }
    let kept = run(root, &["config", "--local", SIDECAR_SETTING, choice.name()])?;
    if !kept.ok {
        return Err(format!("The answer could not be kept in the repository's settings: {}", kept.err));
    }
    Ok(())
}

fn refused_now(root: &str) -> Result<(), String> {
    if is_merging(root) {
        return Err(MERGE_FIRST.into());
    }
    let listed = run(root, &["status", "--porcelain=v2", "-z", "--branch", "--untracked-files=no"])?;
    match refusal(root, &parse_status(&listed.out), true) {
        Some(why) => Err(why),
        None => Ok(()),
    }
}

/// Commits these files and no others: what was staged outside the editor stays staged, and is not in this commit.
pub fn commit(root: &str, paths: &[String], message: &str) -> Result<(), String> {
    if paths.is_empty() {
        return Err("No file is chosen, so there is nothing to commit.".into());
    }
    if message.trim().is_empty() {
        return Err("A commit needs a message that says what was changed.".into());
    }
    refused_now(root)?;
    let listed = run(root, &["status", "--porcelain=v2", "-z", "--untracked-files=all"])?;
    let status = parse_status(&listed.out);
    if let Some(conflict) = paths.iter().find(|path| status.files.iter().any(|(known, what, _)| known == *path && *what == "conflict")) {
        return Err(format!("{conflict} holds a conflict that is not solved, so it cannot be committed."));
    }
    // a new file has to be made known first; of the others git takes the state in the folder
    let new: Vec<&str> =
        paths.iter().filter(|path| status.files.iter().any(|(known, what, is_staged)| known == *path && *what == "new" && !is_staged)).map(String::as_str).collect();
    if !new.is_empty() {
        let mut args = vec!["add", "--"];
        args.extend(&new);
        let added = run(root, &args)?;
        if !added.ok {
            return Err(format!("git did not take the new files: {}", added.err));
        }
    }
    let mut args = vec!["commit", "-m", message, "--"];
    args.extend(paths.iter().map(String::as_str));
    let made = run(root, &args)?;
    if made.ok {
        return Ok(());
    }
    let said = if made.err.is_empty() { made.out.trim().to_string() } else { made.err };
    Err(no_identity(&said).unwrap_or_else(|| format!("git did not make the commit: {said}")))
}

/// What to say where git does not know who commits.
fn no_identity(said: &str) -> Option<String> {
    (said.contains("Please tell me who you are") || said.contains("empty ident") || said.contains("user.email") || said.contains("identity unknown")).then(|| {
        "git does not know yet under which name and address you commit. Tell it once in a terminal (`git config --global user.name \"Your Name\"` and `git config --global user.email you@example.org`), then try again. The editor does not set them for you.".to_string()
    })
}

/// Takes build files out of the versioning (they stay on disk), names their kinds in `.gitignore`
/// and commits that, as a commit of its own. Refused while other changes are staged, which the commit would take along.
pub fn untrack_build(root: &str, paths: &[String], message: &str) -> Result<(), String> {
    if paths.is_empty() {
        return Ok(());
    }
    refused_now(root)?;
    let status = parse_status(&run(root, &["status", "--porcelain=v2", "-z", "--untracked-files=no"])?.out);
    if status.files.iter().any(|(_, _, is_staged)| *is_staged) {
        return Err("Changes are staged in this repository outside the editor, and this commit would take them along. Commit them or unstage them with git first.".into());
    }
    let mut lines: Vec<String> = Vec::new();
    for path in paths {
        let lower = path.to_lowercase();
        let line = match BUILD_ENDINGS.iter().find(|ending| lower.ends_with(*ending)) {
            Some(ending) => format!("*{ending}"),
            // a built PDF is named itself: other PDFs (figures) are the author's
            None => format!("/{path}"),
        };
        if !lines.contains(&line) {
            lines.push(line);
        }
    }
    let mut args = vec!["rm", "--cached", "--quiet", "--"];
    args.extend(paths.iter().map(String::as_str));
    let removed = run(root, &args)?;
    if !removed.ok {
        return Err(format!("git did not take the files out: {}", removed.err));
    }
    add_lines(&Path::new(root).join(".gitignore"), &lines.iter().map(String::as_str).collect::<Vec<_>>())?;
    let added = run(root, &["add", "--", ".gitignore"])?;
    let made = if added.ok { run(root, &["commit", "-m", message])? } else { added };
    if !made.ok {
        return Err(format!(
            "The build files are out of the versioning, but the commit was not made: {}. Commit with git, or bring them back with `git reset`.",
            if made.err.is_empty() { made.out.trim() } else { &made.err }
        ));
    }
    Ok(())
}

fn no_sign_in(said: &str) -> bool {
    let lower = said.to_lowercase();
    [
        "authentication failed",
        "could not read username",
        "could not read password",
        "permission denied",
        "terminal prompts disabled",
        "403",
        "invalid credentials",
        "host key verification failed",
    ]
    .iter()
    .any(|sign| lower.contains(sign))
}

fn branch_state(root: &str) -> Result<Status, String> {
    if is_merging(root) {
        return Err(MERGE_FIRST.into());
    }
    let listed = run(root, &["status", "--porcelain=v2", "-z", "--branch", "--untracked-files=no"])?;
    let status = parse_status(&listed.out);
    if let Some(why) = refusal(root, &status, true) {
        return Err(why);
    }
    if run(root, &["remote"])?.out.trim().is_empty() {
        return Err("This repository has no server it is connected to (no \"remote\"), so there is nothing to sync with. Commits stay on this computer.".into());
    }
    if status.upstream.is_none() {
        return Err(format!(
            "The branch {} follows no branch on the server yet. Push it once in a terminal with `git push -u origin {}`; after that the editor syncs it.",
            status.branch.as_deref().unwrap_or(""),
            status.branch.as_deref().unwrap_or("")
        ));
    }
    Ok(status)
}

/// Fetches, and moves the branch forward where that is all there is to do. Where both sides
/// have commits of their own, nothing is changed and the outcome says so.
pub fn pull(root: &str) -> Result<Synced, String> {
    branch_state(root)?;
    let fetched = run_in(Path::new(root), &["fetch", "--quiet"], true)?;
    if !fetched.ok {
        return if no_sign_in(&fetched.err) { Ok(Synced::NoSignIn { said: fetched.err }) } else { Err(format!("The server could not be reached: {}", fetched.err)) };
    }
    let status = branch_state(root)?;
    match (status.ahead, status.behind) {
        (_, 0) => Ok(Synced::UpToDate),
        (0, behind) => {
            let merged = run(root, &["merge", "--ff-only", "--quiet", "@{upstream}"])?;
            if !merged.ok {
                return Err(format!("The changes from the server were fetched but not taken, and nothing was changed: {}", merged.err));
            }
            Ok(Synced::Done { commits: behind })
        }
        (ahead, behind) => Ok(Synced::Diverged { ahead, behind }),
    }
}

/// Pushes the branch's commits to the branch it follows, plainly: what the server refuses is not forced.
pub fn push(root: &str) -> Result<Synced, String> {
    let status = branch_state(root)?;
    if status.ahead == 0 {
        return Ok(Synced::UpToDate);
    }
    let pushed = run_in(Path::new(root), &["push", "--quiet"], true)?;
    if pushed.ok {
        return Ok(Synced::Done { commits: status.ahead });
    }
    if pushed.err.contains("[rejected]") || pushed.err.contains("non-fast-forward") || pushed.err.contains("fetch first") {
        return Ok(Synced::Rejected);
    }
    if no_sign_in(&pushed.err) {
        return Ok(Synced::NoSignIn { said: pushed.err });
    }
    Err(format!("The push did not go through: {}", pushed.err))
}

/// A file's text cut at git's conflict marks.
enum Part<'a> {
    Plain(&'a str),
    Place { line: usize, mine: String, theirs: String },
}

/// The parts of a text with conflict marks; None where the marks do not pair up.
fn parts(text: &str) -> Option<Vec<Part<'_>>> {
    let is_mark = |line: &str, mark: &str| line.strip_prefix(mark).is_some_and(|rest| rest.is_empty() || rest.starts_with([' ', '\r', '\n']));
    let mut found = Vec::new();
    // 0: outside, 1: mine, 2: what both started from (shown by some settings of git), 3: theirs
    let (mut side, mut plain_from, mut at, mut began) = (0, 0, 0, 0);
    let (mut mine, mut theirs) = (String::new(), String::new());
    for (number, line) in text.split_inclusive('\n').enumerate() {
        match side {
            0 if is_mark(line, "<<<<<<<") => {
                if plain_from < at {
                    found.push(Part::Plain(&text[plain_from..at]));
                }
                (side, began) = (1, number + 1);
            }
            1 if is_mark(line, "|||||||") => side = 2,
            1 | 2 if is_mark(line, "=======") => side = 3,
            3 if is_mark(line, ">>>>>>>") => {
                found.push(Part::Place { line: began, mine: std::mem::take(&mut mine), theirs: std::mem::take(&mut theirs) });
                (side, plain_from) = (0, at + line.len());
            }
            1 => mine.push_str(line),
            3 => theirs.push_str(line),
            _ => {}
        }
        at += line.len();
    }
    if side != 0 {
        return None;
    }
    if plain_from < text.len() {
        found.push(Part::Plain(&text[plain_from..]));
    }
    Some(found)
}

/// The places of a text where both sides changed the same lines.
pub fn hunks(text: &str) -> Vec<Hunk> {
    parts(text)
        .unwrap_or_default()
        .into_iter()
        .filter_map(|part| match part {
            Part::Place { line, mine, theirs } => Some(Hunk { line, mine, theirs }),
            Part::Plain(_) => None,
        })
        .collect()
}

/// The text with each place solved as the author said, and every other byte as it was.
pub fn solved(text: &str, takes: &[Take]) -> Result<String, String> {
    let parts = parts(text).ok_or("The conflict marks in this file do not pair up, so the editor cannot solve it. Solve it with git, or stop the merge.")?;
    let places = parts.iter().filter(|part| matches!(part, Part::Place { .. })).count();
    if places != takes.len() {
        return Err("The file changed since its conflicts were shown. Look at them again, then choose.".into());
    }
    let mut takes = takes.iter();
    let mut out = String::with_capacity(text.len());
    for part in &parts {
        match part {
            Part::Plain(plain) => out.push_str(plain),
            Part::Place { mine, theirs, .. } => match takes.next() {
                Some(Take::Mine) => out.push_str(mine),
                Some(Take::Theirs) => out.push_str(theirs),
                _ => {
                    out.push_str(mine);
                    out.push_str(theirs);
                }
            },
        }
    }
    Ok(out)
}

/// The files that hold a conflict, each with the two letters git gives its state.
fn unmerged(root: &str) -> Result<Vec<(String, String)>, String> {
    let listed = run(root, &["status", "--porcelain=v2", "-z", "--untracked-files=no"])?;
    Ok(listed
        .out
        .split('\0')
        .filter(|record| record.starts_with("u "))
        .filter_map(|record| {
            let fields: Vec<&str> = record.splitn(11, ' ').collect();
            Some((fields.get(1)?.to_string(), fields.get(10)?.to_string()))
        })
        .collect())
}

/// Merges what the server has (as of the last pull) into the branch. Where git puts both sides
/// together by itself, that is a commit; where not, the merge waits for the author.
pub fn merge(root: &str) -> Result<Synced, String> {
    let status = branch_state(root)?;
    if status.behind == 0 {
        return Ok(Synced::UpToDate);
    }
    // the marks in the plain form, whatever the author's own setting is: the places are read from them
    let merged = run(root, &["-c", "merge.conflictStyle=merge", "merge", "--no-edit", "@{upstream}"])?;
    if merged.ok {
        return Ok(Synced::Done { commits: status.behind });
    }
    let said = if merged.err.is_empty() { merged.out.trim().to_string() } else { merged.err };
    if is_merging(root) {
        let files = unmerged(root)?.len();
        if files > 0 {
            return Ok(Synced::Conflicts { files });
        }
        // begun, and stopped by something else (a hook, a missing identity): nothing is left half done
        let _ = run(root, &["merge", "--abort"]);
    }
    Err(no_identity(&said).unwrap_or_else(|| format!("git did not merge, and nothing was changed: {said}")))
}

/// The conflicts of the merge that is under way. `document` is the open document's file.
pub fn conflicts(root: &str, document: &str) -> Result<Vec<Conflict>, String> {
    let document_path = inside(root, document).unwrap_or_default();
    let mut found: Vec<Conflict> = unmerged(root)?
        .into_iter()
        .map(|(state, path)| {
            let what = match state.as_str() {
                "DD" => "deletedBoth",
                "DU" | "UA" => "deletedHere",
                "UD" | "AU" => "deletedThere",
                _ => "both",
            };
            let hunks = match what {
                "both" => std::fs::read_to_string(Path::new(root).join(&path)).map(|text| hunks(&text)).unwrap_or_default(),
                _ => Vec::new(),
            };
            Conflict { is_document: path == document_path, path, what: what.into(), hunks }
        })
        .collect();
    found.sort_by(|a, b| b.is_document.cmp(&a.is_document).then_with(|| a.path.cmp(&b.path)));
    Ok(found)
}

/// Solves one file of the merge: a text place by place (one answer for each), any other file
/// whole (one answer, mine or theirs). The file is then marked as solved; the merge is not finished by it.
pub fn resolve(root: &str, path: &str, takes: &[Take]) -> Result<(), String> {
    if !is_merging(root) {
        return Err("No merge is under way in this repository.".into());
    }
    let Some((state, _)) = unmerged(root)?.into_iter().find(|(_, known)| known == path) else {
        return Err(format!("{path} holds no conflict (any more)."));
    };
    let file = Path::new(root).join(path);
    let text = if matches!(state.as_str(), "UU" | "AA") { std::fs::read_to_string(&file).ok().filter(|text| !hunks(text).is_empty()) } else { None };
    let done = match text {
        Some(text) => {
            std::fs::write(&file, solved(&text, takes)?).map_err(|e| format!("{path} could not be written: {e}"))?;
            run(root, &["add", "--", path])?
        }
        None => {
            let take = match takes {
                [take @ (Take::Mine | Take::Theirs)] => *take,
                _ => return Err(format!("{path} is taken whole: say whether yours or theirs.")),
            };
            // the index holds my version as its second, theirs as its third; a side that deleted the file has none
            let (stage, side) = if take == Take::Mine { ("2", "--ours") } else { ("3", "--theirs") };
            let has_side = run(root, &["ls-files", "--unmerged", "--", path])?.out.lines().any(|line| line.split_whitespace().nth(2) == Some(stage));
            if has_side {
                let taken = run(root, &["checkout", side, "--", path])?;
                if !taken.ok {
                    return Err(format!("git did not take that version of {path}: {}", taken.err));
                }
                run(root, &["add", "--", path])?
            } else {
                run(root, &["rm", "--quiet", "--", path])?
            }
        }
    };
    if !done.ok {
        return Err(format!("git did not mark {path} as solved: {}", done.err));
    }
    Ok(())
}

/// Stops the merge: the folder is again as it was before it.
pub fn abort_merge(root: &str) -> Result<(), String> {
    if !is_merging(root) {
        return Ok(());
    }
    let stopped = run(root, &["merge", "--abort"])?;
    if !stopped.ok {
        return Err(format!("git did not stop the merge: {}", stopped.err));
    }
    Ok(())
}

/// Finishes the merge with its commit, once every conflict is solved.
pub fn finish_merge(root: &str) -> Result<(), String> {
    if !is_merging(root) {
        return Err("No merge is under way in this repository.".into());
    }
    let open = unmerged(root)?;
    if let Some((_, path)) = open.first() {
        return Err(format!("{} file(s) still hold a conflict, the first is {path}. Solve them first, or stop the merge.", open.len()));
    }
    let made = run(root, &["commit", "--no-edit"])?;
    if !made.ok {
        let said = if made.err.is_empty() { made.out.trim().to_string() } else { made.err };
        return Err(no_identity(&said).unwrap_or_else(|| format!("git did not finish the merge: {said}")));
    }
    Ok(())
}

impl crate::Session {
    /// The conflicts of the merge under way in the open document's repository.
    pub fn git_conflicts(&self) -> Result<Vec<Conflict>, String> {
        conflicts(&self.git_root()?, &self.workspace.sidecar.document)
    }

    /// The repository the open document lies in, with how often the AI was asked since the
    /// document's last commit; None for a document in no repository.
    pub fn git_state(&self, document_text: &str) -> Result<Option<GitState>, String> {
        let Some(mut found) = state(&self.workspace.sidecar.document, document_text)? else { return Ok(None) };
        let entries = self.workspace.log.read().map_err(|e| e.to_string())?;
        // the log's times are UTC, to the second as the commit's is
        let since = found.document_committed.as_deref().map(|when| &when[..when.len().min(19)]);
        found.ai_turns =
            queskat_core::disclosure::turns(&entries).iter().filter(|turn| since.is_none_or(|since| turn.prompt.ts.get(..19).unwrap_or(&turn.prompt.ts) > since)).count();
        Ok(Some(found))
    }

    /// The folder of the open document's repository, or why there is nothing to do.
    pub fn git_root(&self) -> Result<String, String> {
        git()?;
        root_of(&self.workspace.sidecar.document).ok_or_else(|| "This document does not lie in a git repository.".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_status_is_read_with_its_branch_and_its_files() {
        // the records end with a zero byte, written `|` here
        let text = "# branch.oid 1234|# branch.head main|# branch.upstream origin/main|# branch.ab +2 -1|1 .M N... 100644 100644 100644 aaa bbb paper.tex|1 A. N... 000000 100644 100644 000 bbb new file.bib|1 .D N... 100644 100644 000000 aaa aaa gone.txt|2 R. N... 100644 100644 100644 aaa bbb R100 now.tex|was.tex|u UU N... 100644 100644 100644 100644 a b c both.tex|? fig/one.png|".replace('|', "\0");
        let status = parse_status(&text);
        assert_eq!((status.branch.as_deref(), status.upstream.as_deref(), status.ahead, status.behind), (Some("main"), Some("origin/main"), 2, 1));
        assert_eq!(
            status.files,
            [
                ("paper.tex".to_string(), "changed", false),
                ("new file.bib".to_string(), "new", true),
                ("gone.txt".to_string(), "deleted", false),
                ("now.tex".to_string(), "changed", true),
                ("both.tex".to_string(), "conflict", true),
                ("fig/one.png".to_string(), "new", false)
            ]
        );
        assert_eq!(parse_status("# branch.head (detached)\0").branch, None);
    }

    #[test]
    fn a_name_or_token_in_an_address_is_not_shown() {
        assert_eq!(
            without_secrets("fatal: unable to access 'https://me:ghp_secret@github.com/me/paper.git/': 403"),
            "fatal: unable to access 'https://…@github.com/me/paper.git/': 403"
        );
        assert_eq!(without_secrets("see https://github.com/me/paper and mail me@example.org"), "see https://github.com/me/paper and mail me@example.org");
    }

    #[test]
    fn a_file_is_named_by_the_document_with_its_ending_or_without() {
        let text = "\\input{chapters/intro}\n\\includegraphics[width=1cm]{fig/one.png}\n\\bibliography{refs}\n";
        assert!(is_named(text, "", "chapters/intro.tex"));
        assert!(is_named(text, "", "fig/one.png"));
        assert!(is_named(text, "", "refs.bib"));
        // a name with another ending is another file
        assert!(!is_named("see fig/one.png", "", "fig/one.tex"));
        assert!(!is_named(text, "", "intro.tex"));
        assert!(!is_named(text, "", "notes.txt"));
        // from the document's own folder
        assert!(is_named(text, "paper", "paper/refs.bib"));
        assert!(!is_named(text, "paper", "refs.bib"));
    }

    #[test]
    fn a_conflict_is_read_place_by_place_and_solved_without_touching_the_rest() {
        let text = "one\r\n<<<<<<< HEAD\r\nmine\r\n=======\r\ntheirs\r\n>>>>>>> origin/main\r\ntwo\n<<<<<<< HEAD\na\n||||||| base\nwas\n=======\nb\nc\n>>>>>>> origin/main\nend";
        let found = hunks(text);
        assert_eq!(found, [Hunk { line: 2, mine: "mine\r\n".into(), theirs: "theirs\r\n".into() }, Hunk { line: 8, mine: "a\n".into(), theirs: "b\nc\n".into() }]);
        assert_eq!(solved(text, &[Take::Theirs, Take::Both]).unwrap(), "one\r\ntheirs\r\ntwo\na\nb\nc\nend");
        assert_eq!(solved(text, &[Take::Mine, Take::Mine]).unwrap(), "one\r\nmine\r\ntwo\na\nend");
        // an answer too few: the file is not what was shown
        assert!(solved(text, &[Take::Mine]).is_err());
        // a line of equals signs in a text is no mark, and marks that do not pair up are not read
        assert!(hunks("Title\n=======\ntext\n").is_empty());
        assert!(hunks("<<<<<<< HEAD\nmine\n").is_empty() && solved("<<<<<<< HEAD\nmine\n", &[]).is_err());
    }

    #[test]
    fn build_files_are_known_by_their_endings() {
        assert!(is_build_file("paper.aux") && is_build_file("out/paper.synctex.gz") && is_build_file("paper.fdb_latexmk"));
        assert!(!is_build_file("paper.tex") && !is_build_file("paper.pdf") && !is_build_file("refs.bib"));
    }
}
