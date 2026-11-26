# Electronic Inventory

A personal desktop app for keeping track of electronic components, measurement instruments and tools when there is no workshop to keep them all in sight. It runs locally on Windows, needs no server or internet connection, and stores everything in a single SQLite file.

The user interface is in **Turkish**.

## Features

- **One place for everything:** components, measurement instruments and hand tools, each with fields that fit the kind: package and part number for parts, brand, model and serial number for instruments.
- **Projects:** allocate stock to a project. The item then shows as "in use · MP3 player". When the work is done, return it to stock or mark it as consumed.
- **Nested locations:** cabinet › shelf 1 › blue box › bin A1. Click a box to see everything inside it, including its sub-bins.
- **Search** across part number, package, brand, location and tags. It ignores letter case and Turkish characters, so "osiloskop" finds "OSİLOSKOP".
- **Stock history and low-stock warnings:** every addition, removal and allocation is logged. A per-item threshold flags parts that are running low.
- **Attachments:** drag photos, datasheets and manuals onto an item.
- **Backups and a movable data folder:** put the data folder in OneDrive or Dropbox for a cloud copy.
- **CLI for bulk import:** add items in bulk from JSON, with a dry-run mode. An AI assistant (Claude Code in this project) reads box photos, order emails or free text and imports them through this CLI. When the CLI writes while the app is open, the change appears in the app within a couple of seconds.

## Tech stack

- Electron 45, React 19, TypeScript, Vite (electron-vite)
- Node's built-in `node:sqlite`, so there are no native modules to compile
- Geist and Geist Mono fonts and lucide icons, bundled for offline use

## Getting started

```powershell
npm install
npm start
```

| Task | Command |
|---|---|
| Run the app | `npm start` |
| Type check | `npm run typecheck` |
| Portable build (folder with `.exe`) | `npm run paket` → `dist\win-unpacked\Elektronik Envanter.exe` |
| Windows installer | `npm run kurulum` |
| CLI help | `npm run cli -- yardim` |

## Where the data lives

By default the data is in `Documents\ElektronikEnvanter\`:

- `envanter.db`: the whole inventory
- `ekler\`: photos and documents attached to items
- `yedekler\`: backups

The folder can be changed from Settings. The database is never committed to this repository.

## CLI examples

```powershell
npm run cli -- listele --ara "bc547" --kisa
npm run cli -- listele --durum az --kisa
npm run cli -- ekle --json items.json --dene
npm run cli -- ekle --veri '{"name":"NE555P","package":"DIP-8","quantity":10,"category":"Entegreler/Lojik Entegreler"}'
npm run cli -- ayir 12 --proje "MP3 çalar" --adet 2
npm run cli -- yedek
```

The commands are in Turkish:

| Command | Meaning |
|---|---|
| `listele` | list |
| `ekle` | add |
| `ayir` | allocate to a project |
| `yedek` | backup |

Flags: `--dene` is a dry run, `--ara` searches, and `--durum az` shows low stock.

See `CLAUDE.md` for the JSON import format and the AI-assisted import workflow.

## Project structure

```
src/core/       Business logic (plain ESM), shared by the app and the CLI
src/cli/        Command-line tool
src/main/       Electron main process (IPC, attachment protocol, live refresh)
src/preload/    Bridge between main and renderer
src/renderer/   React UI; design tokens live in styles/tokens.css
```

## License

[MIT](LICENSE) © 2026 Hüseyin Cengiz
