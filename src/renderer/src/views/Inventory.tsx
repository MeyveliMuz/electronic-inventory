import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Search, Plus, MapPin, PackageOpen, Sparkles, Keyboard, Terminal, MousePointerClick } from 'lucide-react'
import { inv, useQuery, type Item, type ItemFilter, type Kind } from '../api'
import { Badge, Empty, Thumb } from '../ui'
import { fmtNum, itemBadges, itemCode, itemSubtitle, lastSegment } from '../format'
import { ItemDetail } from './ItemDetail'
import { ItemForm } from './dialogs'

type KindFilter = 'all' | Kind
type StatusFilter = null | 'in_use' | 'low'

function ItemRow({ it, selected, onClick }: { it: Item; selected: boolean; onClick: () => void }) {
  const code = itemCode(it)
  const sub = itemSubtitle(it)
  return (
    <button type="button" className={`itemrow${selected ? ' sel' : ''}`} onClick={onClick} data-id={it.id}>
      <Thumb item={it} />
      <span className="body">
        <span className={`name${it.kind === 'component' ? ' mono' : ''}`}>{it.name}</span>
        <span className="meta">
          {sub ? <span>{sub}</span> : null}
          {code ? <span className="code mono">{code}</span> : null}
          {it.location_path ? <span title={it.location_path}><MapPin size={12} />{lastSegment(it.location_path)}</span> : null}
        </span>
      </span>
      {it.kind === 'component' ? (
        <span className="qty">
          <b>{fmtNum(it.quantity)}</b>
          <small>{it.unit}{it.in_use ? ` · +${fmtNum(it.in_use)} projede` : ''}</small>
        </span>
      ) : (
        <span className="qty">
          <b>{fmtNum(it.quantity + it.in_use)}</b>
          <small>{it.unit}</small>
        </span>
      )}
      <span className="badges">{itemBadges(it).map((b) => <Badge key={b.label} tone={b.tone}>{b.label}</Badge>)}</span>
    </button>
  )
}

function Overview({ onFilter }: { onFilter: (k: KindFilter, s: StatusFilter) => void }) {
  const s = useQuery(() => inv.summary(), [])
  const d = s.data
  if (!d) return <aside className="detail" />
  return (
    <aside className="detail">
      <div className="overview">
        <h2>Atölye özeti</h2>
        <div className="stats">
          <button className="stat" onClick={() => onFilter('component', null)}><b>{fmtNum(d.by_kind.component)}</b><span>komponent çeşidi</span></button>
          <button className="stat" onClick={() => onFilter('component', null)}><b>{fmtNum(d.component_units)}</b><span>adet parça stokta</span></button>
          <button className="stat" onClick={() => onFilter('instrument', null)}><b>{fmtNum(d.by_kind.instrument)}</b><span>ölçüm cihazı</span></button>
          <button className="stat" onClick={() => onFilter('tool', null)}><b>{fmtNum(d.by_kind.tool)}</b><span>alet</span></button>
          <button className={`stat${d.in_use ? ' warn' : ''}`} onClick={() => onFilter('all', 'in_use')}><b>{fmtNum(d.in_use)}</b><span>kayıt projelerde</span></button>
          <button className={`stat${d.low_stock ? ' bad' : ''}`} onClick={() => onFilter('all', 'low')}><b>{fmtNum(d.low_stock)}</b><span>az kalan</span></button>
        </div>
        <p className="section-title">İpuçları</p>
        <div className="tips">
          <div><MousePointerClick size={15} /><span>Bir kayda tıkla: stoğu değiştir, projeye ayır, fotoğraf ekle.</span></div>
          <div><Keyboard size={15} /><span><b className="mono">Ctrl K</b> arama, <b className="mono">Ctrl N</b> yeni kayıt, <b className="mono">↑ ↓</b> listede gezin.</span></div>
          <div><Sparkles size={15} /><span>Claude'a kutu fotoğrafı, sipariş listesi ya da "10 adet BC547" gibi bir yazı gönder; envantere o ekler.</span></div>
          <div><Terminal size={15} /><span>Komut satırından da erişilir: <span className="mono">npm run cli -- yardim</span></span></div>
        </div>
      </div>
    </aside>
  )
}

/**
 * Liste + detay. Konumlar ve Kategoriler ekranları da bunu sabit bir filtreyle kullanır.
 */
