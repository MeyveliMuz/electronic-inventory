// Envanterin tüm iş kuralları burada. Hem Electron ana süreci hem de komut satırı aracı (src/cli) bunu kullanır.
//
// Stok modeli:
//   items.quantity      = serbest stok (hiçbir projeye ayrılmamış miktar)
//   allocations         = projeye ayrılan miktarlar ("Kullanımda: MP3 projesi")
//   movements.quantity  = serbest stoğa işaretli etki (+ ekleme/iade, − çıkarma/ayırma).
//                         'tuketim' satırında projede harcanan miktar yazar, serbest stoğu etkilemez.
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { MIGRATIONS, DEFAULT_CATEGORIES } from './schema.mjs'
import { dataPaths } from './paths.mjs'

export const KINDS = ['component', 'instrument', 'tool']
export const KIND_LABELS = { component: 'Komponent', instrument: 'Ölçüm cihazı', tool: 'Alet' }
export const PROJECT_STATUSES = ['aktif', 'beklemede', 'tamamlandi']

const ITEM_FIELDS = [
  'kind', 'name', 'part_number', 'manufacturer', 'model', 'serial_number', 'package', 'description',
  'category_id', 'location_id', 'unit', 'min_quantity', 'datasheet_url', 'notes', 'tags'
]
const PHOTO_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif'])

/** Arama için metni sadeleştirir: Türkçe harfler, büyük/küçük harf, µ ve Ω farkları kalkar. */
export function fold(value) {
  if (value == null) return ''
  return String(value)
    .replace(/[İI]/g, 'i')
    .toLowerCase()
    .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
    .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .replace(/[µμ]/g, 'u').replace(/ω/g, 'ohm')
}

export class InventoryError extends Error {}

const nul = (v) => (v === undefined || v === '' ? null : v)
const num = (v, fallback = null) => {
  if (v === undefined || v === null || v === '') return fallback
  const n = Number(v)
  if (!Number.isFinite(n)) throw new InventoryError(`Sayı bekleniyordu: ${v}`)
  return n
}
const splitPath = (p) => String(p).split(/\s*(?:\/|›|>|\\)\s*/).map((s) => s.trim()).filter(Boolean)

const KIND_ALIASES = {
  component: 'component', komponent: 'component', parca: 'component', malzeme: 'component',
  instrument: 'instrument', cihaz: 'instrument', 'olcum cihazi': 'instrument', olcum: 'instrument',
  tool: 'tool', alet: 'tool', takim: 'tool'
}
export function normalizeKind(k) {
  if (!k) return null
  const v = KIND_ALIASES[fold(k).trim()]
  if (!v) throw new InventoryError(`Bilinmeyen tür: ${k} (component | instrument | tool)`)
  return v
}

export class Inventory {
  /** @param {{ dataDir?: string }} [opts] */
  constructor(opts = {}) {
    this.paths = dataPaths(opts.dataDir)
    fs.mkdirSync(this.paths.dataDir, { recursive: true })
    fs.mkdirSync(this.paths.attachmentsDir, { recursive: true })
    this.db = new DatabaseSync(this.paths.dbPath)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;')
    this.db.function('fold', { deterministic: true }, (s) => fold(s))
    this._inTx = false
    this._migrate()
  }

  close() {
    this.db.close()
  }

  // ---------------------------------------------------------------- altyapı

  _migrate() {
    const current = this.db.prepare('PRAGMA user_version').get().user_version
    for (let v = current; v < MIGRATIONS.length; v++) {
      this.tx(() => {
        this.db.exec(MIGRATIONS[v])
        this.db.exec(`PRAGMA user_version = ${v + 1}`)
        if (v === 0) this._seedCategories()
      })
    }
  }

  _seedCategories() {
    const ins = this.db.prepare('INSERT INTO categories (parent_id, name, kind, sort) VALUES (?, ?, ?, ?)')
    DEFAULT_CATEGORIES.forEach((root, i) => {
      const rootId = Number(ins.run(null, root.name, root.kind, i).lastInsertRowid)
      root.children.forEach((child, j) => ins.run(rootId, child, root.kind, j))
    })
  }

