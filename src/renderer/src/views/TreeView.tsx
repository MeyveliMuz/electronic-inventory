import { useMemo, useState } from 'react'
import { ChevronRight, ChevronDown, Plus, Pencil, Trash2, MapPin, Tag, FolderTree } from 'lucide-react'
import { inv, useQuery, type Kind, type TreeNode } from '../api'
import { Empty, Field, Modal, TreeSelect, useAction, useFeedback } from '../ui'
import { KIND_LABEL } from '../format'
import { InventoryBrowser } from './Inventory'

type Mode = 'locations' | 'categories'

const TEXT = {
  locations: {
    title: 'Konumlar', one: 'konum', newRoot: 'Yeni konum', child: 'İçine konum ekle',
    placeholder: 'Mavi organizer kutu', emptyTitle: 'Malzemeler nerede duruyor?',
    emptyText: 'Oda dolabı › Raf 1 › Mavi kutu › Göz A1 gibi iç içe yerler tanımla. Bir yere tıklayınca içindeki her şey (alt yerler dahil) listelenir. Bir kutuyu başka rafa taşıdığında içindekilerin konumu kendiliğinden güncellenir.'
  },
  categories: {
    title: 'Kategoriler', one: 'kategori', newRoot: 'Yeni kategori', child: 'Alt kategori ekle',
    placeholder: 'Ses Entegreleri', emptyTitle: 'Kategori seç',
    emptyText: 'Bir kategoriye tıklayınca o kategorideki ve alt kategorilerindeki kayıtlar listelenir. Kategori ağacını istediğin gibi düzenleyebilirsin.'
  }
}

function descendants(nodes: TreeNode[], id: number) {
  const out = new Set<number>([id])
  let grew = true
  while (grew) {
    grew = false
    for (const n of nodes) if (n.parent_id != null && out.has(n.parent_id) && !out.has(n.id)) { out.add(n.id); grew = true }
  }
  return [...out]
}

function NodeForm({ mode, nodes, node, parentId, onClose, onSaved }: {
  mode: Mode; nodes: TreeNode[]; node?: TreeNode; parentId?: number | null; onClose: () => void; onSaved: (id: number) => void
}) {
  const [name, setName] = useState(node?.name || '')
  const [parent, setParent] = useState<number | null>(node ? node.parent_id : parentId ?? null)
  const [kind, setKind] = useState<Kind | ''>((node?.kind as Kind) || '')
  const [desc, setDesc] = useState(node?.description || '')
  const run = useAction()
  const t = TEXT[mode]
  const submit = async () => {
    const r = await run(async () => {
      if (mode === 'locations') {
        return node ? inv.updateLocation(node.id, { name, parent_id: parent, description: desc }) : inv.createLocation({ name, parent_id: parent, description: desc })
      }
      return node ? inv.updateCategory(node.id, { name, parent_id: parent, kind: kind || null }) : inv.createCategory({ name, parent_id: parent, kind: kind || null })
    }, node ? 'Kaydedildi' : `"${name}" eklendi`)
    if (r) { onSaved(r.id); onClose() }
  }
  return (
    <Modal title={node ? `${t.one[0].toLocaleUpperCase('tr')}${t.one.slice(1)} düzenle` : parentId ? t.child : t.newRoot} size="sm" onClose={onClose} onSubmit={submit}
      footer={<><button type="button" className="btn ghost" onClick={onClose}>Vazgeç</button><button type="submit" className="btn primary">Kaydet</button></>}>
      <Field label="Ad"><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={t.placeholder} /></Field>
      <Field label={mode === 'locations' ? 'Neyin içinde?' : 'Üst kategori'}>
        <TreeSelect nodes={nodes} value={parent} onChange={setParent} emptyLabel="— En üst seviye —" exclude={node ? descendants(nodes, node.id) : undefined} />
      </Field>
      {mode === 'categories' ? (
        <Field label="Varsayılan tür" hint="bu kategoride yeni kayıt açılınca">
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as Kind | '')}>
            <option value="">— Belirtilmedi —</option>
            {(['component', 'instrument', 'tool'] as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </Field>
      ) : (
        <Field label="Açıklama" hint="isteğe bağlı"><input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Şeffaf, 24 gözlü" /></Field>
      )}
    </Modal>
  )
}