export function InventoryBrowser({ fixed, header, active = true }: {
  fixed?: { locationId?: number; categoryId?: number }
  header?: ReactNode
  active?: boolean
}) {
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState<KindFilter>('all')
  const [status, setStatus] = useState<StatusFilter>(null)
  const [sort, setSort] = useState<NonNullable<ItemFilter['sort']>>('name')
  const [selected, setSelected] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => { const t = setTimeout(() => setSearch(query), 140); return () => clearTimeout(t) }, [query])
  useEffect(() => { setSelected(null) }, [fixed?.locationId, fixed?.categoryId])

  const filter: ItemFilter = {
    search, sort, status: status || undefined, kind: kind === 'all' ? undefined : kind,
    locationId: fixed?.locationId, categoryId: fixed?.categoryId
  }
  const list = useQuery(() => inv.listItems(filter), [JSON.stringify(filter)])
  const summary = useQuery(() => (fixed ? Promise.resolve(null) : inv.summary()), [!!fixed])
  const items = useMemo(() => list.data?.items || [], [list.data])

  // Klavye: Ctrl+K arama, Ctrl+N yeni kayıt, ok tuşları seçim, Esc seçimi kaldır
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.overlay')) return
      const typing = (e.target as HTMLElement)?.matches?.('input, textarea, select')
      if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select() }
      else if (e.ctrlKey && e.key.toLowerCase() === 'n') { e.preventDefault(); setCreating(true) }
      else if (!typing && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) {
        e.preventDefault()
        const idx = items.findIndex((x) => x.id === selected)
        const next = e.key === 'ArrowDown' ? Math.min(items.length - 1, idx + 1) : Math.max(0, idx - 1)
        setSelected(items[next].id)
        listRef.current?.querySelector(`[data-id="${items[next].id}"]`)?.scrollIntoView({ block: 'nearest' })
      } else if (e.key === 'Escape' && !typing) setSelected(null)
      else if (e.key === 'Escape' && e.target === searchRef.current) { setQuery(''); searchRef.current?.blur() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, items, selected])

  const counts = summary.data
  const kindChips: { k: KindFilter; label: string; n?: number }[] = [
    { k: 'all', label: 'Tümü', n: counts?.items },
    { k: 'component', label: 'Komponent', n: counts?.by_kind.component },
    { k: 'instrument', label: 'Ölçüm cihazı', n: counts?.by_kind.instrument },
    { k: 'tool', label: 'Alet', n: counts?.by_kind.tool }
  ]
  const filtered = !!(search || kind !== 'all' || status)

  return (
    <div className={`browser${!active ? ' inactive' : ''}`}>
      <div className="listpane">
        {header}
        <div className="toolbar">
          <label className="search">
            <Search size={16} />
            <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ara: parça no, kılıf, marka, konum, etiket…" spellCheck={false} />
            {query ? <button className="iconbtn" style={{ width: 22, height: 22 }} onClick={() => setQuery('')} aria-label="Aramayı temizle">×</button> : <kbd>Ctrl K</kbd>}
          </label>
          <select className="input select-sm" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sıralama">
            <option value="name">Ada göre</option>
            <option value="updated">Son değişen</option>
            <option value="created">Son eklenen</option>
            <option value="quantity">Adede göre (azdan)</option>
          </select>
          <button className="btn primary" style={{ height: 40 }} onClick={() => setCreating(true)}><Plus size={16} /> Yeni kayıt</button>
        </div>
        <div className="chips">
          {kindChips.map((c) => (
            <button key={c.k} className={`chip${kind === c.k ? ' on' : ''}`} onClick={() => setKind(c.k)}>
              {c.label}{c.n !== undefined && !fixed ? <span className="n">{fmtNum(c.n)}</span> : null}
            </button>
          ))}
          <span style={{ width: 8 }} />
          <button className={`chip warn-dot${status === 'in_use' ? ' on' : ''}`} onClick={() => setStatus(status === 'in_use' ? null : 'in_use')}>
            Kullanımda{counts && !fixed ? <span className="n">{fmtNum(counts.in_use)}</span> : null}
          </button>
          <button className={`chip bad-dot${status === 'low' ? ' on' : ''}`} onClick={() => setStatus(status === 'low' ? null : 'low')}>
            Az kalan{counts && !fixed ? <span className="n">{fmtNum(counts.low_stock)}</span> : null}
          </button>
        </div>
        <div className="listwrap" ref={listRef}>
          {items.length ? (
            <div className="list">
              {items.map((it) => <ItemRow key={it.id} it={it} selected={it.id === selected} onClick={() => setSelected(it.id === selected ? null : it.id)} />)}
            </div>
          ) : !list.loading ? (
            filtered ? (
              <Empty icon={<Search size={26} />} title="Eşleşen kayıt yok">
                <p>Aramayı ya da filtreleri değiştir. Arama Türkçe harflere ve büyük/küçük harfe duyarlı değildir.</p>
              </Empty>
            ) : (
              <Empty icon={<PackageOpen size={26} />} title={fixed ? 'Burada henüz kayıt yok' : 'Envanter boş'}>
                <p>{fixed ? 'Yeni kayıt açarken bu yeri seçebilirsin.' : '"Yeni kayıt" ile elle ekle ya da Claude\'a fotoğraf, sipariş listesi veya serbest yazı gönder; toplu ekler.'}</p>
                <button className="btn primary" onClick={() => setCreating(true)}><Plus size={15} /> Yeni kayıt</button>
              </Empty>
            )
          ) : null}
          {list.data && list.data.total > items.length ? <div className="list-foot">İlk {items.length} kayıt gösteriliyor ({fmtNum(list.data.total)} toplam). Aramayı daralt.</div> : null}
          {items.length && filtered ? <div className="list-foot">{fmtNum(list.data?.total ?? items.length)} kayıt</div> : null}
        </div>
      </div>
      {selected ? (
        <ItemDetail key={selected} id={selected} onClose={() => setSelected(null)} onSelect={setSelected} />
      ) : fixed ? (
        <aside className="detail"><Empty icon={<MousePointerClick size={24} />} title="Bir kayıt seç"><p>Ayrıntılar burada görünür.</p></Empty></aside>
      ) : (
        <Overview onFilter={(k, s) => { setKind(k); setStatus(s) }} />
      )}
      {creating ? (
        <ItemForm
          defaults={{ kind: kind === 'all' ? undefined : kind, location_id: fixed?.locationId ?? null, category_id: fixed?.categoryId ?? null }}
          onClose={() => setCreating(false)}
          onSaved={(it) => setSelected(it.id)}
        />
      ) : null}
    </div>
  )
}
