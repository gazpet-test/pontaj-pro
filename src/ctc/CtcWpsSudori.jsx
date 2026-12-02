// CtcWpsSudori.jsx — fila „🔥 WPS și sudori” din CTC (S9a, migrarea 20270126a; contractul: docs/ctc/S9A_WPS_SUDORI.md).
// Patru secțiuni: 📄 Proceduri (WPS / WPQR ale firmei), 🔨 Poansoane (registrul firmei), 🪪 Autorizații (domeniul confirmat de CTC, de pe scan) și
// 🔥 Suduri (pe carte + tronson: sudurile, execuțiile, sudorii, verificarea la data execuției, propunerea din poanson). Editarea DOAR pentru editor /
// admin CTC (fn_ctc_drept(true); serverul verifică oricum, inclusiv accesul pe proiect al Execuției). HR.jsx nu se atinge: autorizațiile se citesc prin
// fn_ctc_sudori_persoane (doar câmpurile profesionale). Fără migrare aplicată fila arată „încă neactiv” și nu scrie nimic (42P01 / PGRST202 / PGRST205).
// Acțiunile trec prin controlerul FĂRĂ React ctcSudareControler.js (L05: o cheie pe intenție, formular înghețat după un rezultat necunoscut; L24).
// L23: tabelele keyset pe id; RPC-urile de listă pe pagini (keyset) până la pagina goală; o listă care atinge plafonul serverului = eroare vizibilă.
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { paginareKeyset } from '../hrDeciziiUtil.js'
import { G, inputSt, btn, btnMic, Modal, Camp, fmtData, useToast } from './ctcUi.jsx'
import { cheieNoua, creeazaRegistruIntentii, bucatiChei } from './ctcRegistru.js'
import {
  PREFIX_SUDARE, DOMENIU_FIRMA, optiuniSudareValide, grupeazaVerificare, rezumatVerificare, criterii, etichetaMotiv, etichetaRemediere, codSudura,
  ETICHETE_REZULTAT, CULOARE_REZULTAT, ETICHETE_CRITERIU, ETICHETE_STARE_PROPUNERE, payloadProcedura, payloadPoanson, payloadDomeniu, payloadExecutie,
  payloadSudor, valideazaMotiv, OPERATII, textSeparatoarePoanson,
} from './ctcSudare.js'
import { creeazaControlerSudare, lacatBrowser } from './ctcSudareControler.js'

export const th = { textAlign: 'left', padding: '6px 8px', fontSize: 11, color: G.muted, fontWeight: 700, borderBottom: `1px solid ${G.border}`, whiteSpace: 'nowrap' }
export const td = { padding: '6px 8px', fontSize: 12, borderBottom: `1px solid ${G.border}`, verticalAlign: 'top' }
const culoare = (c) => ({ green: G.green, red: G.red, yellow: G.yellow, orange: G.orange }[c] || G.muted)
export const Chip = ({ text, c, title }) => <span title={title} style={{ background: culoare(c) + '22', color: culoare(c), border: `1px solid ${culoare(c)}55`, borderRadius: 12, padding: '2px 10px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>{text}</span>
const PLAFON_SERVER = 1000
const sectiune = { background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16 }

const toate = (tabel, select, filtre = (q => q)) => paginareKeyset((ultim, n) => {
  const q = filtre(supabase.from(tabel).select(select)).order('id', { ascending: true }).limit(n)
  return ultim == null ? q : q.gt('id', ultim)
})
const registruLocal = () => { try { return creeazaRegistruIntentii(window.localStorage, PREFIX_SUDARE) } catch (_) { return null } }
const rpcReal = async (nume, args) => { const r = await supabase.rpc(nume, args); return { data: r.data, error: r.error, status: r.status } }
const contCurent = async () => { const { data } = await supabase.auth.getSession(); return data?.session?.user?.id || null }
// o listă întoarsă de un RPC fără paginare: plafonul serverului atins = eroare (nu o listă tăiată în tăcere, L23)
const faraTrunchiere = (r, ce) => {
  if (r.error) throw r.error
  if ((r.data || []).length >= PLAFON_SERVER) throw new Error(`${ce}: lista a atins plafonul serverului (${PLAFON_SERVER}); se cere paginare`)
  return r.data || []
}
// un RPC de listă paginat pe RÂNDURI (keyset pe cheia completă a rândului), până la pagina GOALĂ; `chei` = coloanele cheii, în ordine, și parametrii
// cursorului (aceeași ordine). Cheia trebuie să crească strict de la o pagină la alta (altfel eroare, nu buclă).
const CURSOR_PROPUNE = { chei: ['sudura_id'], parametri: ['p_dupa'] }
const CURSOR_VERIFICARE = { chei: ['executie_id', 'cheie_sudor'], parametri: ['p_dupa', 'p_dupa_sudor'] }
const maiMare = (a, b) => { for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) return a[i] > b[i] } return false }
async function toatePaginile(nume, args, { chei, parametri }, limita = 500) {
  const rez = []
  let dupa = null
  for (;;) {
    const cursor = Object.fromEntries(parametri.map((p, i) => [p, dupa ? dupa[i] : null]))
    const r = await supabase.rpc(nume, { ...args, ...cursor, p_limita: limita })
    if (r.error) throw r.error
    const pag = r.data || []
    if (!pag.length) break
    if (pag.length > limita) throw new Error(`${nume}: pagina are mai multe rânduri decât limita`)
    rez.push(...pag)
    const ultim = chei.map(k => pag[pag.length - 1][k])
    if (ultim.some(v => v == null) || (dupa && !maiMare(ultim, dupa))) throw new Error(`${nume}: paginarea nu avansează`)
    dupa = ultim
  }
  return rez
}
async function jurnalIntentii(chei) {
  const jurnal = []
  for (const buc of bucatiChei(chei, 50)) {
    const j = await supabase.from('ctc_sudare_intentii').select('cheie, operatie, rezultat_id, creat_la').in('cheie', buc)
    if (j.error) throw j.error
    if ((j.data || []).length > buc.length || (j.data || []).some(r => !buc.includes(r.cheie))) throw new Error('jurnalul intențiilor a întors altceva decât cheile cerute')
    jurnal.push(...(j.data || []))
  }
  return jurnal
}
// listele + dreptul (citire / scriere); fără drept de citire = 42501 explicit (L18), nu „gol”
async function listeSiDrept() {
  const [opt, citire, scriere] = await Promise.all([supabase.rpc('fn_ctc_sudare_optiuni'), supabase.rpc('fn_ctc_drept', { p_scriere: false }), supabase.rpc('fn_ctc_drept', { p_scriere: true })])
  if (opt.error) throw opt.error
  if (!optiuniSudareValide(opt.data)) throw new Error('listele S9a din baza de date nu au forma așteptată')
  if (citire.error) throw citire.error
  if (citire.data !== true) { const e = new Error('fără drept de citire în CTC'); e.code = '42501'; throw e }
  return { optiuni: opt.data, poateScrie: scriere.error ? null : scriere.data === true, dreptEroare: scriere.error?.message || null }
}
async function citesteFirma(_domeniu, chei) {
  const baza = await listeSiDrept()
  const [proceduri, poansoane, persoane] = await Promise.all([
    toate('ctc_proceduri_sudare', '*'), toate('ctc_poansoane', '*'), supabase.rpc('fn_ctc_sudori_persoane').then(r => faraTrunchiere(r, 'persoanele')),
  ])
  const legaturi = []
  for (const buc of bucatiChei(proceduri.filter(p => p.tip === 'wps').map(p => p.id), 50)) {
    const r = await supabase.from('ctc_wps_wpqr').select('wps_id, wpqr_id').in('wps_id', buc)
    legaturi.push(...faraTrunchiere(r, 'legăturile WPS → WPQR'))
  }
  return { ...baza, proceduri, poansoane, persoane, legaturi, jurnal: await jurnalIntentii(chei) }
}

