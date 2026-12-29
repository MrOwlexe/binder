# Binder

Text templates by short code and browser automations for Windows and Mac. The interface is in English, Ukrainian and Russian.

- **Templates.** Type a short code in any app and Binder replaces it with the full text.
- **Automations.** Record what you do in the browser once, then repeat it with one button.
- **Tabs.** Tag and number the tabs you always need. Binder opens them in order, refreshes the ones you choose and recognizes pages whose ID is different every time.
- **Automation menu.** `Ctrl+Shift+Q` shows a small window with a button for each automation. The same shortcut closes it.
- **Statistics.** See how many templates and automations you used and roughly how much time they saved, compared with an average typist. Only numbers are kept, never the texts.

## Install

Both installers are in the [latest release](../../releases/latest). To use automations, open **Settings → Browser** in Binder afterwards and press **Connect my browser**.

### Windows

1. Download `Binder-Setup-….exe` and run it.
2. Windows may show “Windows protected your PC”, because the installer has no paid signature. Press **More info**, then **Run anyway**.

### Mac

Works on Apple Silicon and Intel.

1. Download `Binder-Mac-….dmg`, open it and drag Binder to Applications.
2. Open Binder. The first time, macOS says it cannot check the app, because it has no paid Apple signature. Close the message, open **System Settings → Privacy & Security**, scroll down and press **Open Anyway**.
3. Binder asks for permission to type for you. Press **Open System Settings** in Binder and turn Binder on in **Accessibility**. Codes start working at once.

## Update

When a new version is out, Binder shows an **Update** button at the bottom left. Press it, and Binder downloads the update, installs it and opens again. You can also check in **Settings → App**. Templates and automations stay as they are.

## Your data

Everything you create stays on your computer, in `%APPDATA%\binder-desktop` on Windows and `~/Library/Application Support/binder-desktop` on Mac. The browser extension only talks to Binder on the same computer.

## Development

```
npm install
npm test
npm run dev
```

| Folder | What is inside |
| --- | --- |
| `electron/` | Main process: keyboard, browser bridge, running automations, updates |
| `src/screens/` | Sections of the main window |
| `src/windows/` | Small windows: quick search, automation menu, run progress |
| `src/components/`, `src/lib/` | Shared interface parts and logic |
| `shared/` | Code used by both sides: languages, templates, steps, addresses |
| `extension/` | Binder Bridge, the browser extension |
| `tests/` | Unit tests, and `tests/mac/` to check the finished app on a real Mac |
| `scripts/` | Publishing a new version and signing for Mac |

To publish a new version: `npm run release -- patch "What changed"` (or `minor`, `major`).
