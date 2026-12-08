// Administrator › 💬 WhatsApp (decizia owner-ului 06.12.2026, migrarea 20270209a): starea conversațiilor de lucru, owner-only (RLS: wa_e_owner()).
// Fire pe persoană și temă: ce s-a întrebat, ce s-a promis, ce așteptăm, termenul de revenire, ultimul mesaj trimis / primit, trimiterile incerte.
// Singura acțiune: rezolvarea unei trimiteri INCERTE după ce owner-ul a verificat conversația (RPC wa_owner_trimitere_rezolva, tranziție CAS în BD).
// Fără numere de telefon și fără textul mesajelor primite (conținut extern) pe această pagină.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './lib/supabase.js'
import { paginareKeyset } from './hrDeciziiUtil.js'
import {
  CONTURI_WA, STARI_FIR, COLOANE_FIRE, COLOANE_TRIMITERI, COLOANE_CONTACTE, cereAtentie, golActiv, filtreazaFire, grupeazaPePersoana, metrici,
  creeazaControlerRezolvari, lipsaMigrare, fmtMoment,
} from './lib/waContinuitate.js'

const G = { bg: '#F1F5F9', surface: '#FFFFFF', border: '#E2E8EF', text: '#263642', muted: '#617282', blue: '#24778B', green: '#38765A', red: '#B74D55', yellow: '#946B20' }
const S = {
  panel: { background: G.surface, border: `1px solid ${G.border}`, borderRadius: 10, padding: 16 },
  button: { background: G.surface, color: G.text, border: `1px solid ${G.border}`, borderRadius: 7, padding: '9px 12px', minHeight: 40, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13 },
  small: { color: G.muted, fontSize: 12, lineHeight: 1.6 },
  row: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  text: { fontSize: 13, lineHeight: 1.6, margin: '4px 0', whiteSpace: 'pre-wrap' },
}
const CULOARE_STARE = { deschis: G.blue, asteapta: G.yellow, inchis: G.muted }

function Badge({ children, color = G.muted }) {
  return <span style={{ color, background: color + '18', borderRadius: 5, padding: '3px 7px', fontSize: 12, fontWeight: 600 }}>{children}</span>
}

// citire completă pe keyset (plafonul de 1000 al serverului, L23); filtrele stau pe server, înaintea limitei
const toate = (tabel, coloane, semnal, filtru = q => q) => paginareKeyset((ultim, pas) => {
  let q = filtru(supabase.from(tabel).select(coloane)).order('id', { ascending: true }).limit(pas).abortSignal(semnal)
  if (ultim != null) q = q.gt('id', ultim)
  return q
})