// ── elemente comune ──
const numePersoana = (persoane, emp, ext) => {
  const p = (persoane || []).find(x => (emp != null && x.employee_id === emp) || (ext != null && x.extern_id === ext))
  return p ? `${p.nume}${p.extern_id != null ? ` (extern${p.firma ? ', ' + p.firma : ''})` : ''}` : emp != null ? `angajat #${emp}` : `extern #${ext}`
}
function Lista({ valori, ales, onChange, blocat }) {
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {valori.map(v => {
        const on = (ales || []).includes(v)
        return <button key={v} type="button" disabled={blocat} onClick={() => onChange(on ? ales.filter(x => x !== v) : [...(ales || []), v])}
          style={{ ...btnMic(on ? G.ctc : G.muted), opacity: blocat ? 0.6 : 1 }}>{on ? '✓ ' : ''}{v}</button>
      })}
    </div>
  )
}
function NotaFaza({ faza }) {
  if (faza !== 'lamurire') return null
  return <div style={{ fontSize: 12.5, color: G.yellow, marginBottom: 10 }}>⏳ Rezultat necunoscut: cererea se poate doar retrimite IDENTIC (aceeași cheie — serverul nu o execută a doua oară) sau lăsa „de lămurit”.</div>
}
function Butoane({ faza, eroare, onClose, onTrimite, eticheta = 'Salvează', culoare: c = G.ctc }) {
  const nu = faza === 'trimitere' || (faza === 'editare' && !!eroare)
  return (
    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center' }}>
      {faza === 'editare' && eroare && <span style={{ fontSize: 12, color: G.red, flex: 1 }}>{eroare}</span>}
      <button onClick={onClose} style={btn(G.muted)}>{faza === 'lamurire' ? 'Închide (rămâne de lămurit)' : 'Renunță'}</button>
      <button onClick={onTrimite} disabled={nu} style={{ ...btn(c, true), opacity: nu ? 0.5 : 1 }}>{faza === 'trimitere' ? 'Se trimite…' : faza === 'lamurire' ? '↻ Retrimite identic' : eticheta}</button>
    </div>
  )
}
function MotivModal({ titlu, text, faza, onClose, onConfirma, extra = {} }) {
  const [motiv, setMotiv] = useState('')
  const eroare = valideazaMotiv(motiv)
  return (
    <Modal titlu={titlu} onClose={onClose} latime={560}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>{text}</div>
      <NotaFaza faza={faza} />
      <Camp label="Motivul (obligatoriu, max. 500)"><textarea value={motiv} disabled={faza !== 'editare'} onChange={e => setMotiv(e.target.value)} rows={3} style={{ ...inputSt, resize: 'vertical' }} /></Camp>
      <Butoane faza={faza} eroare={eroare} onClose={onClose} onTrimite={() => onConfirma({ ...extra, motiv: motiv.trim() })} eticheta="Confirmă" culoare={G.red} />
    </Modal>
  )
}
function DeLamurit({ st, ctrl, poateScrie }) {
  if (!st.deLamurit.length) return null
  return (
    <div style={{ fontSize: 12.5, color: G.yellow, background: G.yellow + '14', border: `1px solid ${G.yellow}55`, borderRadius: 8, padding: '8px 12px', marginBottom: 12 }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>⏳ Acțiuni de lămurit (trimise din acest browser de contul tău, rezultat necunoscut; nu apar încă în jurnalul serverului)</div>
      {st.deLamurit.map(i => (
        <div key={i.cheie} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4, opacity: i.abandonata ? 0.6 : 1 }}>
          <span>{OPERATII[i.operatie] ? i.operatie.replace('_', ' ') : i.operatie} · {fmtData(i.la)}{i.abandonata ? ' · renunțat (se verifică în continuare)' : ''}{i.terminala ? ' · rezultat aflat, urma locală nu s-a putut șterge' : ''}</span>
          {poateScrie && !i.abandonata && !i.terminala && <button onClick={() => ctrl.retrimite(i.cheie)} disabled={st.ocupat} style={btnMic(G.ctc)} title="Aceeași cheie, aceeași cerere">↻ Retrimite identic</button>}
          {!i.abandonata && !i.terminala && <button onClick={() => ctrl.renunta(i.cheie)} disabled={st.ocupat} style={btnMic(G.muted)}>✕ Renunță</button>}
        </div>
      ))}
    </div>
  )
}
function Antet({ titlu, st, ctrl, d, cont, children }) {
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
        <h4 style={{ margin: 0 }}>{titlu}</h4>
        <div style={{ flex: 1 }} />
        {children}
        <button onClick={ctrl.incarca} disabled={st.ocupat} style={btnMic(G.muted)}>↻ Recitește</button>
      </div>
      {d.poateScrie === false && <div style={{ fontSize: 12, color: G.muted, marginBottom: 8 }}>Contul are doar citire în CTC: acțiunile sunt ascunse.</div>}
      {d.poateScrie === null && <div style={{ fontSize: 12, color: G.yellow, marginBottom: 8 }}>Dreptul de scriere nu s-a putut verifica ({d.dreptEroare}): acțiunile sunt ascunse până la recitire.</div>}
      {d.poateScrie === true && !cont && <div style={{ fontSize: 12, color: G.muted, marginBottom: 8 }}>Sesiunea nu are un cont logat: acțiunile sunt ascunse.</div>}
      {st.avertisment && <div style={{ fontSize: 12, color: G.red, marginBottom: 10 }}>⚠ {st.avertisment}</div>}
    </>
  )
}
// controlerul unei secțiuni: creat o dată pe (domeniu, cont); demontat la ieșire
function useControler({ domeniu, cont, citeste, showToast }) {
  const [s, setS] = useState(null)
  const ref = useRef(null)
  if (!ref.current) ref.current = creeazaControlerSudare({ domeniu, cont, registru: registruLocal(), rpc: rpcReal, citeste, cheieNoua, contCurent, blocheaza: lacatBrowser,
    peToast: (m, t) => showToast(m, t), peSchimbare: setS })
  const ctrl = ref.current
  useEffect(() => { ctrl.incarca(); return () => ctrl.demonteaza() }, [ctrl])
  return { ctrl, st: s || ctrl.stare() }
}

