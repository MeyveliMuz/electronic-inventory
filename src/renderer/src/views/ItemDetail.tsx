import { useState, type DragEvent } from 'react'
import {
  Minus, Plus, Pencil, Copy, Trash2, ExternalLink, Undo2, Check, ImagePlus, Paperclip, Star, FolderOpen, FileText, X, FolderKanban
} from 'lucide-react'
import { appApi, attachmentUrl, inv, useQuery, type Allocation, type ItemFull } from '../api'
import { Badge, KindIcon, SafeImg, useAction, useFeedback } from '../ui'
import { KIND_LABEL, MOVEMENT_LABEL, fmtDate, fmtNum, fmtQty, fmtSize, itemBadges, itemSubtitle } from '../format'
import { AdjustDialog, AllocateDialog, ItemForm, QtyDialog } from './dialogs'

type Tab = 'info' | 'projects' | 'history' | 'files'

export function ItemDetail({ id, onClose, onSelect }: { id: number; onClose: () => void; onSelect: (id: number) => void }) {
  const q = useQuery(() => inv.getItem(id), [id])
  const [tab, setTab] = useState<Tab>('info')
  const [dialog, setDialog] = useState<null | 'edit' | 'allocate' | 'adjust' | { alloc: Allocation; mode: 'return' | 'consume' }>(null)
  const [drop, setDrop] = useState(false)
  const [lightbox, setLightbox] = useState<string | null>(null)
  const run = useAction()
  const fb = useFeedback()
  const it = q.data

  if (q.error) {
    return <aside className="detail"><div className="overview"><p className="muted">{q.error}</p><button className="btn secondary" onClick={onClose}>Kapat</button></div></aside>
  }
  if (!it) return <aside className="detail" />

  const isComp = it.kind === 'component'
  const photos = it.attachments.filter((a) => a.kind === 'photo')
  const files = it.attachments.filter((a) => a.kind === 'file')
  const active = it.allocations.filter((a) => a.status === 'kullanimda')
  const closed = it.allocations.filter((a) => a.status !== 'kullanimda')

  const addFiles = async (paths: string[]) => {
    if (!paths.length) return
    let n = 0
    for (const p of paths) { if (await run(() => inv.addAttachment(it.id, p))) n++ }
    if (n) fb.ok(`${n} dosya eklendi`)
  }
  const onDrop = (e: DragEvent) => {
    e.preventDefault(); setDrop(false)
    addFiles(Array.from(e.dataTransfer.files).map((f) => appApi.pathForFile(f)).filter(Boolean))
  }
  const remove = async () => {
    const ok = await fb.confirm({
      title: 'Kaydı sil',
      text: `"${it.name}" kalıcı olarak silinecek. Proje kayıtları, hareket geçmişi ve ekli dosyaları da silinir. Bu işlem geri alınamaz.`,
      confirm: 'Sil', danger: true
    })
    if (ok && (await run(() => inv.deleteItem(it.id), 'Kayıt silindi'))) onClose()
  }
  const closeAlloc = (a: Allocation, mode: 'return' | 'consume') => {
    if (a.quantity > 1) return setDialog({ alloc: a, mode })
    run(() => (mode === 'return' ? inv.returnAllocation(a.id) : inv.consumeAllocation(a.id)),
      mode === 'return' ? `${a.project_name} → stoğa iade edildi` : `${a.project_name} projesinde harcandı`)
  }

  return (
    <aside className={`detail${drop ? ' drop' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrop(true) } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDrop(false) }}
      onDrop={onDrop}>
      <div className="hero">
        {it.cover_file ? (
          <SafeImg file={it.cover_file} alt={it.name} onClick={() => setLightbox(it.cover_file)} style={{ cursor: 'zoom-in' }}
            fallback={<><KindIcon kind={it.kind} size={56} /><span className="hint">Kapak fotoğrafı açılamadı</span></>} />
        ) : (
          <>
            <KindIcon kind={it.kind} size={56} />
            <span className="hint">Fotoğraf eklemek için sürükleyip bırak</span>
          </>
        )}
        <button className="iconbtn solid add" title="Fotoğraf ya da dosya ekle" onClick={async () => addFiles(await appApi.pickFiles())}><ImagePlus size={16} /></button>
      </div>
      <div className="dhead">
        <span className="kind">{KIND_LABEL[it.kind]}</span>
        <h2 className={isComp ? 'mono' : ''}>{it.name}</h2>
        {itemSubtitle(it) ? <span className="sub">{itemSubtitle(it)}</span> : null}
      </div>
      <div className="dtabs" role="tablist">
        {([['info', 'Bilgi', null], ['projects', 'Projeler', active.length || null], ['history', 'Geçmiş', null], ['files', 'Dosyalar', it.attachments.length || null]] as const).map(([k, label, n]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {label}{n ? <span className="n">{n}</span> : null}
          </button>
        ))}
      </div>

      {tab === 'info' ? (
        <div className="dbody">
          {isComp ? (
            <div className="status-box">
              <div className="lbl">
                <b>Serbest stok</b>
                <small>{it.in_use ? `${fmtQty(it.in_use, it.unit)} projelerde` : 'Hiçbir projeye ayrılmamış'}</small>
                <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{itemBadges(it).filter((b) => b.tone === 'bad').map((b) => <Badge key={b.label} tone={b.tone}>{b.label}</Badge>)}</span>
              </div>
              <div className="stepper">
                <button title="1 çıkar" disabled={it.quantity < 1} onClick={() => run(() => inv.adjustStock(it.id, -1))}><Minus size={15} /></button>
                <button className="v" title="Stoğu değiştir" onClick={() => setDialog('adjust')}>{fmtQty(it.quantity, it.unit)}</button>
                <button title="1 ekle" onClick={() => run(() => inv.adjustStock(it.id, 1))}><Plus size={15} /></button>
              </div>
            </div>
          ) : (
            <div className="status-box">
              <div className="lbl">
                <span>{itemBadges(it).map((b) => <Badge key={b.label} tone={b.tone}>{b.label}</Badge>)}</span>
                <small>{active.length ? `${fmtDate(active[0].created_at, false)} tarihinden beri` : it.quantity > 1 ? `${fmtNum(it.quantity)} adet yerinde` : 'Şu an boşta'}</small>
              </div>
              {active.length ? (
                <button className="btn primary sm" onClick={() => closeAlloc(active[0], 'return')}><Undo2 size={14} /> İade et</button>
              ) : it.quantity > 0 ? (
                <button className="btn primary sm" onClick={() => setDialog('allocate')}><FolderKanban size={14} /> Projeye ver</button>
              ) : null}
            </div>
          )}
          <dl className="kv">
            {isComp && it.part_number && it.part_number !== it.name ? <><dt>Parça no</dt><dd className="mono">{it.part_number}</dd></> : null}
            {isComp && it.package ? <><dt>Kılıf</dt><dd className="mono">{it.package}</dd></> : null}
            {it.manufacturer ? <><dt>{isComp ? 'Üretici' : 'Marka'}</dt><dd>{it.manufacturer}</dd></> : null}
            {!isComp && it.model ? <><dt>Model</dt><dd className="mono">{it.model}</dd></> : null}
            {!isComp && it.serial_number ? <><dt>Seri no</dt><dd className="mono">{it.serial_number}</dd></> : null}
            <dt>Konum</dt><dd>{it.location_path || <span className="faint">Seçilmedi</span>}</dd>
            <dt>Kategori</dt><dd>{it.category_path || <span className="faint">Seçilmedi</span>}</dd>
            {isComp ? <><dt>Az stok</dt><dd>{it.min_quantity != null ? `${fmtQty(it.min_quantity, it.unit)} altında uyar` : <span className="faint">Uyarı yok</span>}</dd></> : null}
            {it.tags ? <><dt>Etiketler</dt><dd>{it.tags}</dd></> : null}
            {it.datasheet_url ? <><dt>{isComp ? 'Datasheet' : 'Kılavuz'}</dt><dd>
              <button className="btn ghost sm" style={{ padding: 0, height: 'auto', color: 'var(--accent)' }} onClick={() => appApi.openExternal(it.datasheet_url!)}>
                <ExternalLink size={13} /> Bağlantıyı aç</button></dd></> : null}
            <dt>Eklendi</dt><dd className="muted">{fmtDate(it.created_at)}</dd>
          </dl>
          {!isComp && it.description ? <div className="note-text">{it.description}</div> : null}
          {it.notes ? <div className="note-text">{it.notes}</div> : null}
          <div className="actions">
            {isComp ? <button className="btn primary" disabled={it.quantity <= 0} onClick={() => setDialog('allocate')}><FolderKanban size={15} /> Projeye ayır</button> : null}
            <button className="btn secondary" onClick={() => setDialog('edit')}><Pencil size={14} /> Düzenle</button>
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 2, alignSelf: 'center' }}>
              <button className="iconbtn" title="Kopyala: aynı bilgilerle yeni kayıt aç" onClick={async () => { const c = await run(() => inv.duplicateItem(it.id), 'Kopya oluşturuldu'); if (c) onSelect(c.id) }}><Copy size={16} /></button>
              <button className="iconbtn danger" title="Sil" onClick={remove}><Trash2 size={16} /></button>
            </span>
          </div>
        </div>
      ) : null}

      {tab === 'projects' ? (
        <div className="dbody">
          <p className="section-title">Kullanımda</p>
          {active.length ? active.map((a) => (
            <div key={a.id} className="alloc">
              <div className="t"><b>{a.project_name}</b><small>{fmtQty(a.quantity, it.unit)} · {fmtDate(a.created_at, false)}{a.note ? ` · ${a.note}` : ''}</small></div>
              <div className="a">
                <button className="btn secondary sm" title="Stoğa geri koy" onClick={() => closeAlloc(a, 'return')}><Undo2 size={13} /> İade</button>
                {isComp ? <button className="btn ghost sm" title="Projede kaldı / harcandı" onClick={() => closeAlloc(a, 'consume')}><Check size={13} /> Harcandı</button> : null}
              </div>
            </div>
          )) : <p className="muted" style={{ margin: 0, fontSize: 'var(--fs-sm)' }}>Şu an hiçbir projede değil.</p>}
          {it.quantity > 0 ? <div><button className="btn secondary" onClick={() => setDialog('allocate')}><FolderKanban size={15} /> {isComp ? 'Projeye ayır' : 'Projeye ver'}</button></div> : null}
          {closed.length ? (
            <>
              <p className="section-title">Geçmiş projeler</p>
              {closed.map((a) => (
                <div key={a.id} className="alloc" style={{ background: 'transparent' }}>
                  <div className="t"><b>{a.project_name}</b><small>{fmtQty(a.quantity, it.unit)} · {fmtDate(a.closed_at, false)}</small></div>
                  <Badge tone={a.status === 'iade' ? 'muted' : 'accent'}>{a.status === 'iade' ? 'İade edildi' : 'Harcandı'}</Badge>
                </div>
              ))}
            </>
          ) : null}
        </div>
      ) : null}

      {tab === 'history' ? (
        <div className="dbody">
          <div className="timeline">
            {it.movements.map((m) => {
              const cls = m.type === 'tuketim' ? 'used' : m.quantity > 0 ? 'plus' : m.quantity < 0 ? 'minus' : ''
              return (
                <div key={m.id} className="tl">
                  <span className={`dot ${cls}`} />
                  <span className="t">
                    <span>{MOVEMENT_LABEL[m.type]}{m.project_name ? ` · ${m.project_name}` : ''}</span>
                    <small>{fmtDate(m.created_at)}{m.note ? ` · ${m.note}` : ''}</small>
                  </span>
                  <span className="q">{m.type === 'tuketim' ? fmtNum(m.quantity) : `${m.quantity > 0 ? '+' : '−'}${fmtNum(Math.abs(m.quantity))}`}</span>
                </div>
              )
            })}
            {!it.movements.length ? <p className="muted" style={{ margin: 0 }}>Henüz hareket yok.</p> : null}
          </div>
        </div>
      ) : null}

      {tab === 'files' ? (
        <div className="dbody">
          {photos.length ? (
            <>
              <p className="section-title">Fotoğraflar</p>
              <div className="photos">
                {photos.map((p) => (
                  <div key={p.id} className={`photo${p.id === it.cover_attachment_id || (!it.cover_attachment_id && p === photos[0]) ? ' cover' : ''}`} onClick={() => setLightbox(p.file_name)} role="button" tabIndex={0}>
                    <img src={attachmentUrl(p.file_name)} alt={p.original_name} loading="lazy" />
                    <span className="ops" onClick={(e) => e.stopPropagation()}>
                      <button className="iconbtn solid" title="Kapak fotoğrafı yap" onClick={() => run(() => inv.setCover(it.id, p.id))}><Star size={13} /></button>
                      <button className="iconbtn solid danger" title="Sil" onClick={() => run(() => inv.removeAttachment(p.id), 'Fotoğraf silindi')}><Trash2 size={13} /></button>
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : null}
          {files.length ? (
            <>
              <p className="section-title">Dosyalar</p>
              <div className="files">
                {files.map((f) => (
                  <div key={f.id} className="file">
                    <FileText size={16} className="muted" />
                    <span className="n"><button className="link" onClick={() => appApi.openAttachment(f.file_name)} title="Aç">{f.original_name}</button></span>
                    <span className="faint mono" style={{ fontSize: 11 }}>{fmtSize(f.size)}</span>
                    <button className="iconbtn" title="Klasörde göster" onClick={() => appApi.showAttachment(f.file_name)}><FolderOpen size={14} /></button>
                    <button className="iconbtn danger" title="Sil" onClick={() => run(() => inv.removeAttachment(f.id), 'Dosya silindi')}><Trash2 size={14} /></button>
                  </div>
                ))}
              </div>
            </>
          ) : null}
          <div className="dropzone">
            <p style={{ margin: '0 0 10px' }}>Fotoğraf, datasheet ya da kılavuzu buraya sürükle.</p>
            <button className="btn secondary sm" onClick={async () => addFiles(await appApi.pickFiles())}><Paperclip size={13} /> Dosya seç</button>
          </div>
        </div>
      ) : null}

      {dialog === 'edit' ? <ItemForm item={it} onClose={() => setDialog(null)} onSaved={() => {}} /> : null}
      {dialog === 'allocate' ? <AllocateDialog item={it} onClose={() => setDialog(null)} /> : null}
      {dialog === 'adjust' ? <AdjustDialog item={it} onClose={() => setDialog(null)} /> : null}
      {dialog && typeof dialog === 'object' ? (
        <QtyDialog
          title={dialog.mode === 'return' ? 'Stoğa iade et' : 'Harcandı olarak işaretle'}
          text={dialog.mode === 'return'
            ? `${dialog.alloc.project_name} projesindeki ${fmtQty(dialog.alloc.quantity, it.unit)} kalemden ne kadarı stoğa dönüyor?`
            : `${dialog.alloc.project_name} projesinde ne kadarı harcandı (lehimlendi, projede kaldı)?`}
          max={dialog.alloc.quantity} unit={it.unit} confirm={dialog.mode === 'return' ? 'İade et' : 'Harcandı'}
          onClose={() => setDialog(null)}
          onSubmit={(qn) => run(() => (dialog.mode === 'return' ? inv.returnAllocation(dialog.alloc.id, qn) : inv.consumeAllocation(dialog.alloc.id, qn)), 'Güncellendi')}
        />
      ) : null}
      {lightbox ? (
        <div className="lightbox" onClick={() => setLightbox(null)}>
          <div className="bar">
            <button className="btn secondary sm" onClick={(e) => { e.stopPropagation(); appApi.openAttachment(lightbox) }}><ExternalLink size={13} /> Görüntüleyicide aç</button>
            <button className="iconbtn solid" onClick={() => setLightbox(null)} aria-label="Kapat"><X size={16} /></button>
          </div>
          <img src={attachmentUrl(lightbox)} alt="" />
        </div>
      ) : null}
    </aside>
  )
}
