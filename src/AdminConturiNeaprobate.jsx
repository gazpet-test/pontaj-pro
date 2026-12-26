// ═══════════════════════════════════════════════════════════════════════════
// AdminConturiNeaprobate.jsx — Administrare → „Conturi de aprobat” (doar owner).
// Un cont ERP nou NU se poate loga până nu e aprobat de patron. Lista (fn_conturi_neaprobate, migrarea 20270316a) arată conturile care
// așteaptă: nume, mail, rolul de azi, creat la, ultima intrare, suspendat. „Aprobă” = fn_cont_aproba_erp (atomic, doar owner), cu confirmare
// care spune numele și rolul ales (rolul ales îl înlocuiește pe cel de azi). Conturile de teren (portalul angajatului) nu apar.
// Rezultat necunoscut (rețea / 5xx) = se recitește lista și se spune ce arată; nu se retrimite nimic singur (L05).
// Logica pură: src/conturiNeaprobateLogica.js.
// ═══════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useRef, useState } from 'react'
import { ROLURI_APROBARE, etichetaRol, rolImplicit, citireLista, MOTIVE_LISTA, suspendat, motivBlocat, textConfirmare, mesajAprobare,
  rezultatAprobare, dupaNecunoscut } from './conturiNeaprobateLogica.js'

const G = {
  surface:'#161B22', card:'#1C2128', card2:'#21262D', text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681', border:'#30363D',
  blue:'#58A6FF', green:'#2EA043', yellow:'#D29922', orange:'#F0883E', red:'#F85149',
}
const S = {
  input: { width:'100%', padding:'9px 10px', background:G.card2, border:`1px solid ${G.border}`, borderRadius:8, color:G.text, fontSize:13, boxSizing:'border-box' },
  btnP:  { padding:'8px 14px', background:G.green, color:'#fff', border:0, borderRadius:8, fontWeight:700, fontSize:13, cursor:'pointer' },
  btnS:  { padding:'7px 11px', background:'transparent', color:G.muted, border:`1px solid ${G.border}`, borderRadius:8, fontSize:12, cursor:'pointer' },
}
const apel = async (p) => { try { return await p } catch (e) { return { data: null, error: e || new Error('RETEA'), status: 0 } } }
const fmt = iso => (iso ? new Date(iso).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null)

// Încărcarea listei, la nivelul paginii Administrare (numărul de pe tab se vede și cu tab-ul închis). activ = owner; altfel nu se cere nimic.
// L24: rezultatul se aplică doar dacă e ultima cerere și pagina e montată; reincarca() întoarce lista nouă (sau null dacă a fost depășită).
export function useConturiNeaprobate(client, activ) {
  const [lista, setLista] = useState({ stare: activ ? 'incarcare' : 'oprit', randuri: [] })
  const gen = useRef(0)
  const viu = useRef(true)
  useEffect(() => { viu.current = true; return () => { viu.current = false; gen.current++ } }, [])
  const reincarca = useCallback(async () => {
    const g = ++gen.current
    if (!activ) { setLista({ stare: 'oprit', randuri: [] }); return null }
    setLista(l => ({ ...l, stare: 'incarcare' }))
    const res = await apel(client.rpc('fn_conturi_neaprobate'))
    if (!viu.current || g !== gen.current) return null
    const c = citireLista(res)
    const nou = c.stare === 'ok' ? { stare: 'ok', randuri: c.randuri } : { stare: 'eroare', motiv: c.motiv, randuri: [] }
    setLista(nou)
    return nou
  }, [client, activ])
  useEffect(() => { reincarca() }, [reincarca])
  return { lista, reincarca }
}

