# The dev app: installing the build of the branch `dev`

"CoWriting Editor Dev" is the work in progress, built from the branch `dev`. It installs beside
the alpha and keeps settings and keys of its own, so trying it changes nothing in the alpha. It is
unsigned, never checks for a newer version, and may hold things that are not finished. What it
holds beyond the last alpha is in `CHANGELOG.md` under "On `dev`, in no release".

A dev build exists only when one was asked for (`DEVELOPING.md` says how); a push alone builds no
app. The installers stay on their run for 90 days.

## Fetch the newest dev build

These commands only fetch the installer into a folder; nothing is installed until the step
below is done.

It needs the [GitHub CLI](https://cli.github.com), signed in (`gh auth login`).

```
run=$(gh run list --repo dozwa/cowriting-editor --workflow ci.yml --branch dev \
      --event workflow_dispatch --status success --limit 1 --json databaseId --jq '.[0].databaseId')

gh run download "$run" --repo dozwa/cowriting-editor --pattern '*macos*'    --dir cowriting-editor-dev   # macOS
gh run download "$run" --repo dozwa/cowriting-editor --pattern '*windows*'  --dir cowriting-editor-dev   # Windows
gh run download "$run" --repo dozwa/cowriting-editor --pattern '*ubuntu*'   --dir cowriting-editor-dev   # Linux
```

Take the one line for your system; without `--pattern` all three come. In PowerShell the first
line is `$run = gh run list … --jq '.[0].databaseId'`, and `"$run"` stays as it is. The folder
that arrives is named `cowriting-editor-dev-<commit>-<system>`, so its name says which state of
`dev` it is.

Without the command line: on the repository's page under Actions, the newest green run of "CI"
that was started by hand has the three installers at its foot (signed in to GitHub).

## Install it

- **macOS:** the installer is in the folder you ran the command in, at
  `cowriting-editor-dev/cowriting-editor-dev-<commit>-macos-latest/dmg/`. Open it
  (`open cowriting-editor-dev/*/dmg/*.dmg`) and drag "CoWriting Editor Dev" into Applications.
  It is unsigned: at the first start right-click the app and choose Open, or allow it under
  System Settings → Privacy & Security ("Open Anyway"). The build is for Macs with Apple
  silicon; it does not start on a Mac with an Intel processor.
- **Windows:** run the `.exe`. SmartScreen warns of an unknown publisher: "More info", then
  "Run anyway".
- **Linux:** `sudo apt install ./<file>.deb`, or make the `.AppImage` executable
  (`chmod +x`) and start it.

A newer dev build is installed over the older one in the same way; settings stay.

## Tell what you found

Issues go to <https://github.com/dozwa/cowriting-editor/issues>, with the commit from the
folder's name, since "the dev app" is a different thing from week to week.
