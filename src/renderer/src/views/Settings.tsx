import { useState } from 'react'
import { FolderOpen, HardDriveDownload, ArrowRightLeft, FolderInput, Moon, Sun, Monitor, Copy } from 'lucide-react'
import { appApi, useQuery, type Settings } from '../api'
import { Segmented, useAction, useFeedback } from '../ui'

export function SettingsView({ theme, onTheme }: { theme: Settings['theme']; onTheme: (t: Settings['theme']) => void }) {
  const s = useQuery(() => appApi.getSettings(), [])
  const [lastBackup, setLastBackup] = useState<string | null>(null)
  const run = useAction()
  const fb = useFeedback()
  const paths = s.data?.paths

  const move = async (copy: boolean) => {
    const ok = await fb.confirm({
      title: copy ? 'Verileri taşı' : 'Başka klasördeki envanteri aç',
      text: copy
        ? 'Seçeceğin klasöre veritabanının ve eklerin bir kopyası yazılır, uygulama oradan çalışmaya devam eder. Eski klasör silinmez, yedek olarak kalır. OneDrive ya da Dropbox klasörü seçersen veriler kendiliğinden buluta yedeklenir.'
        : 'Seçeceğin klasörde envanter.db varsa o açılır, yoksa orada boş bir envanter başlar. Şu anki veriler yerinde kalır.',
      confirm: 'Klasör seç'
    })
    if (!ok) return
    const r = await run(() => appApi.changeDataDir(copy))
    if (r) { fb.ok(`Veri klasörü: ${r.dataDir}`); s.reload() }
  }
  const copyCmd = async (text: string) => {
    try { await navigator.clipboard.writeText(text); fb.ok('Kopyalandı') } catch { fb.error('Kopyalanamadı') }
  }

  return (
    <div className="page">
      <div className="page-inner">
        <h1>Ayarlar</h1>

        <section className="panel">
          <h2>Görünüm</h2>
          <div><Segmented value={theme} onChange={onTheme} options={[
            { value: 'dark', label: <><Moon size={14} /> Koyu</> },
            { value: 'light', label: <><Sun size={14} /> Açık</> },
            { value: 'system', label: <><Monitor size={14} /> Windows'a uy</> }
          ]} /></div>
        </section>

        <section className="panel">
          <h2>Veri klasörü</h2>
          <p>Tüm envanter tek bir dosyada (<span className="mono">envanter.db</span>), fotoğraf ve belgeler yanındaki <span className="mono">ekler</span> klasöründe durur. Bu klasörü kopyalamak tam yedek almak demektir.</p>
          <div className="pathbox">{paths?.dataDir || '…'}</div>
          <div className="actions">
            <button className="btn secondary" onClick={() => appApi.openDataDir()}><FolderOpen size={15} /> Klasörü aç</button>
            <button className="btn secondary" onClick={() => move(true)}><ArrowRightLeft size={15} /> Verileri başka klasöre taşı</button>
            <button className="btn ghost" onClick={() => move(false)}><FolderInput size={15} /> Başka klasördeki envanteri aç</button>
          </div>
        </section>

        <section className="panel">
          <h2>Yedekleme</h2>
          <p>Yedek, veritabanının tutarlı bir kopyasını ve tüm ekleri tarihli bir klasöre yazar. Uygulama açıkken de güvenle alınır.</p>
          <div className="actions">
            <button className="btn primary" onClick={async () => { const d = await run(() => appApi.backup(false), 'Yedek alındı'); if (d) setLastBackup(d) }}><HardDriveDownload size={15} /> Şimdi yedekle</button>
            <button className="btn secondary" onClick={async () => { const d = await run(() => appApi.backup(true)); if (d) { setLastBackup(d); fb.ok('Yedek alındı') } }}>Başka klasöre yedekle…</button>
          </div>
          {lastBackup ? <div className="pathbox">{lastBackup}</div> : paths ? <span className="faint" style={{ fontSize: 'var(--fs-sm)' }}>Varsayılan yedek yeri: <span className="mono">{paths.backupsDir}</span></span> : null}
        </section>

        <section className="panel">
          <h2>Claude ile otomatik ekleme</h2>
          <p>Claude Code'a kutu ya da çekmece fotoğrafı, sipariş e-postası, PDF fatura veya "10 adet BC547, 2 ESP32" gibi serbest bir yazı gönder. Parçaları tanıyıp önce sana bir liste gösterir, onaylarsan bu proje klasöründeki komut satırı aracıyla envantere ekler. Aynı parça numarası ve kılıf varsa yeni kayıt açmak yerine adedi artırır. Uygulama açıkken eklenenler birkaç saniye içinde ekrana gelir.</p>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <div className="pathbox" style={{ flex: 1 }}>npm run cli -- yardim</div>
            <button className="iconbtn" title="Kopyala" onClick={() => copyCmd('npm run cli -- yardim')}><Copy size={15} /></button>
          </div>
        </section>

        <section className="panel">
          <h2>Hakkında</h2>
          <p>Elektronik Envanter {s.data?.version || ''} · Komponent, ölçüm cihazı ve alet arşivi. Veriler sadece bu bilgisayarda, seçtiğin klasörde durur; hiçbir yere gönderilmez.</p>
        </section>
      </div>
    </div>
  )
}
