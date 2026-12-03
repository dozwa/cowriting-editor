<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="branding/02_Logo-kompakt_Zeichen/queskat-logo-kompakt-horizontal_dunkel_transparent.png">
    <img alt="QuesKat – Assisted Editor" src="branding/02_Logo-kompakt_Zeichen/queskat-logo-kompakt-horizontal_hell_transparent.png" width="420">
  </picture>
</p>

# QuesKat

A desktop markdown editor with assist-only AI co-writing. **You write; the AI reads along and
comments.** It gives feedback, asks questions and explains, but it has no way to change your text.
Everything it says is logged, and the log becomes your disclosure of AI use.

QuesKat is the standalone sibling of the [CoWriting plugin for Claude Code](https://github.com/dozwa/claude-cowriting)
and writes the same log format. It was called **CoWriting Editor** until November 2026.

**How to use it:** the [user guide in the wiki](https://github.com/dozwa/queskat/wiki) describes
every feature, with screenshots.

## What it does

- **Ask the AI** about your document: feedback, Socratic questions, structure, language,
  explanations. You classify each answer (used, changed, not used, information only).
- **A party of experts** (Reviewer #2, the Statistics Nerd, …) reviews your text on request or
  live while you write. You can brief them, give them background files and add experts of your own.
- **A log of every exchange**, kept beside your document, and from it a **disclosure of AI use**
  in English or German. AI text that ends up in your document is found and listed; AI use outside
  the editor can be stated, with the chat kept as the record.
- **Writing tools:** markdown with buttons, a plan with targets and progress, references from
  Zotero or bibliography files with a check at Crossref, export to PDF and Word.
- **Any AI you choose:** Claude (API key or your own Claude Code), a model on your own computer
  (Ollama, LM Studio) where nothing leaves it, or any OpenAI-compatible provider.

## Who it is for

Researchers and students writing **long texts that are their own** and for which they must be able
to say how AI was used: a thesis, a paper, a report or a proposal, where the institution or the
journal expects a disclosure. And anyone revising a draft with critical readers before somebody
else reads it.

It is not for quick notes, for having text written for you (the AI declines, and what it writes
anyway ends up in the disclosure), for reviewing other people's manuscripts or for writing together
(#1). LaTeX documents (`.tex`) are opened and worked on as they are; their PDF is built by LaTeX,
in Overleaf or on your computer, and not yet by the editor (#2).

## Getting it

**The installer.** Download the newest alpha from the [releases page](https://github.com/dozwa/queskat/releases):
macOS (Apple Silicon, signed and notarised), Windows (not signed yet) and Linux (AppImage, deb).
pandoc and Typst for the export come with it. Step by step: [Installing](https://github.com/dozwa/queskat/wiki/Installing),
then [Setting up the AI](https://github.com/dozwa/queskat/wiki/Setting-up-the-AI).

**Building it yourself.** Needs Rust, Node 22.15 or newer, and on Linux the packages Tauri lists
for WebKitGTK.

```
git clone https://github.com/dozwa/queskat.git && cd queskat
cd ui && npm install && cd ..
python3 scripts/fetch-tools.py           # pandoc and Typst for this system, checked against pinned sums
cargo test && (cd ui && npm test)       # the tests
ui/node_modules/.bin/tauri dev          # run it
ui/node_modules/.bin/tauri build        # an unsigned installer for this system
```

What you build is "QuesKat Dev": it installs beside a released QuesKat and keeps its own settings
and keys. More for development (running it in a browser, a scripted stand-in for the AI, testing
how a model behaves, the layout of the code) is in [`DEVELOPING.md`](DEVELOPING.md).

## The branches `main` and `dev`

- **`main`** is the state of the alpha that is out: what the installers on the releases page are
  built from, and what the user guide in the wiki describes.
- **`dev`** is where the work happens. It is ahead of `main` and may hold things that are not
  finished. A merge into `main` makes the next alpha. A dev build can be installed beside the
  alpha to try it: [`README-DEV.md`](README-DEV.md).

How the two are steered is in [`DEVELOPING.md`](DEVELOPING.md), signing and releasing in
[`RELEASING.md`](RELEASING.md).

## What changed

**0.2.1, alpha (2026-11-30):** the new name QuesKat and its logo; projects of several files;
going back to a saved state with the record of AI use; chats from other AI tools kept in the
record; type and layout of a PDF and a Word file, with a preview and kept layouts; find and
replace, pictures by button, drop and paste, comment out, a count of words and characters;
updates from inside the app (built, still switched off); terms of use; four tabs in the side
panel as standard.

**0.1.0, alpha (2026-11-24):** the first alpha. Ask, classify, log and disclosure; experts and
live review; plan, references and export to PDF and Word; installers for macOS, Windows and Linux.

What `dev` holds beyond the last alpha is at the top of the changelog. Every change in detail: [`CHANGELOG.md`](CHANGELOG.md).

## Privacy and licence

When you ask, your question and your document go to the AI you set up; with a model on your own
computer nothing leaves it. A document in a git repository is pushed to that repository's server
only when you press Push, with the files you chose for the commit. Details: [Privacy](https://github.com/dozwa/queskat/wiki/Privacy-and-what-is-sent-where)
in the wiki, and the privacy statement [`docs/PRIVACY.md`](docs/PRIVACY.md) ([Deutsch](docs/DATENSCHUTZ.md)).

QuesKat is free software under the MIT licence: see [LICENSE](LICENSE). Terms of use:
[`docs/TERMS.md`](docs/TERMS.md) ([Deutsch](docs/NUTZUNGSBEDINGUNGEN.md)). pandoc, Typst and the
built-in reference style keep their own licences: `src-tauri/tools/`.

Found a bug or missing something? "Report a bug" in the editor, or an [issue](https://github.com/dozwa/queskat/issues).
