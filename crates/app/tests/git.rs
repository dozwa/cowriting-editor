//! The editor's hand on a repository, tried on real ones made for the test: a folder that is
//! the "server" (a bare repository), the author's clone, and a second clone that stands for
//! Overleaf or a co-author. Needs git; without it the tests say so and pass, unless
//! QUESKAT_NEED_TOOLS asks for the tools to be there.

use queskat_app::git::{abort_merge, commit, conflicts, finish_merge, merge, pull, push, resolve, set_sidecar, state, untrack_build, Sidecar, Synced, Take};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU32, Ordering};

static COUNT: AtomicU32 = AtomicU32::new(0);

fn git(folder: &Path, args: &[&str]) -> String {
    let output =
        Command::new("git").args(args).current_dir(folder).env("GIT_CONFIG_GLOBAL", "/dev/null").env("GIT_CONFIG_NOSYSTEM", "1").env("LC_ALL", "C").output().expect("git runs");
    assert!(output.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&output.stderr));
    String::from_utf8_lossy(&output.stdout).into_owned()
}

struct Repos {
    base: PathBuf,
    /// The author's clone, as git names its folder.
    mine: String,
    theirs: PathBuf,
}

impl Drop for Repos {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.base);
    }
}

impl Repos {
    fn mine(&self) -> &Path {
        Path::new(&self.mine)
    }
    fn document(&self) -> String {
        self.mine().join("paper.tex").to_string_lossy().into_owned()
    }
    fn write(&self, name: &str, text: &str) {
        let path = self.mine().join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }
    /// The other side changes a file and pushes.
    fn they_commit(&self, name: &str, text: &str) {
        git(&self.theirs, &["pull", "--quiet"]);
        std::fs::write(self.theirs.join(name), text).unwrap();
        git(&self.theirs, &["add", "--", name]);
        git(&self.theirs, &["commit", "--quiet", "-m", "theirs"]);
        git(&self.theirs, &["push", "--quiet"]);
    }
}

const PAPER: &str = "\\documentclass{article}\n\\begin{document}\nOne.\n\\bibliography{refs}\n\\end{document}\n";

/// None where git is not installed.
fn repos() -> Option<Repos> {
    if Command::new("git").arg("--version").output().is_err() {
        assert!(std::env::var_os("QUESKAT_NEED_TOOLS").is_none(), "git is not there");
        return None;
    }
    let base = std::env::temp_dir().join(format!("queskat-git-{}-{}", std::process::id(), COUNT.fetch_add(1, Ordering::SeqCst)));
    let _ = std::fs::remove_dir_all(&base);
    std::fs::create_dir_all(&base).unwrap();
    git(&base, &["init", "--quiet", "--bare", "-b", "main", "server.git"]);
    for name in ["mine", "theirs"] {
        git(&base, &["clone", "--quiet", "server.git", name]);
        let folder = base.join(name);
        git(&folder, &["config", "user.name", "A Writer"]);
        git(&folder, &["config", "user.email", "writer@example.org"]);
        git(&folder, &["config", "commit.gpgsign", "false"]);
    }
    let mine = base.join("mine");
    std::fs::write(mine.join("paper.tex"), PAPER).unwrap();
    std::fs::write(mine.join("paper.aux"), "\\relax\n").unwrap();
    std::fs::write(mine.join("paper.pdf"), "%PDF").unwrap();
    git(&mine, &["add", "--", "paper.tex", "paper.aux", "paper.pdf"]);
    git(&mine, &["commit", "--quiet", "-m", "first"]);
    git(&mine, &["push", "--quiet", "-u", "origin", "main"]);
    git(&base.join("theirs"), &["pull", "--quiet", "origin", "main"]);
    let mine = queskat_app::git::root_of(&mine.join("paper.tex").to_string_lossy()).expect("the clone is a repository");
    Some(Repos { theirs: base.join("theirs"), base, mine })
}

