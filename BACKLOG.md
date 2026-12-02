# Backlog

Asked for, not built, in no order.

- **German, what is left.** The window is in German, and so are the experts that come with the
  editor. What the app itself reports is still English: error messages about files, providers and
  the export. The log and the disclosure keep the experts' English names, so a log reads the same
  whatever the window was set to. The menu at the top of the screen (File, Edit, View) is the
  system's standard one and English as well.
- **Updates, what is left.** The key for updates is set from 0.2.2 on, and an update was
  fetched and installed in a dress rehearsal on a Mac (`scripts/update-rehearsal.sh`). Never yet
  between two published releases, never on Windows or Linux, and the workflow `Updates` that
  writes the file editors ask at has not run on GitHub (#33, #62). "Check for Updates…" is in the
  menu at the top of the screen on macOS only; elsewhere it is in Settings under About.
- **More languages.** A language is a folder in `ui/src/i18n` and one line in its `index.ts`; the
  writing language, the AI's language and the disclosure know English and German only.
- **Projects, what is left.** A document moved outside the editor without its `.queskat` folder
  loses its log and its project settings; the editor cannot tell it from a new file. A scanned PDF
  cannot be linked (no text recognition). The look and the shortcuts are the same for all projects.
  In a project of several files one file cannot set a shared setting differently for itself; an export of the whole takes the first file's front
  matter and does not shift the levels of headings (#26).
  Its shared settings are found by the id in the project's file, so two copies of that file share them.
