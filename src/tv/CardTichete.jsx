// ════════════════════════════════════════════════════════════════
// CardTichete.jsx — „🚧 Tichete de șantier” în fila „📈 Dashboard” a lucrării (Execuție).
// Deschid: owner-ul, MP-ul, RTE / RTS și șeful de șantier ai lucrării. Văd și comentează: cine are acces la proiect. Închid / modifică / redeschid:
// cine a deschis, responsabilul, MP-ul, owner-ul. Toate le verifică SERVERUL (RPC + RLS, migrarea 20270401a); ecranul doar ascunde butoanele.
// Până la instalarea migrării cardul NU apare (funcția lipsă = ascuns, nu eroare). Merge pe telefon (390 px, fără derulare orizontală).
// L24: fiecare citire are tokenul ei (un răspuns vechi e ignorat după schimbarea proiectului / tichetului). L04 / L05: cheia unei deschideri /
// unui comentariu / unui fișier se păstrează până la un rezultat sigur; „nu știm dacă s-a salvat” = se retrimite IDENTIC (nu se dublează).
// ════════════════════════════════════════════════════════════════
import { useState, useEffect, useRef, useCallback } from 'react'
import { comprima } from '../lib/pozeIncarcare.js'
import {
  TIPURI, ETICHETA_TIP, ETICHETA_STARE, ETICHETA_URGENTA, ETICHETA_ROL, FORMULAR_GOL, valideazaFormular, cerereDeschidere, cerereModificare,
  formularDinTichet, uuidNou, citesteLista, citesteDetalii, deschide, modifica, inchide, redeschide, comenteaza, urcaSiAtaseaza, linkAtasament,
  imparteLista, stareTermen, textIstoric, diferenteTichet, cerereDejaAplicata, numeCamp, valoareCamp, acelasi,
} from './tichete.js'

// #1569 r1 (P3): un răspuns întârziat (scriere / citire) NU mai atinge ecranul după schimbarea lucrării, închiderea tichetului sau a cardului.
// `sesiune()` = tokenul lucrării curente (obiect nou la fiecare schimbare de proiect și la demontare, ținut de CardTichete); fiecare componentă
// are și tokenul ei de montare. garda() se ia ÎNAINTEA unui await; funcția întoarsă spune dacă, după await, ambele tokenuri sunt aceleași
// (altfel: niciun setState, niciun callback către părinte, nicio citire nouă).
function useGarda(sesiune) {
  const viu = useRef(null)
  useEffect(() => { const t = {}; viu.current = t; return () => { if (viu.current === t) viu.current = null } }, [])
  return useCallback(() => {
    const s = sesiune(), v = viu.current
    return () => v !== null && viu.current === v && sesiune() === s
  }, [sesiune])
}