#[test]
fn the_state_lists_what_can_be_committed_the_document_first_and_what_it_names_ticked() {
    let Some(repos) = repos() else { return };
    assert_eq!(state(&repos.base.join("nowhere.tex").to_string_lossy(), "").unwrap(), None);
    repos.write("paper.tex", &PAPER.replace("One.", "Two."));
    repos.write("refs.bib", "@book{a,}\n");
    repos.write("notes.txt", "later\n");
    repos.write("paper.ai-register.en.md", "# Register\n");
    repos.write("paper.log", "This is pdfTeX\n");
    repos.write(".queskat/paper.tex/log.jsonl", "{}\n");
    let text = PAPER.replace("One.", "Two.");
    let found = state(&repos.document(), &text).unwrap().unwrap();
    assert_eq!((found.branch.as_deref(), found.upstream.as_deref(), found.has_remote, found.ahead, found.behind), (Some("main"), Some("origin/main"), true, 0, 0));
    assert_eq!(found.refused, None);
    assert_eq!(found.sidecar, None);
    let listed: Vec<(&str, &str, &str, bool)> = found.changed.iter().map(|file| (file.path.as_str(), file.what.as_str(), file.kind.as_str(), file.is_ticked)).collect();
    // the editor's own files are not offered before the author said they are committed along; build files never
    assert_eq!(
        listed,
        [
            ("paper.tex", "changed", "document", true),
            ("refs.bib", "new", "named", true),
            ("notes.txt", "new", "other", false),
            ("paper.ai-register.en.md", "new", "disclosure", false)
        ]
    );
    assert_eq!(found.build_files, 1);
    assert_eq!(found.tracked_build, ["paper.aux", "paper.pdf"]);
    assert!(found.document_committed.as_deref().is_some_and(|when| when.len() == 20 && when.ends_with('Z')), "{:?}", found.document_committed);
}

#[test]
fn a_commit_takes_the_chosen_files_and_leaves_what_was_staged_elsewhere() {
    let Some(repos) = repos() else { return };
    repos.write("paper.tex", &PAPER.replace("One.", "Two."));
    repos.write("refs.bib", "@book{a,}\n");
    repos.write("notes.txt", "later\n");
    repos.write("staged.txt", "staged by hand\n");
    git(repos.mine(), &["add", "--", "staged.txt"]);
    assert!(commit(&repos.mine, &[], "Edit").unwrap_err().contains("No file is chosen"));
    assert!(commit(&repos.mine, &["paper.tex".into()], " ").unwrap_err().contains("needs a message"));
    commit(&repos.mine, &["paper.tex".into(), "refs.bib".into()], "Edit paper.tex\n\nAI was used.").unwrap();
    let shown: Vec<String> = git(repos.mine(), &["show", "--name-only", "--format=%s|%b"]).lines().filter(|line| !line.is_empty()).map(String::from).collect();
    assert_eq!(shown, ["Edit paper.tex|AI was used.", "paper.tex", "refs.bib"]);
    // what was staged by hand is still staged, the other new file still new
    assert_eq!(git(repos.mine(), &["status", "--porcelain"]), "A  staged.txt\n?? notes.txt\n");
    let found = state(&repos.document(), PAPER).unwrap().unwrap();
    assert_eq!((found.ahead, found.staged_elsewhere), (1, 1));
}

#[test]
fn a_push_sends_the_commits_and_a_pull_takes_theirs_where_the_branch_only_moves_forward() {
    let Some(repos) = repos() else { return };
    assert_eq!(push(&repos.mine).unwrap(), Synced::UpToDate);
    assert_eq!(pull(&repos.mine).unwrap(), Synced::UpToDate);
    repos.write("paper.tex", &PAPER.replace("One.", "Two."));
    commit(&repos.mine, &["paper.tex".into()], "Edit").unwrap();
    assert_eq!(push(&repos.mine).unwrap(), Synced::Done { commits: 1 });
    assert_eq!(state(&repos.document(), "").unwrap().unwrap().ahead, 0);

    repos.they_commit("paper.tex", &PAPER.replace("One.", "Three."));
    assert_eq!(pull(&repos.mine).unwrap(), Synced::Done { commits: 1 });
    assert!(std::fs::read_to_string(repos.document()).unwrap().contains("Three."));
}