function Fir({ f }) {
  const [deschis, setDeschis] = useState(false)
  return <article style={{ padding: '12px 14px', borderTop: `1px solid ${G.border}` }}>
    <div style={{ ...S.row, justifyContent: 'space-between' }}>
      <div style={S.row}>
        <strong style={{ fontSize: 14 }}>{f.tema}</strong>
        <Badge color={CULOARE_STARE[f.stare] || G.muted}>{STARI_FIR[f.stare] || f.stare}</Badge>
        <Badge color={G.muted}>{CONTURI_WA[f.cont] || f.cont}</Badge>
        {f.termen_depasit === true && <Badge color={G.red}>Termen depășit</Badge>}
        {f.asteapta_de_mult === true && <Badge color={G.yellow}>Așteaptă de peste 3 zile</Badge>}
        {Number(f.trimiteri_incerte) > 0 && <Badge color={G.red}>{f.trimiteri_incerte} trimiteri incerte</Badge>}
        {Number(f.trimiteri_lacat_expirat) > 0 && <Badge color={G.yellow}>{f.trimiteri_lacat_expirat} blocate (lacăt expirat)</Badge>}
        {Number(f.trimiteri_in_curs) > 0 && <Badge color={G.blue}>{f.trimiteri_in_curs} în curs</Badge>}
        {Number(f.mesaje_neprelucrate) > 0 && <Badge color={G.blue}>{f.mesaje_neprelucrate} mesaje primite neprelucrate</Badge>}
        {golActiv(f) && <Badge color={G.yellow}>Gol la colectare</Badge>}
        {f.contact_activ === false && <Badge color={G.muted}>Contact dezactivat</Badge>}
      </div>
      <span style={S.small}>Termen: {fmtMoment(f.termen_revenire)}</span>
    </div>
    {f.intrebare_deschisa && <p style={S.text}><strong>Ce așteptăm:</strong> {f.intrebare_deschisa} <span style={S.small}>(întrebat {fmtMoment(f.intrebare_la)})</span></p>}
    {f.promisiuni && <p style={S.text}><strong>Ce am promis:</strong> {f.promisiuni}</p>}
    <div style={S.small}>Ultimul trimis: {fmtMoment(f.ultimul_trimis_la)} · ultimul primit: {fmtMoment(f.ultimul_primit_la)} · colectare reușită: {fmtMoment(f.colectare_reusita_la)}{golActiv(f) ? ` · gol semnalat: ${fmtMoment(f.colectare_gol_la)}` : ''}</div>
    <button type="button" style={{ ...S.button, color: G.blue, border: 'none', background: 'transparent', padding: '6px 0', minHeight: 32 }} aria-expanded={deschis} onClick={() => setDeschis(v => !v)}>{deschis ? 'Închide detaliile' : 'Acord și decizii'}</button>
    {deschis && <div style={{ marginTop: 6, padding: 12, borderRadius: 7, background: G.bg }}>
      <p style={S.text}><strong>Acordul aplicabil:</strong> {f.acord_text || <span style={S.small}>nenotat</span>}{f.acord_referinta ? <span style={S.small}> · referință: {f.acord_referinta}</span> : null}</p>
      <p style={S.text}><strong>Rezumatul deciziilor:</strong> {f.rezumat_decizii || <span style={S.small}>gol</span>}</p>
      <p style={{ ...S.small, margin: 0 }}>Deschis {fmtMoment(f.creat_la)} · actualizat {fmtMoment(f.actualizat_la)}{f.inchis_la ? ` · închis ${fmtMoment(f.inchis_la)}` : ''}{f.continut_sters_la ? ` · conținutul mesajelor șters la ${fmtMoment(f.continut_sters_la)} (retenție)` : ''}</p>
    </div>}
  </article>
}

