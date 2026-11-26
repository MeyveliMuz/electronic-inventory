#!/usr/bin/env node
// Envanter komut satırı aracı. Claude (ve sen) uygulamayı açmadan envantere ekleme/sorgulama yapabilir.
// Uygulama açıkken de güvenle çalışır; değişiklikler birkaç saniye içinde arayüze yansır.
//
//   npm run cli -- yardim
import fs from 'node:fs'
import path from 'node:path'
import { Inventory, InventoryError } from '../core/inventory.mjs'
import { readConfig, configPath } from '../core/paths.mjs'

const HELP = `Elektronik Envanter – komut satırı

Kullanım: npm run cli -- <komut> [argümanlar] [--secenekler]
Tüm çıktılar JSON'dur. Genel seçenek: --veri-klasoru <yol> (ayar dosyası yerine bu klasörü kullan)

Sorgulama
  ozet                                   Toplam sayılar
  listele [--tur component|instrument|tool] [--ara "bc547"] [--kategori <id|yol>]
          [--konum <id|yol>] [--durum kullanimda|az|stokta] [--proje <id|ad>]
          [--sirala ad|guncel|yeni|adet] [--limit N] [--kisa]
  goster <id>                            Kaydın tüm ayrıntıları, ayırmalar, hareketler, ekler
  kategoriler | konumlar                 Ağaçlar (yol ve kayıt sayılarıyla)
  projeler | proje <id|ad>
  yol                                    Veri klasörü ve dosya yolları

Ekleme / değiştirme
  ekle --json <dosya|->  ya da  --veri '<json>'   [--dene] [--birlestirme]
      Tek kayıt ya da kayıt dizisi. --dene: yazmadan raporla. Varsayılan olarak aynı parça no + kılıf
      varsa adet artırılır; --birlestirme=hayir ile her zaman yeni kayıt açılır.
  guncelle <id> --veri '<json>'          Alanları değiştir (category / location yol olarak verilebilir)
  stok <id> <+N|-N> [--not "..."]        Serbest stoğu artır / azalt
  sil <id> --onay
  ek-ekle <id> <dosya> [<dosya>...] [--tur photo|file]
  kategori-ekle "<Üst/Alt>" [--tur component|instrument|tool]
  konum-ekle "<Oda dolabı/Raf 1/Mavi kutu>"

Projeler
  proje-ekle "<ad>" [--aciklama "..."]
  ayir <kalem id> --proje "<ad|id>" [--adet N] [--not "..."]   Proje yoksa oluşturulur
  iade <ayırma id> [--adet N]            Projeden stoğa geri koy
  tuket <ayırma id> [--adet N]           Projede harcandı say
  proje-bitir <id> [--iade]              Kullanımdakileri harcandı (ya da --iade ile stoğa) say, projeyi kapat

Bakım
  yedek [hedef klasör]                   Veritabanı + ekler kopyası
`

const ALIASES = {
  help: 'yardim', summary: 'ozet', list: 'listele', show: 'goster', categories: 'kategoriler', locations: 'konumlar',
  projects: 'projeler', project: 'proje', paths: 'yol', add: 'ekle', import: 'ekle', update: 'guncelle', stock: 'stok',
  delete: 'sil', attach: 'ek-ekle', 'category-add': 'kategori-ekle', 'location-add': 'konum-ekle',
  'project-add': 'proje-ekle', allocate: 'ayir', return: 'iade', consume: 'tuket', 'project-complete': 'proje-bitir',
  backup: 'yedek'
}

function parseArgs(argv) {
  const pos = []
  const opt = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const eq = a.indexOf('=')
      if (eq > -1) opt[a.slice(2, eq)] = a.slice(eq + 1)
      else if (i + 1 < argv.length && (!argv[i + 1].startsWith('--'))) opt[a.slice(2)] = argv[++i]
      else opt[a.slice(2)] = true
    } else pos.push(a)
  }
  return { pos, opt }
}

const out = (v) => process.stdout.write(JSON.stringify(v, null, 2) + '\n')
const need = (v, msg) => { if (v === undefined || v === true || v === '') throw new InventoryError(msg); return v }
const falsy = (v) => ['hayir', 'hayır', 'no', 'false', '0'].includes(String(v).toLowerCase())

function readJsonInput(opt) {
  let text
  if (opt.veri !== undefined) text = String(opt.veri)
  else if (opt.json === '-' || opt.json === true) text = fs.readFileSync(0, 'utf8')
  else if (opt.json) text = fs.readFileSync(path.resolve(String(opt.json)), 'utf8')
  else throw new InventoryError('--json <dosya|-> ya da --veri \'<json>\' gerekli')
  try {
    return JSON.parse(text.replace(/^﻿/, ''))
  } catch (e) {
    throw new InventoryError(`JSON okunamadı: ${e.message}`)
  }
}

const short = (i) => ({
  id: i.id, tur: i.kind, ad: i.name, parca_no: i.part_number, kilif: i.package,
  marka: i.manufacturer, model: i.model, adet: i.quantity, birim: i.unit, kullanimda: i.in_use,
  projeler: i.active_allocations.map((a) => `${a.project_name} (${a.quantity})`),
  konum: i.location_path, kategori: i.category_path, az: i.is_low || undefined
})

function nodeRef(v) {
  if (v === undefined) return undefined
  return /^\d+$/.test(String(v)) ? Number(v) : String(v)
}