#[test]
fn where_both_sides_have_commits_nothing_is_forced_and_nothing_is_changed() {
    let Some(repos) = repos() else { return };
    repos.they_commit("other.tex", "theirs\n");
    repos.write("paper.tex", &PAPER.replace("One.", "Two."));
    commit(&repos.mine, &["paper.tex".into()], "Edit").unwrap();
    // the server has what this computer lacks: the push is refused, not forced
    assert_eq!(push(&repos.mine).unwrap(), Synced::Rejected);
    let head = git(repos.mine(), &["rev-parse", "HEAD"]);
    assert_eq!(pull(&repos.mine).unwrap(), Synced::Diverged { ahead: 1, behind: 1 });
    assert_eq!(git(repos.mine(), &["rev-parse", "HEAD"]), head);
    assert!(!repos.mine().join("other.tex").exists());
}

#[test]
fn a_pull_that_would_write_over_unsaved_work_changes_nothing_and_says_so() {
    let Some(repos) = repos() else { return };
    repos.they_commit("paper.tex", &PAPER.replace("One.", "Three."));
    repos.write("paper.tex", &PAPER.replace("One.", "Mine, not committed."));
    let refused = pull(&repos.mine).unwrap_err();
    assert!(refused.contains("nothing was changed"), "{refused}");
    assert!(std::fs::read_to_string(repos.document()).unwrap().contains("Mine, not committed."));
}

#[test]
fn each_answer_about_the_editors_own_files_is_kept_and_does_what_it_says() {
    let Some(repos) = repos() else { return };
    repos.write(".queskat/paper.tex/log.jsonl", "{}\n");
    repos.write("paper.queskat.json", "{}\n");
    let offered = |repos: &Repos| state(&repos.document(), PAPER).unwrap().unwrap().changed.iter().map(|file| file.path.clone()).collect::<Vec<_>>();

    set_sidecar(&repos.mine, Sidecar::Commit).unwrap();
    assert_eq!(state(&repos.document(), PAPER).unwrap().unwrap().sidecar, Some(Sidecar::Commit));
    assert_eq!(offered(&repos), [".queskat/paper.tex/log.jsonl", "paper.queskat.json"]);

    // on this computer only: nothing in the folder changes, and git no longer sees the files
    set_sidecar(&repos.mine, Sidecar::Exclude).unwrap();
    assert_eq!(state(&repos.document(), PAPER).unwrap().unwrap().sidecar, Some(Sidecar::Exclude));
    assert_eq!(git(repos.mine(), &["status", "--porcelain"]), "");
    assert!(!repos.mine().join(".gitignore").exists());

    // for everyone: the ignore file is the change, and it is the author's to commit
    set_sidecar(&repos.mine, Sidecar::Ignore).unwrap();
    set_sidecar(&repos.mine, Sidecar::Ignore).unwrap();
    assert_eq!(std::fs::read_to_string(repos.mine().join(".gitignore")).unwrap(), ".queskat/\n.cowriting/\n*.queskat.json\n");
    assert_eq!(offered(&repos), [".gitignore"]);
}

#[test]
fn build_files_leave_the_versioning_in_a_commit_of_their_own_and_stay_on_disk() {
    let Some(repos) = repos() else { return };
    // a build that changed them: counted, and not offered for a commit, the built PDF neither
    repos.write("paper.pdf", "built again");
    repos.write("paper.aux", "built again");
    let found = state(&repos.document(), PAPER).unwrap().unwrap();
    assert_eq!((found.changed.len(), found.build_files), (0, 2));
    git(repos.mine(), &["checkout", "--", "paper.pdf", "paper.aux"]);
    repos.write("staged.txt", "by hand\n");
    git(repos.mine(), &["add", "--", "staged.txt"]);
    let build = vec!["paper.aux".to_string(), "paper.pdf".to_string()];
    assert!(untrack_build(&repos.mine, &build, "Stop versioning build files").unwrap_err().contains("staged in this repository outside the editor"));
    git(repos.mine(), &["rm", "--cached", "--quiet", "--", "staged.txt"]);
    std::fs::remove_file(repos.mine().join("staged.txt")).unwrap();

    untrack_build(&repos.mine, &build, "Stop versioning build files").unwrap();
    assert!(repos.mine().join("paper.aux").exists() && repos.mine().join("paper.pdf").exists());
    assert_eq!(std::fs::read_to_string(repos.mine().join(".gitignore")).unwrap(), "*.aux\n/paper.pdf\n");
    assert_eq!(git(repos.mine(), &["status", "--porcelain"]), "");
    let found = state(&repos.document(), PAPER).unwrap().unwrap();
    assert!(found.tracked_build.is_empty());
    assert_eq!(found.ahead, 1);
}

