# Elektronik Envanter — Claude için çalışma notları

This is a personal, single-user Windows desktop app for an inventory of electronic components, measurement instruments and tools.
- Stack: Electron 45, React 19 and Vite (electron-vite).
- Data is stored with Node's built-in `node:sqlite`. No native modules.
- The UI and all user-facing text are in **Turkish**. Talk to the user in Turkish.

## Yapı

- `src/core/` — all business rules. Plain ESM JavaScript, shared by the Electron main process and the CLI.
  - `inventory.mjs`: the `Inventory` class.
  - `schema.mjs`: migrations and the default Turkish category tree.
  - `paths.mjs`: data folder resolution.
- `src/cli/envanter.mjs` — the CLI. This is how you add items to the inventory.
- `src/main/index.ts` — the Electron main process:
  - IPC whitelist
  - `ek://` protocol for attachments
  - polls `PRAGMA data_version` so CLI writes show up live in the UI
- `src/preload/index.ts` — the bridge to the renderer.
- `src/renderer/src/` — the React UI.
  - Design tokens live **only** in `styles/tokens.css`.
  - The user picked the design: palette P3 "Osiloskop" (dark), Geist + Geist Mono fonts, icon rail navigation, row-card lists, soft corners, comfortable density.
  - Don't change the visual design on your own. Propose options and let the user choose.

## Veri

- Config file: `%APPDATA%\ElektronikEnvanter\config.json`, which holds `dataDir` and `theme`.
- Default data folder: `Documents\ElektronikEnvanter\`. It contains `envanter.db`, `ekler/` and `yedekler/`.
- `ENVANTER_DATA_DIR` or `--veri-klasoru <yol>` overrides the data folder. **Always use a scratch folder for tests**, never the user's real data.
- Stock model:
  - `items.quantity` is the free stock.
  - Allocating to a project moves quantity from free stock into an `allocations` row (`kullanimda`).
  - `iade` puts it back into free stock.
  - `tuketildi` closes the allocation without touching free stock.
  - Every change writes a `movements` row.

## Envantere otomatik ekleme (fotoğraf, sipariş listesi, serbest yazı)

1. Extract items from what the user sent: a box photo, an order email, a PDF invoice, a CSV, or free text.
   - Only include parts you can identify with confidence.
   - Mark uncertain ones with "?" and ask the user about them.
2. **Before writing anything**, show the user a short table: name, part number, package, quantity, category, location.
   - Ask where the items will be stored (location), unless the user already said.
3. Do a dry run first (`--dene`), then the real import:
   ```powershell
   npm run cli -- ekle --json kayitlar.json --dene
   npm run cli -- ekle --json kayitlar.json
   ```
   - Write the JSON file to the scratchpad, not into the project.
4. Report the result in a single sentence: how many were created, merged, and failed.

JSON fields for one record (send an array for many):

```json
{
  "kind": "component | instrument | tool",
  "name": "BC547B",
  "part_number": "BC547B",
  "package": "TO-92",
  "manufacturer": "onsemi",
  "model": null,
  "serial_number": null,
  "description": "NPN 45 V 100 mA",
  "category": "Yarıiletkenler/Transistörler (BJT)",
  "location": "Oda dolabı/Raf 1/Mavi organizer/Göz A1",
  "quantity": 50,
  "unit": "adet",
  "min_quantity": 10,
  "datasheet_url": "https://…",
  "notes": "LCSC siparişi 2026-11",
  "tags": "smd, ses",
  "project": "MP3 çalar",
  "project_quantity": 2,
  "attachments": ["C:\\…\\foto.jpg"]
}
```

- **Category and location are paths** separated by `/`. Missing parts of the path are created. Before inventing a new category, check the existing ones with `npm run cli -- kategoriler`.
- **Merging:** if a component with the same part number (or name) and package already exists, its quantity is increased instead of creating a new record. Instruments and tools are only merged when the serial number matches.
- Write names the way an engineer does: "10 kΩ 0805 %1", "100 nF 0805 X7R", "ESP32-WROOM-32 DevKit".
- For resistors and capacitors, put the value in `name` and the real MPN in `part_number`.
- Other commands: `listele --ara`, `goster <id>`, `stok <id> -3`, `ayir <id> --proje "…"`, `iade`, `tuket`, `projeler`, `konumlar`, `yedek`. Run `npm run cli -- yardim` for the full list.
- Ask the user before deleting anything (`sil <id> --onay`).

## Geliştirme

- `npm run typecheck` and `npm run build` must pass clean.
- To run the app: `npm start`.
- To produce the `.exe` folder: `npm run paket`, which writes `dist/win-unpacked/Elektronik Envanter.exe`.
- To produce an installer: `npm run kurulum`.
- For UI tests, start the app with a scratch `ENVANTER_DATA_DIR` and `--remote-debugging-port=9223`, then take screenshots over CDP.
