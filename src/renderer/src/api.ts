import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

export type Kind = 'component' | 'instrument' | 'tool'
export type AllocStatus = 'kullanimda' | 'iade' | 'tuketildi'
export type ProjectStatus = 'aktif' | 'beklemede' | 'tamamlandi'

export interface Allocation {
  id: number
  item_id: number
  project_id: number
  project_name: string
  project_status?: ProjectStatus
  quantity: number
  status?: AllocStatus
  note?: string | null
  created_at: string
  closed_at?: string | null
}

export interface Item {
  id: number
  kind: Kind
  name: string
  part_number: string | null
  manufacturer: string | null
  model: string | null
  serial_number: string | null
  package: string | null
  description: string | null
  category_id: number | null
  location_id: number | null
  quantity: number
  unit: string
  min_quantity: number | null
  datasheet_url: string | null
  notes: string | null
  tags: string | null
  cover_attachment_id: number | null
  created_at: string
  updated_at: string
  category_path: string | null
  location_path: string | null
  in_use: number
  active_allocations: Allocation[]
  cover_file: string | null
  is_low: boolean
}

export interface Movement {
  id: number
  item_id: number
  type: 'ilk_kayit' | 'ekleme' | 'cikarma' | 'duzeltme' | 'projeye_ayirma' | 'iade' | 'tuketim'
  quantity: number
  project_id: number | null
  project_name: string | null
  note: string | null
  created_at: string
}

export interface Attachment {
  id: number
  item_id: number
  kind: 'photo' | 'file'
  file_name: string
  original_name: string
  size: number | null
  created_at: string
}

export interface ItemFull extends Item {
  allocations: Allocation[]
  movements: Movement[]
  attachments: Attachment[]
}

export interface TreeNode {
  id: number
  parent_id: number | null
  name: string
  kind?: Kind | null
  description?: string | null
  depth: number
  path: string
  item_count: number
  total_count: number
  child_count: number
}

export interface Project {
  id: number
  name: string
  description: string | null
  status: ProjectStatus
  created_at: string
  updated_at: string
  active_item_count?: number
  allocation_count?: number
}

export interface ProjectAllocation extends Allocation {
  item_name: string
  item_kind: Kind
  part_number: string | null
  package: string | null
  unit: string
  location_path: string | null
}

export interface ProjectFull extends Project {
  allocations: ProjectAllocation[]
}

export interface Summary {
  items: number
  by_kind: Record<Kind, number>
  component_units: number
  in_use: number
  low_stock: number
  active_projects: number
  categories: number
  locations: number
  data_dir: string
}

export interface ItemFilter {
  kind?: Kind
  search?: string
  categoryId?: number
  locationId?: number
  status?: 'in_use' | 'low' | 'available'
  projectId?: number
  sort?: 'name' | 'updated' | 'quantity' | 'created'
  limit?: number
}

export type ItemInput = Partial<Omit<Item, 'id' | 'category_path' | 'location_path' | 'in_use' | 'active_allocations' | 'cover_file' | 'is_low'>>

export interface Settings {
  dataDir: string
  theme: 'dark' | 'light' | 'system'
  paths: { dataDir: string; dbPath: string; attachmentsDir: string; backupsDir: string }
  version: string
  cliCommand: string
}

interface Bridge {
  call: (method: string, ...args: unknown[]) => Promise<{ ok: boolean; data?: unknown; error?: string }>
  app: (name: string, ...args: unknown[]) => Promise<unknown>
  onChanged: (cb: () => void) => () => void
  pathForFile: (file: File) => string
}

declare global {
  interface Window { api: Bridge }
}

// ------------------------------------------------------------------ değişiklik sayacı
// Her yazma işleminden sonra (ya da komut satırı aracı veritabanını değiştirince) artar;
// açık olan tüm sorgular kendini yeniler.
let version = 0
const listeners = new Set<() => void>()
export function bump() {
  version++
  listeners.forEach((l) => l())
}
window.api.onChanged(bump)
export function useVersion() {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb) } },
    () => version
  )
}

async function call<T>(method: string, ...args: unknown[]): Promise<T> {
  const r = await window.api.call(method, ...args)
  if (!r.ok) throw new Error(r.error || 'Bilinmeyen hata')
  if (!/^(get|list|summary)/.test(method)) bump()
  return r.data as T
}

async function appCall<T>(name: string, ...args: unknown[]): Promise<T> {
  try {
    return (await window.api.app(name, ...args)) as T
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
  }
}