async function main() {
  // Negatif sayıları (ör. "stok 12 -3") seçenek olarak algılamamak için "--" olmayanları önce ayır.
  const raw = process.argv.slice(2)
  const { pos, opt } = parseArgs(raw.map((a) => (/^-\d/.test(a) ? `\u0000${a}` : a)))
  const args = pos.map((a) => a.replace(/^\u0000/, ''))
  const cmdRaw = (args.shift() || 'yardim').toLowerCase()
  const cmd = ALIASES[cmdRaw] || cmdRaw

  if (cmd === 'yardim' || opt.help) { process.stdout.write(HELP); return }

  const inv = new Inventory({ dataDir: opt['veri-klasoru'] })
  try {
    switch (cmd) {
      case 'yol':
        return out({ config: configPath(), ayarlar: readConfig(), ...inv.paths })
      case 'ozet':
        return out(inv.summary())
      case 'listele': {
        const durum = { kullanimda: 'in_use', az: 'low', stokta: 'available' }[opt.durum] || opt.durum
        const sort = { ad: 'name', guncel: 'updated', yeni: 'created', adet: 'quantity' }[opt.sirala] || opt.sirala
        const filter = {
          kind: opt.tur, search: opt.ara, status: durum, sort, limit: opt.limit,
          categoryId: opt.kategori !== undefined ? resolveTreeRef(inv, 'getCategories', opt.kategori) : undefined,
          locationId: opt.konum !== undefined ? resolveTreeRef(inv, 'getLocations', opt.konum) : undefined,
          projectId: opt.proje !== undefined ? inv._projectRef(String(opt.proje)) : undefined
        }
        const r = inv.listItems(filter)
        return out(opt.kisa ? { toplam: r.total, kalemler: r.items.map(short) } : r)
      }
      case 'goster':
        return out(inv.getItem(need(args[0], 'Kalem id gerekli')))
      case 'kategoriler':
        return out(inv.getCategories().map(({ id, parent_id, path: p, kind, item_count, total_count }) => ({ id, parent_id, yol: p, tur: kind, kayit: item_count, toplam: total_count })))
      case 'konumlar':
        return out(inv.getLocations().map(({ id, parent_id, path: p, description, item_count, total_count }) => ({ id, parent_id, yol: p, aciklama: description, kayit: item_count, toplam: total_count })))
      case 'projeler':
        return out(inv.listProjects({ status: opt.durum }))
      case 'proje':
        return out(inv.getProject(inv._projectRef(need(args[0], 'Proje id ya da adı gerekli'))))
      case 'ekle': {
        const data = readJsonInput(opt)
        const report = inv.importItems(data, {
          dryRun: !!opt.dene,
          merge: opt.birlestirme === undefined ? true : !falsy(opt.birlestirme),
          note: typeof opt.not === 'string' ? opt.not : 'İçe aktarma'
        })
        out(report)
        if (report.errors.length) process.exitCode = 2
        return
      }
      case 'guncelle':
        return out(inv.updateItem(need(args[0], 'Kalem id gerekli'), readJsonInput(opt)))
      case 'stok': {
        const id = need(args[0], 'Kalem id gerekli')
        const delta = Number(need(args[1], 'Miktar gerekli (+5 ya da -2)'))
        return out(short(inv.adjustStock(id, delta, { note: opt.not })))
      }
      case 'sil':
        if (!opt.onay) throw new InventoryError('Silmek için --onay ekleyin')
        return out({ silindi: inv.deleteItem(need(args[0], 'Kalem id gerekli')) })
      case 'ek-ekle': {
        const id = need(args.shift(), 'Kalem id gerekli')
        if (!args.length) throw new InventoryError('En az bir dosya yolu gerekli')
        return out(args.map((f) => inv.addAttachment(id, path.resolve(f), { kind: typeof opt.tur === 'string' ? opt.tur : undefined })))
      }
      case 'kategori-ekle':
        return out({ id: inv.tx(() => inv._ensurePath('categories', need(args[0], 'Kategori yolu gerekli'), typeof opt.tur === 'string' ? opt.tur : null)) })
      case 'konum-ekle':
        return out({ id: inv.tx(() => inv._ensurePath('locations', need(args[0], 'Konum yolu gerekli'))) })
      case 'proje-ekle':
        return out(inv.createProject({ name: need(args[0], 'Proje adı gerekli'), description: opt.aciklama }))
      case 'ayir':
        return out(short(inv.allocate(need(args[0], 'Kalem id gerekli'), need(opt.proje, '--proje gerekli'), opt.adet, { note: opt.not })))
      case 'iade':
        return out(short(inv.returnAllocation(need(args[0], 'Ayırma id gerekli'), opt.adet)))
      case 'tuket':
        return out(short(inv.consumeAllocation(need(args[0], 'Ayırma id gerekli'), opt.adet)))
      case 'proje-bitir':
        return out(inv.completeProject(inv._projectRef(need(args[0], 'Proje id gerekli')), opt.iade ? 'return' : 'consume'))
      case 'yedek':
        return out({ yedek: inv.backup(args[0] ? path.resolve(args[0]) : undefined) })
      default:
        throw new InventoryError(`Bilinmeyen komut: ${cmdRaw}. "yardim" ile komutları görün.`)
    }
  } finally {
    inv.close()
  }
}

function resolveTreeRef(inv, getter, ref) {
  const r = nodeRef(ref)
  if (typeof r === 'number') return r
  const target = String(r).split(/\s*(?:\/|›|>)\s*/).filter(Boolean).join(' › ')
  const nodes = inv[getter]()
  const hit = nodes.find((n) => n.path.toLocaleLowerCase('tr') === target.toLocaleLowerCase('tr')) ||
    nodes.find((n) => n.name.toLocaleLowerCase('tr') === target.toLocaleLowerCase('tr'))
  if (!hit) throw new InventoryError(`Bulunamadı: ${ref}`)
  return hit.id
}

main().catch((err) => {
  const known = err instanceof InventoryError
  process.stderr.write(JSON.stringify({ hata: err.message, ...(known ? {} : { yigin: err.stack }) }, null, 2) + '\n')
  process.exitCode = 1
})
