// CtcResponsabili.jsx — CTC · „🧪 Responsabili CTC”: rubrica responsabililor CTC ai firmei (CTC S2b, migrarea 20270121a; cerința owner-ului din
// 01.12.2026: dreptul pe buletinele NDT vine din rubrică, pe TOATE proiectele). Vizibilă tuturor celor cu acces la modulul CTC; editabilă DOAR de
// owner (profile.is_owner — butoanele; regula e impusă în BD de RPC-urile fn_ctc_responsabil_adauga / _retrage). Scrierea trece doar prin RPC-uri.
// L24: încărcarea și acțiunile au tokenuri de generație, invalidate la demontare; după orice acțiune (reușită, duplicat, stare veche sau răspuns
// necunoscut) lista se recitește din bază (L05). `client` / `ceas` doar pentru teste (implicit supabase / ora sistemului).
// Jakarinos r3 P2: (1) reconcilierea unei acțiuni stă în PĂRINTE — dacă modalul se închide (✕ sau fundal; „Renunță” e dezactivat) cât RPC-ul e în zbor, la terminarea
// lui (orice rezultat, inclusiv o eroare de rețea după un commit) lista se recitește oricum; (2) ziua de business Europe/Bucharest se recalculează cu
// tabul deschis (la 30 s, la revenirea în tab, la deschiderea formularului), iar data implicită a formularului, neatinsă, se ia la trimitere.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { G, inputSt, btn, btnMic, Camp, Modal } from './ctcUi.jsx'
import { STARI, MAX_MOTIV, aziBucuresti, stareRand, ordoneaza, angajatiDisponibili, valideazaAdaugare, valideazaRetragere, clasificaEroare,
  incarcaRubrica, incarcaAngajati, adaugaResponsabil, retrageResponsabil, generatii, fmtZi } from './ctcResponsabiliUtil.js'

const th = { textAlign: 'left', padding: '7px 8px', fontSize: 11, color: G.muted, fontWeight: 700, borderBottom: `1px solid ${G.border}`, whiteSpace: 'nowrap' }
const td = { padding: '7px 8px', fontSize: 12, borderBottom: `1px solid ${G.border}`, verticalAlign: 'top' }

const ceasSistem = () => new Date()

