// CtcSemnatari.jsx — fila „✍️ Semnatari” din CTC (S9a, migrarea 20270126a; contractul: docs/ctc/S9A_WPS_SUDORI.md §2.7). DOAR CITIRE.
// Pe cartea aleasă: pe fiecare rol, titularii pe perioade (rte / rts / șef șantier din deciziile HR pe proiect; ctc din rubrica „Responsabili CTC”, pe toate
// proiectele; restul rolurilor = fără sursă în ERP) și verificarea bifelor din registru (semnatarul = titularul la data semnării?). Nu scrie nimic: bifele se
// pun în fila „Registru” (S0b). Serverul cere dreptul CTC și accesul pe proiectul cărții (altfel 42501, afișat ca atare). Fără migrare: „încă neactiv”.
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { G, btnMic, fmtData } from './ctcUi.jsx'
import { numarAfisat, bucatiChei } from './ctcRegistru.js'
import { ETICHETE_SURSA, etichetaRolS9a, etichetaMotiv, ETICHETE_REZULTAT, CULOARE_REZULTAT } from './ctcSudare.js'
import { th, td, Chip, useCarti, AlegeCarte, useContSesiune } from './CtcWpsSudori.jsx'
import { clasificaEroare } from './ctcSchelet.js'

const PLAFON_SERVER = 1000
const sectiune = { background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16 }
const lista = (r, ce) => {
  if (r.error) throw r.error
  if ((r.data || []).length >= PLAFON_SERVER) throw new Error(`${ce}: lista a atins plafonul serverului (${PLAFON_SERVER}); se cere paginare`)
  return r.data || []
}
const contSesiune = async () => { try { const { data } = await supabase.auth.getSession(); return data?.session?.user?.id || null } catch (_) { return undefined } }
const perioada = (p) => (p.sursa === 'fara_sursa' ? '—' : `${p.de_la ? fmtData(p.de_la) : 'început necunoscut'} → ${p.pana_la ? fmtData(p.pana_la) : 'în prezent'}`)

async function citeste(carteId) {
  const [perioade, bife] = await Promise.all([
    supabase.rpc('fn_ctc_semnatari_perioade', { p_carte: carteId }).then(r => lista(r, 'perioadele')),
    supabase.rpc('fn_ctc_semnatari_verifica', { p_carte: carteId }).then(r => lista(r, 'bifele')),
  ])
  // documentele bifelor (numărul afișat), pe bucăți de id-uri; un rând lipsă (fără drept / șters) rămâne „#id”
  const ids = [...new Set(bife.map(b => b.document_id))]
  const docs = new Map()
  for (const buc of bucatiChei(ids, 100)) {
    const r = await supabase.from('ctc_registru_documente').select('id, tip_document, origine, politica, numar, numar_tiparit, stare, versiune').in('id', buc)
    for (const d of lista(r, 'documentele')) docs.set(d.id, d)
  }
  return { perioade, bife, docs }
}