// Rândul doar adună alegerea (stare + notă); acțiunea o execută controlerul PĂRINTELUI (creeazaControlerRezolvari), care supraviețuiește reîncărcării listei:
// rezultatul (mesaj + recitire) nu se pierde dacă rândul e demontat între timp (L24 / L05). `busy` vine din părinte (mulțimea acțiunilor în curs).
function TrimitereIncerta({ t, eticheta, tema, busy, onRezolva }) {
  const [deschis, setDeschis] = useState(false)
  const [stare, setStare] = useState('')
  const [nota, setNota] = useState('')
  const trimite = () => { if (!busy) onRezolva({ id: t.id, eticheta, stare, nota }) }
  return <article style={{ padding: '12px 14px', borderTop: `1px solid ${G.border}` }}>
    <div style={{ ...S.row, justifyContent: 'space-between' }}>
      <div style={S.row}><Badge color={G.red}>Incertă</Badge><strong style={{ fontSize: 14 }}>{eticheta}</strong>{tema && <span style={S.small}>· {tema}</span>}<Badge color={G.muted}>{CONTURI_WA[t.cont] || t.cont}</Badge></div>
      <span style={S.small}>{fmtMoment(t.actualizat_la)}</span>
    </div>
    {t.text && <p style={{ ...S.text, color: G.muted }}>„{t.text.length > 300 ? t.text.slice(0, 300) + '…' : t.text}”</p>}
    {t.rezultat && <div style={S.small}>Ce a raportat scriptul: {t.rezultat}</div>}
    {!deschis && <button type="button" style={{ ...S.button, marginTop: 8 }} onClick={() => setDeschis(true)}>Am verificat conversația — rezolv</button>}
    {deschis && <div style={{ marginTop: 8, padding: 12, borderRadius: 7, background: G.bg }}>
      <p style={{ ...S.small, marginTop: 0 }}>Verifică întâi conversația în WhatsApp. Nu se retrimite nimic de aici.</p>
      <div role="radiogroup" aria-label="Ce ai constatat" style={S.row}>
        {[['sent', 'Mesajul a ajuns (trimis)'], ['failed', 'Mesajul NU a plecat (netrimis)']].map(([k, l]) =>
          <label key={k} style={{ ...S.row, gap: 6, fontSize: 13 }}><input type="radio" name={`rez-${t.id}`} value={k} checked={stare === k} onChange={() => setStare(k)} disabled={busy} />{l}</label>)}
      </div>
      <textarea aria-label="Ce ai verificat" placeholder="Ce ai verificat (obligatoriu, max. 500)" maxLength={500} value={nota} onChange={e => setNota(e.target.value)} disabled={busy}
        style={{ ...S.button, width: '100%', minHeight: 70, marginTop: 8, cursor: 'text' }} />
      <div style={{ ...S.row, marginTop: 8 }}>
        <button type="button" style={{ ...S.button, color: G.blue, borderColor: G.blue, fontWeight: 600 }} disabled={busy || !stare || !nota.trim()} onClick={trimite}>{busy ? 'Se salvează…' : 'Salvează rezolvarea'}</button>
        <button type="button" style={S.button} disabled={busy} onClick={() => setDeschis(false)}>Renunță</button>
      </div>
    </div>}
  </article>
}