#[test]
fn a_repository_in_the_middle_of_something_or_on_no_branch_is_left_alone_in_words() {
    let Some(repos) = repos() else { return };
    git(repos.mine(), &["checkout", "--quiet", "--detach"]);
    let found = state(&repos.document(), PAPER).unwrap().unwrap();
    assert!(found.refused.as_deref().is_some_and(|why| why.contains("not on a branch")), "{:?}", found.refused);
    repos.write("paper.tex", "changed\n");
    assert!(commit(&repos.mine, &["paper.tex".into()], "Edit").unwrap_err().contains("not on a branch"));
    assert!(pull(&repos.mine).unwrap_err().contains("not on a branch"));
    git(repos.mine(), &["checkout", "--quiet", "main"]);

    // a branch the server does not know
    git(repos.mine(), &["checkout", "--quiet", "-b", "draft"]);
    assert!(push(&repos.mine).unwrap_err().contains("follows no branch on the server"));
}

/// Both sides changed the paper: mine its third line, theirs as given; and the pull has said so.
fn diverged(repos: &Repos, theirs: &str) {
    repos.they_commit("paper.tex", theirs);
    repos.write("paper.tex", &PAPER.replace("One.", "Mine."));
    commit(&repos.mine, &["paper.tex".into()], "Edit").unwrap();
    assert_eq!(pull(&repos.mine).unwrap(), Synced::Diverged { ahead: 1, behind: 1 });
}

#[test]
fn commits_of_both_sides_that_touch_different_lines_are_merged_and_can_be_pushed() {
    let Some(repos) = repos() else { return };
    diverged(&repos, &PAPER.replace("\\end{document}", "Theirs.\n\\end{document}"));
    assert_eq!(merge(&repos.mine).unwrap(), Synced::Done { commits: 1 });
    let text = std::fs::read_to_string(repos.document()).unwrap();
    assert!(text.contains("Mine.") && text.contains("Theirs."), "{text}");
    assert!(!state(&repos.document(), &text).unwrap().unwrap().is_merging);
    assert_eq!(push(&repos.mine).unwrap(), Synced::Done { commits: 2 });
}

#[test]
fn a_conflict_waits_for_the_author_who_solves_it_place_by_place_and_finishes() {
    let Some(repos) = repos() else { return };
    diverged(&repos, &PAPER.replace("One.", "Theirs."));
    assert_eq!(merge(&repos.mine).unwrap(), Synced::Conflicts { files: 1 });
    let found = state(&repos.document(), "").unwrap().unwrap();
    assert!(found.is_merging && found.refused.is_none());
    // nothing else is done while the merge waits
    assert!(commit(&repos.mine, &["paper.tex".into()], "Edit").unwrap_err().contains("merge is under way"));
    assert!(push(&repos.mine).unwrap_err().contains("merge is under way"));
    assert!(finish_merge(&repos.mine).unwrap_err().contains("still hold a conflict"));

    let open = conflicts(&repos.mine, &repos.document()).unwrap();
    assert_eq!(open.len(), 1);
    assert!(open[0].is_document && open[0].what == "both");
    assert_eq!((open[0].hunks.len(), open[0].hunks[0].line, open[0].hunks[0].mine.as_str(), open[0].hunks[0].theirs.as_str()), (1, 3, "Mine.\n", "Theirs.\n"));
    // an answer for a place that is not there
    assert!(resolve(&repos.mine, "paper.tex", &[Take::Mine, Take::Mine]).is_err());
    resolve(&repos.mine, "paper.tex", &[Take::Both]).unwrap();
    assert_eq!(std::fs::read_to_string(repos.document()).unwrap(), PAPER.replace("One.", "Mine.\nTheirs."));
    assert!(conflicts(&repos.mine, &repos.document()).unwrap().is_empty());
    finish_merge(&repos.mine).unwrap();
    assert!(!state(&repos.document(), "").unwrap().unwrap().is_merging);
    assert_eq!(push(&repos.mine).unwrap(), Synced::Done { commits: 2 });
}

