# Qew for VS Code

Syntax highlighting, comment toggling (`#`), auto-indent and snippets for [Qew](https://github.com/chrisrobison/qew-studio), a plain-text language for media timelines. Files ending in `.qew` are recognised.

Tabs (which Qew rejects) are underlined in red.

## Install from this repository

Copy or link this folder into your VS Code extensions directory, then restart VS Code:

```sh
ln -s "$PWD" ~/.vscode/extensions/qew-studio.qew-language-0.1.0       # macOS / Linux
```

Or build an installable package: `npx @vscode/vsce package`, then **Extensions: Install from VSIX…**.

## If you also use the QEW configuration language

That language uses `.qew` files too. If VS Code picks the wrong one, click the language name in the status bar and choose **Qew (media timeline)**, or pin it for your files in `settings.json`:

```json
"files.associations": { "*.qew": "qew-timeline" }
```

## Snippets

Type a prefix and press Tab: `show`, `at`, `every`, `after`, `title`, `video`, `audio`, `image`, `crossfade`, `fade`, `pool`.