export default function AdminConturiNeaprobate({ client, showToast, lista, reincarca, onAprobat, activ = true }) {
  const [dialog, setDialog] = useState(null)   // { rand, rol }
  const [busy, setBusy] = useState(null)
  const [roluri, setRoluri] = useState({})      // rolul ales pe fiecare cont (implicit cel de azi)
  const viu = useRef(true)
  useEffect(() => { viu.current = true; return () => { viu.current = false } }, [])
  if (!activ) return null

  const rolAles = r => (Object.prototype.hasOwnProperty.call(roluri, r.auth_user_id) ? roluri[r.auth_user_id] : rolImplicit(r))

  const aproba = async () => {
    const d = dialog
    if (!d || busy || !d.rol || motivBlocat(d.rand)) return
    const id = d.rand.auth_user_id, nume = d.rand.nume || d.rand.email
    setBusy(id)
    const res = await apel(client.rpc('fn_cont_aproba_erp', { p_auth_user_id: id, p_rol: d.rol }))
    if (!viu.current) return
    const rz = rezultatAprobare(res)
    setDialog(null)
    const l = await reincarca()          // starea se recitește mereu, după orice rezultat
    if (!viu.current) return
    setBusy(null)
    if (rz === 'ok') {
      showToast?.(`Contul lui ${nume} a fost aprobat cu rolul „${etichetaRol(d.rol)}”. Se poate loga acum.`, 'success')
      onAprobat?.()
    } else if (rz === 'refuz') {
      showToast?.(mesajAprobare(res.error), 'error')
    } else {
      const s = dupaNecunoscut(l, id)
      if (s === 'aprobat') { showToast?.(`Răspunsul s-a pierdut, dar contul lui ${nume} nu mai apare în listă: aprobarea a trecut (sau contul s-a schimbat între timp). Verifică în „Manageri”.`, 'warning'); onAprobat?.() }
      else if (s === 'neaprobat') showToast?.(`Răspunsul s-a pierdut, iar contul lui ${nume} apare tot neaprobat. Poți apăsa din nou „Aprobă”.`, 'warning')
      else showToast?.('Nu se știe dacă aprobarea a trecut, iar lista nu s-a putut reciti. Apasă „Reîncarcă” înainte să repeți.', 'warning')
    }
  }

  const randuri = lista?.randuri || []
  return (
    <div style={{ display:'flex', flexDirection:'column', gap:12, maxWidth:900 }}>
      <div style={{ background:G.card, border:`1px solid ${G.border}`, borderRadius:10, padding:12, color:G.muted, fontSize:12.5, lineHeight:1.5 }}>
        Conturile de mai jos <b style={{ color:G.text }}>nu se pot loga în ERP</b> până nu le aprobi. La aprobare alegi rolul: rolul ales îl
        înlocuiește pe cel de azi. Conturile angajaților pentru portalul de pe telefon nu apar aici.
      </div>
      <div style={{ display:'flex', gap:6, alignItems:'center' }}>
        <span style={{ color:G.text, fontWeight:700, fontSize:14 }}>Conturi de aprobat</span>
        <button onClick={() => reincarca()} disabled={!!busy} style={{ ...S.btnS, marginLeft:'auto' }}>↻ Reîncarcă</button>
      </div>
      {lista?.stare === 'eroare' && <div role="alert" style={{ color:G.red, fontSize:13 }}>{MOTIVE_LISTA[lista.motiv] || MOTIVE_LISTA.necunoscut}</div>}
      {lista?.stare === 'incarcare' && randuri.length === 0 && <div style={{ color:G.muted, fontSize:13 }}>Se încarcă…</div>}
      {lista?.stare === 'ok' && randuri.length === 0 && <div style={{ color:G.green, fontSize:13 }}>Niciun cont nu așteaptă aprobarea.</div>}
      {randuri.map(r => {
        const blocat = motivBlocat(r), rol = rolAles(r)
        return (
          <div key={r.auth_user_id} data-cont={r.auth_user_id} style={{ background:G.card, border:`1px solid ${G.border}`, borderRadius:10, padding:12, display:'flex', flexDirection:'column', gap:6 }}>
            <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
              <span style={{ color:G.text, fontWeight:700, fontSize:14 }}>{r.nume || <span style={{ color:G.orange }}>fără nume</span>}</span>
              {suspendat(r) && <span style={{ fontSize:11, padding:'2px 8px', borderRadius:10, border:`1px solid ${G.red}`, color:G.red }}>suspendat</span>}
            </div>
            <div style={{ fontSize:12, color:G.muted, wordBreak:'break-all' }}>{r.email || '—'}</div>
            <div style={{ fontSize:12, color:G.muted, display:'flex', gap:12, flexWrap:'wrap' }}>
              <span>Rolul de azi: <b style={{ color:G.text }}>{etichetaRol(r.rol)}</b></span>
              <span>Creat la: {fmt(r.creat_la) || '—'}</span>
              <span>Ultima intrare: {fmt(r.ultima_intrare) || 'niciodată'}</span>
            </div>
            {blocat ? <div style={{ fontSize:12, color:G.orange }}>{blocat}</div> : (
              <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
                <select aria-label={`Rol pentru ${r.nume || r.email}`} value={rol} disabled={!!busy}
                  onChange={e => setRoluri(x => ({ ...x, [r.auth_user_id]: e.target.value }))} style={{ ...S.input, width:'auto', minWidth:180, maxWidth:'100%', flex:'1 1 180px' }}>
                  <option value="">— alege rolul —</option>
                  {ROLURI_APROBARE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <button disabled={!!busy || !rol} onClick={() => setDialog({ rand: r, rol })}
                  style={{ ...S.btnP, opacity: !busy && rol ? 1 : 0.45, cursor: !busy && rol ? 'pointer' : 'not-allowed' }}>{busy === r.auth_user_id ? 'Se aprobă…' : 'Aprobă'}</button>
              </div>
            )}
          </div>
        )
      })}

      {dialog && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.6)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}
          onClick={() => !busy && setDialog(null)}>
          <div role="dialog" onClick={e => e.stopPropagation()} style={{ background:G.surface, border:`1px solid ${G.border}`, borderRadius:12, padding:18, width:'min(420px, 92vw)', display:'flex', flexDirection:'column', gap:10 }}>
            <div style={{ color:G.text, fontWeight:700 }}>Aprobare cont</div>
            <div style={{ color:G.muted, fontSize:13, whiteSpace:'pre-line', lineHeight:1.5 }}>{textConfirmare(dialog.rand, dialog.rol)}</div>
            <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
              <button disabled={!!busy} onClick={aproba} style={S.btnP}>{busy ? 'Se aprobă…' : 'Da, aprobă'}</button>
              <button disabled={!!busy} onClick={() => setDialog(null)} style={S.btnS}>Renunță</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