export default function AdministratorWhatsApp({ profile }) {
  const esteOwner = profile?.is_owner === true
  const [fire, setFire] = useState([])
  const [incerte, setIncerte] = useState([])
  const [contacte, setContacte] = useState({})
  const [nume, setNume] = useState({})
  const [stareIncarcare, setStareIncarcare] = useState('idle')   // idle | loading | ok | lipsa | eroare
  const [mesaj, setMesaj] = useState('')
  const [incarcatLa, setIncarcatLa] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [cont, setCont] = useState('all')
  const [doarAtentie, setDoarAtentie] = useState(false)
  const [inchise, setInchise] = useState(false)
  const [cauta, setCauta] = useState('')
  const gen = useRef(0)
  const ctrl = useRef(null)

  const load = useCallback(async () => {
    const g = ++gen.current
    ctrl.current?.abort()
    const ab = new AbortController(); ctrl.current = ab
    // nimic din încărcarea anterioară nu rămâne afișat ca actual (L18 / L24)
    setStareIncarcare('loading'); setMesaj('')
    try {
      const [f, t, c] = await Promise.all([
        toate('v_wa_fire_rezumat', COLOANE_FIRE, ab.signal),
        toate('wa_trimiteri', COLOANE_TRIMITERI, ab.signal, q => q.eq('stare', 'incert')),
        toate('wa_contacte', COLOANE_CONTACTE, ab.signal),
      ])
      const ids = [...new Set([...f.map(x => x.employee_id), ...c.map(x => x.employee_id)].filter(v => v != null))]
      const n = {}
      for (let i = 0; i < ids.length; i += 200) {
        const { data, error } = await supabase.from('employees').select('id,name').in('id', ids.slice(i, i + 200)).abortSignal(ab.signal)
        if (error) throw error
        for (const e of data || []) n[e.id] = e.name
      }
      if (g !== gen.current) return
      setFire(f); setIncerte(t); setContacte(Object.fromEntries(c.map(x => [x.id, x]))); setNume(n)
      setStareIncarcare('ok'); setIncarcatLa(new Date())
    } catch (error) {
      if (g !== gen.current || ab.signal.aborted) return
      setFire([]); setIncerte([]); setContacte({}); setNume({})
      if (lipsaMigrare(error)) { setStareIncarcare('lipsa'); setMesaj('Starea conversațiilor WhatsApp nu e încă instalată în baza de date (migrarea 20270209a).') }
      // mesaj controlat, nu textul brut al serverului (L10)
      else if (error?.code === '42501') { setStareIncarcare('eroare'); setMesaj('Acces refuzat la starea conversațiilor (doar owner-ii o văd). Nimic de mai jos nu e actual.') }
      else { setStareIncarcare('eroare'); setMesaj('Lista nu a putut fi încărcată (rețea sau server). Nimic de mai jos nu e actual; încearcă „Reîmprospătează”.') }
    }
  }, [])

  useEffect(() => {
    if (!esteOwner) return undefined
    load()
    return () => { gen.current++; ctrl.current?.abort() }
  }, [esteOwner, load, reloadKey])

  const filtrate = useMemo(() => filtreazaFire(fire, { cont, doarAtentie, inchise, cauta }, nume), [fire, cont, doarAtentie, inchise, cauta, nume])
  const persoane = useMemo(() => grupeazaPePersoana(filtrate, nume), [filtrate, nume])
  const m = useMemo(() => metrici(fire, incerte), [fire, incerte])
  const firPeId = useMemo(() => Object.fromEntries(fire.map(f => [f.id, f])), [fire])
  const reincarca = useCallback(() => setReloadKey(k => k + 1), [])
  // rezultatele rezolvărilor: UNUL pe acțiune (listă), închise individual — două rezultate sosite în aceeași actualizare nu se acoperă (r2 P1)
  const [rezultate, setRezultate] = useState([])
  const nrRezultat = useRef(0)
  const [inCurs, setInCurs] = useState(() => new Set())
  // controlerul rezolvărilor: unul pe viața paginii; orice rezultat de la server (ok / deja / refuz / necunoscut) → mesaj + recitirea listei din BD
  // (creat în efect: în StrictMode montarea dublă închide primul controler și pornește altul)
  const controler = useRef(null)
  useEffect(() => {
    const c = creeazaControlerRezolvari({
      client: supabase,
      laSchimbare: s => setInCurs(s),
      laRezultat: r => { const cheie = ++nrRezultat.current; setRezultate(rs => [...rs, { ...r, cheie }]); if (r.tip !== 'invalid') setReloadKey(k => k + 1) },
    })
    controler.current = c
    return () => { c.inchide(); if (controler.current === c) controler.current = null }
  }, [])
  const rezolva = useCallback(cerere => { controler.current?.rezolva(cerere) }, [])

  if (!esteOwner) return <div role="alert" style={{ ...S.panel, color: G.yellow }}>Starea conversațiilor WhatsApp e vizibilă doar ownerilor.</div>

  const ok = stareIncarcare === 'ok'
  const eticheta = t => { const c = contacte[t.contact_id]; return c ? `${nume[c.employee_id] || 'Angajat #' + c.employee_id} (${c.eticheta_wa})` : `Contact #${t.contact_id}` }
  return <section aria-label="WhatsApp — starea conversațiilor">
    <div className="admin-metrics" style={{ marginBottom: 14 }}>
      {[['Fire deschise', m.deschise], ['Așteaptă răspuns', m.asteapta], ['Termene depășite', m.termene], ['Trimiteri incerte', m.incerte], ['Conversații cu gol la colectare', m.goluri]].map(([label, value]) =>
        <div key={label} className="admin-metric" style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 10 }}><div style={{ fontSize: 26, fontWeight: 700 }}>{ok ? value : '—'}</div><div className="admin-metric-label" style={S.small}>{label}</div></div>)}
    </div>
    {mesaj && <div role="alert" style={{ ...S.panel, color: stareIncarcare === 'lipsa' ? G.yellow : G.red, marginBottom: 14 }}>{mesaj}</div>}

    {rezultate.map(r => <div key={r.cheie} role="status" style={{ ...S.panel, padding: '10px 14px', marginBottom: 8, color: r.tip === 'ok' ? G.green : r.tip === 'deja' ? G.blue : G.red }}>
      {r.eticheta}: {r.mesaj}
      <button type="button" style={{ ...S.button, border: 'none', background: 'transparent', minHeight: 28, padding: '0 8px' }} aria-label="Închide mesajul" onClick={() => setRezultate(rs => rs.filter(x => x.cheie !== r.cheie))}>✕</button>
    </div>)}
    {ok && incerte.length > 0 && <div style={{ ...S.panel, padding: 0, marginBottom: 16, borderColor: G.red }}>
      <h2 style={{ fontSize: 16, margin: 0, padding: '12px 14px' }}>Trimiteri incerte — de verificat în conversație</h2>
      <p style={{ ...S.small, margin: 0, padding: '0 14px 10px' }}>S-a apăsat trimite, dar confirmarea n-a venit. Nu se retrimit automat: verifică în WhatsApp dacă mesajul a ajuns, apoi notează aici.</p>
      {incerte.map(t => <TrimitereIncerta key={t.id} t={t} eticheta={eticheta(t)} tema={firPeId[t.fir_id]?.tema} busy={inCurs.has(t.id)} onRezolva={rezolva} />)}
    </div>}

    <div className="admin-toolbar">
      <div style={S.row}>
        <select aria-label="Contul" value={cont} onChange={e => setCont(e.target.value)} style={S.button}><option value="all">Ambele conturi</option>{Object.entries(CONTURI_WA).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <label style={{ ...S.row, gap: 6, fontSize: 13 }}><input type="checkbox" checked={doarAtentie} onChange={e => setDoarAtentie(e.target.checked)} />Doar ce cere atenție</label>
        <label style={{ ...S.row, gap: 6, fontSize: 13 }}><input type="checkbox" checked={inchise} onChange={e => setInchise(e.target.checked)} />Arată și firele închise</label>
        <input type="search" aria-label="Caută" placeholder="Caută (persoană, temă, întrebare…)" value={cauta} onChange={e => setCauta(e.target.value)} style={{ ...S.button, minWidth: 'min(100%, 240px)', cursor: 'text' }} />
      </div>
      <button type="button" style={S.button} disabled={stareIncarcare === 'loading'} onClick={reincarca}>{stareIncarcare === 'loading' ? 'Se încarcă…' : '↻ Reîmprospătează'}</button>
    </div>
    <div style={{ ...S.small, marginBottom: 10 }} aria-live="polite">
      {ok ? `${filtrate.length} fire în selecție / ${fire.length} în total · ${persoane.length} persoane · citit la ${fmtMoment(incarcatLa)}` : stareIncarcare === 'loading' ? 'Se încarcă…' : 'Neîncărcat'}
    </div>
    {ok && persoane.map(p => <div key={p.cheie} style={{ ...S.panel, padding: 0, marginBottom: 12, borderColor: p.atentie ? G.yellow : G.border }}>
      <div style={{ ...S.row, justifyContent: 'space-between', padding: '12px 14px' }}>
        <h3 style={{ fontSize: 15, margin: 0 }}>{p.nume}</h3>
        <span style={S.small}>{p.etichete.join(' · ')} · {p.fire.length} {p.fire.length === 1 ? 'fir' : 'fire'}{p.fire.some(cereAtentie) ? ' · cere atenție' : ''}</span>
      </div>
      {p.fire.map(f => <Fir key={f.id} f={f} />)}
    </div>)}
    {ok && !persoane.length && <p style={{ ...S.panel, ...S.small }}>{fire.length ? 'Niciun fir în selecția curentă.' : 'Niciun fir de conversație încă. Firele le deschid sesiunile de lucru când pornesc o discuție pe WhatsApp.'}</p>}
    <p style={{ ...S.small, marginTop: 14 }}>Conținutul mesajelor se păstrează până la închiderea firului + 90 de zile, apoi se șterge; rezumatul deciziilor rămâne. Pagina nu arată numere de telefon și nici textul mesajelor primite.</p>
  </section>
}