const G = {
  surface: '#161B22', card: '#1C2128', card2: '#21262D', text: '#E6EDF3', muted: '#8B949E', dim: '#6E7681', border: '#30363D',
  blue: '#58A6FF', green: '#2EA043', yellow: '#D29922', orange: '#F0883E', red: '#F85149',
}
const S = {
  card: { background: G.surface, border: `1px solid ${G.border}`, borderRadius: 10, padding: '12px 14px', minWidth: 0, boxSizing: 'border-box', gridColumn: '1 / -1' },
  titlu: { fontSize: 14, fontWeight: 700, marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  mic: { fontSize: 12, color: G.muted },
  st: { minWidth: 0, overflowWrap: 'anywhere' },
  btn: { background: G.card2, color: G.text, border: `1px solid ${G.border}`, borderRadius: 8, padding: '6px 12px', fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap' },
  btnMic: { background: G.card2, color: G.text, border: `1px solid ${G.border}`, borderRadius: 8, padding: '3px 10px', fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap' },
  input: { width: '100%', boxSizing: 'border-box', background: G.card, color: G.text, border: `1px solid ${G.border}`, borderRadius: 6, padding: '6px 8px', fontSize: 13, fontFamily: 'inherit' },
  eticheta: { fontSize: 12, color: G.muted, marginBottom: 3, display: 'block' },
  camp: { flex: '1 1 180px', minWidth: 0 },
  rand: { padding: '8px 0', borderBottom: `1px solid ${G.border}`, fontSize: 13, minWidth: 0 },
  panou: { background: G.card, border: `1px solid ${G.border}`, borderRadius: 8, padding: 10, marginTop: 8, minWidth: 0 },
}
const fmtZi = z => (z ? `${String(z).slice(8, 10)}.${String(z).slice(5, 7)}.${String(z).slice(0, 4)}` : '—')
const fmtMoment = ts => (ts ? new Date(ts).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—')
const CUL_STARE = { deschis: G.yellow, in_lucru: G.blue, inchis: G.green }
const MESAJ_REIA = 'Apasă „Trimite din nou”: se retrimite exact aceeași cerere și nu se dublează.'

function Mesaj({ m }) {
  if (!m) return null
  const cul = m.tip === 'ok' ? G.green : m.tip === 'necunoscut' ? G.yellow : G.red
  return <div data-mesaj-tichet={m.tip} style={{ fontSize: 12, color: cul, marginTop: 6, ...S.st }}>{m.text}</div>
}
const mesajDin = (r, ok) => (r.stare === 'ok' ? { tip: 'ok', text: ok } : r.stare === 'necunoscut' ? { tip: 'necunoscut', text: `${r.mesaj} ${MESAJ_REIA}` }
  : { tip: 'refuz', text: r.mesaj || 'Cererea a fost refuzată.' })

// Angajații activi (responsabil) și tronsoanele lucrării, citite o dată, la prima deschidere a unui formular
function useOptiuni(client, proiectId, activ) {
  const [o, setO] = useState({ pentru: null, angajati: null, tronsoane: null, eroare: null })
  useEffect(() => {
    if (!activ || !client || o.pentru === proiectId) return undefined
    let viu = true
    ;(async () => {
      try {
        const [a, t] = await Promise.all([
          client.from('employees').select('id, name').eq('active', true).order('name'),
          client.from('executie_tronsoane').select('id, cod').eq('proiect_id', proiectId).order('id'),
        ])
        if (!viu) return
        if (a.error || t.error) throw a.error || t.error
        // L23: o listă care atinge plafonul serverului nu se arată tăiată
        if ((a.data || []).length >= 1000 || (t.data || []).length >= 1000) throw new Error('listă prea lungă')
        setO({ pentru: proiectId, angajati: a.data || [], tronsoane: t.data || [], eroare: null })
      } catch (e) { if (viu) setO({ pentru: proiectId, angajati: [], tronsoane: [], eroare: 'Lista de responsabili / tronsoane nu s-a putut citi.' }) }
    })()
    return () => { viu = false }
  }, [activ, client, proiectId, o.pentru])
  return o.pentru === proiectId ? o : { angajati: null, tronsoane: null, eroare: null }
}

// Formularul comun (deschidere / modificare). `blocat` = după un „nu știm”: câmpurile nu se mai schimbă până la retrimiterea identică.
function Formular({ f, setF, erori, optiuni, blocat }) {
  const sch = k => e => setF(x => ({ ...x, [k]: e.target.value }))
  const eroare = k => (erori?.[k] ? <div style={{ fontSize: 12, color: G.red, marginTop: 2 }}>{erori[k]}</div> : null)
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
      <label style={S.camp}><span style={S.eticheta}>Tip</span>
        <select data-camp="tip" value={f.tip} onChange={sch('tip')} disabled={blocat} style={S.input}>
          <option value="">— alege —</option>{TIPURI.map(([k, et]) => <option key={k} value={k}>{et}</option>)}
        </select>{eroare('tip')}</label>
      <label style={S.camp}><span style={S.eticheta}>Urgență</span>
        <select data-camp="urgenta" value={f.urgenta} onChange={sch('urgenta')} disabled={blocat} style={S.input}>
          <option value="normala">Normală</option><option value="urgenta">Urgentă</option>
        </select>{eroare('urgenta')}</label>
      <label style={{ ...S.camp, flexBasis: '100%' }}><span style={S.eticheta}>Titlu (un rând)</span>
        <input data-camp="titlu" value={f.titlu} onChange={sch('titlu')} disabled={blocat} maxLength={200} style={S.input} />{eroare('titlu')}</label>
      <label style={{ ...S.camp, flexBasis: '100%' }}><span style={S.eticheta}>Descriere (opțional)</span>
        <textarea data-camp="descriere" value={f.descriere} onChange={sch('descriere')} disabled={blocat} rows={3} style={{ ...S.input, resize: 'vertical' }} />{eroare('descriere')}</label>
      <label style={S.camp}><span style={S.eticheta}>Termen (opțional)</span>
        <input data-camp="termen" type="date" value={f.termen} onChange={sch('termen')} disabled={blocat} style={S.input} />{eroare('termen')}</label>
      <label style={S.camp}><span style={S.eticheta}>Responsabil (opțional)</span>
        <select data-camp="responsabil" value={String(f.responsabil_employee_id ?? '')} onChange={sch('responsabil_employee_id')} disabled={blocat || !optiuni.angajati} style={S.input}>
          <option value="">{optiuni.angajati ? '— nimeni —' : 'Se încarcă…'}</option>
          {(optiuni.angajati || []).map(a => <option key={a.id} value={String(a.id)}>{a.name}</option>)}
        </select>{eroare('responsabil_employee_id')}</label>
      <label style={S.camp}><span style={S.eticheta}>Tronson (opțional)</span>
        <select data-camp="tronson" value={String(f.tronson_id ?? '')} onChange={sch('tronson_id')} disabled={blocat || !optiuni.tronsoane} style={S.input}>
          <option value="">{optiuni.tronsoane ? '— toată lucrarea —' : 'Se încarcă…'}</option>
          {(optiuni.tronsoane || []).map(t => <option key={t.id} value={String(t.id)}>{t.cod}</option>)}
        </select>{eroare('tronson_id')}</label>
      {optiuni.eroare && <div style={{ fontSize: 12, color: G.yellow, flexBasis: '100%' }}>⚠ {optiuni.eroare}</div>}
    </div>
  )
}

// ---- Tichet nou ----
function TichetNou({ client, proiectId, optiuni, sesiune, onGata, onRenunta }) {
  const [f, setF] = useState(FORMULAR_GOL)
  const [erori, setErori] = useState(null)
  const [st, setSt] = useState({ trimite: false, blocat: false, mesaj: null })
  const cerereRef = useRef(null)      // { cheie, cerere }: păstrată de la primul „trimite” până la un rezultat sigur
  const garda = useGarda(sesiune)
  const trimite = async () => {
    if (st.trimite) return
    let c = cerereRef.current
    if (!c) {
      const v = valideazaFormular(f)
      setErori(v.erori)
      if (!v.ok) return
      c = { cheie: uuidNou(), cerere: cerereDeschidere(proiectId, v.date) }
      cerereRef.current = c
    }
    setSt(s => ({ ...s, trimite: true, mesaj: null }))
    const e = garda()
    const r = await deschide(client, c.cheie, c.cerere)
    if (!e()) return     // alt proiect / formular închis între timp: răspunsul nu mai are unde ajunge
    if (r.stare === 'ok') { cerereRef.current = null; setSt({ trimite: false, blocat: false, mesaj: null }); onGata(r.date?.id ?? null); return }
    if (r.stare === 'necunoscut') { setSt({ trimite: false, blocat: true, mesaj: mesajDin(r) }); return }
    // după un „nu știm”, un refuz la retrimitere NU dovedește că prima cerere n-a ajuns (ex. dreptul retras între timp): cererea rămâne
    // aceeași, iar omul verifică lista
    if (st.blocat) { setSt({ trimite: false, blocat: true, mesaj: { tip: 'refuz', text: `${r.mesaj || 'Cererea a fost refuzată.'} Verifică în listă dacă tichetul a fost deschis la prima încercare.` } }); return }
    // refuz sigur (nimic scris): formularul se poate corecta; o cerere nouă primește cheie nouă
    cerereRef.current = null
    setSt({ trimite: false, blocat: false, mesaj: mesajDin(r) })
  }
  return (
    <div data-tichet-nou="1" style={S.panou}>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Tichet nou</div>
      <Formular f={f} setF={setF} erori={erori} optiuni={optiuni} blocat={st.blocat || st.trimite} />
      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <button type="button" data-trimite-tichet="1" onClick={trimite} disabled={st.trimite} style={{ ...S.btn, borderColor: G.blue, color: G.blue }}>
          {st.trimite ? 'Se trimite…' : st.blocat ? 'Trimite din nou' : 'Deschide tichetul'}</button>
        <button type="button" onClick={onRenunta} disabled={st.trimite} style={S.btn}>{st.blocat ? 'Închide (verific în listă)' : 'Renunță'}</button>
      </div>
      <Mesaj m={st.mesaj} />
    </div>
  )
}

// ---- Un fișier (poză / dovadă): comprimat, urcat pe calea lui, înregistrat; aceeași cheie la reluare ----
function IncarcaFisier({ client, proiectId, tichetId, rol, eticheta, sesiune, onGata }) {
  const [st, setSt] = useState({ lucreaza: false, mesaj: null, reia: false })
  const intentie = useRef(null)      // { uuid, blob, ext, nume }
  const inputRef = useRef(null)
  const garda = useGarda(sesiune)
  const ruleaza = async () => {
    const x = intentie.current
    if (!x) return
    const reluare = st.reia
    setSt({ lucreaza: true, mesaj: null, reia: false })
    const e = garda()
    const r = await urcaSiAtaseaza(client, { proiectId, tichetId, uuid: x.uuid, blob: x.blob, ext: x.ext, numeFisier: x.nume, rol })
    if (!e()) return
    if (r.stare === 'ok') { intentie.current = null; setSt({ lucreaza: false, mesaj: { tip: 'ok', text: 'Fișierul a fost atașat.' }, reia: false }); onGata(); return }
    if (r.stare === 'necunoscut') { setSt({ lucreaza: false, mesaj: mesajDin(r), reia: true }); return }
    // refuz după un „nu știm”: nu dovedește că prima încercare n-a ajuns → aceeași cerere rămâne pentru retrimitere
    if (reluare) { setSt({ lucreaza: false, mesaj: { tip: 'refuz', text: `${r.mesaj || 'Cererea a fost refuzată.'} Verifică lista de fișiere.` }, reia: true }); onGata(); return }
    intentie.current = null
    setSt({ lucreaza: false, mesaj: mesajDin(r), reia: false })
  }
  const alege = async ev => {
    const file = ev.target.files?.[0]
    ev.target.value = ''
    if (!file) return
    const e = garda()
    try {
      const pdf = file.type === 'application/pdf'
      if (!pdf && !file.type?.startsWith('image/')) throw new Error('Se pot atașa doar poze sau PDF.')
      const blob = pdf ? file : await comprima(file)
      if (!e()) return
      intentie.current = { uuid: uuidNou(), blob, ext: pdf ? 'pdf' : 'jpg', nume: file.name || (pdf ? 'document.pdf' : 'poza.jpg') }
    } catch (err) { if (e()) setSt({ lucreaza: false, mesaj: { tip: 'refuz', text: err?.message || 'Fișierul nu poate fi citit.' }, reia: false }); return }
    await ruleaza()
  }
  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', minWidth: 0 }}>
      <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
        <input ref={inputRef} type="file" accept="image/*,application/pdf" onChange={alege} style={{ display: 'none' }} data-fisier={rol} />
        <button type="button" data-incarca={rol} disabled={st.lucreaza} onClick={() => (st.reia ? ruleaza() : inputRef.current?.click())} style={S.btnMic}>
          {st.lucreaza ? 'Se încarcă…' : st.reia ? 'Trimite din nou' : eticheta}</button>
      </span>
      <Mesaj m={st.mesaj} />
    </span>
  )
}

// ---- Detaliile unui tichet (citite la deschidere, cu tokenul lor) ----
function DetaliiTichet({ client, proiectId, tichetId, azi, optiuni, sesiune, cereOptiuni, onSchimbat }) {
  const [d, setD] = useState({ pentru: null, r: null })
  const [panou, setPanou] = useState(null)              // null | 'modifica' | 'inchide' | 'redeschide'
  const [text, setText] = useState('')                   // explicația / motivul
  const [f, setF] = useState(null)
  // #1569 r1 (P2): BAZA formularului = tichetul citit când s-a deschis „Modifică” (cu versiunea lui). Se trimit DOAR câmpurile schimbate de om
  // față de bază, pe versiunea bazei; o recitire a tichetului (comentariu, fișier, alt om) NU mută baza. La conflict: ce s-a schimbat între
  // timp + confirmare explicită (abia atunci baza devine tichetul nou, iar câmpurile editate de om rămân ale lui).
  const [baza, setBaza] = useState(null)
  const [conflict, setConflict] = useState(null)         // null | { nou, schimbate, cerere }
  const [erori, setErori] = useState(null)
  const [act, setAct] = useState({ lucreaza: false, mesaj: null })
  const [comentariu, setComentariu] = useState('')
  const com = useRef(null)                                // { cheie, text } până la un rezultat sigur
  const [comSt, setComSt] = useState({ lucreaza: false, mesaj: null, blocat: false })
  const [istoricDeschis, setIstoricDeschis] = useState(false)
  const gen = useRef(0)
  const garda = useGarda(sesiune)

  // întoarce răspunsul DOAR dacă e încă cel curent (altfel null: a venit între timp o citire mai nouă / alt tichet / demontare)
  const incarca = useCallback(async () => {
    const g = ++gen.current
    const r = await citesteDetalii(client, tichetId)
    if (g !== gen.current) return null
    setD({ pentru: tichetId, r })
    return r
  }, [client, tichetId])
  useEffect(() => { incarca(); return () => { gen.current++ } }, [incarca])

  if (d.pentru !== tichetId || !d.r) return <div style={{ ...S.mic, padding: '6px 0' }}>Se încarcă tichetul…</div>
  if (d.r.stare !== 'ok') return <div style={{ fontSize: 12, color: G.yellow, padding: '6px 0' }}>⚠ {d.r.mesaj || 'Tichetul nu s-a putut citi.'} <button type="button" onClick={incarca} style={S.btnMic}>↻</button></div>
  const x = d.r.date, t = x.tichet
  const inchis = t.stare === 'inchis'
  // după o scriere (e = garda luată înaintea ei): nimic dacă între timp s-a schimbat lucrarea / s-a închis tichetul / cardul
  const dupaScriere = async (e, r, ok) => {
    if (!e()) return
    setAct({ lucreaza: false, mesaj: r.stare === 'necunoscut' ? { tip: 'necunoscut', text: `${r.mesaj} Se recitește tichetul: verifică starea de mai jos.` } : mesajDin(r, ok) })
    // CAS pe versiune: după orice rezultat se recitește (o reluare nu poate scrie de două ori: versiunea s-a mișcat)
    if (r.stare === 'ok') { setPanou(null); setText(''); setBaza(null); setConflict(null) }
    await incarca()
    if (e()) onSchimbat()
  }
  const scrie = async (fa, ok) => { const e = garda(); setAct({ lucreaza: true, mesaj: null }); await dupaScriere(e, await fa(), ok) }
  const schimbaStare = nou => scrie(() => modifica(client, t.id, t.versiune, { stare: nou }), 'Starea a fost schimbată.')
  const deschideModificare = () => { cereOptiuni(); setBaza(t); setConflict(null); setF(formularDinTichet(t)); setErori(null); setAct({ lucreaza: false, mesaj: null }); setPanou('modifica') }
  const inchidePanou = () => { setPanou(null); setBaza(null); setConflict(null) }
  // salvarea pe o bază dată (formularul f sau, după confirmarea unui conflict, formularul refăcut pe tichetul nou)
  const salveazaPe = async (b, formular) => {
    const v = valideazaFormular(formular)
    setErori(v.erori)
    if (!v.ok) return
    const cerere = cerereModificare(b, v.date)
    if (!Object.keys(cerere).length) { setAct({ lucreaza: false, mesaj: { tip: 'ok', text: 'Nimic schimbat.' } }); inchidePanou(); return }
    const e = garda()
    setAct({ lucreaza: true, mesaj: null })
    const r = await modifica(client, t.id, b.versiune, cerere)
    if (!e()) return
    if (r.stare !== 'refuz' || r.cod !== 'TICHET_VERSIUNE') { await dupaScriere(e, r, 'Tichetul a fost modificat.'); return }
    // conflict: tichetul s-a schimbat de la deschiderea formularului → recitire + ce s-a schimbat; NIMIC nu se retrimite fără confirmare
    const rr = await incarca()
    if (!e()) return
    const nou = rr?.stare === 'ok' ? rr.date?.tichet : null
    if (!nou) { setAct({ lucreaza: false, mesaj: { tip: 'refuz', text: 'Tichetul a fost schimbat între timp și nu s-a putut reciti. Apasă din nou „Salvează”.' } }); return }
    if (cerereDejaAplicata(cerere, b, nou)) {   // ex. după un „nu știm”: modificarea mea ajunsese deja
      setAct({ lucreaza: false, mesaj: { tip: 'ok', text: 'Modificarea ta era deja salvată.' } }); inchidePanou(); onSchimbat(); return
    }
    setConflict({ nou, schimbate: diferenteTichet(b, nou), cerere })
    setAct({ lucreaza: false, mesaj: null })
    onSchimbat()
  }
  const salveazaModificare = () => salveazaPe(baza, f)
  // confirmarea explicită: baza devine tichetul nou; câmpurile editate de om (cererea refuzată) rămân ale lui, restul vin din tichetul nou
  const confirmaConflict = () => {
    const { nou, cerere } = conflict
    const fNou = { ...formularDinTichet(nou) }
    for (const k of Object.keys(cerere)) fNou[k] = f[k]
    setBaza(nou); setF(fNou); setConflict(null)
    salveazaPe(nou, fNou)
  }
  const confirmaInchidere = () => scrie(() => inchide(client, t.id, t.versiune, text), 'Tichetul a fost închis.')
  const confirmaRedeschidere = () => scrie(() => redeschide(client, t.id, t.versiune, text), 'Tichetul a fost redeschis.')
  const trimiteComentariu = async () => {
    if (comSt.lucreaza) return
    if (!com.current) {
      if (!comentariu.trim()) return
      com.current = { cheie: uuidNou(), text: comentariu }
    }
    setComSt(s => ({ ...s, lucreaza: true, mesaj: null }))
    const e = garda()
    const r = await comenteaza(client, t.id, com.current.cheie, com.current.text)
    if (!e()) return
    if (r.stare === 'ok') { com.current = null; setComentariu(''); setComSt({ lucreaza: false, mesaj: null, blocat: false }); incarca(); onSchimbat(); return }
    if (r.stare === 'necunoscut') { setComSt({ lucreaza: false, mesaj: mesajDin(r), blocat: true }); return }
    if (comSt.blocat) { setComSt({ lucreaza: false, mesaj: { tip: 'refuz', text: `${r.mesaj || 'Cererea a fost refuzată.'} Verifică lista: comentariul poate să fi ajuns la prima încercare.` }, blocat: true }); return }
    com.current = null
    setComSt({ lucreaza: false, mesaj: mesajDin(r), blocat: false })
  }
  const deschideFisier = async a => {
    const w = typeof window !== 'undefined' ? window.open('about:blank', '_blank') : null
    const e = garda()
    try {
      const url = await linkAtasament(client, a.cale)
      if (!e()) { if (w) w.close(); return }
      if (w) { w.opener = null; w.location.href = url } else window.location.assign(url)
    } catch (err) { if (w) w.close(); if (e()) setAct({ lucreaza: false, mesaj: { tip: 'refuz', text: err?.message || 'Fișierul nu se poate deschide.' } }) }
  }
  // valoarea pusă de om în formular, în cuvinte (responsabilul / tronsonul din listele formularului)
  const valoareFormular = (k, v) => {
    if (k === 'responsabil_employee_id') return v === '' || v == null ? '—' : ((optiuni.angajati || []).find(a => String(a.id) === String(v))?.name || `#${v}`)
    if (k === 'tronson_id') return v === '' || v == null ? 'toată lucrarea' : ((optiuni.tronsoane || []).find(a => String(a.id) === String(v))?.cod || `#${v}`)
    return valoareCamp(k, { [k]: v })
  }
  const termen = stareTermen(t.termen, azi)
  return (
    <div data-detalii-tichet={t.id} style={S.panou}>
      <div style={{ fontSize: 12, color: G.muted, display: 'flex', gap: 8, flexWrap: 'wrap', ...S.st }}>
        <span>{ETICHETA_TIP[t.tip] || t.tip}</span>·<span style={{ color: t.urgenta === 'urgenta' ? G.red : G.muted }}>{ETICHETA_URGENTA[t.urgenta]}</span>
        {t.tronson_cod && <>·<span>tronson {t.tronson_cod}</span></>}
        ·<span style={{ color: termen ? G.red : G.muted }}>termen {fmtZi(t.termen)}{termen === 'depasit' ? ' (depășit)' : termen === 'azi' ? ' (azi)' : ''}</span>
        ·<span>responsabil: {t.responsabil_nume || '—'}</span>
      </div>
      <div style={{ ...S.mic, marginTop: 4 }}>Deschis de {t.deschis_de_nume || '—'} la {fmtMoment(t.deschis_la)}{t.nr_redeschideri ? ` · redeschis de ${t.nr_redeschideri} ori` : ''}</div>
      {t.descriere && <div style={{ fontSize: 13, whiteSpace: 'pre-line', marginTop: 8, ...S.st }}>{t.descriere}</div>}
      {inchis && <div data-inchidere="1" style={{ fontSize: 13, marginTop: 8, color: G.green, ...S.st }}>Închis de {t.inchis_de_nume || '—'} la {fmtMoment(t.inchis_la)}
        {t.inchidere_explicatie ? <div style={{ color: G.text, whiteSpace: 'pre-line' }}>{t.inchidere_explicatie}</div> : null}
        {t.inchidere_dovezi ? <div style={S.mic}>{t.inchidere_dovezi} {t.inchidere_dovezi === 1 ? 'dovadă atașată' : 'dovezi atașate'}</div> : null}</div>}
      {!inchis && t.redeschidere_motiv && <div style={{ fontSize: 12, color: G.yellow, marginTop: 6, ...S.st }}>Motivul ultimei redeschideri: {t.redeschidere_motiv}</div>}

      {t.poate_gestiona && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
          {!inchis && t.stare === 'deschis' && <button type="button" data-actiune="in_lucru" disabled={act.lucreaza} onClick={() => schimbaStare('in_lucru')} style={S.btnMic}>▶ În lucru</button>}
          {!inchis && t.stare === 'in_lucru' && <button type="button" data-actiune="deschis" disabled={act.lucreaza} onClick={() => schimbaStare('deschis')} style={S.btnMic}>↩ Înapoi la deschis</button>}
          {!inchis && <button type="button" data-actiune="modifica" disabled={act.lucreaza} onClick={deschideModificare} style={S.btnMic}>✎ Modifică</button>}
          {!inchis && <button type="button" data-actiune="inchide" disabled={act.lucreaza} onClick={() => { setText(''); setPanou('inchide') }} style={{ ...S.btnMic, borderColor: G.green, color: G.green }}>✓ Închide</button>}
          {inchis && <button type="button" data-actiune="redeschide" disabled={act.lucreaza} onClick={() => { setText(''); setPanou('redeschide') }} style={S.btnMic}>↺ Redeschide</button>}
        </div>
      )}
      {panou === 'modifica' && f && baza && (
        <div style={S.panou}>
          <Formular f={f} setF={setF} erori={erori} optiuni={optiuni} blocat={act.lucreaza || !!conflict} />
          {conflict ? (
            <div data-conflict="1" style={{ ...S.panou, borderColor: G.yellow }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: G.yellow }}>Altcineva a schimbat tichetul cât îl modificai tu. Nu s-a salvat nimic.</div>
              <div style={{ ...S.mic, marginTop: 6 }}>Între timp s-a schimbat:</div>
              {conflict.schimbate.length ? conflict.schimbate.map(k => (
                <div key={k} data-conflict-camp={k} style={{ fontSize: 12, ...S.st }}>
                  • {numeCamp(k)}: {valoareCamp(k, baza)} → {valoareCamp(k, conflict.nou)}
                  {Object.hasOwn(conflict.cerere, k) && <b style={{ color: G.orange }}> (ai schimbat și tu: {valoareFormular(k, f[k])})</b>}
                </div>
              )) : <div style={{ fontSize: 12 }}>• alte detalii ale tichetului (câmpurile din formular au rămas la fel)</div>}
              <div style={{ ...S.mic, marginTop: 6 }}>Modificările tale:</div>
              {Object.keys(conflict.cerere).map(k => (
                <div key={k} data-conflict-al-meu={k} style={{ fontSize: 12, ...S.st }}>• {numeCamp(k)}: {valoareFormular(k, f[k])}{acelasi(conflict.nou[k], conflict.cerere[k]) ? ' (deja la fel pe tichet)' : ''}</div>
              ))}
              <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                <button type="button" data-confirma-conflict="1" disabled={act.lucreaza} onClick={confirmaConflict} style={{ ...S.btnMic, borderColor: G.blue, color: G.blue }}>Salvează doar modificările mele peste versiunea nouă</button>
                <button type="button" data-renunta-conflict="1" disabled={act.lucreaza} onClick={inchidePanou} style={S.btnMic}>Renunț la modificările mele</button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <button type="button" data-salveaza="1" disabled={act.lucreaza} onClick={salveazaModificare} style={{ ...S.btnMic, borderColor: G.blue, color: G.blue }}>Salvează</button>
              <button type="button" disabled={act.lucreaza} onClick={inchidePanou} style={S.btnMic}>Renunță</button>
            </div>
          )}
        </div>
      )}
      {panou === 'inchide' && (
        <div data-panou-inchidere="1" style={S.panou}>
          <div style={S.eticheta}>Pentru închidere: scrie ce s-a rezolvat SAU atașează o poză de dovadă (cel puțin una din ele).</div>
          <textarea data-camp="explicatie" value={text} onChange={e => setText(e.target.value)} rows={3} disabled={act.lucreaza} style={{ ...S.input, resize: 'vertical' }} />
          <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <IncarcaFisier client={client} proiectId={proiectId} tichetId={t.id} rol="dovada" eticheta="📷 Atașează dovadă" sesiune={sesiune} onGata={() => { incarca(); onSchimbat() }} />
            <button type="button" data-confirma-inchidere="1" disabled={act.lucreaza} onClick={confirmaInchidere} style={{ ...S.btnMic, borderColor: G.green, color: G.green }}>Închide tichetul</button>
            <button type="button" disabled={act.lucreaza} onClick={() => setPanou(null)} style={S.btnMic}>Renunță</button>
          </div>
        </div>
      )}
      {panou === 'redeschide' && (
        <div data-panou-redeschidere="1" style={S.panou}>
          <div style={S.eticheta}>Motivul redeschiderii (obligatoriu)</div>
          <textarea data-camp="motiv" value={text} onChange={e => setText(e.target.value)} rows={2} disabled={act.lucreaza} style={{ ...S.input, resize: 'vertical' }} />
          <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <button type="button" data-confirma-redeschidere="1" disabled={act.lucreaza} onClick={confirmaRedeschidere} style={S.btnMic}>Redeschide</button>
            <button type="button" disabled={act.lucreaza} onClick={() => setPanou(null)} style={S.btnMic}>Renunță</button>
          </div>
        </div>
      )}
      <Mesaj m={act.mesaj} />

      <div style={{ fontSize: 13, fontWeight: 700, margin: '12px 0 4px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        Poze și documente ({x.atasamente_total})
        <IncarcaFisier client={client} proiectId={proiectId} tichetId={t.id} rol="poza" eticheta="📎 Adaugă poză / PDF" sesiune={sesiune} onGata={() => { incarca(); onSchimbat() }} />
      </div>
      {!x.atasamente.length ? <div style={S.mic}>Niciun fișier.</div> : x.atasamente.map(a => (
        <div key={a.id} data-atasament={a.id} style={{ ...S.rand, display: 'flex', gap: 8, justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <span style={S.st}>{a.tip_mime === 'application/pdf' ? '📄' : '🖼'} {a.nume_fisier} <span style={S.mic}>· {ETICHETA_ROL[a.rol]} · {a.incarcat_de_nume || '—'} · {fmtMoment(a.incarcat_la)}</span></span>
          <button type="button" onClick={() => deschideFisier(a)} style={S.btnMic}>Deschide</button>
        </div>
      ))}
      {x.atasamente_total > x.atasamente.length && <div style={S.mic}>Se arată cele mai noi {x.atasamente.length} din {x.atasamente_total}.</div>}

      <div style={{ fontSize: 13, fontWeight: 700, margin: '12px 0 4px' }}>Comentarii ({x.comentarii_total})</div>
      {x.comentarii.map(c => (
        <div key={c.id} data-comentariu={c.id} style={S.rand}>
          <div style={S.mic}>{c.autor_nume || '—'} · {fmtMoment(c.creat_la)}</div>
          <div style={{ whiteSpace: 'pre-line', ...S.st }}>{c.text}</div>
        </div>
      ))}
      {x.comentarii_total > x.comentarii.length && <div style={S.mic}>Se arată cele mai noi {x.comentarii.length} din {x.comentarii_total}.</div>}
      <textarea data-camp="comentariu" value={comSt.blocat && com.current ? com.current.text : comentariu} onChange={e => setComentariu(e.target.value)}
        disabled={comSt.blocat || comSt.lucreaza} rows={2} placeholder="Scrie un comentariu…" style={{ ...S.input, marginTop: 6, resize: 'vertical' }} />
      <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
        <button type="button" data-trimite-comentariu="1" disabled={comSt.lucreaza} onClick={trimiteComentariu} style={S.btnMic}>{comSt.lucreaza ? 'Se trimite…' : comSt.blocat ? 'Trimite din nou' : 'Trimite comentariul'}</button>
        {comSt.blocat && <button type="button" onClick={() => { com.current = null; setComSt({ lucreaza: false, mesaj: null, blocat: false }); incarca() }} style={S.btnMic}>Renunță (verific lista)</button>}
      </div>
      <Mesaj m={comSt.mesaj} />

      <div style={{ marginTop: 12 }}>
        <button type="button" data-istoric="1" onClick={() => setIstoricDeschis(v => !v)} style={S.btnMic}>{istoricDeschis ? '▾' : '▸'} Istoric ({x.istoric_total})</button>
        {istoricDeschis && x.istoric.map(h => (
          <div key={h.id} data-istoric-rand={h.id} style={{ ...S.rand, fontSize: 12 }}>
            <span style={S.mic}>{fmtMoment(h.la)} · {h.autor_nume || '—'}</span> <span style={S.st}>{textIstoric(h)}</span>
          </div>
        ))}
        {istoricDeschis && x.istoric_total > x.istoric.length && <div style={S.mic}>Se arată cele mai noi {x.istoric.length} din {x.istoric_total}.</div>}
      </div>
    </div>
  )
}

export default function CardTichete({ proiect, client }) {
  const proiectId = proiect?.id ?? null
  const [l, setL] = useState({ pentru: null, r: null })
  const [arataInchise, setArataInchise] = useState(false)
  const [nou, setNou] = useState(false)
  const [deschis, setDeschis] = useState(null)
  const [vreauOptiuni, setVreauOptiuni] = useState(false)
  const gen = useRef(0)
  // tokenul lucrării curente (#1569 r1, P3): obiect nou la fiecare schimbare de proiect / client și la demontare. O funcție `incarca` a
  // proiectului vechi (ținută de un răspuns întârziat) nu mai citește nimic și nu mai mută generația listei curente.
  const sesiune = useRef({ proiect: null })
  const sesiuneCurenta = useCallback(() => sesiune.current, [])
  const optiuni = useOptiuni(client, proiectId, vreauOptiuni)

  const incarca = useCallback(async () => {
    const s = sesiune.current
    if (proiectId == null || !client || s.proiect !== proiectId) return
    const g = ++gen.current
    const r = await citesteLista(client, proiectId)
    if (g === gen.current && sesiune.current === s) setL({ pentru: proiectId, r })
  }, [client, proiectId])
  useEffect(() => {
    sesiune.current = { proiect: proiectId }
    setL({ pentru: null, r: null }); setNou(false); setDeschis(null); incarca()
    return () => { gen.current++; sesiune.current = { proiect: null } }
  }, [incarca, proiectId])

  // a doua verificare, în părinte: callback-ul vine de la lucrarea afișată acum (copiii verifică deja tokenul sesiunii + montarea lor)
  const acelasiProiect = () => sesiune.current.proiect === proiectId && proiectId != null
  const r = l.pentru === proiectId ? l.r : null
  // migrarea neinstalată: cardul nu apare deloc
  if (r?.stare === 'lipsa') return null
  if (!r) return <section data-card="tichete" style={S.card}><div style={S.titlu}>🚧 Tichete de șantier</div><div style={S.mic}>Se încarcă…</div></section>
  if (r.stare !== 'ok') {
    return (
      <section data-card="tichete" style={S.card}>
        <div style={S.titlu}>🚧 Tichete de șantier</div>
        <div data-card-eroare="tichete" style={{ fontSize: 13, color: G.yellow }}>⚠ {r.stare === 'necunoscut' ? 'Tichetele nu s-au putut citi acum.' : r.mesaj} <button type="button" onClick={incarca} style={S.btnMic}>↻ Reîncearcă</button></div>
      </section>
    )
  }
  const d = r.date
  const { deschise, inchise } = imparteLista(d.tichete)
  const urgente = deschise.filter(t => t.urgenta === 'urgenta').length
  const lista = arataInchise ? inchise : deschise
  return (
    <section data-card="tichete" style={S.card}>
      <div style={S.titlu}>🚧 Tichete de șantier
        <span style={{ ...S.mic, fontWeight: 400 }}>· {d.deschise} deschise</span>
        {urgente > 0 && <b data-tichete-urgente={urgente} style={{ fontSize: 12, color: G.red }}>{urgente} {urgente === 1 ? 'urgentă' : 'urgente'}</b>}
        <span style={{ flex: '1 1 auto' }} />
        <button type="button" onClick={incarca} title="Reîmprospătează" style={S.btnMic}>↻</button>
        {d.poate_deschide && !nou && <button type="button" data-tichet-nou-buton="1" onClick={() => { setVreauOptiuni(true); setNou(true) }} style={{ ...S.btnMic, borderColor: G.blue, color: G.blue }}>＋ Tichet nou</button>}
      </div>
      {nou && <TichetNou client={client} proiectId={proiectId} optiuni={optiuni} sesiune={sesiuneCurenta}
        onGata={id => { if (!acelasiProiect()) return; setNou(false); if (id != null) { setArataInchise(false); setDeschis(id) } incarca() }}
        onRenunta={() => { setNou(false); incarca() }} />}
      <div style={{ display: 'flex', gap: 6, margin: '8px 0 4px', flexWrap: 'wrap' }}>
        <button type="button" data-filtru="deschise" onClick={() => setArataInchise(false)} style={{ ...S.btnMic, ...(!arataInchise ? { borderColor: G.blue, color: G.blue } : null) }}>Deschise ({d.deschise})</button>
        <button type="button" data-filtru="inchise" onClick={() => setArataInchise(true)} style={{ ...S.btnMic, ...(arataInchise ? { borderColor: G.blue, color: G.blue } : null) }}>Închise ({d.inchise_total})</button>
      </div>
      {!lista.length ? <div style={{ fontSize: 13, color: arataInchise ? G.muted : G.green, padding: '6px 0' }}>{arataInchise ? 'Niciun tichet închis.' : '✓ Niciun tichet deschis pe lucrare.'}</div> : lista.map(t => {
        const termen = stareTermen(t.termen, d.azi)
        return (
          <div key={t.id} data-tichet={t.id} style={S.rand}>
            <button type="button" onClick={() => { setVreauOptiuni(true); setDeschis(x => (x === t.id ? null : t.id)) }}
              style={{ all: 'unset', cursor: 'pointer', display: 'block', width: '100%', boxSizing: 'border-box', minWidth: 0 }}>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', flexWrap: 'wrap', minWidth: 0 }}>
                <span style={S.st}>{t.urgenta === 'urgenta' ? <b style={{ color: G.red }}>● </b> : <span style={{ color: G.dim }}>● </span>}<b>{t.titlu}</b></span>
                <span style={{ fontSize: 12, color: CUL_STARE[t.stare] || G.muted, whiteSpace: 'nowrap' }}>{ETICHETA_STARE[t.stare] || t.stare}</span>
              </div>
              <div style={{ ...S.mic, ...S.st }}>
                {ETICHETA_TIP[t.tip] || t.tip}{t.tronson_cod ? ` · ${t.tronson_cod}` : ''}
                {t.termen ? <span style={{ color: termen ? G.red : G.muted }}> · termen {fmtZi(t.termen)}{termen === 'depasit' ? ' (depășit)' : termen === 'azi' ? ' (azi)' : ''}</span> : ''}
                {t.responsabil_nume ? ` · ${t.responsabil_nume}` : ''}
                {t.nr_comentarii ? ` · 💬 ${t.nr_comentarii}` : ''}{t.nr_atasamente ? ` · 📎 ${t.nr_atasamente}` : ''}
                {t.stare === 'inchis' ? ` · închis ${fmtMoment(t.inchis_la)}` : ''}
              </div>
            </button>
            {deschis === t.id && <DetaliiTichet client={client} proiectId={proiectId} tichetId={t.id} azi={d.azi} optiuni={optiuni} sesiune={sesiuneCurenta} cereOptiuni={() => setVreauOptiuni(true)} onSchimbat={incarca} />}
          </div>
        )
      })}
      {arataInchise && d.inchise_total > d.inchise_afisate && <div style={{ ...S.mic, marginTop: 6 }}>Se arată cele mai recente {d.inchise_afisate} din {d.inchise_total} închise.</div>}
    </section>
  )
}