  /** Fonksiyonu tek bir işlem (transaction) içinde çalıştırır. İç içe çağrılar dıştakine katılır. */
  tx(fn) {
    if (this._inTx) return fn()
    this.db.exec('BEGIN IMMEDIATE')
    this._inTx = true
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    } finally {
      this._inTx = false
    }
  }

  /** Başka bir süreç (ör. komut satırı aracı) veritabanını değiştirince artar. */
  dataVersion() {
    return this.db.prepare('PRAGMA data_version').get().data_version
  }

  _get(sql, ...p) { return this.db.prepare(sql).get(...p) }
  _all(sql, ...p) { return this.db.prepare(sql).all(...p) }
  _run(sql, ...p) { return this.db.prepare(sql).run(...p) }

  // ---------------------------------------------------------------- ağaçlar (kategori + konum)

  _tree(table) {
    const rows = this._all(`SELECT * FROM ${table}`)
    const counts = new Map(
      this._all(`SELECT ${table === 'categories' ? 'category_id' : 'location_id'} AS id, COUNT(*) AS c FROM items GROUP BY 1`)
        .map((r) => [r.id, r.c])
    )
    const byParent = new Map()
    for (const r of rows) {
      const k = r.parent_id ?? 0
      if (!byParent.has(k)) byParent.set(k, [])
      byParent.get(k).push(r)
    }
    const out = []
    const walk = (parentId, depth, prefix) => {
      const kids = (byParent.get(parentId) || []).sort(
        (a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'tr')
      )
      let total = 0
      for (const r of kids) {
        const node = { ...r, depth, path: prefix ? `${prefix} › ${r.name}` : r.name, item_count: counts.get(r.id) || 0 }
        out.push(node)
        node.total_count = node.item_count + walk(r.id, depth + 1, node.path)
        node.child_count = (byParent.get(r.id) || []).length
        total += node.total_count
      }
      return total
    }
    walk(0, 0, '')
    return out
  }

  getCategories() { return this._tree('categories') }
  getLocations() { return this._tree('locations') }

  _descendants(table, id) {
    return this._all(
      `WITH RECURSIVE t(id) AS (SELECT ? UNION ALL SELECT c.id FROM ${table} c JOIN t ON c.parent_id = t.id) SELECT id FROM t`,
      id
    ).map((r) => r.id)
  }

  _pathOf(table, id) {
    if (id == null) return null
    const parts = []
    let cur = this._get(`SELECT id, parent_id, name FROM ${table} WHERE id = ?`, id)
    let guard = 0
    while (cur && guard++ < 50) {
      parts.unshift(cur.name)
      cur = cur.parent_id == null ? null : this._get(`SELECT id, parent_id, name FROM ${table} WHERE id = ?`, cur.parent_id)
    }
    return parts.join(' › ')
  }

  /** "Oda dolabı / Raf 1 / Mavi kutu" gibi bir yolu bulur, eksik halkaları oluşturur. */
  _ensurePath(table, pathStr, kind) {
    const parts = splitPath(pathStr)
    if (!parts.length) return null
    let parentId = null
    for (const name of parts) {
      const found = this._get(
        `SELECT id FROM ${table} WHERE parent_id IS ? AND fold(name) = fold(?)`, parentId, name
      )
      if (found) {
        parentId = found.id
      } else {
        parentId = table === 'categories'
          ? Number(this._run('INSERT INTO categories (parent_id, name, kind) VALUES (?, ?, ?)', parentId, name, kind ?? null).lastInsertRowid)
          : Number(this._run('INSERT INTO locations (parent_id, name) VALUES (?, ?)', parentId, name).lastInsertRowid)
      }
    }
    return parentId
  }

  _resolveNode(table, ref, kind) {
    if (ref == null || ref === '') return null
    if (typeof ref === 'number' || /^\d+$/.test(String(ref))) {
      const id = Number(ref)
      if (!this._get(`SELECT 1 FROM ${table} WHERE id = ?`, id)) throw new InventoryError(`${table === 'categories' ? 'Kategori' : 'Konum'} bulunamadı: ${id}`)
      return id
    }
    return this._ensurePath(table, ref, kind)
  }

  _checkNodeName(table, parentId, name, exceptId = null) {
    if (!name || !String(name).trim()) throw new InventoryError('Ad boş olamaz')
    const dup = this._get(
      `SELECT id FROM ${table} WHERE parent_id IS ? AND fold(name) = fold(?) AND id IS NOT ?`, parentId ?? null, name, exceptId
    )
    if (dup) throw new InventoryError(`Aynı yerde "${name}" adında bir kayıt zaten var`)
  }

  _checkNoCycle(table, id, newParentId) {
    if (newParentId == null) return
    if (this._descendants(table, id).includes(Number(newParentId))) {
      throw new InventoryError('Bir kayıt kendi altına taşınamaz')
    }
  }

  createCategory({ name, parent_id = null, kind = null }) {
    return this.tx(() => {
      this._checkNodeName('categories', parent_id, name)
      if (kind == null && parent_id != null) kind = this._get('SELECT kind FROM categories WHERE id = ?', parent_id)?.kind ?? null
      const id = Number(this._run('INSERT INTO categories (parent_id, name, kind) VALUES (?, ?, ?)', nul(parent_id), name.trim(), nul(kind)).lastInsertRowid)
      return this._get('SELECT * FROM categories WHERE id = ?', id)
    })
  }

  updateCategory(id, { name, parent_id, kind }) {
    return this.tx(() => {
      const cur = this._get('SELECT * FROM categories WHERE id = ?', id)
      if (!cur) throw new InventoryError('Kategori bulunamadı')
      const next = { name: name ?? cur.name, parent_id: parent_id === undefined ? cur.parent_id : nul(parent_id), kind: kind === undefined ? cur.kind : nul(kind) }
      this._checkNoCycle('categories', id, next.parent_id)
      this._checkNodeName('categories', next.parent_id, next.name, id)
      this._run('UPDATE categories SET name = ?, parent_id = ?, kind = ? WHERE id = ?', next.name.trim(), next.parent_id, next.kind, id)
      return this._get('SELECT * FROM categories WHERE id = ?', id)
    })
  }

  deleteCategory(id) {
    return this.tx(() => {
      const cur = this._get('SELECT * FROM categories WHERE id = ?', id)
      if (!cur) throw new InventoryError('Kategori bulunamadı')
      if (this._get('SELECT 1 FROM categories WHERE parent_id = ?', id)) throw new InventoryError('Önce alt kategorileri silin ya da taşıyın')
      this._run('UPDATE items SET category_id = ? WHERE category_id = ?', cur.parent_id, id)
      this._run('DELETE FROM categories WHERE id = ?', id)
      return true
    })
  }

  createLocation({ name, parent_id = null, description = null }) {
    return this.tx(() => {
      this._checkNodeName('locations', parent_id, name)
      const id = Number(this._run('INSERT INTO locations (parent_id, name, description) VALUES (?, ?, ?)', nul(parent_id), name.trim(), nul(description)).lastInsertRowid)
      return this._get('SELECT * FROM locations WHERE id = ?', id)
    })
  }

  updateLocation(id, { name, parent_id, description }) {
    return this.tx(() => {
      const cur = this._get('SELECT * FROM locations WHERE id = ?', id)
      if (!cur) throw new InventoryError('Konum bulunamadı')
      const next = { name: name ?? cur.name, parent_id: parent_id === undefined ? cur.parent_id : nul(parent_id), description: description === undefined ? cur.description : nul(description) }
      this._checkNoCycle('locations', id, next.parent_id)
      this._checkNodeName('locations', next.parent_id, next.name, id)
      this._run('UPDATE locations SET name = ?, parent_id = ?, description = ? WHERE id = ?', next.name.trim(), next.parent_id, next.description, id)
      return this._get('SELECT * FROM locations WHERE id = ?', id)
    })
  }

  deleteLocation(id) {
    return this.tx(() => {
      const cur = this._get('SELECT * FROM locations WHERE id = ?', id)
      if (!cur) throw new InventoryError('Konum bulunamadı')
      if (this._get('SELECT 1 FROM locations WHERE parent_id = ?', id)) throw new InventoryError('Önce içindeki konumları silin ya da taşıyın')
      this._run('UPDATE items SET location_id = ? WHERE location_id = ?', cur.parent_id, id)
      this._run('DELETE FROM locations WHERE id = ?', id)
      return true
    })
  }

  // ---------------------------------------------------------------- kalemler

  _decorate(rows) {
    if (!rows.length) return rows
    const ids = rows.map((r) => r.id)
    const ph = ids.map(() => '?').join(',')
    const allocs = this._all(
      `SELECT a.id, a.item_id, a.project_id, p.name AS project_name, a.quantity, a.created_at
         FROM allocations a JOIN projects p ON p.id = a.project_id
        WHERE a.status = 'kullanimda' AND a.item_id IN (${ph}) ORDER BY a.created_at`, ...ids
    )
    const covers = this._all(`SELECT id, item_id, file_name FROM attachments WHERE kind = 'photo' AND item_id IN (${ph}) ORDER BY id`, ...ids)
    const cats = new Map(this.getCategories().map((c) => [c.id, c.path]))
    const locs = new Map(this.getLocations().map((l) => [l.id, l.path]))
    return rows.map((r) => {
      const active = allocs.filter((a) => a.item_id === r.id)
      const in_use = active.reduce((s, a) => s + a.quantity, 0)
      const photos = covers.filter((c) => c.item_id === r.id)
      const cover = photos.find((p) => p.id === r.cover_attachment_id) || photos[0] || null
      return {
        ...r,
        category_path: r.category_id ? cats.get(r.category_id) ?? null : null,
        location_path: r.location_id ? locs.get(r.location_id) ?? null : null,
        in_use,
        active_allocations: active,
        cover_file: cover ? cover.file_name : null,
        is_low: r.min_quantity != null && r.quantity <= r.min_quantity
      }
    })
  }

  /**
   * @param {{ kind?: string, search?: string, categoryId?: number, locationId?: number,
   *           status?: 'in_use'|'low'|'available', projectId?: number,
   *           sort?: 'name'|'updated'|'quantity'|'created', limit?: number, offset?: number }} [f]
   */
  listItems(f = {}) {
    const where = []
    const params = []
    if (f.kind) { where.push('i.kind = ?'); params.push(normalizeKind(f.kind)) }
    if (f.categoryId) {
      const ids = this._descendants('categories', Number(f.categoryId))
      where.push(`i.category_id IN (${ids.map(() => '?').join(',')})`); params.push(...ids)
    }
    if (f.locationId) {
      const ids = this._descendants('locations', Number(f.locationId))
      where.push(`i.location_id IN (${ids.map(() => '?').join(',')})`); params.push(...ids)
    }
    if (f.status === 'in_use') where.push(`EXISTS (SELECT 1 FROM allocations a WHERE a.item_id = i.id AND a.status = 'kullanimda')`)
    if (f.status === 'low') where.push('i.min_quantity IS NOT NULL AND i.quantity <= i.min_quantity')
    if (f.status === 'available') where.push('i.quantity > 0')
    if (f.projectId) {
      where.push(`EXISTS (SELECT 1 FROM allocations a WHERE a.item_id = i.id AND a.project_id = ? AND a.status = 'kullanimda')`)
      params.push(Number(f.projectId))
    }
    if (f.search && f.search.trim()) {
      const hay = `fold(i.name || ' ' || coalesce(i.part_number,'') || ' ' || coalesce(i.manufacturer,'') || ' ' ||
        coalesce(i.model,'') || ' ' || coalesce(i.serial_number,'') || ' ' || coalesce(i.package,'') || ' ' ||
        coalesce(i.description,'') || ' ' || coalesce(i.tags,'') || ' ' || coalesce(i.notes,'') || ' ' ||
        coalesce((SELECT name FROM categories WHERE id = i.category_id),''))`
      for (const token of fold(f.search).split(/\s+/).filter(Boolean)) {
        where.push(`${hay} LIKE ? ESCAPE '\\'`)
        params.push(`%${token.replace(/[\\%_]/g, (m) => '\\' + m)}%`)
      }
    }
    const order = {
      name: 'fold(i.name) ASC',
      updated: 'i.updated_at DESC',
      created: 'i.created_at DESC',
      quantity: 'i.quantity ASC'
    }[f.sort || 'name'] || 'fold(i.name) ASC'
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
    const total = this._get(`SELECT COUNT(*) AS c FROM items i ${whereSql}`, ...params).c
    const limit = Math.min(Number(f.limit) || 1000, 5000)
    const offset = Number(f.offset) || 0
    const rows = this._all(`SELECT i.* FROM items i ${whereSql} ORDER BY ${order}, i.id LIMIT ? OFFSET ?`, ...params, limit, offset)
    return { total, items: this._decorate(rows) }
  }

  getItem(id) {
    const row = this._get('SELECT * FROM items WHERE id = ?', Number(id))
    if (!row) throw new InventoryError(`Kayıt bulunamadı: ${id}`)
    const [item] = this._decorate([row])
    item.allocations = this._all(
      `SELECT a.*, p.name AS project_name, p.status AS project_status FROM allocations a
         JOIN projects p ON p.id = a.project_id WHERE a.item_id = ? ORDER BY a.status = 'kullanimda' DESC, a.created_at DESC`, row.id
    )
    item.movements = this._all(
      `SELECT m.*, p.name AS project_name FROM movements m LEFT JOIN projects p ON p.id = m.project_id
        WHERE m.item_id = ? ORDER BY m.id DESC LIMIT 200`, row.id
    )
    item.attachments = this._all('SELECT * FROM attachments WHERE item_id = ? ORDER BY kind, id', row.id)
    return item
  }

  _cleanItem(data, { partial }) {
    const out = {}
    for (const k of ITEM_FIELDS) {
      if (!(k in data)) continue
      let v = data[k]
      if (k === 'kind') v = normalizeKind(v)
      else if (k === 'min_quantity') v = num(v)
      else if (k === 'category_id' || k === 'location_id') v = v == null || v === '' ? null : Number(v)
      else if (k === 'tags' && Array.isArray(v)) v = v.join(', ')
      else if (typeof v === 'string') v = v.trim()
      out[k] = nul(v)
    }
    if (!partial) {
      if (!out.name) throw new InventoryError('Ad zorunlu')
      out.kind = out.kind || 'component'
      out.unit = out.unit || 'adet'
    } else if ('name' in out && !out.name) {
      throw new InventoryError('Ad boş olamaz')
    }
    return out
  }

  createItem(data, { note } = {}) {
    return this.tx(() => {
      const clean = this._cleanItem(data, { partial: false })
      if (data.category && clean.category_id == null) clean.category_id = this._resolveNode('categories', data.category, clean.kind)
      if (data.location && clean.location_id == null) clean.location_id = this._resolveNode('locations', data.location)
      if (clean.kind === 'component' || data.quantity != null) clean.quantity = num(data.quantity, clean.kind === 'component' ? 0 : 1)
      else clean.quantity = 1
      if (clean.quantity < 0) throw new InventoryError('Adet negatif olamaz')
      const cols = Object.keys(clean)
      const id = Number(this._run(
        `INSERT INTO items (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...cols.map((c) => clean[c])
      ).lastInsertRowid)
      if (clean.quantity > 0) this._move(id, 'ilk_kayit', clean.quantity, null, note)
      return this.getItem(id)
    })
  }

  updateItem(id, patch) {
    return this.tx(() => {
      const cur = this._get('SELECT * FROM items WHERE id = ?', Number(id))
      if (!cur) throw new InventoryError(`Kayıt bulunamadı: ${id}`)
      const clean = this._cleanItem(patch, { partial: true })
      if (patch.category !== undefined && !('category_id' in clean)) clean.category_id = this._resolveNode('categories', patch.category, clean.kind || cur.kind)
      if (patch.location !== undefined && !('location_id' in clean)) clean.location_id = this._resolveNode('locations', patch.location)
      const cols = Object.keys(clean)
      if (cols.length) {
        this._run(
          `UPDATE items SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = datetime('now','localtime') WHERE id = ?`,
          ...cols.map((c) => clean[c]), cur.id
        )
      }
      if (patch.quantity !== undefined && patch.quantity !== null && patch.quantity !== '') {
        const q = num(patch.quantity)
        if (q !== cur.quantity) this.adjustStock(cur.id, q - cur.quantity, { type: 'duzeltme', note: patch.quantity_note || `${cur.quantity} → ${q}` })
      }
      return this.getItem(cur.id)
    })
  }

  deleteItem(id) {
    return this.tx(() => {
      const cur = this._get('SELECT * FROM items WHERE id = ?', Number(id))
      if (!cur) throw new InventoryError(`Kayıt bulunamadı: ${id}`)
      this._run('DELETE FROM items WHERE id = ?', cur.id)
      fs.rmSync(path.join(this.paths.attachmentsDir, String(cur.id)), { recursive: true, force: true })
      return true
    })
  }

  duplicateItem(id) {
    const src = this.getItem(id)
    const data = Object.fromEntries(ITEM_FIELDS.map((k) => [k, src[k]]))
    data.name = `${src.name} (kopya)`
    data.serial_number = null
    data.quantity = src.kind === 'component' ? 0 : 1
    return this.createItem(data)
  }

  _move(itemId, type, quantity, projectId = null, note = null) {
    this._run('INSERT INTO movements (item_id, type, quantity, project_id, note) VALUES (?, ?, ?, ?, ?)', itemId, type, quantity, projectId, nul(note))
  }

  /** Serbest stoğu değiştirir. delta pozitifse ekleme, negatifse çıkarma. */
  adjustStock(id, delta, { note, type } = {}) {
    return this.tx(() => {
      const cur = this._get('SELECT * FROM items WHERE id = ?', Number(id))
      if (!cur) throw new InventoryError(`Kayıt bulunamadı: ${id}`)
      const d = num(delta)
      if (!d) return this.getItem(cur.id)
      const next = cur.quantity + d
      if (next < 0) throw new InventoryError(`Stokta yeterli yok: ${cur.quantity} ${cur.unit} var, ${-d} çıkarılmak istendi`)
      this._run(`UPDATE items SET quantity = ?, updated_at = datetime('now','localtime') WHERE id = ?`, next, cur.id)
      this._move(cur.id, type || (d > 0 ? 'ekleme' : 'cikarma'), d, null, note)
      return this.getItem(cur.id)
    })
  }

  // ---------------------------------------------------------------- projeler

  listProjects({ status } = {}) {
    const rows = this._all(
      `SELECT p.*,
              (SELECT COUNT(DISTINCT a.item_id) FROM allocations a WHERE a.project_id = p.id AND a.status = 'kullanimda') AS active_item_count,
              (SELECT COUNT(*) FROM allocations a WHERE a.project_id = p.id) AS allocation_count
         FROM projects p ${status ? 'WHERE p.status = ?' : ''}
        ORDER BY CASE p.status WHEN 'aktif' THEN 0 WHEN 'beklemede' THEN 1 ELSE 2 END, p.updated_at DESC`,
      ...(status ? [status] : [])
    )
    return rows
  }

  getProject(id) {
    const p = this._get('SELECT * FROM projects WHERE id = ?', Number(id))
    if (!p) throw new InventoryError(`Proje bulunamadı: ${id}`)
    p.allocations = this._all(
      `SELECT a.*, i.name AS item_name, i.kind AS item_kind, i.part_number, i.package, i.unit, i.location_id
         FROM allocations a JOIN items i ON i.id = a.item_id
        WHERE a.project_id = ? ORDER BY a.status = 'kullanimda' DESC, fold(i.name)`, p.id
    )
    const locs = new Map(this.getLocations().map((l) => [l.id, l.path]))
    for (const a of p.allocations) a.location_path = a.location_id ? locs.get(a.location_id) ?? null : null
    return p
  }

  _projectRef(ref, { create = false } = {}) {
    if (ref == null || ref === '') throw new InventoryError('Proje belirtilmedi')
    if (typeof ref === 'number' || /^\d+$/.test(String(ref))) {
      const p = this._get('SELECT id FROM projects WHERE id = ?', Number(ref))
      if (p) return p.id
    }
    const byName = this._get('SELECT id FROM projects WHERE fold(name) = fold(?)', String(ref).trim())
    if (byName) return byName.id
    if (!create) throw new InventoryError(`Proje bulunamadı: ${ref}`)
    return this.createProject({ name: String(ref).trim() }).id
  }

  createProject({ name, description = null, status = 'aktif' }) {
    return this.tx(() => {
      if (!name || !name.trim()) throw new InventoryError('Proje adı zorunlu')
      if (!PROJECT_STATUSES.includes(status)) throw new InventoryError(`Geçersiz durum: ${status}`)
      if (this._get('SELECT 1 FROM projects WHERE fold(name) = fold(?)', name.trim())) throw new InventoryError(`"${name}" adında bir proje zaten var`)
      const id = Number(this._run('INSERT INTO projects (name, description, status) VALUES (?, ?, ?)', name.trim(), nul(description), status).lastInsertRowid)
      return this.getProject(id)
    })
  }

  updateProject(id, { name, description, status }) {
    return this.tx(() => {
      const cur = this._get('SELECT * FROM projects WHERE id = ?', Number(id))
      if (!cur) throw new InventoryError('Proje bulunamadı')
      const next = { name: (name ?? cur.name).trim(), description: description === undefined ? cur.description : nul(description), status: status ?? cur.status }
      if (!next.name) throw new InventoryError('Proje adı boş olamaz')
      if (!PROJECT_STATUSES.includes(next.status)) throw new InventoryError(`Geçersiz durum: ${next.status}`)
      if (this._get('SELECT 1 FROM projects WHERE fold(name) = fold(?) AND id != ?', next.name, cur.id)) throw new InventoryError(`"${next.name}" adında bir proje zaten var`)
      this._run(`UPDATE projects SET name = ?, description = ?, status = ?, updated_at = datetime('now','localtime') WHERE id = ?`, next.name, next.description, next.status, cur.id)
      return this.getProject(cur.id)
    })
  }

  /** Projeyi siler. Projede kullanımda olan malzeme varsa önce stoğa iade edilir. */
  deleteProject(id) {
    return this.tx(() => {
      const p = this.getProject(id)
      for (const a of p.allocations.filter((x) => x.status === 'kullanimda')) this.returnAllocation(a.id)
      this._run('DELETE FROM projects WHERE id = ?', p.id)
      return true
    })
  }

  /**
   * Bir kalemden projeye miktar ayırır (serbest stoktan düşer). Proje adı verilirse ve yoksa oluşturulur.
   * Ölçüm cihazı ve aletlerde varsayılan miktar 1'dir.
   */
  allocate(itemId, projectRef, quantity, { note } = {}) {
    return this.tx(() => {
      const item = this._get('SELECT * FROM items WHERE id = ?', Number(itemId))
      if (!item) throw new InventoryError(`Kayıt bulunamadı: ${itemId}`)
      const projectId = this._projectRef(projectRef, { create: true })
      const q = num(quantity, 1)
      if (!(q > 0)) throw new InventoryError('Miktar sıfırdan büyük olmalı')
      if (item.quantity < q) throw new InventoryError(`Serbest stok yetersiz: ${item.quantity} ${item.unit} var, ${q} istendi`)
      this._run(`UPDATE items SET quantity = quantity - ?, updated_at = datetime('now','localtime') WHERE id = ?`, q, item.id)
      const existing = this._get(`SELECT id FROM allocations WHERE item_id = ? AND project_id = ? AND status = 'kullanimda'`, item.id, projectId)
      if (existing) this._run('UPDATE allocations SET quantity = quantity + ? WHERE id = ?', q, existing.id)
      else this._run('INSERT INTO allocations (item_id, project_id, quantity, note) VALUES (?, ?, ?, ?)', item.id, projectId, q, nul(note))
      this._move(item.id, 'projeye_ayirma', -q, projectId, note)
      this._run(`UPDATE projects SET updated_at = datetime('now','localtime') WHERE id = ?`, projectId)
      return this.getItem(item.id)
    })
  }

  _closeAllocation(allocId, quantity, status) {
    const a = this._get('SELECT * FROM allocations WHERE id = ?', Number(allocId))
    if (!a) throw new InventoryError(`Ayırma kaydı bulunamadı: ${allocId}`)
    if (a.status !== 'kullanimda') throw new InventoryError('Bu kayıt zaten kapatılmış')
    const q = quantity == null || quantity === '' ? a.quantity : num(quantity)
    if (!(q > 0) || q > a.quantity) throw new InventoryError(`Miktar 0 ile ${a.quantity} arasında olmalı`)
    if (q === a.quantity) {
      this._run(`UPDATE allocations SET status = ?, closed_at = datetime('now','localtime') WHERE id = ?`, status, a.id)
    } else {
      this._run('UPDATE allocations SET quantity = quantity - ? WHERE id = ?', q, a.id)
      this._run(`INSERT INTO allocations (item_id, project_id, quantity, status, note, created_at, closed_at)
                 VALUES (?, ?, ?, ?, ?, ?, datetime('now','localtime'))`, a.item_id, a.project_id, q, status, a.note, a.created_at)
    }
    return { a, q }
  }

  /** Projedeki malzemeyi (tamamını ya da bir kısmını) serbest stoğa geri koyar. */
  returnAllocation(allocId, quantity, { note } = {}) {
    return this.tx(() => {
      const { a, q } = this._closeAllocation(allocId, quantity, 'iade')
      this._run(`UPDATE items SET quantity = quantity + ?, updated_at = datetime('now','localtime') WHERE id = ?`, q, a.item_id)
      this._move(a.item_id, 'iade', q, a.project_id, note)
      return this.getItem(a.item_id)
    })
  }

  /** Projedeki malzemeyi harcandı olarak işaretler (lehimlendi, projede kaldı). Serbest stok değişmez. */
  consumeAllocation(allocId, quantity, { note } = {}) {
    return this.tx(() => {
      const { a, q } = this._closeAllocation(allocId, quantity, 'tuketildi')
      this._move(a.item_id, 'tuketim', q, a.project_id, note)
      return this.getItem(a.item_id)
    })
  }

  /** Projeyi tamamlar. action: 'return' = kullanımdakileri stoğa iade et, 'consume' = harcandı say. */
  completeProject(id, action = 'consume') {
    return this.tx(() => {
      const p = this.getProject(id)
      for (const a of p.allocations.filter((x) => x.status === 'kullanimda')) {
        if (action === 'return') this.returnAllocation(a.id)
        else this.consumeAllocation(a.id)
      }
      return this.updateProject(p.id, { status: 'tamamlandi' })
    })
  }

  // ---------------------------------------------------------------- ekler (fotoğraf, datasheet)

  attachmentAbsPath(fileName) {
    return path.join(this.paths.attachmentsDir, fileName)
  }

  addAttachment(itemId, sourcePath, { kind } = {}) {
    const item = this._get('SELECT id, cover_attachment_id FROM items WHERE id = ?', Number(itemId))
    if (!item) throw new InventoryError(`Kayıt bulunamadı: ${itemId}`)
    if (!fs.existsSync(sourcePath)) throw new InventoryError(`Dosya bulunamadı: ${sourcePath}`)
    const ext = path.extname(sourcePath).toLowerCase()
    const k = kind || (PHOTO_EXT.has(ext) ? 'photo' : 'file')
    const original = path.basename(sourcePath)
    const safe = original.normalize('NFKD').replace(/[^\w.\-]+/g, '_').slice(-80)
    const rel = path.posix.join(String(item.id), `${Date.now()}-${safe}`)
    const dest = this.attachmentAbsPath(rel)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.copyFileSync(sourcePath, dest)
    const size = fs.statSync(dest).size
    return this.tx(() => {
      const id = Number(this._run('INSERT INTO attachments (item_id, kind, file_name, original_name, size) VALUES (?, ?, ?, ?, ?)', item.id, k, rel, original, size).lastInsertRowid)
      if (k === 'photo' && !item.cover_attachment_id) this._run('UPDATE items SET cover_attachment_id = ? WHERE id = ?', id, item.id)
      this._run(`UPDATE items SET updated_at = datetime('now','localtime') WHERE id = ?`, item.id)
      return this._get('SELECT * FROM attachments WHERE id = ?', id)
    })
  }

  removeAttachment(attId) {
    return this.tx(() => {
      const att = this._get('SELECT * FROM attachments WHERE id = ?', Number(attId))
      if (!att) throw new InventoryError('Ek bulunamadı')
      this._run('DELETE FROM attachments WHERE id = ?', att.id)
      const item = this._get('SELECT cover_attachment_id FROM items WHERE id = ?', att.item_id)
      if (item && item.cover_attachment_id === att.id) {
        const next = this._get(`SELECT id FROM attachments WHERE item_id = ? AND kind = 'photo' ORDER BY id LIMIT 1`, att.item_id)
        this._run('UPDATE items SET cover_attachment_id = ? WHERE id = ?', next ? next.id : null, att.item_id)
      }
      fs.rmSync(this.attachmentAbsPath(att.file_name), { force: true })
      return true
    })
  }

  setCover(itemId, attId) {
    this._run('UPDATE items SET cover_attachment_id = ? WHERE id = ?', Number(attId), Number(itemId))
    return this.getItem(itemId)
  }

  // ---------------------------------------------------------------- özet, içe aktarma, yedek

  summary() {
    const byKind = Object.fromEntries(KINDS.map((k) => [k, 0]))
    for (const r of this._all('SELECT kind, COUNT(*) AS c FROM items GROUP BY kind')) byKind[r.kind] = r.c
    return {
      items: Object.values(byKind).reduce((a, b) => a + b, 0),
      by_kind: byKind,
      component_units: this._get(`SELECT COALESCE(SUM(quantity),0) AS s FROM items WHERE kind = 'component' AND unit = 'adet'`).s,
      in_use: this._get(`SELECT COUNT(DISTINCT item_id) AS c FROM allocations WHERE status = 'kullanimda'`).c,
      low_stock: this._get('SELECT COUNT(*) AS c FROM items WHERE min_quantity IS NOT NULL AND quantity <= min_quantity').c,
      active_projects: this._get(`SELECT COUNT(*) AS c FROM projects WHERE status = 'aktif'`).c,
      categories: this._get('SELECT COUNT(*) AS c FROM categories').c,
      locations: this._get('SELECT COUNT(*) AS c FROM locations').c,
      data_dir: this.paths.dataDir
    }
  }

  _findMergeTarget(kind, rec) {
    if (kind === 'component') {
      const key = rec.part_number || rec.name
      return this._get(
        `SELECT * FROM items WHERE kind = 'component' AND fold(coalesce(part_number, name)) = fold(?)
            AND fold(coalesce(package,'')) = fold(?) ORDER BY id LIMIT 1`, key, rec.package || ''
      )
    }
    if (rec.serial_number) {
      return this._get('SELECT * FROM items WHERE kind = ? AND fold(serial_number) = fold(?) LIMIT 1', kind, rec.serial_number)
    }
    return null
  }

  /**
   * Toplu ekleme (Claude'un kullandığı yol). Her kayıt:
   *   { kind?, name, part_number?, manufacturer?, model?, serial_number?, package?, description?,
   *     category?: "Yarıiletkenler/Transistörler (BJT)", location?: "Oda dolabı/Raf 1/Mavi kutu",
   *     quantity?, unit?, min_quantity?, datasheet_url?, notes?, tags?, project?, project_quantity?,
   *     attachments?: [dosya yolları] }
   * merge: aynı parça numarası + kılıfta bir komponent varsa yenisini açmak yerine adedi artırır.
   * dryRun: hiçbir şey yazmadan ne olacağını raporlar.
   */
  importItems(records, { merge = true, dryRun = false, note = 'İçe aktarma' } = {}) {
    if (!Array.isArray(records)) records = [records]
    const report = { created: [], merged: [], allocated: [], errors: [], dry_run: dryRun }
    const run = () => {
      records.forEach((raw, index) => {
        try {
          // Gerçek çalıştırmada her kayıt kendi işleminde: biri hata verirse yarım kalmaz, diğerleri yine eklenir.
          if (dryRun) this._importOne(raw, index, { merge, dryRun, note, report })
          else this.tx(() => this._importOne(raw, index, { merge, dryRun, note, report }))
        } catch (err) {
          report.errors.push({ index, name: raw && (raw.name || raw.part_number), error: err.message })
        }
      })
    }
    if (dryRun) {
      this.db.exec('BEGIN IMMEDIATE')
      this._inTx = true
      try { run() } finally { this.db.exec('ROLLBACK'); this._inTx = false }
    } else {
      run()
    }
    return report
  }

  _importOne(raw, index, { merge, dryRun, note, report }) {
    const rec = { ...raw }
    const done = [] // rapor satırları ancak kayıt tamamen başarılı olursa yazılır
    const kind = normalizeKind(rec.kind) ||
      (rec.category ? this._kindFromCategory(rec.category) : null) || 'component'
    rec.kind = kind
    if (!rec.name && rec.part_number) rec.name = rec.part_number
    if (!rec.name) throw new InventoryError('name (ad) zorunlu')
    const target = merge ? this._findMergeTarget(kind, rec) : null
    let item
    if (target) {
      // Aynı seri numaralı cihaz zaten kayıtlıysa adet artmaz, sadece boş alanlar doldurulur.
      const qty = kind === 'component' ? num(rec.quantity, 0) : 0
      if (qty > 0) this.adjustStock(target.id, qty, { note })
      const fill = {}
      for (const k of ['part_number', 'manufacturer', 'model', 'package', 'description', 'datasheet_url', 'min_quantity']) {
        if (target[k] == null && rec[k] != null && rec[k] !== '') fill[k] = rec[k]
      }
      if (target.category_id == null && rec.category) fill.category = rec.category
      if (target.location_id == null && rec.location) fill.location = rec.location
      item = Object.keys(fill).length ? this.updateItem(target.id, fill) : this.getItem(target.id)
      done.push(() => report.merged.push({ index, id: item.id, name: item.name, added: qty, quantity: item.quantity }))
    } else {
      item = this.createItem(rec, { note })
      done.push(() => report.created.push({ index, id: item.id, name: item.name, quantity: item.quantity }))
    }
    if (rec.project) {
      const pq = num(rec.project_quantity, kind === 'component' ? num(rec.quantity, 1) : 1)
      item = this.allocate(item.id, rec.project, pq, { note: rec.project_note })
      done.push(() => report.allocated.push({ index, id: item.id, project: rec.project, quantity: pq }))
    }
    if (!dryRun && Array.isArray(rec.attachments)) {
      for (const f of rec.attachments) this.addAttachment(item.id, f)
    }
    done.forEach((push) => push())
  }

  _kindFromCategory(ref) {
    const first = splitPath(String(ref))[0]
    if (!first) return null
    return this._get('SELECT kind FROM categories WHERE parent_id IS NULL AND fold(name) = fold(?)', first)?.kind ?? null
  }

  /** Veritabanının tutarlı bir kopyasını (ve isteğe göre ekleri) hedef klasöre alır. */
  backup(destDir, { includeAttachments = true } = {}) {
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)
    const dir = path.join(destDir || this.paths.backupsDir, `yedek-${stamp}`)
    fs.mkdirSync(dir, { recursive: true })
    const dbOut = path.join(dir, 'envanter.db')
    this.db.exec(`VACUUM INTO '${dbOut.replace(/'/g, "''")}'`)
    if (includeAttachments && fs.existsSync(this.paths.attachmentsDir)) {
      fs.cpSync(this.paths.attachmentsDir, path.join(dir, 'ekler'), { recursive: true })
    }
    return dir
  }
}