#[test]
fn a_merge_that_is_stopped_leaves_the_folder_as_it_was() {
    let Some(repos) = repos() else { return };
    diverged(&repos, &PAPER.replace("One.", "Theirs."));
    let head = git(repos.mine(), &["rev-parse", "HEAD"]);
    assert_eq!(merge(&repos.mine).unwrap(), Synced::Conflicts { files: 1 });
    abort_merge(&repos.mine).unwrap();
    assert_eq!(git(repos.mine(), &["rev-parse", "HEAD"]), head);
    assert_eq!(std::fs::read_to_string(repos.document()).unwrap(), PAPER.replace("One.", "Mine."));
    let found = state(&repos.document(), "").unwrap().unwrap();
    assert!(!found.is_merging && found.changed.is_empty());
}

#[test]
fn a_file_that_is_no_text_or_was_deleted_on_one_side_is_taken_whole() {
    let Some(repos) = repos() else { return };
    repos.write("fig.png", "\u{0}first");
    repos.write("notes.txt", "notes\n");
    commit(&repos.mine, &["fig.png".into(), "notes.txt".into()], "Add").unwrap();
    push(&repos.mine).unwrap();
    git(&repos.theirs, &["pull", "--quiet"]);
    std::fs::write(repos.theirs.join("fig.png"), "\u{0}theirs").unwrap();
    git(&repos.theirs, &["rm", "--quiet", "notes.txt"]);
    git(&repos.theirs, &["commit", "--quiet", "-am", "theirs"]);
    git(&repos.theirs, &["push", "--quiet"]);
    repos.write("fig.png", "\u{0}mine");
    repos.write("notes.txt", "my notes\n");
    commit(&repos.mine, &["fig.png".into(), "notes.txt".into()], "Edit").unwrap();
    pull(&repos.mine).unwrap();
    assert_eq!(merge(&repos.mine).unwrap(), Synced::Conflicts { files: 2 });
    let open = conflicts(&repos.mine, &repos.document()).unwrap();
    assert_eq!(open.iter().map(|file| (file.path.as_str(), file.what.as_str(), file.hunks.len())).collect::<Vec<_>>(), [("fig.png", "both", 0), ("notes.txt", "deletedThere", 0)]);
    // a whole file is mine or theirs, not both
    assert!(resolve(&repos.mine, "fig.png", &[Take::Both]).is_err());
    resolve(&repos.mine, "fig.png", &[Take::Theirs]).unwrap();
    assert_eq!(std::fs::read_to_string(repos.mine().join("fig.png")).unwrap(), "\u{0}theirs");
    // theirs deleted the notes
    resolve(&repos.mine, "notes.txt", &[Take::Theirs]).unwrap();
    assert!(!repos.mine().join("notes.txt").exists());
    finish_merge(&repos.mine).unwrap();
    assert!(git(repos.mine(), &["status", "--porcelain"]).is_empty());
}

#[test]
fn a_merge_over_work_that_is_not_committed_changes_nothing_and_says_so() {
    let Some(repos) = repos() else { return };
    diverged(&repos, &PAPER.replace("One.", "Theirs."));
    repos.write("paper.tex", &PAPER.replace("One.", "Not committed."));
    let refused = merge(&repos.mine).unwrap_err();
    assert!(refused.contains("nothing was changed"), "{refused}");
    assert!(std::fs::read_to_string(repos.document()).unwrap().contains("Not committed."));
    assert!(!state(&repos.document(), "").unwrap().unwrap().is_merging);
}
