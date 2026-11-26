import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type ImgHTMLAttributes } from 'react'
import { Activity, Cpu, Wrench, X, CircleCheck, TriangleAlert } from 'lucide-react'
import { attachmentUrl, type Item, type Kind, type TreeNode } from './api'
import type { Tone } from './format'

// ------------------------------------------------------------------ ikonlar

export function KindIcon({ kind, size = 20 }: { kind: Kind; size?: number }) {
  if (kind === 'instrument') return <Activity size={size} strokeWidth={1.8} />
  if (kind === 'tool') return <Wrench size={size} strokeWidth={1.8} />
  return <Cpu size={size} strokeWidth={1.8} />
}

export function LogoMark({ size = 26 }: { size?: number }) {
  return (
    <span className="logo-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size * 0.66} height={size * 0.66} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        <path d="M2 12c2.5-6 4.5-6 6 0s3.5 6 6 0 3.5-6 6 0" />
      </svg>
    </span>
  )
}

/** Fotoğraf gösterir; dosya açılamazsa (silinmiş/bozuk) yerine verilen yedeği çizer. */
export function SafeImg({ file, fallback, ...rest }: { file: string; fallback: ReactNode } & Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'>) {
  const [broken, setBroken] = useState<string | null>(null)
  if (broken === file) return <>{fallback}</>
  return <img src={attachmentUrl(file)} onError={() => setBroken(file)} {...rest} />
}

export function Thumb({ item, size }: { item: Pick<Item, 'kind' | 'cover_file' | 'name'>; size?: number }) {
  const style = size ? { width: size, height: size } : undefined
  const icon = <KindIcon kind={item.kind} size={size ? Math.round(size * 0.45) : 21} />
  return (
    <span className={`thumb k-${item.kind}`} style={style}>
      {item.cover_file ? <SafeImg file={item.cover_file} fallback={icon} alt="" loading="lazy" draggable={false} /> : icon}
    </span>
  )
}

export function Badge({ tone, children, plain }: { tone: Tone | 'accent'; children: ReactNode; plain?: boolean }) {
  return <span className={`badge ${tone}${plain ? ' plain' : ''}`}>{children}</span>
}

// ------------------------------------------------------------------ form parçaları

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`field ${className || ''}`}>
      <span>{label}{hint ? <em> · {hint}</em> : null}</span>
      {children}
    </label>
  )
}

/** Ağaçtan (kategori/konum) seçim. Seçenekler yol sırasıyla ve girintili gösterilir. */
export function TreeSelect({ nodes, value, onChange, emptyLabel = '— Seçilmedi —', exclude, id }: {
  nodes: TreeNode[] | undefined
  value: number | null | undefined
  onChange: (v: number | null) => void
  emptyLabel?: string
  exclude?: number[]
  id?: string
}) {
  return (
    <select id={id} className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">{emptyLabel}</option>
      {(nodes || []).filter((n) => !exclude?.includes(n.id)).map((n) => (
        <option key={n.id} value={n.id}>{`${' '.repeat(n.depth)}${n.name}`}</option>
      ))}
    </select>
  )
}

export function Segmented<T extends string>({ value, onChange, options, full }: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: ReactNode }[]
  full?: boolean
}) {
  return (
    <div className={`seg${full ? ' full' : ''}`} role="radiogroup">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="ic">{icon}</div>
      <h3>{title}</h3>
      {children}
    </div>
  )
}

// ------------------------------------------------------------------ pencere (modal)

export function Modal({ title, onClose, children, footer, size, onSubmit }: {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'lg'
  onSubmit?: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  const body = (
    <>
      <header><h3>{title}</h3><button type="button" className="iconbtn" onClick={onClose} aria-label="Kapat"><X size={18} /></button></header>
      <div className="content">{children}</div>
      {footer ? <footer>{footer}</footer> : null}
    </>
  )
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      {onSubmit ? (
        <form className={`dialog ${size || ''}`} role="dialog" aria-modal="true" aria-label={title} onSubmit={(e) => { e.preventDefault(); onSubmit() }}>{body}</form>
      ) : (
        <div className={`dialog ${size || ''}`} role="dialog" aria-modal="true" aria-label={title}>{body}</div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ bildirimler ve onay

interface ToastMsg { id: number; text: string; error?: boolean }
interface ConfirmReq { title: string; text: ReactNode; confirm: string; danger?: boolean; resolve: (v: boolean) => void }

const FeedbackCtx = createContext<{
  ok: (text: string) => void
  error: (text: string) => void
  confirm: (o: { title: string; text: ReactNode; confirm?: string; danger?: boolean }) => Promise<boolean>
} | null>(null)

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMsg[]>([])
  const [req, setReq] = useState<ConfirmReq | null>(null)
  const nextId = useRef(1)
  const push = useCallback((text: string, error?: boolean) => {
    const id = nextId.current++
    setToasts((t) => [...t, { id, text, error }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), error ? 6500 : 3200)
  }, [])
  const api = useRef({
    ok: (text: string) => push(text),
    error: (text: string) => push(text, true),
    confirm: (o: { title: string; text: ReactNode; confirm?: string; danger?: boolean }) =>
      new Promise<boolean>((resolve) => setReq({ confirm: 'Onayla', ...o, resolve }))
  }).current
  const close = (v: boolean) => { req?.resolve(v); setReq(null) }
  return (
    <FeedbackCtx.Provider value={api}>
      {children}
      {req ? (
        <Modal title={req.title} size="sm" onClose={() => close(false)} onSubmit={() => close(true)}
          footer={<>
            <button type="button" className="btn ghost" onClick={() => close(false)}>Vazgeç</button>
            <button type="submit" className={`btn ${req.danger ? 'danger-solid' : 'primary'}`} autoFocus>{req.confirm}</button>
          </>}>
          <p>{req.text}</p>
        </Modal>
      ) : null}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast${t.error ? ' error' : ''}`}>
            {t.error ? <TriangleAlert size={16} color="var(--bad)" /> : <CircleCheck size={16} color="var(--ok)" />}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </FeedbackCtx.Provider>
  )
}

export function useFeedback() {
  const ctx = useContext(FeedbackCtx)
  if (!ctx) throw new Error('FeedbackProvider eksik')
  return ctx
}

/** Bir işlemi çalıştırır; hata olursa kırmızı bildirim, başarılıysa (mesaj verildiyse) yeşil bildirim gösterir. */
export function useAction() {
  const fb = useFeedback()
  return useCallback(async <T,>(fn: () => Promise<T>, okText?: string | ((r: T) => string)): Promise<T | undefined> => {
    try {
      const r = await fn()
      if (okText) fb.ok(typeof okText === 'function' ? okText(r) : okText)
      return r
    } catch (err) {
      fb.error(err instanceof Error ? err.message : String(err))
      return undefined
    }
  }, [fb])
}