// ── formularele firmei ──
function ProceduraModal({ optiuni, wpqruri, faza, onClose, onTrimite }) {
  const [f, setF] = useState({ tip: 'wpqr', numar: '', revizie: '', data_emitere: '', valabil_pana: '', fara_expirare: false, procedee: [], material_grupe: [], grosime_min: '',
    grosime_max: '', diametru_min: '', diametru_max: '', pozitii: [], tip_imbinare: [], wpqr: [], observatii: '' })
  const b = faza !== 'editare'
  const set = (k) => (v) => setF(x => ({ ...x, [k]: v }))
  const r = payloadProcedura(f, optiuni)
  return (
    <Modal titlu="📄 Procedură de sudare nouă (WPS / WPQR)" onClose={onClose} latime={760}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>Procedurile sunt ale firmei (toate proiectele). Un câmp lăsat gol înseamnă „necunoscut”, nu „orice”. După salvare, domeniul e înghețat: o corectură = retragere + revizie nouă.</div>
      <NotaFaza faza={faza} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr 1fr', gap: 10 }}>
        <Camp label="Tip"><select value={f.tip} disabled={b} onChange={e => set('tip')(e.target.value)} style={inputSt}>{optiuni.tipuri_procedura.map(t => <option key={t} value={t}>{t.toUpperCase()}</option>)}</select></Camp>
        <Camp label="Număr"><input value={f.numar} disabled={b} onChange={e => set('numar')(e.target.value)} style={inputSt} /></Camp>
        <Camp label="Revizie"><input value={f.revizie} disabled={b} onChange={e => set('revizie')(e.target.value)} style={inputSt} /></Camp>
        <Camp label="Emisă la"><input type="date" value={f.data_emitere} disabled={b} onChange={e => set('data_emitere')(e.target.value)} style={inputSt} /></Camp>
        <Camp label="Valabilă până la"><input type="date" value={f.valabil_pana} disabled={b || f.fara_expirare} onChange={e => set('valabil_pana')(e.target.value)} style={inputSt} /></Camp>
        <Camp label="Fără expirare"><label style={{ fontSize: 12.5, display: 'flex', gap: 6 }}><input type="checkbox" checked={f.fara_expirare} disabled={b} onChange={e => setF(x => ({ ...x, fara_expirare: e.target.checked, valabil_pana: e.target.checked ? '' : x.valabil_pana }))} />da</label></Camp>
      </div>
      <Camp label="Procedee (ISO 4063)"><Lista valori={optiuni.procedee} ales={f.procedee} onChange={set('procedee')} blocat={b} /></Camp>
      <Camp label="Grupe de material (ISO/TR 15608)"><Lista valori={optiuni.material_grupe} ales={f.material_grupe} onChange={set('material_grupe')} blocat={b} /></Camp>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
        <Camp label="Grosime min (mm)"><input value={f.grosime_min} disabled={b} onChange={e => set('grosime_min')(e.target.value)} style={inputSt} /></Camp>
        <Camp label="Grosime max (mm)"><input value={f.grosime_max} disabled={b} onChange={e => set('grosime_max')(e.target.value)} style={inputSt} /></Camp>
        <Camp label="Diametru min (mm)"><input value={f.diametru_min} disabled={b} onChange={e => set('diametru_min')(e.target.value)} style={inputSt} /></Camp>
        <Camp label="Diametru max (mm)"><input value={f.diametru_max} disabled={b} onChange={e => set('diametru_max')(e.target.value)} style={inputSt} /></Camp>
      </div>
      <Camp label="Poziții (ISO 6947)"><Lista valori={optiuni.pozitii} ales={f.pozitii} onChange={set('pozitii')} blocat={b} /></Camp>
      <Camp label="Îmbinare"><Lista valori={optiuni.tip_imbinare} ales={f.tip_imbinare} onChange={set('tip_imbinare')} blocat={b} /></Camp>
      {f.tip === 'wps' && <Camp label="WPQR-urile pe care se sprijină (active)"><Lista valori={wpqruri.map(w => `${w.id}`)} ales={f.wpqr} onChange={set('wpqr')} blocat={b} />
        <div style={{ fontSize: 11, color: G.dim, marginTop: 3 }}>{wpqruri.map(w => `#${w.id} = ${w.numar}${w.revizie ? ' rev. ' + w.revizie : ''}`).join(' · ') || 'niciun WPQR activ'}</div></Camp>}
      <Camp label="Observații"><input value={f.observatii} disabled={b} onChange={e => set('observatii')(e.target.value)} style={inputSt} /></Camp>
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} />
    </Modal>
  )
}
function PoansonModal({ optiuni, persoane, faza, onClose, onTrimite }) {
  const [f, setF] = useState({ cod: '', titular: '', de_la: '', pana_la: '' })
  const b = faza !== 'editare'
  const r = payloadPoanson(f, optiuni)
  return (
    <Modal titlu="🔨 Poanson nou în registrul firmei" onClose={onClose} latime={600}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>Poansonul e personal; un cod are cel mult un titular pe zi (serverul refuză suprapunerea).</div>
      <NotaFaza faza={faza} />
      <Camp label="Codul"><input value={f.cod} disabled={b} onChange={e => setF({ ...f, cod: e.target.value })} style={inputSt} /></Camp>
      <Camp label="Titularul"><select value={f.titular} disabled={b} onChange={e => setF({ ...f, titular: e.target.value })} style={inputSt}>
        <option value="">— alege —</option>
        {(persoane || []).map(p => <option key={`${p.employee_id}:${p.extern_id}`} value={p.employee_id != null ? `e:${p.employee_id}` : `x:${p.extern_id}`}>{numePersoana(persoane, p.employee_id, p.extern_id)}</option>)}
      </select></Camp>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Camp label="De la"><input type="date" value={f.de_la} disabled={b} onChange={e => setF({ ...f, de_la: e.target.value })} style={inputSt} /></Camp>
        <Camp label="Până la (opțional)"><input type="date" value={f.pana_la} disabled={b} onChange={e => setF({ ...f, pana_la: e.target.value })} style={inputSt} /></Camp>
      </div>
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} />
    </Modal>
  )
}
function InchidePoansonModal({ poanson, faza, onClose, onTrimite }) {
  const [pana, setPana] = useState('')
  const eroare = !pana ? 'Alege data de sfârșit.' : pana < poanson.de_la ? 'Sfârșitul e înaintea începutului.' : null
  return (
    <Modal titlu={`🔨 Închide perioada poansonului ${poanson.cod}`} onClose={onClose} latime={480}>
      <NotaFaza faza={faza} />
      <Camp label={`Ultima zi (începutul: ${poanson.de_la})`}><input type="date" value={pana} disabled={faza !== 'editare'} onChange={e => setPana(e.target.value)} style={inputSt} /></Camp>
      <Butoane faza={faza} eroare={eroare} onClose={onClose} onTrimite={() => onTrimite({ poanson: poanson.id, pana_la: pana, pana_la_citit: poanson.pana_la ?? null })} />
    </Modal>
  )
}
function DomeniuModal({ optiuni, aut, faza, onClose, onTrimite }) {
  const v = aut.domeniu
  const [f, setF] = useState({ autorizatie: aut.id, procedee: v?.procedee || [], grosime_min: v?.grosime_min_mm ?? '', grosime_max: v?.grosime_max_mm ?? '',
    diametru_min: v?.diametru_min_mm ?? '', diametru_max: v?.diametru_max_mm ?? '', motiv: '', observatii: v?.observatii || '' })
  const b = faza !== 'editare'
  const r = payloadDomeniu(f, v?.versiune ?? null)
  return (
    <Modal titlu={`🪪 Domeniul autorizației ${aut.numar || '#' + aut.id}${v ? ` (corectură a versiunii ${v.versiune})` : ''}`} onClose={onClose} latime={680}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>Se completează de pe SCANUL autorizației. În HR: procedeul „{aut.procedeu_hr || '—'}”, diametrul {aut.diametru_hr ?? '—'} (text liber, doar orientativ). Gol = necunoscut.</div>
      <NotaFaza faza={faza} />
      <Camp label="Procesele acoperite (ISO 4063)"><Lista valori={optiuni.procedee} ales={f.procedee} onChange={(x) => setF({ ...f, procedee: x })} blocat={b} /></Camp>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
        {[['grosime_min', 'Grosime min'], ['grosime_max', 'Grosime max'], ['diametru_min', 'Diametru min'], ['diametru_max', 'Diametru max']].map(([k, e]) => (
          <Camp key={k} label={`${e} (mm)`}><input value={f[k]} disabled={b} onChange={x => setF({ ...f, [k]: x.target.value })} style={inputSt} /></Camp>
        ))}
      </div>
      {v && <Camp label="Motivul corecturii (obligatoriu)"><input value={f.motiv} disabled={b} onChange={x => setF({ ...f, motiv: x.target.value })} style={inputSt} /></Camp>}
      <Camp label="Observații"><input value={f.observatii} disabled={b} onChange={x => setF({ ...f, observatii: x.target.value })} style={inputSt} /></Camp>
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} eticheta="Confirmă domeniul" />
    </Modal>
  )
}