export function TreeView({ mode }: { mode: Mode }) {
  const t = TEXT[mode]
  const q = useQuery(() => (mode === 'locations' ? inv.getLocations() : inv.getCategories()), [mode])
  const nodes = useMemo(() => q.data || [], [q.data])
  const [collapsed, setCollapsed] = useState<Set<number> | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [form, setForm] = useState<null | { node?: TreeNode; parentId?: number | null }>(null)
  const run = useAction()
  const fb = useFeedback()

  // Kategorilerde kökler kapalı başlar (uzun liste), konumlarda hepsi açık.
  const closedSet = collapsed ?? new Set(mode === 'categories' ? nodes.filter((n) => n.depth === 0 && n.child_count).map((n) => n.id) : [])
  const toggle = (id: number) => {
    const next = new Set(closedSet)
    if (next.has(id)) next.delete(id); else next.add(id)
    setCollapsed(next)
  }
  const visible: TreeNode[] = []
  let hideBelow: number | null = null
  for (const n of nodes) {
    if (hideBelow !== null && n.depth > hideBelow) continue
    hideBelow = null
    visible.push(n)
    if (closedSet.has(n.id) && n.child_count) hideBelow = n.depth
  }
  const sel = nodes.find((n) => n.id === selected)

  const remove = async (n: TreeNode) => {
    if (n.child_count) return fb.error(`Önce "${n.name}" içindeki ${mode === 'locations' ? 'konumları' : 'alt kategorileri'} silin ya da taşıyın`)
    const ok = await fb.confirm({
      title: `${t.one[0].toLocaleUpperCase('tr')}${t.one.slice(1)} sil`,
      text: n.item_count
        ? `"${n.name}" silinecek. İçindeki ${n.item_count} kayıt bir üst ${t.one === 'konum' ? 'konuma' : 'kategoriye'} taşınır.`
        : `"${n.name}" silinecek.`,
      confirm: 'Sil', danger: true
    })
    if (ok && (await run(() => (mode === 'locations' ? inv.deleteLocation(n.id) : inv.deleteCategory(n.id)), 'Silindi'))) {
      if (selected === n.id) setSelected(n.parent_id)
    }
  }

  const header = sel ? (
    <div className="pane-head" style={{ flexWrap: 'wrap' }}>
      <div style={{ display: 'grid', gap: 4, minWidth: 0, flex: 1 }}>
        <div className="crumbs">
          {sel.path.split(' › ').map((p, i, arr) => i === arr.length - 1 ? <b key={i}>{p}</b> : <span key={i}>{p} ›</span>)}
        </div>
        <span className="sub">{sel.total_count} kayıt{sel.total_count !== sel.item_count ? ` (${sel.item_count} doğrudan burada)` : ''}{sel.description ? ` · ${sel.description}` : ''}</span>
      </div>
      <button className="btn secondary sm" onClick={() => setForm({ parentId: sel.id })}><Plus size={13} /> {t.child}</button>
      <button className="btn ghost sm" onClick={() => setForm({ node: sel })}><Pencil size={13} /> Düzenle</button>
    </div>
  ) : null

  return (
    <div className="split">
      <div className="sidepane">
        <div className="head">
          <h1>{t.title}</h1>
          <button className="btn primary sm" onClick={() => setForm({ parentId: null })}><Plus size={14} /> Yeni</button>
        </div>
        <div className="scroll" role="tree">
          {visible.map((n) => (
            <div key={n.id} role="treeitem" aria-selected={n.id === selected} className={`tree-row${n.id === selected ? ' sel' : ''}`}
              style={{ paddingLeft: 4 + n.depth * 16 }} onClick={() => setSelected(n.id)}>
              <span className="tw" onClick={(e) => { e.stopPropagation(); if (n.child_count) toggle(n.id) }}>
                {n.child_count ? (closedSet.has(n.id) ? <ChevronRight size={14} /> : <ChevronDown size={14} />) : null}
              </span>
              <span className="nm">
                {mode === 'locations' ? <MapPin size={13} className="faint" /> : <Tag size={13} className="faint" />}
                {n.name}
              </span>
              <span className="ops" onClick={(e) => e.stopPropagation()}>
                <button className="iconbtn" title={t.child} onClick={() => setForm({ parentId: n.id })}><Plus size={13} /></button>
                <button className="iconbtn" title="Düzenle / taşı" onClick={() => setForm({ node: n })}><Pencil size={13} /></button>
                <button className="iconbtn danger" title="Sil" onClick={() => remove(n)}><Trash2 size={13} /></button>
              </span>
              <span className="cnt">{n.total_count || ''}</span>
            </div>
          ))}
          {!nodes.length && !q.loading ? (
            <p className="muted" style={{ padding: '8px 10px', margin: 0, fontSize: 'var(--fs-sm)' }}>Henüz {t.one} yok. "Yeni" ile ekle.</p>
          ) : null}
        </div>
      </div>
      {sel ? (
        <InventoryBrowser key={sel.id} header={header} fixed={mode === 'locations' ? { locationId: sel.id } : { categoryId: sel.id }} />
      ) : (
        <Empty icon={mode === 'locations' ? <MapPin size={26} /> : <FolderTree size={26} />} title={t.emptyTitle}>
          <p>{t.emptyText}</p>
          {mode === 'locations' && !nodes.length ? <button className="btn primary" onClick={() => setForm({ parentId: null })}><Plus size={15} /> İlk konumu ekle</button> : null}
        </Empty>
      )}
      {form ? <NodeForm mode={mode} nodes={nodes} node={form.node} parentId={form.parentId} onClose={() => setForm(null)} onSaved={(id) => setSelected(id)} /> : null}
    </div>
  )
}
