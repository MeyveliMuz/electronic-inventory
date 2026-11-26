import { useMemo, useState } from 'react'
import { Cpu, Activity, Wrench, Search } from 'lucide-react'
import { inv, useQuery, type Item, type ItemFull, type ItemInput, type Kind } from '../api'
import { Field, Modal, Segmented, Thumb, TreeSelect, useAction } from '../ui'
import { KIND_LABEL, fmtNum, fmtQty, itemCode } from '../format'

export const parseNum = (s: string | number | null | undefined) => {
  if (s === null || s === undefined || String(s).trim() === '') return null
  const n = Number(String(s).trim().replace(',', '.'))
  return Number.isFinite(n) ? n : NaN
}
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v))

// ------------------------------------------------------------------ yeni kayıt / düzenleme

type FormState = Record<
  'kind' | 'name' | 'part_number' | 'package' | 'manufacturer' | 'model' | 'serial_number' | 'quantity' | 'unit' |
  'min_quantity' | 'datasheet_url' | 'description' | 'notes' | 'tags', string
> & { category_id: number | null; location_id: number | null }

function toForm(it?: Partial<Item>, defaults?: Partial<FormState>): FormState {
  return {
    kind: it?.kind || defaults?.kind || 'component',
    name: str(it?.name), part_number: str(it?.part_number), package: str(it?.package),
    manufacturer: str(it?.manufacturer), model: str(it?.model), serial_number: str(it?.serial_number),
    quantity: it ? str(it.quantity).replace('.', ',') : '', unit: it?.unit || 'adet',
    min_quantity: str(it?.min_quantity).replace('.', ','), datasheet_url: str(it?.datasheet_url),
    description: str(it?.description), notes: str(it?.notes), tags: str(it?.tags),
    category_id: it?.category_id ?? defaults?.category_id ?? null,
    location_id: it?.location_id ?? defaults?.location_id ?? null
  }
}