function Semnatari({ carteId, cont }) {
  const [st, setSt] = useState({ stare: 'incarc' })
  const [epoca, setEpoca] = useState(0)
  useEffect(() => {
    let viu = true
    setSt({ stare: 'incarc' })
    citeste(carteId).then(async d => {
      const acum = await contSesiune()
      if (!viu) return
      if (acum !== cont) { setSt({ stare: 'eroare', mesaj: 'Sesiunea s-a schimbat (alt cont): datele nu se afișează. Reîncarcă pagina.' }); return }
      setSt({ stare: 'gata', ...d })
    }).catch(e => {
      if (!viu) return
      const c = clasificaEroare(e).tip
      setSt({ stare: c === 'neactivat' ? 'neactiv' : 'eroare', mesaj: c === 'neactivat' ? 'Fila e încă neactivă (se activează odată cu migrarea 20270126a).'
        : c === 'fara_drept' ? 'Contul nu are acces la CTC sau la proiectul cărții.' : (e?.message || 'eroare la citire') })
    })
    return () => { viu = false }
  }, [carteId, epoca])
  if (st.stare === 'incarc') return <section style={{ ...sectiune, color: G.muted, fontSize: 12.5 }}>Se încarcă…</section>
  if (st.stare !== 'gata') return <section style={{ ...sectiune, color: st.stare === 'eroare' ? G.red : G.yellow, fontSize: 12.5 }}>✍️ {st.mesaj}</section>
  const roluri = [...new Set(st.perioade.map(p => p.rol))]
  const rez = { trecut: 0, neconcordanta: 0, necunoscut: 0 }
  st.bife.forEach(b => { rez[b.rezultat] = (rez[b.rezultat] || 0) + 1 })
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <section style={sectiune}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
          <h4 style={{ margin: 0 }}>✍️ Titularii pe roluri și perioade</h4>
          <div style={{ flex: 1 }} />
          <button onClick={() => setEpoca(x => x + 1)} style={btnMic(G.muted)}>↻ Recitește</button>
        </div>
        <div style={{ fontSize: 12, color: G.muted, marginBottom: 8 }}>RTE / RTS / șef de șantier: deciziile HR pe proiect (sfârșitul unei decizii înlocuite = ziua dinaintea celei noi). CTC: rubrica „Responsabili CTC”, pe toate proiectele. Celelalte roluri nu au sursă în ERP: verificarea lor rămâne „necunoscut”.</div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Rol', 'Sursa', 'Titular', 'Perioada', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>{roluri.flatMap(rol => st.perioade.filter(p => p.rol === rol).map((p, i) => (
            <tr key={`${rol}:${i}`}>
              <td style={{ ...td, fontWeight: 700 }}>{i === 0 ? etichetaRolS9a(rol) : ''}</td>
              <td style={td}>{ETICHETE_SURSA[p.sursa] || p.sursa}{p.tip_cod ? ` · ${p.tip_cod}` : ''}</td>
              <td style={td}>{p.nume || (p.employee_id != null ? `angajat #${p.employee_id}` : '—')}</td>
              <td style={td}>{perioada(p)}</td>
              <td style={td}>{p.sursa !== 'fara_sursa' && !p.perioada_sigura && <Chip text="perioadă nesigură" c="yellow" title="date lipsă în HR (efect / succesor)" />}</td>
            </tr>
          )))}</tbody>
        </table>
      </section>
      <section style={sectiune}>
        <h4 style={{ margin: '0 0 8px' }}>☑️ Bifele din registru față de titulari (la data semnării)</h4>
        <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
          <Chip text={`${rez.trecut} trecut`} c="green" /><Chip text={`${rez.neconcordanta} neconcordanță`} c="red" /><Chip text={`${rez.necunoscut} necunoscut`} c="yellow" />
        </div>
        {!st.bife.length ? <div style={{ fontSize: 12.5, color: G.muted }}>Nicio bifă activă în registrul cărții.</div> : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['Document', 'Rol', 'Semnatar', 'Data', 'Rezultat', 'Titularii la data semnării'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>{st.bife.map(b => {
              const d = st.docs.get(b.document_id)
              return (
                <tr key={b.semnatura_id}>
                  <td style={td}>{d ? `${d.tip_document} ${numarAfisat(d)}` : `#${b.document_id}`}</td>
                  <td style={td}>{etichetaRolS9a(b.rol)}</td>
                  <td style={td}>{b.employee_id != null ? (st.perioade.find(p => p.employee_id === b.employee_id)?.nume || `angajat #${b.employee_id}`) : `${b.extern_nume || '—'} (extern)`}</td>
                  <td style={td}>{fmtData(b.data_semnare)}</td>
                  <td style={td}><Chip text={ETICHETE_REZULTAT[b.rezultat] || b.rezultat} c={CULOARE_REZULTAT[b.rezultat]} /><div style={{ fontSize: 11, color: G.muted, marginTop: 2 }}>{etichetaMotiv(b.motiv)}</div></td>
                  <td style={{ ...td, fontSize: 11.5 }}>{(b.titulari || []).map(t => `${st.perioade.find(p => p.employee_id === t.employee_id)?.nume || 'angajat #' + t.employee_id}${t.sigura ? '' : ' (nesigur)'}`).join(', ') || '—'}</td>
                </tr>
              )
            })}</tbody>
          </table>
        )}
      </section>
    </div>
  )
}

// pagina e legată de CONTUL sesiunii (review ecran r1): la schimbarea contului se demontează tot (lista cărților, cartea aleasă, semnatarii), iar o citire
// pornită de contul vechi nu se mai publică (componenta demontată + contul reverificat înainte de afișare)
function PaginaSemnatari({ cont }) {
  const carti = useCarti(cont)
  const [carteId, setCarteId] = useState(null)
  return (
    <div style={{ display: 'grid', gap: 12, padding: '18px 28px' }}>
      {carti.stare === 'eroare' ? <span style={{ color: G.red, fontSize: 12.5 }}>Cărțile nu s-au putut citi: {carti.mesaj}</span>
        : <AlegeCarte carti={carti.carti} valoare={carteId} onChange={setCarteId} />}
      {carteId ? <Semnatari key={carteId} carteId={carteId} cont={cont} /> : <div style={{ fontSize: 12.5, color: G.muted }}>Alege cartea tehnică a proiectului.</div>}
    </div>
  )
}
export default function CtcSemnatari() {
  const cont = useContSesiune()
  if (cont === undefined) return <div style={{ padding: '18px 28px', color: G.muted, fontSize: 12.5 }}>Se încarcă…</div>
  return <PaginaSemnatari key={cont || '-'} cont={cont} />
}