const rezumatDomeniu = (x) => {
  if (!x) return 'necunoscut'
  const iv = (a, b, u) => (a == null && b == null ? '?' : `${a ?? '?'}–${b ?? '?'}${u}`)
  return `${(x.procedee || []).join('+') || '?'} · g ${iv(x.grosime_min_mm, x.grosime_max_mm, ' mm')} · Ø ${iv(x.diametru_min_mm, x.diametru_max_mm, ' mm')}`
}
const valabilitate = (p) => (p.fara_expirare ? 'fără expirare' : p.valabil_pana ? `până la ${fmtData(p.valabil_pana)}` : 'necunoscută')

// ── secțiunea datelor firmei (proceduri / poansoane / autorizații) ──
function SectiuneFirma({ parte, cont, showToast }) {
  const { ctrl, st } = useControler({ domeniu: DOMENIU_FIRMA, cont, citeste: citesteFirma, showToast })
  if (st.stare === 'incarc') return <section style={{ ...sectiune, color: G.muted, fontSize: 12.5 }}>Se încarcă…</section>
  if (st.stare !== 'gata') return <section style={{ ...sectiune, color: st.stare === 'eroare' ? G.red : G.yellow, fontSize: 12.5 }}>🔥 {st.mesaj}</section>
  const d = st.date
  const poateScrie = d.poateScrie === true && !!cont
  const procById = new Map(d.proceduri.map(p => [p.id, p]))
  const wpqruri = d.proceduri.filter(p => p.tip === 'wpqr' && p.stare === 'activa')
  const m = st.modal
  return (
    <section style={sectiune}>
      {parte === 'proceduri' && (
        <>
          <Antet titlu="📄 Procedurile de sudare ale firmei (WPS / WPQR)" st={st} ctrl={ctrl} d={d} cont={cont}>
            {poateScrie && <button onClick={() => ctrl.deschide('procedura_adauga')} disabled={st.ocupat} style={btn(G.ctc, true)}>➕ Procedură</button>}
          </Antet>
          <DeLamurit st={st} ctrl={ctrl} poateScrie={poateScrie} />
          {!d.proceduri.length ? <div style={{ fontSize: 12.5, color: G.muted }}>Nicio procedură încă.</div> : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['Tip', 'Număr', 'Emisă', 'Valabilitate', 'Domeniu', 'Poziții / îmbinare', 'Pe WPQR', 'Stare', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>{d.proceduri.map(p => (
                <tr key={p.id} style={{ opacity: p.stare === 'activa' ? 1 : 0.55 }}>
                  <td style={{ ...td, fontWeight: 700 }}>{p.tip.toUpperCase()}</td>
                  <td style={{ ...td, fontFamily: 'monospace' }}>{p.numar}{p.revizie ? ` rev. ${p.revizie}` : ''}{p.fisier_path ? ' 📎' : ''}</td>
                  <td style={td}>{fmtData(p.data_emitere)}</td>
                  <td style={td}>{valabilitate(p)}</td>
                  <td style={td}>{rezumatDomeniu(p)}<div style={{ color: G.muted, fontSize: 11 }}>{(p.material_grupe || []).join(', ') || 'material ?'}</div></td>
                  <td style={td}>{(p.pozitii || []).join(', ') || '?'} · {(p.tip_imbinare || []).join(', ') || '?'}</td>
                  <td style={td}>{d.legaturi.filter(l => l.wps_id === p.id).map(l => procById.get(l.wpqr_id)?.numar || `#${l.wpqr_id}`).join(', ') || '—'}</td>
                  <td style={td}>{p.stare === 'activa' ? <Chip text="activă" c="green" /> : <Chip text="retrasă" c="red" title={p.motiv_retragere} />}</td>
                  <td style={td}>{poateScrie && p.stare === 'activa' && <button onClick={() => ctrl.deschide('procedura_retrage', p)} disabled={st.ocupat} style={btnMic(G.red)}>⊘ Retrage</button>}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </>
      )}
      {parte === 'poansoane' && (
        <>
          <Antet titlu="🔨 Registrul poansoanelor" st={st} ctrl={ctrl} d={d} cont={cont}>
            {poateScrie && <button onClick={() => ctrl.deschide('poanson_adauga')} disabled={st.ocupat} style={btn(G.ctc, true)}>➕ Poanson</button>}
          </Antet>
          <DeLamurit st={st} ctrl={ctrl} poateScrie={poateScrie} />
          <div style={{ fontSize: 12, color: G.muted, marginBottom: 8 }}>Celula din schemă se desface după {textSeparatoarePoanson(d.optiuni)}; un fragment care nu e cod face celula „necunoscută” (textul rămâne).</div>
          {!d.poansoane.length ? <div style={{ fontSize: 12.5, color: G.muted }}>Niciun poanson încă.</div> : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['Cod', 'Titular', 'De la', 'Până la', 'Stare', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>{[...d.poansoane].sort((a, b) => a.cod.localeCompare(b.cod) || String(a.de_la).localeCompare(String(b.de_la))).map(p => (
                <tr key={p.id} style={{ opacity: p.stare === 'activa' ? 1 : 0.55 }}>
                  <td style={{ ...td, fontFamily: 'monospace', fontWeight: 700 }}>{p.cod}</td>
                  <td style={td}>{numePersoana(d.persoane, p.employee_id, p.extern_id)}</td>
                  <td style={td}>{fmtData(p.de_la)}</td>
                  <td style={td}>{p.pana_la ? fmtData(p.pana_la) : '—'}</td>
                  <td style={td}>{p.stare === 'activa' ? <Chip text="activ" c="green" /> : <Chip text="retras" c="red" title={p.motiv_retragere} />}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{poateScrie && p.stare === 'activa' && <>
                    <button onClick={() => ctrl.deschide('poanson_inchide', p)} disabled={st.ocupat} style={btnMic(G.muted)}>⏹ Închide perioada</button>
                    <button onClick={() => ctrl.deschide('poanson_retrage', p)} disabled={st.ocupat} style={{ ...btnMic(G.red), marginLeft: 6 }}>⊘ Retrage</button></>}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </>
      )}
      {parte === 'autorizatii' && (
        <>
          <Antet titlu="🪪 Autorizațiile sudorilor — domeniul confirmat de CTC" st={st} ctrl={ctrl} d={d} cont={cont} />
          <DeLamurit st={st} ctrl={ctrl} poateScrie={poateScrie} />
          <div style={{ fontSize: 12, color: G.muted, marginBottom: 8 }}>Datele din HR sunt doar citite (fără CNP sau contact). Verificarea unei suduri cere domeniul CONFIRMAT de CTC de pe scan; altfel rezultatul e „necunoscut”.</div>
          {!d.persoane.length ? <div style={{ fontSize: 12.5, color: G.muted }}>Nicio autorizație de sudor în HR.</div> : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['Sudor', 'Autorizația', 'Emisă / expiră', 'În HR', 'Domeniul confirmat (CTC)', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>{d.persoane.flatMap(p => (p.autorizatii || []).map((a, i) => (
                <tr key={`${p.employee_id}:${p.extern_id}:${a.id}`}>
                  <td style={{ ...td, fontWeight: i === 0 ? 700 : 400 }}>{i === 0 ? numePersoana(d.persoane, p.employee_id, p.extern_id) : ''}</td>
                  <td style={{ ...td, fontFamily: 'monospace' }}>{a.numar || `#${a.id}`}{a.inlocuita ? ' (înlocuită)' : ''}<div style={{ fontFamily: 'inherit', color: G.muted, fontSize: 11 }}>{a.emitent || ''}</div></td>
                  <td style={td}>{fmtData(a.data_emitere)} / {a.fara_expirare ? 'fără expirare' : fmtData(a.data_expirare)}</td>
                  <td style={{ ...td, color: G.muted }}>{a.procedeu_hr || '—'}{a.diametru_hr != null ? ` · Ø ${a.diametru_hr}` : ''}</td>
                  <td style={td}>{a.domeniu ? <>{rezumatDomeniu(a.domeniu)}<div style={{ color: G.muted, fontSize: 11 }}>v{a.domeniu.versiune} · {fmtData(a.domeniu.creat_la)}</div></> : <Chip text="neconfirmat" c="yellow" />}</td>
                  <td style={td}>{poateScrie && <button onClick={() => ctrl.deschide('domeniu_confirma', a)} disabled={st.ocupat} style={btnMic(G.ctc)}>{a.domeniu ? '✎ Corectează' : '✓ Confirmă'}</button>}</td>
                </tr>
              )))}</tbody>
            </table>
          )}
        </>
      )}
      {m?.tip === 'procedura_adauga' && <ProceduraModal key={m.sesiune} optiuni={d.optiuni} wpqruri={wpqruri} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={ctrl.trimite} />}
      {m?.tip === 'procedura_retrage' && <MotivModal key={m.sesiune} titlu={`⊘ Retrage ${m.context.tip.toUpperCase()} ${m.context.numar}`} faza={m.faza} extra={{ procedura: m.context.id }}
        text="Procedura rămâne în istoric ca retrasă; execuțiile care o folosesc o arată retrasă la verificare (neconcordanță)." onClose={ctrl.inchideModal} onConfirma={ctrl.trimite} />}
      {m?.tip === 'poanson_adauga' && <PoansonModal key={m.sesiune} optiuni={d.optiuni} persoane={d.persoane} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={ctrl.trimite} />}
      {m?.tip === 'poanson_inchide' && <InchidePoansonModal key={m.sesiune} poanson={m.context} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={ctrl.trimite} />}
      {m?.tip === 'poanson_retrage' && <MotivModal key={m.sesiune} titlu={`⊘ Retrage poansonul ${m.context.cod}`} faza={m.faza} extra={{ poanson: m.context.id }}
        text="Pentru un rând greșit (alt titular / altă perioadă). Rămâne în istoric ca retras." onClose={ctrl.inchideModal} onConfirma={ctrl.trimite} />}
      {m?.tip === 'domeniu_confirma' && <DomeniuModal key={m.sesiune} optiuni={d.optiuni} aut={m.context} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={ctrl.trimite} />}
    </section>
  )
}

// ── cartea + tronsonul: sudurile, execuțiile, sudorii, verificarea ──
// lista cărților e a CONTULUI dat: componenta care o folosește e legată de cont (cheia), iar rezultatul se publică doar dacă sesiunea e încă a acelui cont
export function useCarti(cont) {
  const [r, setR] = useState({ stare: 'incarc', carti: [] })
  useEffect(() => {
    let viu = true
    ;(async () => {
      try {
        const carti = await toate('ctc_carti', 'id, proiect_id, denumire_obiectiv')
        const ids = [...new Set(carti.map(c => c.proiect_id).filter(Boolean))]
        const proiecte = []
        for (const buc of bucatiChei(ids, 100)) proiecte.push(...faraTrunchiere(await supabase.from('executie_proiecte').select('id, cod_intern, nume').in('id', buc), 'proiectele'))
        // DOAR cărțile proiectelor permise contului în Execuție (aceeași regulă ca serverul: fn_executie_proiect_permis(proiect, false), întrebată explicit
        // pe fiecare proiect) și vizibile lui: o carte a unui proiect nepermis nu apare deloc (nici denumirea, nici id-ul) — review ecran r1, L09
        const permise = new Set()
        for (const id of ids) {
          if (!viu) return   // componenta demontată (alt cont / altă filă): nu mai întreabă
          const r = await supabase.rpc('fn_executie_proiect_permis', { p_proiect: id, p_scriere: false })
          if (r.error) throw r.error
          if (r.data === true) permise.add(id)
        }
        const pr = new Map(proiecte.filter(p => permise.has(p.id)).map(p => [p.id, p]))
        let acum
        try { acum = await contCurent() } catch (_) { acum = undefined }
        if (viu && acum !== cont) { setR({ stare: 'eroare', carti: [], mesaj: 'sesiunea s-a schimbat (alt cont); reîncarcă pagina' }); return }
        if (viu) setR({ stare: 'gata', carti: carti.filter(c => pr.has(c.proiect_id)).map(c => ({ ...c, proiect: pr.get(c.proiect_id) })) })
      } catch (e) { if (viu) setR({ stare: 'eroare', carti: [], mesaj: e?.message || 'eroare' }) }
    })()
    return () => { viu = false }
  }, [])
  return r
}
export function AlegeCarte({ carti, valoare, onChange }) {
  return (
    <select value={valoare || ''} onChange={e => onChange(e.target.value ? Number(e.target.value) : null)} style={{ ...inputSt, width: 360, padding: '6px 8px' }}>
      <option value="">— alege cartea tehnică (proiectul) —</option>
      {carti.map(c => <option key={c.id} value={c.id}>{c.proiect.cod_intern} · {c.proiect.nume} —{c.denumire_obiectiv || `cartea #${c.id}`}</option>)}
    </select>
  )
}
function ExecutieModal({ optiuni, sudura, existenta, proceduri, faza, onClose, onTrimite }) {
  const [f, setF] = useState({ sudura: sudura.sudura_id, remediere: existenta ? existenta.remediere : 0, data: existenta?.data_executie || '', procedura: existenta?.procedura_id || '',
    procedee: existenta?.procedee_ctc || [], grosime: existenta?.grosime_ctc_mm ?? '', diametru: existenta?.diametru_ctc_mm ?? '', observatii: existenta?.observatii || '', motiv: '' })
  const b = faza !== 'editare'
  const r = payloadExecutie(f, optiuni, existenta)
  return (
    <Modal titlu={`🔥 ${existenta ? 'Corectează execuția' : 'Execuție nouă'} — sudura ${codSudura(sudura)}`} onClose={onClose} latime={700}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>Procesul, grosimea și diametrul vin din procedura aleasă; completează-le aici DOAR ca să le corectezi (rămân în istoric). Data lipsă = verificarea dă „necunoscut”.</div>
      <NotaFaza faza={faza} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: 10 }}>
        <Camp label="Execuția"><select value={f.remediere} disabled={b || !!existenta} onChange={e => setF({ ...f, remediere: Number(e.target.value) })} style={inputSt}>
          {Array.from({ length: optiuni.remediere_max + 1 }, (_, i) => <option key={i} value={i}>{etichetaRemediere(i)}</option>)}</select></Camp>
        <Camp label="Data execuției"><input type="date" value={f.data} disabled={b} onChange={e => setF({ ...f, data: e.target.value })} style={inputSt} /></Camp>
        <Camp label="Procedura (WPS / WPQR activ)"><select value={f.procedura} disabled={b} onChange={e => setF({ ...f, procedura: e.target.value })} style={inputSt}>
          <option value="">— necunoscută —</option>{proceduri.map(p => <option key={p.id} value={p.id}>{p.tip.toUpperCase()} {p.numar}{p.revizie ? ` rev. ${p.revizie}` : ''}</option>)}</select></Camp>
      </div>
      <Camp label="Procesele reale (doar corectură)"><Lista valori={optiuni.procedee} ales={f.procedee} onChange={(x) => setF({ ...f, procedee: x })} blocat={b} /></Camp>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Camp label="Grosimea reală (mm, doar corectură)"><input value={f.grosime} disabled={b} onChange={e => setF({ ...f, grosime: e.target.value })} style={inputSt} /></Camp>
        <Camp label="Diametrul real (mm, doar corectură)"><input value={f.diametru} disabled={b} onChange={e => setF({ ...f, diametru: e.target.value })} style={inputSt} /></Camp>
      </div>
      <Camp label="Observații"><input value={f.observatii} disabled={b} onChange={e => setF({ ...f, observatii: e.target.value })} style={inputSt} /></Camp>
      {existenta && <Camp label={`Motivul corecturii (versiunea ${existenta.versiune} → ${existenta.versiune + 1})`}><input value={f.motiv} disabled={b} onChange={e => setF({ ...f, motiv: e.target.value })} style={inputSt} /></Camp>}
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} />
    </Modal>
  )
}
function SudorModal({ executie, persoane, poansoane, propunere, notaPropunere, faza, onClose, onTrimite }) {
  const [f, setF] = useState({ executie: executie.id, titular: propunere?.titular || '', autorizatie: '', poanson: propunere?.poanson_id ? String(propunere.poanson_id) : '' })
  const b = faza !== 'editare'
  const [tip, id] = String(f.titular).split(':')
  const p = (persoane || []).find(x => (tip === 'e' && x.employee_id === Number(id)) || (tip === 'x' && x.extern_id === Number(id)))
  const pp = (poansoane || []).filter(x => x.stare === 'activa' && ((tip === 'e' && x.employee_id === Number(id)) || (tip === 'x' && x.extern_id === Number(id))))
  const r = payloadSudor(f)
  return (
    <Modal titlu={`👷 Sudor pe execuția ${etichetaRemediere(executie.remediere)}`} onClose={onClose} latime={620}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>Autorizația aleasă trebuie să fie a sudorului (serverul refuză altfel). Fără autorizație, verificarea dă „necunoscut”.{notaPropunere ? ' ' + notaPropunere : ''}</div>
      <NotaFaza faza={faza} />
      <Camp label="Sudorul"><select value={f.titular} disabled={b} onChange={e => setF({ ...f, titular: e.target.value, autorizatie: '', poanson: '' })} style={inputSt}>
        <option value="">— alege —</option>
        {(persoane || []).map(x => <option key={`${x.employee_id}:${x.extern_id}`} value={x.employee_id != null ? `e:${x.employee_id}` : `x:${x.extern_id}`}>{numePersoana(persoane, x.employee_id, x.extern_id)}</option>)}
      </select></Camp>
      <Camp label="Autorizația folosită"><select value={f.autorizatie} disabled={b || !p} onChange={e => setF({ ...f, autorizatie: e.target.value })} style={inputSt}>
        <option value="">— necunoscută —</option>
        {(p?.autorizatii || []).map(a => <option key={a.id} value={a.id}>{a.numar || '#' + a.id} · {a.fara_expirare ? 'fără expirare' : 'expiră ' + fmtData(a.data_expirare)}{a.domeniu ? '' : ' · domeniu neconfirmat'}</option>)}
      </select></Camp>
      <Camp label="Poansonul (din registru, opțional)"><select value={f.poanson} disabled={b || !p} onChange={e => setF({ ...f, poanson: e.target.value })} style={inputSt}>
        <option value="">— manual (fără poanson) —</option>
        {pp.map(x => <option key={x.id} value={x.id}>{x.cod} · {fmtData(x.de_la)}–{x.pana_la ? fmtData(x.pana_la) : '…'}</option>)}
      </select></Camp>
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} eticheta="Adaugă sudorul" />
    </Modal>
  )
}

function SectiuneSuduri({ cont, showToast, carteId, carte }) {
  const [tronson, setTronson] = useState(null)
  const tronsonRef = useRef(null)
  const citeste = async (_domeniu, chei) => {
    const baza = await listeSiDrept()
    const tr = tronsonRef.current
    const [tronsoane, executii, proceduri, persoane, poansoane, suduri, verificare] = await Promise.all([
      toate('executie_tronsoane', 'id, cod, proiect_id', q => q.eq('proiect_id', carte.proiect_id)),
      toate('ctc_sudura_executii', '*', q => (tr ? q.eq('proiect_id', carte.proiect_id).eq('tronson_id', tr) : q.eq('proiect_id', carte.proiect_id))),
      toate('ctc_proceduri_sudare', 'id, tip, numar, revizie, stare', q => q.eq('stare', 'activa')),
      supabase.rpc('fn_ctc_sudori_persoane').then(r => faraTrunchiere(r, 'persoanele')),
      toate('ctc_poansoane', '*'),
      toatePaginile('fn_ctc_sudori_propune', { p_carte: carteId, p_tronson: tr }, CURSOR_PROPUNE),
      toatePaginile('fn_ctc_sudori_verificare', { p_carte: carteId, p_tronson: tr }, CURSOR_VERIFICARE),
    ])
    return { ...baza, tronsoane, executii, proceduri, persoane, poansoane, suduri, verificare, jurnal: await jurnalIntentii(chei) }
  }
  const { ctrl, st } = useControler({ domeniu: carteId, cont, citeste, showToast })
  const schimbaTronson = (v) => { tronsonRef.current = v; setTronson(v); ctrl.incarca() }
  const [filtru, setFiltru] = useState('')
  const d = st.date
  const grupe = useMemo(() => grupeazaVerificare(d?.verificare), [d])
  const rez = useMemo(() => rezumatVerificare(grupe), [grupe])
  if (st.stare === 'incarc') return <section style={{ ...sectiune, color: G.muted, fontSize: 12.5 }}>Se încarcă sudurile cărții…</section>
  if (st.stare !== 'gata') return <section style={{ ...sectiune, color: st.stare === 'eroare' ? G.red : G.yellow, fontSize: 12.5 }}>🔥 {st.mesaj}</section>
  const poateScrie = d.poateScrie === true && !!cont
  const exPeSudura = (sid) => d.executii.filter(e => e.sudura_id === sid && e.stare === 'activa').sort((a, b) => a.remediere - b.remediere)
  const grupaEx = (eid) => grupe.find(g => g.executie_id === eid)
  const t = String(filtru).trim().toLowerCase()
  const suduri = d.suduri.filter(s => !t || [codSudura(s), s.poanson_brut, ...(s.coduri || [])].some(x => String(x || '').toLowerCase().includes(t)))
  const m = st.modal
  return (
    <section style={sectiune}>
      <Antet titlu="🔥 Sudurile cărții: execuții, sudori, verificarea la data execuției" st={st} ctrl={ctrl} d={d} cont={cont}>
        <select value={tronson || ''} onChange={e => schimbaTronson(e.target.value ? Number(e.target.value) : null)} style={{ ...inputSt, width: 200, padding: '6px 8px' }}>
          <option value="">toate tronsoanele</option>{d.tronsoane.map(x => <option key={x.id} value={x.id}>{x.cod}</option>)}
        </select>
        <input value={filtru} onChange={e => setFiltru(e.target.value)} placeholder="caută sudură / poanson" style={{ ...inputSt, width: 180, padding: '6px 8px' }} />
      </Antet>
      <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <Chip text={`${d.suduri.length} suduri`} c="muted" /><Chip text={`${rez.executii} execuții`} c="muted" />
        <Chip text={`${rez.trecut} trecut`} c="green" /><Chip text={`${rez.neconcordanta} neconcordanță`} c="red" /><Chip text={`${rez.necunoscut} necunoscut`} c="yellow" />
      </div>
      <DeLamurit st={st} ctrl={ctrl} poateScrie={poateScrie} />
      {!suduri.length ? <div style={{ fontSize: 12.5, color: G.muted }}>Nicio sudură {t ? 'pentru filtru' : 'în Izometrie pe acest proiect / tronson'}.</div> : (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Sudura', 'Poanson (schemă) → propunere', 'Execuții și sudori (verificarea la data execuției)', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>{suduri.map(s => {
            const exs = exPeSudura(s.sudura_id)
            return (
              <tr key={s.sudura_id} style={{ opacity: s.stare_sudura === 'anulata' ? 0.5 : 1 }}>
                <td style={{ ...td, fontWeight: 700, fontFamily: 'monospace' }}>{codSudura(s)}<div style={{ fontFamily: 'inherit', fontWeight: 400, color: G.muted, fontSize: 11 }}>{d.tronsoane.find(x => x.id === s.tronson_id)?.cod || ''}{s.stare_sudura === 'anulata' ? ' · anulată' : ''}</div></td>
                <td style={td}>
                  <div style={{ fontFamily: 'monospace' }}>{s.poanson_brut || '—'}</div>
                  {s.poanson_brut && !s.coduri && <Chip text="celulă nedesfăcută (necunoscut)" c="yellow" />}
                  {(s.propuneri || []).map(p => (
                    <div key={p.cod} style={{ fontSize: 11.5, marginTop: 2 }}>
                      <b>{p.cod}</b>: <Chip text={ETICHETE_STARE_PROPUNERE[p.stare] || p.stare} c={p.stare === 'gasit' ? 'green' : 'yellow'} />{' '}
                      {(p.titulari || []).map(x => numePersoana(d.persoane, x.employee_id, x.extern_id)).join(', ')}
                    </div>
                  ))}
                  {s.data_referinta && <div style={{ fontSize: 11, color: G.muted }}>la {fmtData(s.data_referinta)}</div>}
                </td>
                <td style={td}>
                  {!exs.length && <span style={{ color: G.muted }}>nicio execuție înregistrată</span>}
                  {exs.map(e => {
                    const g = grupaEx(e.id)
                    return (
                      <div key={e.id} style={{ marginBottom: 6, paddingBottom: 6, borderBottom: `1px dashed ${G.border}` }}>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                          <b>{etichetaRemediere(e.remediere)}</b> · {e.data_executie ? fmtData(e.data_executie) : <span style={{ color: G.yellow }}>dată necunoscută</span>}
                          {g && <Chip text={ETICHETE_REZULTAT[g.rezultat]} c={CULOARE_REZULTAT[g.rezultat]} />}
                          {e.versiune > 1 && <span style={{ fontSize: 11, color: G.muted }}>v{e.versiune} (corectat)</span>}
                          {poateScrie && <>
                            <button onClick={() => ctrl.deschide('executie_salveaza', { sudura: s, existenta: e })} disabled={st.ocupat} style={btnMic(G.muted)}>✎</button>
                            <button onClick={() => ctrl.deschide('sudor_adauga', { executie: e, sudura: s })} disabled={st.ocupat} style={btnMic(G.ctc)}>+ sudor</button>
                            <button onClick={() => ctrl.deschide('executie_retrage', e)} disabled={st.ocupat} style={btnMic(G.red)}>⊘</button></>}
                        </div>
                        {(g?.sudori || []).filter(z => z.sudor_id != null).map(z => (
                          <div key={z.sudor_id} style={{ fontSize: 11.5, marginLeft: 10, marginTop: 2 }}>
                            👷 {z.titular || numePersoana(d.persoane, z.employee_id, z.extern_id)} <Chip text={ETICHETE_REZULTAT[z.rezultat]} c={CULOARE_REZULTAT[z.rezultat]} />
                            {poateScrie && <button onClick={() => ctrl.deschide('sudor_retrage', z)} disabled={st.ocupat} style={{ ...btnMic(G.red), marginLeft: 6 }}>⊘</button>}
                            <div style={{ color: G.muted }}>{criterii(z.verificari).filter(([, r]) => r !== 'trecut').map(([k, r, mo]) => `${ETICHETE_CRITERIU[k]}: ${ETICHETE_REZULTAT[r]} (${etichetaMotiv(mo)})`).join(' · ') || 'toate criteriile trecute'}</div>
                          </div>
                        ))}
                        {g && !g.sudori.some(z => z.sudor_id != null) && <div style={{ fontSize: 11.5, marginLeft: 10, color: G.yellow }}>fără sudori → necunoscut</div>}
                      </div>
                    )
                  })}
                </td>
                <td style={td}>{poateScrie && s.stare_sudura !== 'anulata' && <button onClick={() => ctrl.deschide('executie_salveaza', { sudura: s, existenta: null })} disabled={st.ocupat} style={btnMic(G.ctc)}>+ execuție</button>}</td>
              </tr>
            )
          })}</tbody>
        </table>
      )}
      {m?.tip === 'executie_salveaza' && <ExecutieModal key={m.sesiune} optiuni={d.optiuni} sudura={m.context.sudura} existenta={m.context.existenta} proceduri={d.proceduri} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={ctrl.trimite} />}
      {m?.tip === 'executie_retrage' && <MotivModal key={m.sesiune} titlu={`⊘ Retrage execuția ${etichetaRemediere(m.context.remediere)}`} faza={m.faza} extra={{ executie: m.context.id }}
        text="Doar o execuție fără sudori activi se retrage (retrage întâi sudorii). Rămâne în istoric." onClose={ctrl.inchideModal} onConfirma={ctrl.trimite} />}
      {m?.tip === 'sudor_adauga' && (() => {
        // propunerea din poanson: serverul o calculează la data execuției CELEI MAI NOI a sudurii (executie_id din propunere); se precompletează DOAR pentru
        // acea execuție (pe altă execuție titularul poansonului poate fi altul — review ecran r1); CTC confirmă sau schimbă
        const s = m.context.sudura
        const potrivita = s.executie_id != null && s.executie_id === m.context.executie.id
        const g = potrivita ? (s.propuneri || []).find(p => p.stare === 'gasit')?.titulari?.[0] : null
        const prop = g ? { titular: g.employee_id != null ? `e:${g.employee_id}` : `x:${g.extern_id}`, poanson_id: g.poanson_id } : null
        return <SudorModal key={m.sesiune} executie={m.context.executie} persoane={d.persoane} poansoane={d.poansoane} propunere={prop}
          notaPropunere={potrivita ? null : 'Propunerea din poanson e calculată pentru cea mai nouă execuție a sudurii; aici sudorul se alege manual.'}
          faza={m.faza} onClose={ctrl.inchideModal} onTrimite={ctrl.trimite} />
      })()}
      {m?.tip === 'sudor_retrage' && <MotivModal key={m.sesiune} titlu={`⊘ Retrage sudorul ${m.context.titular || ''}`} faza={m.faza} extra={{ sudor: m.context.sudor_id }}
        text="Pentru o legătură greșită; schimbarea autorizației = retragere + sudor nou. Rămâne în istoric." onClose={ctrl.inchideModal} onConfirma={ctrl.trimite} />}
    </section>
  )
}

function WpsSudori({ cont, showToast }) {
  const [parte, setParte] = useState(() => { try { return localStorage.getItem('ctc_s9a_parte') || 'proceduri' } catch (_) { return 'proceduri' } })
  useEffect(() => { try { localStorage.setItem('ctc_s9a_parte', parte) } catch (_) { /* fără storage: ok */ } }, [parte])
  const carti = useCarti(cont)
  const [carteId, setCarteId] = useState(null)
  const carte = carti.carti.find(c => c.id === carteId) || null
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {[['proceduri', '📄 Proceduri'], ['poansoane', '🔨 Poansoane'], ['autorizatii', '🪪 Autorizații'], ['suduri', '🔥 Suduri pe carte']].map(([k, e]) => (
          <button key={k} onClick={() => setParte(k)} style={{ ...btnMic(parte === k ? G.ctc : G.muted), padding: '6px 12px' }}>{e}</button>
        ))}
      </div>
      {parte !== 'suduri' && <SectiuneFirma key={`firma:${cont || '-'}`} parte={parte} cont={cont} showToast={showToast} />}
      {parte === 'suduri' && (
        <>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {carti.stare === 'eroare' ? <span style={{ color: G.red, fontSize: 12.5 }}>Cărțile nu s-au putut citi: {carti.mesaj}</span> : <AlegeCarte carti={carti.carti} valoare={carteId} onChange={setCarteId} />}
          </div>
          {carte ? <SectiuneSuduri key={`${carte.id}:${cont || '-'}`} cont={cont} showToast={showToast} carteId={carte.id} carte={carte} />
            : <div style={{ fontSize: 12.5, color: G.muted }}>Alege cartea tehnică a proiectului.</div>}
        </>
      )}
    </div>
  )
}

// contul sesiunii (intențiile locale sunt pe cont); se urmărește sesiunea (onAuthStateChange), iar controlerul verifică oricum contul înaintea fiecărui apel
export function useContSesiune() {
  const [cont, setCont] = useState(undefined)
  useEffect(() => {
    let viu = true
    supabase.auth.getSession().then(({ data }) => { if (viu) setCont(data?.session?.user?.id || null) }).catch(() => { if (viu) setCont(null) })
    const { data: abonare } = supabase.auth.onAuthStateChange((_ev, sesiune) => { if (viu) setCont(sesiune?.user?.id || null) })
    return () => { viu = false; abonare?.subscription?.unsubscribe() }
  }, [])
  return cont
}
export default function CtcWpsSudori() {
  const { showToast, ToastEl } = useToast()
  const cont = useContSesiune()
  return (
    <div style={{ padding: '18px 28px' }}>
      {cont === undefined ? <section style={{ ...sectiune, color: G.muted, fontSize: 12.5 }}>Se încarcă…</section>
        : <WpsSudori key={cont || '-'} cont={cont} showToast={showToast} />}
      {ToastEl}
    </div>
  )
}