export function ItemForm({ item, defaults, onClose, onSaved }: {
  item?: ItemFull
  defaults?: Partial<FormState>
  onClose: () => void
  onSaved: (it: ItemFull) => void
}) {
  const [f, setF] = useState<FormState>(() => toForm(item, defaults))
  const [err, setErr] = useState<string | null>(null)
  const run = useAction()
  const cats = useQuery(() => inv.getCategories(), [])
  const locs = useQuery(() => inv.getLocations(), [])
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }))
  const isComp = f.kind === 'component'

  const save = async (again: boolean) => {
    const qty = parseNum(f.quantity)
    const minq = parseNum(f.min_quantity)
    if (!f.name.trim()) return setErr('Ad zorunlu')
    if (Number.isNaN(qty) || (qty !== null && qty < 0)) return setErr('Adet geçerli bir sayı olmalı')
    if (Number.isNaN(minq)) return setErr('Az stok eşiği geçerli bir sayı olmalı')
    const data: ItemInput & { quantity_note?: string } = {
      kind: f.kind as Kind, name: f.name, part_number: f.part_number, package: f.package, manufacturer: f.manufacturer,
      model: f.model, serial_number: f.serial_number, unit: f.unit || 'adet', min_quantity: isComp ? minq : null,
      datasheet_url: f.datasheet_url, description: f.description, notes: f.notes, tags: f.tags,
      category_id: f.category_id, location_id: f.location_id
    }
    if (qty !== null) data.quantity = qty
    else if (!item) data.quantity = isComp ? 0 : 1
    const saved = await run(() => (item ? inv.updateItem(item.id, data) : inv.createItem(data)), item ? 'Kaydedildi' : `"${f.name}" eklendi`)
    if (!saved) return
    onSaved(saved)
    if (again) {
      setF((s) => ({ ...toForm(undefined, { kind: s.kind, category_id: s.category_id, location_id: s.location_id }) }))
      setErr(null)
    } else onClose()
  }

  return (
    <Modal title={item ? 'Kaydı düzenle' : 'Yeni kayıt'} size="lg" onClose={onClose} onSubmit={() => save(false)}
      footer={<>
        {err ? <span className="left" style={{ color: 'var(--bad)', fontSize: 'var(--fs-sm)', alignSelf: 'center' }}>{err}</span> : null}
        <button type="button" className="btn ghost" onClick={onClose}>Vazgeç</button>
        {!item ? <button type="button" className="btn secondary" onClick={() => save(true)}>Kaydet ve yenisini ekle</button> : null}
        <button type="submit" className="btn primary">Kaydet</button>
      </>}>
      <Segmented<Kind> full value={f.kind as Kind} onChange={(v) => set('kind', v)} options={[
        { value: 'component', label: <><Cpu size={15} /> Komponent</> },
        { value: 'instrument', label: <><Activity size={15} /> Ölçüm cihazı</> },
        { value: 'tool', label: <><Wrench size={15} /> Alet</> }
      ]} />
      <div className="grid2">
        <Field label="Ad" className="span2">
          <input className={`input${isComp ? ' mono' : ''}`} autoFocus value={f.name} onChange={(e) => set('name', e.target.value)}
            placeholder={isComp ? 'BC547B, 10 kΩ 0805 %1, ESP32 DevKit…' : f.kind === 'instrument' ? 'Rigol DS1054Z' : 'Hakko FX-888D'} />
        </Field>
        {isComp ? (
          <>
            <Field label="Parça numarası" hint="MPN"><input className="input mono" value={f.part_number} onChange={(e) => set('part_number', e.target.value)} placeholder="RC0805FR-0710KL" /></Field>
            <Field label="Kılıf"><input className="input mono" value={f.package} onChange={(e) => set('package', e.target.value)} placeholder="TO-92, 0805, DIP-8, SOT-23" /></Field>
            <Field label="Üretici"><input className="input" value={f.manufacturer} onChange={(e) => set('manufacturer', e.target.value)} placeholder="onsemi, Yageo…" /></Field>
            <Field label="Datasheet linki"><input className="input" value={f.datasheet_url} onChange={(e) => set('datasheet_url', e.target.value)} placeholder="https://…" /></Field>
          </>
        ) : (
          <>
            <Field label="Marka"><input className="input" value={f.manufacturer} onChange={(e) => set('manufacturer', e.target.value)} placeholder="Rigol, UNI-T, Hakko…" /></Field>
            <Field label="Model"><input className="input mono" value={f.model} onChange={(e) => set('model', e.target.value)} placeholder="DS1054Z" /></Field>
            <Field label="Seri numarası"><input className="input mono" value={f.serial_number} onChange={(e) => set('serial_number', e.target.value)} placeholder="DS1ZA…" /></Field>
            <Field label="Kılavuz / ürün linki"><input className="input" value={f.datasheet_url} onChange={(e) => set('datasheet_url', e.target.value)} placeholder="https://…" /></Field>
          </>
        )}
        <Field label="Kategori"><TreeSelect nodes={cats.data} value={f.category_id} onChange={(v) => set('category_id', v)} /></Field>
        <Field label="Konum"><TreeSelect nodes={locs.data} value={f.location_id} onChange={(v) => set('location_id', v)} emptyLabel="— Konum seçilmedi —" /></Field>
      </div>
      <div className="grid3">
        <Field label={item ? 'Serbest stok' : 'Adet'} hint={item && item.in_use ? `${fmtNum(item.in_use)} projede` : undefined}>
          <input className="input mono" inputMode="decimal" value={f.quantity} onChange={(e) => set('quantity', e.target.value)} placeholder={isComp ? '0' : '1'} />
        </Field>
        <Field label="Birim">
          <select className="input" value={f.unit} onChange={(e) => set('unit', e.target.value)}>
            {['adet', 'm', 'cm', 'g', 'ml', 'paket', 'makara', 'set'].map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </Field>
        {isComp ? (
          <Field label="Az stok eşiği" hint="boş = uyarma">
            <input className="input mono" inputMode="decimal" value={f.min_quantity} onChange={(e) => set('min_quantity', e.target.value)} placeholder="ör. 10" />
          </Field>
        ) : <span />}
      </div>
      <div className="grid2">
        <Field label="Açıklama" className="span2"><input className="input" value={f.description} onChange={(e) => set('description', e.target.value)} placeholder={isComp ? 'NPN 45 V 100 mA genel amaçlı transistör' : '4 kanal 50 MHz dijital osiloskop'} /></Field>
        <Field label="Notlar"><textarea className="input" value={f.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Nereden alındı, dikkat edilecekler…" /></Field>
        <Field label="Etiketler" hint="virgülle ayır"><textarea className="input" value={f.tags} onChange={(e) => set('tags', e.target.value)} placeholder="ses, smd, yedek" /></Field>
      </div>
    </Modal>
  )
}

// ------------------------------------------------------------------ projeye ayırma

export function AllocateDialog({ item, onClose, defaultProject }: { item: Item; onClose: () => void; defaultProject?: string }) {
  const projects = useQuery(() => inv.listProjects(), [])
  const open = (projects.data || []).filter((p) => p.status !== 'tamamlandi')
  const [project, setProject] = useState(defaultProject || '')
  const [qty, setQty] = useState(item.kind === 'component' ? '1' : '1')
  const [note, setNote] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const run = useAction()
  const exists = open.some((p) => p.name.toLocaleLowerCase('tr') === project.trim().toLocaleLowerCase('tr'))
  const submit = async () => {
    const q = parseNum(qty)
    if (!project.trim()) return setErr('Proje adı yazın ya da listeden seçin')
    if (!q || q <= 0 || Number.isNaN(q)) return setErr('Miktar sıfırdan büyük olmalı')
    if (q > item.quantity) return setErr(`Serbest stokta ${fmtQty(item.quantity, item.unit)} var`)
    const r = await run(() => inv.allocate(item.id, project.trim(), q, note || undefined), `${item.name} → ${project.trim()}`)
    if (r) onClose()
  }
  return (
    <Modal title={item.kind === 'component' ? 'Projeye ayır' : 'Projeye ver'} size="sm" onClose={onClose} onSubmit={submit}
      footer={<>
        {err ? <span className="left" style={{ color: 'var(--bad)', fontSize: 'var(--fs-sm)', alignSelf: 'center' }}>{err}</span> : null}
        <button type="button" className="btn ghost" onClick={onClose}>Vazgeç</button>
        <button type="submit" className="btn primary">{item.kind === 'component' ? 'Ayır' : 'Kullanıma al'}</button>
      </>}>
      <p><b style={{ color: 'var(--fg)' }}>{item.name}</b> · serbest stok {fmtQty(item.quantity, item.unit)}</p>
      <Field label="Proje" hint={project.trim() && !exists ? 'yeni proje oluşturulacak' : undefined}>
        <input className="input" list="proje-listesi" autoFocus value={project} onChange={(e) => setProject(e.target.value)} placeholder="MP3 çalar" />
        <datalist id="proje-listesi">{open.map((p) => <option key={p.id} value={p.name} />)}</datalist>
      </Field>
      {open.length ? (
        <div className="actions">{open.slice(0, 6).map((p) => (
          <button type="button" key={p.id} className={`chip${p.name === project ? ' on' : ''}`} onClick={() => setProject(p.name)}>{p.name}</button>
        ))}</div>
      ) : null}
      {item.kind === 'component' ? (
        <Field label="Miktar" hint={item.unit}><input className="input mono" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
      ) : null}
      <Field label="Not" hint="isteğe bağlı"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ön amfi katı için" /></Field>
    </Modal>
  )
}

// ------------------------------------------------------------------ miktar sor (iade / harcandı)

export function QtyDialog({ title, text, max, unit, confirm, onClose, onSubmit }: {
  title: string; text: string; max: number; unit: string; confirm: string
  onClose: () => void; onSubmit: (q: number) => Promise<unknown>
}) {
  const [qty, setQty] = useState(String(max).replace('.', ','))
  const [err, setErr] = useState<string | null>(null)
  const submit = async () => {
    const q = parseNum(qty)
    if (!q || Number.isNaN(q) || q <= 0 || q > max) return setErr(`0 ile ${fmtNum(max)} arasında bir miktar girin`)
    const r = await onSubmit(q)
    if (r !== undefined) onClose()
  }
  return (
    <Modal title={title} size="sm" onClose={onClose} onSubmit={submit}
      footer={<>
        {err ? <span className="left" style={{ color: 'var(--bad)', fontSize: 'var(--fs-sm)', alignSelf: 'center' }}>{err}</span> : null}
        <button type="button" className="btn ghost" onClick={onClose}>Vazgeç</button>
        <button type="submit" className="btn primary">{confirm}</button>
      </>}>
      <p>{text}</p>
      <Field label="Miktar" hint={`en fazla ${fmtNum(max)} ${unit}`}><input className="input mono" autoFocus inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
    </Modal>
  )
}

// ------------------------------------------------------------------ stok değiştir

export function AdjustDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const [mode, setMode] = useState<'add' | 'remove' | 'set'>('add')
  const [qty, setQty] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const run = useAction()
  const submit = async () => {
    const q = parseNum(qty)
    if (q === null || Number.isNaN(q) || q < 0 || (mode !== 'set' && q === 0)) return setErr('Geçerli bir miktar girin')
    const r = await run(() => {
      if (mode === 'set') return inv.updateItem(item.id, { quantity: q, quantity_note: note || undefined })
      return inv.adjustStock(item.id, mode === 'add' ? q : -q, note || undefined)
    }, 'Stok güncellendi')
    if (r) onClose()
  }
  return (
    <Modal title="Stoğu değiştir" size="sm" onClose={onClose} onSubmit={submit}
      footer={<>
        {err ? <span className="left" style={{ color: 'var(--bad)', fontSize: 'var(--fs-sm)', alignSelf: 'center' }}>{err}</span> : null}
        <button type="button" className="btn ghost" onClick={onClose}>Vazgeç</button>
        <button type="submit" className="btn primary">Uygula</button>
      </>}>
      <p><b style={{ color: 'var(--fg)' }}>{item.name}</b> · şu an {fmtQty(item.quantity, item.unit)}</p>
      <Segmented full value={mode} onChange={setMode} options={[
        { value: 'add', label: 'Ekle' }, { value: 'remove', label: 'Çıkar' }, { value: 'set', label: 'Adedi ayarla' }
      ]} />
      <Field label={mode === 'set' ? 'Yeni adet' : 'Miktar'} hint={item.unit}>
        <input className="input mono" autoFocus inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder={mode === 'set' ? String(item.quantity) : '10'} />
      </Field>
      <Field label="Not" hint="isteğe bağlı"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={mode === 'add' ? 'LCSC siparişi' : mode === 'remove' ? 'Breadboard denemesinde kullanıldı' : 'Sayım'} /></Field>
    </Modal>
  )
}

