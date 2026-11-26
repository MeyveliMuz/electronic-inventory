import { useEffect, useState } from 'react'
import { Plus, FolderKanban, Undo2, Check, Pencil, Trash2, CircleCheck, PackagePlus, MapPin } from 'lucide-react'
import { inv, useQuery, type ProjectAllocation, type ProjectFull, type ProjectStatus } from '../api'
import { Badge, Empty, Field, KindIcon, Modal, Segmented, useAction, useFeedback } from '../ui'
import { PROJECT_STATUS_LABEL, fmtDate, fmtQty } from '../format'
import { ItemPicker, QtyDialog } from './dialogs'

const statusTone = (s: ProjectStatus) => (s === 'aktif' ? 'accent' : s === 'beklemede' ? 'warn' : 'muted') as 'accent' | 'warn' | 'muted'

function ProjectForm({ project, onClose, onSaved }: { project?: ProjectFull; onClose: () => void; onSaved: (id: number) => void }) {
  const [name, setName] = useState(project?.name || '')
  const [desc, setDesc] = useState(project?.description || '')
  const run = useAction()
  const submit = async () => {
    const r = await run(() => (project ? inv.updateProject(project.id, { name, description: desc }) : inv.createProject({ name, description: desc })), project ? 'Kaydedildi' : `"${name}" projesi oluşturuldu`)
    if (r) { onSaved(r.id); onClose() }
  }
  return (
    <Modal title={project ? 'Projeyi düzenle' : 'Yeni proje'} size="sm" onClose={onClose} onSubmit={submit}
      footer={<><button type="button" className="btn ghost" onClick={onClose}>Vazgeç</button><button type="submit" className="btn primary">Kaydet</button></>}>
      <Field label="Proje adı"><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="MP3 çalar" /></Field>
      <Field label="Açıklama" hint="isteğe bağlı"><textarea className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="ESP32 + DFPlayer, 18650 pille" /></Field>
    </Modal>
  )
}

