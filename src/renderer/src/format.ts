import type { Item, Kind, Movement, ProjectStatus } from './api'

export const KIND_LABEL: Record<Kind, string> = { component: 'Komponent', instrument: 'Ölçüm cihazı', tool: 'Alet' }
export const KIND_PLURAL: Record<Kind, string> = { component: 'Komponentler', instrument: 'Ölçüm cihazları', tool: 'Aletler' }

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = { aktif: 'Aktif', beklemede: 'Beklemede', tamamlandi: 'Tamamlandı' }

export const MOVEMENT_LABEL: Record<Movement['type'], string> = {
  ilk_kayit: 'İlk kayıt',
  ekleme: 'Stok eklendi',
  cikarma: 'Stoktan çıktı',
  duzeltme: 'Adet düzeltildi',
  projeye_ayirma: 'Projeye ayrıldı',
  iade: 'Projeden iade',
  tuketim: 'Projede harcandı'
}

export const fmtNum = (n: number | null | undefined) =>
  n == null ? '—' : n.toLocaleString('tr-TR', { maximumFractionDigits: 3 })

export const fmtQty = (n: number, unit: string) => `${fmtNum(n)} ${unit}`

const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara']

/** SQLite yerel saatini ("2026-11-25 14:03:00") "25 Kas 2026, 14:03" biçimine çevirir. */
export function fmtDate(s: string | null | undefined, withTime = true) {
  if (!s) return '—'
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(s)
  if (!m) return s
  const d = `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`
  return withTime && m[4] ? `${d}, ${m[4]}:${m[5]}` : d
}

export function fmtSize(bytes: number | null | undefined) {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
}

export type Tone = 'ok' | 'warn' | 'bad' | 'muted'
export interface StatusBadge { tone: Tone; label: string }

/** Listede ve detayda gösterilen durum etiketleri. */
export function itemBadges(it: Item): StatusBadge[] {
  const out: StatusBadge[] = []
  const projects = it.active_allocations.map((a) => a.project_name)
  if (it.kind === 'component') {
    if (it.quantity === 0 && it.in_use === 0) out.push({ tone: 'bad', label: 'Tükendi' })
    else if (it.is_low) out.push({ tone: 'bad', label: `Az kaldı · min ${fmtNum(it.min_quantity)}` })
    else if (it.quantity > 0) out.push({ tone: 'ok', label: 'Stokta' })
    if (it.in_use > 0) {
      out.push({ tone: 'warn', label: projects.length === 1 ? `${fmtNum(it.in_use)} · ${projects[0]}` : `${fmtNum(it.in_use)} · ${projects.length} projede` })
    }
  } else {
    if (projects.length) out.push({ tone: 'warn', label: projects.length === 1 ? `Kullanımda · ${projects[0]}` : `Kullanımda · ${projects.length} projede` })
    else if (it.quantity > 0) out.push({ tone: 'ok', label: 'Müsait' })
    else out.push({ tone: 'muted', label: 'Yerinde değil' })
  }
  return out
}

/** Kartın ikinci satırı: komponentte açıklama, cihazda marka + model. */
export function itemSubtitle(it: Item) {
  if (it.kind === 'component') return it.description || [it.manufacturer, it.part_number !== it.name ? it.part_number : null].filter(Boolean).join(' · ')
  const brandModel = [it.manufacturer, it.model].filter(Boolean).join(' ')
  // Ad zaten marka/modeli içeriyorsa ("Rigol DS1054Z") tekrar etme, açıklamayı göster.
  const lower = it.name.toLocaleLowerCase('tr')
  const redundant = !brandModel || (it.model ? lower.includes(it.model.toLocaleLowerCase('tr')) : lower.includes(brandModel.toLocaleLowerCase('tr')))
  return redundant ? it.description || '' : brandModel
}

/** Kılıf (komponent) ya da seri no (cihaz/alet). */
export function itemCode(it: Item) {
  if (it.kind === 'component') return it.package || ''
  return it.serial_number ? `SN ${it.serial_number}` : ''
}

export function lastSegment(path: string | null) {
  if (!path) return ''
  const parts = path.split(' › ')
  return parts.length > 2 ? `… › ${parts.slice(-2).join(' › ')}` : path
}
