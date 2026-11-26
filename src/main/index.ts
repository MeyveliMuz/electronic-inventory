import { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, protocol, shell, Menu } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { Inventory } from '../core/inventory.mjs'
import { readConfig, writeConfig } from '../core/paths.mjs'

// Ekler (fotoğraf, datasheet) arayüze ek://dosya/<göreli yol> adresiyle verilir.
protocol.registerSchemesAsPrivileged([
  { scheme: 'ek', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
])

// Arayüzün çağırabileceği envanter metotları (başka hiçbir şey çağrılamaz).
const ALLOWED = new Set([
  'summary', 'listItems', 'getItem', 'createItem', 'updateItem', 'deleteItem', 'duplicateItem', 'adjustStock',
  'getCategories', 'createCategory', 'updateCategory', 'deleteCategory',
  'getLocations', 'createLocation', 'updateLocation', 'deleteLocation',
  'listProjects', 'getProject', 'createProject', 'updateProject', 'deleteProject', 'completeProject',
  'allocate', 'returnAllocation', 'consumeAllocation',
  'addAttachment', 'removeAttachment', 'setCover', 'importItems'
])

const TITLEBAR = {
  dark: { color: '#080b10', symbolColor: '#c9d4df' },
  light: { color: '#1a2330', symbolColor: '#d5dde7' }
}

let inv: Inventory
let win: BrowserWindow | null = null
let lastVersion = -1

function openInventory() {
  inv = new Inventory()
  lastVersion = Number(inv.dataVersion())
}

function effectiveTheme(): 'dark' | 'light' {
  const t = readConfig().theme
  if (t === 'light' || t === 'dark') return t
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
}

function createWindow() {
  const theme = effectiveTheme()
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 640,
    title: 'Elektronik Envanter',
    backgroundColor: theme === 'dark' ? '#0b0f15' : '#eef1f4',
    titleBarStyle: 'hidden',
    titleBarOverlay: { ...TITLEBAR[theme], height: 40 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true
    }
  })
  win.once('ready-to-show', () => win?.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('http://localhost') && !url.startsWith('file://')) e.preventDefault()
  })
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') win?.webContents.toggleDevTools()
  })
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(path.join(__dirname, '../renderer/index.html'))
  win.on('closed', () => { win = null })
}

function notifyChanged() {
  win?.webContents.send('db-changed')
}

function registerIpc() {
  ipcMain.handle('inv:call', (_e, method: string, args: unknown[]) => {
    if (!ALLOWED.has(method)) return { ok: false, error: `İzin verilmeyen işlem: ${method}` }
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { ok: true, data: (inv as any)[method](...(args || [])) }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('app:getSettings', () => ({
    ...readConfig(),
    theme: readConfig().theme || 'dark',
    paths: inv.paths,
    version: app.getVersion(),
    cliCommand: 'npm run cli -- yardim'
  }))

  ipcMain.handle('app:setTheme', (_e, theme: 'dark' | 'light' | 'system') => {
    writeConfig({ theme })
    nativeTheme.themeSource = theme
    win?.setTitleBarOverlay({ ...TITLEBAR[effectiveTheme()], height: 40 })
    return effectiveTheme()
  })

  ipcMain.handle('app:pickFiles', async () => {
    if (!win) return []
    const r = await dialog.showOpenDialog(win, {
      title: 'Fotoğraf ya da dosya ekle',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Fotoğraf ve belgeler', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'pdf', 'txt', 'zip', 'kicad_sch', 'kicad_pcb', 'step', 'stl'] },
        { name: 'Tüm dosyalar', extensions: ['*'] }
      ]
    })
    return r.canceled ? [] : r.filePaths
  })

  ipcMain.handle('app:openAttachment', (_e, fileName: string) => shell.openPath(inv.attachmentAbsPath(fileName)))
  ipcMain.handle('app:showAttachment', (_e, fileName: string) => shell.showItemInFolder(inv.attachmentAbsPath(fileName)))
  ipcMain.handle('app:openExternal', (_e, url: string) => {
    if (/^https?:\/\//i.test(url)) return shell.openExternal(url)
  })
  ipcMain.handle('app:openDataDir', () => shell.openPath(inv.paths.dataDir))

  ipcMain.handle('app:backup', async (_e, chooseFolder: boolean) => {
    let dest: string | undefined
    if (chooseFolder && win) {
      const r = await dialog.showOpenDialog(win, { title: 'Yedeğin kaydedileceği klasör', properties: ['openDirectory', 'createDirectory'] })
      if (r.canceled || !r.filePaths[0]) return null
      dest = r.filePaths[0]
    }
    const dir = inv.backup(dest)
    shell.showItemInFolder(path.join(dir, 'envanter.db'))
    return dir
  })

  // copy=true: mevcut verileri yeni klasöre taşı. copy=false: seçilen klasördeki envanteri aç (yoksa boş başla).
  ipcMain.handle('app:changeDataDir', async (_e, copy: boolean) => {
    if (!win) return null
    const r = await dialog.showOpenDialog(win, { title: 'Veri klasörü seç', properties: ['openDirectory', 'createDirectory'] })
    if (r.canceled || !r.filePaths[0]) return null
    const target = r.filePaths[0]
    if (path.resolve(target) === path.resolve(inv.paths.dataDir)) return inv.paths
    const targetDb = path.join(target, 'envanter.db')
    if (copy) {
      if (fs.existsSync(targetDb)) throw new Error('Seçilen klasörde zaten bir envanter.db var. Onu açmak için "Klasördeki envanteri aç" seçeneğini kullanın.')
      inv.db.exec(`VACUUM INTO '${targetDb.replace(/'/g, "''")}'`)
      if (fs.existsSync(inv.paths.attachmentsDir)) fs.cpSync(inv.paths.attachmentsDir, path.join(target, 'ekler'), { recursive: true })
    }
    inv.close()
    writeConfig({ dataDir: target })
    openInventory()
    notifyChanged()
    return inv.paths
  })
}

function registerProtocol() {
  protocol.handle('ek', (req) => {
    const url = new URL(req.url)
    const rel = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
    const root = path.resolve(inv.paths.attachmentsDir)
    const abs = path.resolve(root, rel)
    if (!abs.startsWith(root + path.sep)) return new Response('Erişim yok', { status: 403 })
    return net.fetch(pathToFileURL(abs).toString())
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus() }
  })
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    const theme = readConfig().theme
    nativeTheme.themeSource = theme === 'light' || theme === 'system' ? theme : 'dark'
    openInventory()
    registerProtocol()
    registerIpc()
    createWindow()
    // Komut satırı aracı (Claude) veritabanını değiştirirse arayüzü yenile.
    setInterval(() => {
      try {
        const v = Number(inv.dataVersion())
        if (v !== lastVersion) { lastVersion = v; notifyChanged() }
      } catch { /* veri klasörü değişirken kısa süre kapalı olabilir */ }
    }, 1500)
  })
  app.on('window-all-closed', () => {
    inv?.close()
    app.quit()
  })
}