function ProjectDetail({ id, onDeleted }: { id: number; onDeleted: () => void }) {
  const q = useQuery(() => inv.getProject(id), [id])
  const [dialog, setDialog] = useState<null | 'edit' | 'pick' | 'complete' | { alloc: ProjectAllocation; mode: 'return' | 'consume' }>(null)
  const run = useAction()
  const fb = useFeedback()
  const p = q.data
  if (!p) return <div />
  const active = p.allocations.filter((a) => a.status === 'kullanimda')
  const closed = p.allocations.filter((a) => a.status !== 'kullanimda')

  const closeAlloc = (a: ProjectAllocation, mode: 'return' | 'consume') => {
    if (a.quantity > 1) return setDialog({ alloc: a, mode })
    run(() => (mode === 'return' ? inv.returnAllocation(a.id) : inv.consumeAllocation(a.id)), mode === 'return' ? `${a.item_name} stoğa döndü` : `${a.item_name} harcandı olarak işaretlendi`)
  }
  const remove = async () => {
    const ok = await fb.confirm({
      title: 'Projeyi sil',
      text: active.length
        ? `"${p.name}" silinecek. Projede kullanımda olan ${active.length} kalem önce stoğa iade edilir.`
        : `"${p.name}" silinecek. Malzemelerin hareket geçmişi korunur.`,
      confirm: 'Sil', danger: true
    })
    if (ok && (await run(() => inv.deleteProject(p.id), 'Proje silindi'))) onDeleted()
  }

  return (
    <div className="page">
      <div className="page-inner">
        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <h1>{p.name}</h1>
            <Badge tone={statusTone(p.status)}>{PROJECT_STATUS_LABEL[p.status]}</Badge>
          </div>
          {p.description ? <p className="muted" style={{ margin: 0, maxWidth: '70ch' }}>{p.description}</p> : null}
          <span className="faint" style={{ fontSize: 'var(--fs-sm)' }}>Oluşturuldu {fmtDate(p.created_at, false)}</span>
        </div>
        <div className="actions">
          <button className="btn primary" onClick={() => setDialog('pick')}><PackagePlus size={15} /> Malzeme ekle</button>
          <Segmented<ProjectStatus> value={p.status} onChange={(s) => run(() => inv.updateProject(p.id, { status: s }))} options={[
            { value: 'aktif', label: 'Aktif' }, { value: 'beklemede', label: 'Beklemede' }, { value: 'tamamlandi', label: 'Tamamlandı' }
          ]} />
          {active.length ? <button className="btn secondary" onClick={() => setDialog('complete')}><CircleCheck size={15} /> Projeyi bitir</button> : null}
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={() => setDialog('edit')}><Pencil size={14} /> Düzenle</button>
          <button className="iconbtn danger" title="Projeyi sil" onClick={remove}><Trash2 size={16} /></button>
        </div>

        <section className="panel">
          <h2>Kullanımda · {active.length}</h2>
          {active.length ? (
            <table className="table">
              <thead><tr><th>Malzeme</th><th>Konum</th><th style={{ textAlign: 'right' }}>Miktar</th><th>Tarih</th><th /></tr></thead>
              <tbody>
                {active.map((a) => (
                  <tr key={a.id}>
                    <td><span style={{ display: 'flex', gap: 10, alignItems: 'center' }}><span className={`thumb k-${a.item_kind}`} style={{ width: 30, height: 30 }}><KindIcon kind={a.item_kind} size={15} /></span>
                      <span><b className={a.item_kind === 'component' ? 'mono' : ''}>{a.item_name}</b>{a.package ? <span className="muted mono"> · {a.package}</span> : null}{a.note ? <small className="muted" style={{ display: 'block' }}>{a.note}</small> : null}</span></span></td>
                    <td className="muted">{a.location_path ? <span style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}><MapPin size={12} />{a.location_path}</span> : '—'}</td>
                    <td className="num">{fmtQty(a.quantity, a.unit)}</td>
                    <td className="muted">{fmtDate(a.created_at, false)}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button className="btn secondary sm" onClick={() => closeAlloc(a, 'return')}><Undo2 size={13} /> İade</button>{' '}
                      {a.item_kind === 'component' ? <button className="btn ghost sm" onClick={() => closeAlloc(a, 'consume')}><Check size={13} /> Harcandı</button> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p>Bu projede şu an kullanılan malzeme yok. "Malzeme ekle" ile stoktan ayırabilirsin.</p>}
        </section>

        {closed.length ? (
          <section className="panel">
            <h2>Geçmiş</h2>
            <table className="table">
              <thead><tr><th>Malzeme</th><th style={{ textAlign: 'right' }}>Miktar</th><th>Durum</th><th>Tarih</th></tr></thead>
              <tbody>
                {closed.map((a) => (
                  <tr key={a.id}>
                    <td className={a.item_kind === 'component' ? 'mono' : ''}>{a.item_name}</td>
                    <td className="num">{fmtQty(a.quantity, a.unit)}</td>
                    <td><Badge tone={a.status === 'iade' ? 'muted' : 'accent'}>{a.status === 'iade' ? 'İade edildi' : 'Harcandı'}</Badge></td>
                    <td className="muted">{fmtDate(a.closed_at, false)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
      </div>

      {dialog === 'edit' ? <ProjectForm project={p} onClose={() => setDialog(null)} onSaved={() => {}} /> : null}
      {dialog === 'pick' ? <ItemPicker project={p} onClose={() => setDialog(null)} /> : null}
      {dialog === 'complete' ? (
        <Modal title="Projeyi bitir" size="sm" onClose={() => setDialog(null)}
          footer={<>
            <button className="btn ghost" onClick={() => setDialog(null)}>Vazgeç</button>
            <button className="btn secondary" onClick={async () => { if (await run(() => inv.completeProject(p.id, 'return'), 'Proje tamamlandı, malzemeler stoğa döndü')) setDialog(null) }}><Undo2 size={14} /> Hepsini stoğa iade et</button>
            <button className="btn primary" onClick={async () => { if (await run(() => inv.completeProject(p.id, 'consume'), 'Proje tamamlandı')) setDialog(null) }}><Check size={14} /> Harcandı say</button>
          </>}>
          <p>Projede kullanımda {active.length} kalem var. Proje kapanırken bunlar ne olsun?</p>
          <p>Lehimlenip projede kalan parçalar için "Harcandı say", sökülüp kutusuna dönenler ya da cihazlar için "Stoğa iade et" seç. Karışıksa önce tek tek iade et, kalanları harcandı say.</p>
        </Modal>
      ) : null}
      {dialog && typeof dialog === 'object' ? (
        <QtyDialog
          title={dialog.mode === 'return' ? 'Stoğa iade et' : 'Harcandı olarak işaretle'}
          text={`${dialog.alloc.item_name}: projede ${fmtQty(dialog.alloc.quantity, dialog.alloc.unit)} var.`}
          max={dialog.alloc.quantity} unit={dialog.alloc.unit} confirm={dialog.mode === 'return' ? 'İade et' : 'Harcandı'}
          onClose={() => setDialog(null)}
          onSubmit={(qn) => run(() => (dialog.mode === 'return' ? inv.returnAllocation(dialog.alloc.id, qn) : inv.consumeAllocation(dialog.alloc.id, qn)), 'Güncellendi')}
        />
      ) : null}
    </div>
  )
}

export function ProjectsView() {
  const [filter, setFilter] = useState<'open' | 'all'>('open')
  const [selected, setSelected] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const list = useQuery(() => inv.listProjects(), [])
  const all = list.data || []
  const shown = filter === 'open' ? all.filter((p) => p.status !== 'tamamlandi') : all
  useEffect(() => {
    if (selected == null && shown.length) setSelected(shown[0].id)
    if (selected != null && list.data && !all.some((p) => p.id === selected)) setSelected(shown[0]?.id ?? null)
  }, [list.data, filter]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="split">
      <div className="sidepane">
        <div className="head">
          <h1>Projeler</h1>
          <button className="btn primary sm" onClick={() => setCreating(true)}><Plus size={14} /> Yeni</button>
        </div>
        <div style={{ padding: '0 14px 10px 16px' }}>
          <Segmented full value={filter} onChange={setFilter} options={[{ value: 'open', label: 'Süren' }, { value: 'all', label: 'Tümü' }]} />
        </div>
        <div className="scroll" style={{ display: 'grid', gap: 7, alignContent: 'start', padding: '0 12px 12px' }}>
          {shown.map((p) => (
            <button key={p.id} className={`projrow${p.id === selected ? ' sel' : ''}`} onClick={() => setSelected(p.id)}>
              <b>{p.name}</b>
              <Badge tone={statusTone(p.status)}>{PROJECT_STATUS_LABEL[p.status]}</Badge>
              <small>{p.active_item_count ? `${p.active_item_count} kalem kullanımda` : 'Kullanımda malzeme yok'} · {fmtDate(p.updated_at, false)}</small>
            </button>
          ))}
          {!shown.length && !list.loading ? <p className="muted" style={{ padding: '8px 4px', margin: 0, fontSize: 'var(--fs-sm)' }}>{filter === 'open' ? 'Süren proje yok.' : 'Henüz proje yok.'}</p> : null}
        </div>
      </div>
      {selected ? (
        <ProjectDetail key={selected} id={selected} onDeleted={() => setSelected(null)} />
      ) : (
        <Empty icon={<FolderKanban size={26} />} title="Projeler">
          <p>Bir proje aç, stoktan malzeme ayır. Malzemeler "Kullanımda · proje adı" olarak görünür. İş bitince stoğa iade edilir ya da harcandı sayılır.</p>
          <button className="btn primary" onClick={() => setCreating(true)}><Plus size={15} /> Yeni proje</button>
        </Empty>
      )}
      {creating ? <ProjectForm onClose={() => setCreating(false)} onSaved={(id) => { setFilter('open'); setSelected(id) }} /> : null}
    </div>
  )
}