export default function CtcResponsabili({ profile, client = supabase, ceas = ceasSistem }) {
  const esteOwner = profile?.is_owner === true
  const [rows, setRows] = useState([])
  const [nume, setNume] = useState({})
  const [stareInc, setStareInc] = useState('incarc')   // incarc | gata | neactivat | eroare
  const [mesaj, setMesaj] = useState('')
  const [istoric, setIstoric] = useState(false)
  const [reload, setReload] = useState(0)
  const [adaug, setAdaug] = useState(false)             // modalul „Adaugă”
  const [retrag, setRetrag] = useState(null)            // rândul din modalul „Retrage”
  const [anunt, setAnunt] = useState(null)              // { text, c } după o acțiune
  const gen = useRef(null)
  if (!gen.current) gen.current = generatii()
  // ziua de business: stare, nu calcul la montare (un tab lăsat deschis peste miezul nopții ar păstra ziua veche: „Din viitor” greșit,
  // numărătoarea greșită, formularul precompletat cu ieri — Jakarinos r3 P2); `ziCurenta()` o recitește din ceas și o întoarce
  const ceasRef = useRef(ceas)
  ceasRef.current = ceas
  const [azi, setAzi] = useState(() => aziBucuresti(ceas()))
  const ziCurenta = useCallback(() => { const n = aziBucuresti(ceasRef.current()); setAzi(a => (a === n ? a : n)); return n }, [])
  useEffect(() => {
    const id = setInterval(ziCurenta, 30000)
    const laVizibil = () => { if (document.visibilityState !== 'hidden') ziCurenta() }
    window.addEventListener('focus', ziCurenta)
    document.addEventListener('visibilitychange', laVizibil)
    return () => { clearInterval(id); window.removeEventListener('focus', ziCurenta); document.removeEventListener('visibilitychange', laVizibil) }
  }, [ziCurenta])
  // L05 / L24: fiecare acțiune pornită dintr-un modal e urmărită AICI, nu în modal; la terminare (reușită, refuz, necunoscut) lista se recitește,
  // chiar dacă modalul a fost închis între timp (generația lui e invalidată și nu mai raportează nimic)
  const montat = useRef(true)
  useEffect(() => { montat.current = true; return () => { montat.current = false } }, [])
  const urmareste = useCallback(p => {
    Promise.resolve(p).catch(() => null).then(() => { if (montat.current) setReload(x => x + 1) })
  }, [])

  useEffect(() => {
    const g = gen.current, t = g.nou()
    ziCurenta()
    setStareInc('incarc'); setMesaj('')
    incarcaRubrica(client)
      .then(r => { if (!g.eCurent(t)) return; setRows(r.rows); setNume(r.nume); setStareInc('gata') })
      .catch(e => { if (!g.eCurent(t)) return; const c = clasificaEroare(e); setRows([]); setNume({}); setStareInc(c.tip === 'neactivat' ? 'neactivat' : 'eroare'); setMesaj(c.mesaj) })
    return () => { g.invalideaza() }
  }, [reload, client, ziCurenta])

  const ordonate = useMemo(() => ordoneaza(rows, nume, azi), [rows, nume, azi])
  const vizibile = useMemo(() => ordonate.filter(r => istoric || stareRand(r, azi) !== 'retras'), [ordonate, istoric, azi])
  const nr = useMemo(() => ({ activ: rows.filter(r => stareRand(r, azi) === 'activ').length, viitor: rows.filter(r => stareRand(r, azi) === 'viitor').length,
    retras: rows.filter(r => stareRand(r, azi) === 'retras').length }), [rows, azi])
  const anunta = (text, c = G.green) => { setAnunt({ text, c }); setTimeout(() => setAnunt(null), 5000) }
  // mesajul acțiunii (modalul încă deschis); recitirea o face `urmareste`, la terminarea RPC-ului, oricare ar fi rezultatul (L05)
  const dupaActiune = (text, c) => { if (text) anunta(text, c) }

  return (
    <div style={{ padding: '18px 28px' }}>
      <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16, marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
          <h3 style={{ margin: 0, color: G.ctc }}>🧪 Responsabili CTC</h3>
          <span style={{ fontSize: 12, color: G.muted }}>rubrica firmei · valabilă pe toate proiectele</span>
          <span style={{ flex: 1 }} />
          {esteOwner && stareInc === 'gata' && <button onClick={() => { ziCurenta(); setAdaug(true) }} style={btn(G.ctc, true)}>+ Adaugă responsabil</button>}
        </div>
        <div style={{ fontSize: 12, color: G.muted, marginBottom: 12, lineHeight: 1.5 }}>
          Cine e aici (activ, cu modulul CTC sau Execuție) poate încărca și confirma buletinele NDT pe orice proiect la care are acces, la fel ca managerul
          de proiect. Anularea buletinelor, metodele obligatorii și sudurile eliminate rămân la managerul de proiect și la owner.
          {esteOwner ? ' Doar owner-ul adaugă sau retrage; retragerea taie dreptul imediat și rămâne în istoric.' : ' Lista o schimbă doar owner-ul.'}
        </div>

        {stareInc === 'incarc' && <div style={{ color: G.muted }}>Se încarcă rubrica…</div>}
        {stareInc === 'neactivat' && <div style={{ color: G.yellow }}>{mesaj}</div>}
        {stareInc === 'eroare' && (
          <div role="alert" style={{ color: G.red }}>{mesaj} <button onClick={() => setReload(x => x + 1)} style={btnMic(G.red)}>Reîncearcă</button></div>
        )}
        {anunt && <div role="status" style={{ color: anunt.c, fontSize: 12, marginBottom: 8, fontWeight: 700 }}>{anunt.text}</div>}

        {stareInc === 'gata' && (
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10, fontSize: 12, color: G.muted }}>
            <span><b style={{ color: G.green }}>{nr.activ}</b> activi{nr.viitor ? <> · <b style={{ color: G.yellow }}>{nr.viitor}</b> din viitor</> : null} · {nr.retras} retrași</span>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={istoric} onChange={e => setIstoric(e.target.checked)} /> arată și retrașii (istoric)
            </label>
          </div>
        )}
        {stareInc === 'gata' && !rows.length && (
          <div style={{ color: G.muted }}>Rubrica e goală: niciun responsabil CTC încă.{esteOwner ? ' Adaugă-i din butonul de sus.' : ''}</div>
        )}
        {stareInc === 'gata' && rows.length > 0 && !vizibile.length && <div style={{ color: G.muted }}>Niciun responsabil activ (bifează istoricul ca să vezi retrașii).</div>}

        {stareInc === 'gata' && vizibile.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                {['Angajat', 'Stare', 'De la', 'Până la', 'Motiv', 'Retras', ...(esteOwner ? [''] : [])].map((h, i) => <th key={i} style={th}>{h}</th>)}
              </tr></thead>
              <tbody>
                {vizibile.map(r => {
                  const s = stareRand(r, azi), st = STARI[s]
                  return (
                    <tr key={r.id} style={{ opacity: s === 'retras' ? 0.65 : 1 }}>
                      <td style={td}><b>{nume[r.employee_id] || `angajat #${r.employee_id}`}</b></td>
                      <td style={td}><span style={{ color: G[st.culoare] || G.muted, fontWeight: 700 }}>{st.label}</span></td>
                      <td style={td}>{fmtZi(r.de_la)}</td>
                      <td style={td}>{r.pana_la ? fmtZi(r.pana_la) : 'în vigoare'}</td>
                      <td style={{ ...td, maxWidth: 260, whiteSpace: 'pre-wrap' }}>{r.motiv || '—'}</td>
                      <td style={{ ...td, maxWidth: 260, whiteSpace: 'pre-wrap' }}>{s === 'retras' ? (r.retras_motiv || '—') : ''}</td>
                      {esteOwner && <td style={td}>{s !== 'retras' && <button onClick={() => setRetrag(r)} style={btnMic(G.red)}>Retrage</button>}</td>}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {adaug && <ModalAdauga client={client} rows={rows} azi={azi} ziCurenta={ziCurenta} urmareste={urmareste} onClose={() => setAdaug(false)}
        onGata={(text, c) => { setAdaug(false); dupaActiune(text, c) }} />}
      {retrag && <ModalRetrage client={client} rand={retrag} nume={nume[retrag.employee_id] || `angajat #${retrag.employee_id}`} urmareste={urmareste} onClose={() => setRetrag(null)}
        onGata={(text, c) => { setRetrag(null); dupaActiune(text, c) }} />}
    </div>
  )
}

// „Adaugă responsabil”: alegerea angajatului (fără cei deja activi), de la (implicit azi), motiv (opțional). RPC-ul reimpune totul în BD.
// `deLaAtins` = omul a ales data; altfel data urmează ziua de business (și peste miezul nopții, cu modalul deschis) și se ia din ceas la trimitere.
function ModalAdauga({ client, rows, azi, ziCurenta, urmareste, onClose, onGata }) {
  const [angajati, setAngajati] = useState(null)       // null = se încarcă
  const [eroareLista, setEroareLista] = useState('')
  const [f, setF] = useState({ employeeId: '', deLa: azi, motiv: '' })
  const [deLaAtins, setDeLaAtins] = useState(false)
  useEffect(() => { if (!deLaAtins) setF(x => (x.deLa === azi ? x : { ...x, deLa: azi })) }, [azi, deLaAtins])
  const [erori, setErori] = useState({})
  const [eroare, setEroare] = useState('')
  const [busy, setBusy] = useState(false)
  const gen = useRef(null)
  if (!gen.current) gen.current = generatii()
  useEffect(() => {
    const g = gen.current, t = g.nou()
    incarcaAngajati(client).then(a => { if (g.eCurent(t)) setAngajati(a) })
      .catch(e => { if (g.eCurent(t)) { setAngajati([]); setEroareLista('Lista angajaților nu s-a putut încărca: ' + (e?.message || 'eroare')) } })
    return () => { g.invalideaza() }
  }, [client])
  const disponibili = useMemo(() => angajatiDisponibili(angajati || [], rows), [angajati, rows])
  const trimite = async () => {
    const zi = ziCurenta()
    const v = valideazaAdaugare(deLaAtins ? f : { ...f, deLa: zi }, zi)
    setErori(v.erori); setEroare('')
    if (!v.ok) return
    const g = gen.current, t = g.nou()
    setBusy(true)
    try {
      const p = adaugaResponsabil(client, v.valori)
      urmareste(p)
      await p
      if (!g.eCurent(t)) return
      onGata(`${(angajati || []).find(a => Number(a.id) === v.valori.employeeId)?.name || 'Angajatul'} e în rubrica responsabililor CTC${v.valori.deLa > zi ? ` din ${fmtZi(v.valori.deLa)}` : ''}.`, G.green)
    } catch (e) {
      if (!g.eCurent(t)) return
      const c = e.clasificare || clasificaEroare(e)
      // duplicat / necunoscut: lista se recitește (L05); restul rămân în modal, cu mesajul
      if (c.tip === 'duplicat' || c.tip === 'necunoscut') onGata(c.mesaj, G.yellow)
      else setEroare(c.mesaj)
    } finally { if (g.eCurent(t)) setBusy(false) }
  }
  return (
    <Modal titlu="➕ Adaugă responsabil CTC" onClose={onClose} latime={520}>
      <Camp label="Angajat" hint="Doar angajații care nu sunt deja în rubrică (activi).">
        {angajati === null ? <div style={{ color: G.muted, fontSize: 12 }}>Se încarcă angajații…</div> : (
          <select value={f.employeeId} onChange={e => setF({ ...f, employeeId: e.target.value })} style={inputSt} aria-label="Angajat">
            <option value="">— alege —</option>
            {disponibili.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        )}
        {eroareLista && <div role="alert" style={{ color: G.red, fontSize: 12 }}>{eroareLista}</div>}
        {erori.employeeId && <div role="alert" style={{ color: G.red, fontSize: 12 }}>{erori.employeeId}</div>}
      </Camp>
      <Camp label="De la" hint="Implicit azi; o dată viitoare înseamnă că dreptul apare din ziua aceea.">
        <input type="date" value={f.deLa} onChange={e => { setDeLaAtins(true); setF({ ...f, deLa: e.target.value }) }} style={inputSt} aria-label="De la" />
        {erori.deLa && <div role="alert" style={{ color: G.red, fontSize: 12 }}>{erori.deLa}</div>}
      </Camp>
      <Camp label="Motiv (opțional)">
        <textarea value={f.motiv} onChange={e => setF({ ...f, motiv: e.target.value })} rows={2} maxLength={MAX_MOTIV + 50} style={{ ...inputSt, resize: 'vertical' }} aria-label="Motiv" />
        {erori.motiv && <div role="alert" style={{ color: G.red, fontSize: 12 }}>{erori.motiv}</div>}
      </Camp>
      {eroare && <div role="alert" style={{ color: G.red, fontSize: 12, marginBottom: 10 }}>{eroare}</div>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button onClick={onClose} style={btn(G.muted)} disabled={busy}>Renunță</button>
        <button onClick={trimite} style={btn(G.ctc, true)} disabled={busy || angajati === null}>{busy ? 'Se salvează…' : 'Adaugă'}</button>
      </div>
    </Modal>
  )
}

// „Retrage”: motivul e obligatoriu (RPC-ul refuză fără el); dreptul se pierde imediat; rândul rămâne în istoric.
function ModalRetrage({ client, rand, nume, urmareste, onClose, onGata }) {
  const [motiv, setMotiv] = useState('')
  const [eroare, setEroare] = useState('')
  const [busy, setBusy] = useState(false)
  const gen = useRef(null)
  if (!gen.current) gen.current = generatii()
  useEffect(() => () => gen.current.invalideaza(), [])
  const trimite = async () => {
    const v = valideazaRetragere(motiv)
    if (!v.ok) { setEroare(v.eroare); return }
    const g = gen.current, t = g.nou()
    setBusy(true); setEroare('')
    try {
      const p = retrageResponsabil(client, { id: rand.id, motiv: v.motiv })
      urmareste(p)
      await p
      if (!g.eCurent(t)) return
      onGata(`${nume} a fost retras din rubrica responsabililor CTC (dreptul pe buletine s-a pierdut imediat).`, G.green)
    } catch (e) {
      if (!g.eCurent(t)) return
      const c = e.clasificare || clasificaEroare(e)
      if (c.tip === 'stare' || c.tip === 'necunoscut') onGata(c.mesaj, G.yellow)
      else setEroare(c.mesaj)
    } finally { if (g.eCurent(t)) setBusy(false) }
  }
  return (
    <Modal titlu={`Retrage: ${nume}`} onClose={onClose} latime={480}>
      <div style={{ fontSize: 12, color: G.muted, marginBottom: 10 }}>Responsabil din {fmtZi(rand.de_la)}. După retragere nu mai poate încărca / confirma buletine; rândul rămâne în istoric.</div>
      <Camp label="Motivul retragerii (obligatoriu)">
        <textarea value={motiv} onChange={e => setMotiv(e.target.value)} rows={2} maxLength={MAX_MOTIV + 50} style={{ ...inputSt, resize: 'vertical' }} aria-label="Motivul retragerii" />
      </Camp>
      {eroare && <div role="alert" style={{ color: G.red, fontSize: 12, marginBottom: 10 }}>{eroare}</div>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button onClick={onClose} style={btn(G.muted)} disabled={busy}>Renunță</button>
        <button onClick={trimite} style={btn(G.red, true)} disabled={busy}>{busy ? 'Se salvează…' : 'Retrage'}</button>
      </div>
    </Modal>
  )
}