export const inv = {
  summary: () => call<Summary>('summary'),
  listItems: (f: ItemFilter) => call<{ total: number; items: Item[] }>('listItems', f),
  getItem: (id: number) => call<ItemFull>('getItem', id),
  createItem: (data: ItemInput) => call<ItemFull>('createItem', data),
  updateItem: (id: number, patch: ItemInput & { quantity_note?: string }) => call<ItemFull>('updateItem', id, patch),
  deleteItem: (id: number) => call<boolean>('deleteItem', id),
  duplicateItem: (id: number) => call<ItemFull>('duplicateItem', id),
  adjustStock: (id: number, delta: number, note?: string) => call<ItemFull>('adjustStock', id, delta, { note }),

  getCategories: () => call<TreeNode[]>('getCategories'),
  createCategory: (d: { name: string; parent_id: number | null; kind?: Kind | null }) => call<TreeNode>('createCategory', d),
  updateCategory: (id: number, d: { name?: string; parent_id?: number | null; kind?: Kind | null }) => call<TreeNode>('updateCategory', id, d),
  deleteCategory: (id: number) => call<boolean>('deleteCategory', id),
  getLocations: () => call<TreeNode[]>('getLocations'),
  createLocation: (d: { name: string; parent_id: number | null; description?: string | null }) => call<TreeNode>('createLocation', d),
  updateLocation: (id: number, d: { name?: string; parent_id?: number | null; description?: string | null }) => call<TreeNode>('updateLocation', id, d),
  deleteLocation: (id: number) => call<boolean>('deleteLocation', id),

  listProjects: (status?: ProjectStatus) => call<Project[]>('listProjects', { status }),
  getProject: (id: number) => call<ProjectFull>('getProject', id),
  createProject: (d: { name: string; description?: string | null }) => call<ProjectFull>('createProject', d),
  updateProject: (id: number, d: { name?: string; description?: string | null; status?: ProjectStatus }) => call<ProjectFull>('updateProject', id, d),
  deleteProject: (id: number) => call<boolean>('deleteProject', id),
  completeProject: (id: number, action: 'return' | 'consume') => call<ProjectFull>('completeProject', id, action),
  allocate: (itemId: number, project: string | number, quantity: number, note?: string) => call<ItemFull>('allocate', itemId, project, quantity, { note }),
  returnAllocation: (id: number, quantity?: number) => call<ItemFull>('returnAllocation', id, quantity),
  consumeAllocation: (id: number, quantity?: number) => call<ItemFull>('consumeAllocation', id, quantity),

  addAttachment: (itemId: number, filePath: string) => call<Attachment>('addAttachment', itemId, filePath),
  removeAttachment: (id: number) => call<boolean>('removeAttachment', id),
  setCover: (itemId: number, attId: number) => call<ItemFull>('setCover', itemId, attId)
}

export const appApi = {
  getSettings: () => appCall<Settings>('getSettings'),
  setTheme: (t: Settings['theme']) => appCall<'dark' | 'light'>('setTheme', t),
  pickFiles: () => appCall<string[]>('pickFiles'),
  openAttachment: (f: string) => appCall<string>('openAttachment', f),
  showAttachment: (f: string) => appCall<void>('showAttachment', f),
  openExternal: (url: string) => appCall<void>('openExternal', url),
  openDataDir: () => appCall<string>('openDataDir'),
  backup: (chooseFolder: boolean) => appCall<string | null>('backup', chooseFolder),
  changeDataDir: (copy: boolean) => appCall<Settings['paths'] | null>('changeDataDir', copy),
  pathForFile: (f: File) => window.api.pathForFile(f)
}

export const attachmentUrl = (fileName: string) => `ek://dosya/${fileName.split('/').map(encodeURIComponent).join('/')}`

/** Veriyi çeker; veritabanı her değiştiğinde otomatik yeniler. Yenilenirken eski veriyi göstermeye devam eder. */
export function useQuery<T>(fn: () => Promise<T>, deps: unknown[]) {
  const v = useVersion()
  const [data, setData] = useState<T | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const reqId = useRef(0)
  const fnRef = useRef(fn)
  fnRef.current = fn
  const run = useCallback(() => {
    const id = ++reqId.current
    setLoading(true)
    fnRef.current().then(
      (d) => { if (id === reqId.current) { setData(d); setError(null); setLoading(false) } },
      (e: Error) => { if (id === reqId.current) { setError(e.message); setLoading(false) } }
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { run() }, [run, v])
  return { data, error, loading, reload: run }
}