// ------------------------------------------------------------------ projeye malzeme seç

export function ItemPicker({ project, onClose }: { project: { id: number; name: string }; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<Item | null>(null)
  const list = useQuery(() => inv.listItems({ search: q, status: 'available', limit: 60 }), [q])
  const items = useMemo(() => list.data?.items || [], [list.data])
  return sel ? (
    <AllocateDialog item={sel} defaultProject={project.name} onClose={onClose} />
  ) : (
    <Modal title={`${project.name} · malzeme ekle`} onClose={onClose}>
      <div className="search"><Search size={16} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Stokta olanlarda ara…" /></div>
      <div className="picker-list">
        {items.map((it) => (
          <button type="button" key={it.id} className="picker-row" onClick={() => setSel(it)}>
            <Thumb item={it} size={34} />
            <span style={{ minWidth: 0 }}>
              <b className={it.kind === 'component' ? 'mono' : ''}>{it.name}</b>
              <small className="muted" style={{ display: 'block', fontSize: 'var(--fs-xs)' }}>{[KIND_LABEL[it.kind], itemCode(it), it.location_path].filter(Boolean).join(' · ')}</small>
            </span>
            <span className="mono">{fmtQty(it.quantity, it.unit)}</span>
          </button>
        ))}
        {!items.length && !list.loading ? <p style={{ padding: 12 }}>Stokta eşleşen kayıt yok.</p> : null}
      </div>
    </Modal>
  )
}
