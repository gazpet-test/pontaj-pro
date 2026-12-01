// CtcRegistru.jsx — fila „🔢 Registru” din CTC → „🧱 Schelet carte” (S0b, migrarea 20270123a; contractul: docs/ctc/S0_SCHELET_CARTE.md §3).
// Lista documentelor registrului pe carte (volum / tip / stare / text), cu istoricul versiunilor și al anulărilor (D13), bifele pe rol (D14),
// coliziunile istorice (§5.10); emiterea manuală a unui număr și anularea cu motiv DOAR pentru editor / admin CTC (fn_ctc_drept(true); serverul
// verifică oricum). Bifele, scanul și semnarea din ecran vin cu S4 (aici doar se văd).
// Fără migrare aplicată fila arată „registrul nu e încă activ” și nu scrie nimic (42P01 / PGRST202 / PGRST205).
// L24: fiecare încărcare / acțiune capturează jetonul de generație ȘI cartea; un răspuns pentru altă carte / o încărcare depășită nu atinge
//   ecranul; demontarea invalidează tot. L05: cheia fiecărei intenții se scrie în registrul local ÎNAINTE de apel (ctcRegistru.js); rezultatul
//   necunoscut o păstrează și o caută în jurnalul serverului; retrimiterea = aceeași cheie, aceeași cerere. L23: listele keyset pe id.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { paginareKeyset } from '../hrDeciziiUtil.js'
import { G, inputSt, btn, btnMic, Modal, Camp, fmtData } from './ctcUi.jsx'
import { eticheta, ETICHETE_TIPURI_DOC, clasificaEroare } from './ctcSchelet.js'
import {
  optiuniRegistruValide, politicaTip, pozitiiEmitibile, numarAfisat, etichetaSerie, grupeazaRegistru, filtreazaGrupe, rezumatRegistru,
  cheieNoua, creeazaRegistruIntentii, decizieIntentie, reconciliazaIntentii, argumenteEmitere, argumenteAnulare, valideazaEmitere, valideazaMotiv,
  mesajRefuzRegistru, etichetaStare, etichetaRol, CULOARE_STARE_DOC, ETICHETE_POLITICA,
} from './ctcRegistru.js'

const th = { textAlign: 'left', padding: '6px 8px', fontSize: 11, color: G.muted, fontWeight: 700, borderBottom: `1px solid ${G.border}`, whiteSpace: 'nowrap' }
const td = { padding: '6px 8px', fontSize: 12, borderBottom: `1px solid ${G.border}`, verticalAlign: 'top' }
const culoare = (c) => ({ green: G.green, red: G.red, yellow: G.yellow, orange: G.orange }[c] || G.muted)
const Chip = ({ text, c, title }) => <span title={title} style={{ background: culoare(c) + '22', color: culoare(c), border: `1px solid ${culoare(c)}55`, borderRadius: 12, padding: '2px 10px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>{text}</span>
const MESAJ_NEACTIV = 'Registrul comun nu e încă activ în baza de date (se activează odată cu migrarea 20270123a). Nu se scrie nimic până atunci.'

const toate = (tabel, select, filtre = (q => q)) => paginareKeyset((ultim, n) => {
  const q = filtre(supabase.from(tabel).select(select)).order('id', { ascending: true }).limit(n)
  return ultim == null ? q : q.gt('id', ultim)
})
// registrul local al intențiilor (localStorage); fără storage = null → acțiunile nu pornesc (L05)
const registruLocal = () => { try { return creeazaRegistruIntentii(window.localStorage) } catch (_) { return null } }

async function incarcaRegistru(carteId, cheiLocale) {
  const [opt, drept] = await Promise.all([supabase.rpc('fn_ctc_registru_optiuni'), supabase.rpc('fn_ctc_drept', { p_scriere: true })])
  if (opt.error) throw opt.error
  if (!optiuniRegistruValide(opt.data)) throw new Error('listele registrului din baza de date nu au forma așteptată')
  const [documente, semnaturi] = await Promise.all([
    toate('v_ctc_registru', '*', q => q.eq('carte_id', carteId)),
    toate('ctc_registru_semnaturi', '*', q => q.eq('carte_id', carteId)),
  ])
  let jurnal = []
  if (cheiLocale.length) {
    const j = await supabase.from('ctc_registru_intentii').select('cheie, operatie, rezultat_id, creat_la').in('cheie', cheiLocale)
    if (j.error) throw j.error
    jurnal = j.data || []
  }
  // dreptul de scriere: o eroare la verificare NU e „fără drept” (L18), dar butoanele rămân ascunse și se spune de ce
  return { optiuni: opt.data, poateScrie: drept.error ? null : drept.data === true, dreptEroare: drept.error?.message || null, documente, semnaturi, jurnal }
}

function MotivModal({ titlu, text, onClose, onConfirma, busy }) {
  const [motiv, setMotiv] = useState('')
  const eroare = valideazaMotiv(motiv)
  return (
    <Modal titlu={titlu} onClose={onClose} latime={560}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>{text}</div>
      <Camp label="Motivul (obligatoriu, max. 500)"><textarea value={motiv} onChange={e => setMotiv(e.target.value)} rows={3} style={{ ...inputSt, resize: 'vertical' }} /></Camp>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button onClick={onClose} style={btn(G.muted)}>Renunță</button>
        <button onClick={() => onConfirma(motiv.trim())} disabled={!!eroare || busy} style={{ ...btn(G.red, true), opacity: eroare || busy ? 0.5 : 1 }}>{busy ? 'Se trimite…' : 'Confirmă'}</button>
      </div>
    </Modal>
  )
}

function EmitereModal({ emitibile, activa, optiuni, unitati, onClose, onEmite, busy }) {
  const [pozitieCod, setPozitieCod] = useState(emitibile[0]?.cod || '')
  const [unitate, setUnitate] = useState('')
  const [extra, setExtra] = useState([])
  const [tipareste, setTipareste] = useState(true)
  const poz = emitibile.find(p => p.cod === pozitieCod)
  const pol = poz ? politicaTip(activa, poz.tip, optiuni) : null
  const unitatiVolum = (unitati || []).filter(u => u.stare === 'activa' && u.volum === poz?.volum)
  const rolInPlus = (optiuni.roluri || []).filter(r => !(poz?.roluri || []).includes(r))
  const payload = { pozitie_cod: pozitieCod, unitate: unitate ? Number(unitate) : null, roluri_extra: extra, tipareste: tipareste && !!pol?.poateTipari }
  const eroare = valideazaEmitere(payload, emitibile)
  return (
    <Modal titlu="🔢 Emite un document în registru" onClose={onClose} latime={680}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 12, lineHeight: 1.5 }}>
        Numărul îl alocă serverul la tipărire, după politica tipului din configurația activă (serie continuă, fără reutilizare: o anulare nu eliberează numărul).
        Ciorna nu are încă număr. Bifele pe rol, scanul și semnarea se fac pe documentul tipărit (în ecran, din S4).
      </div>
      <Camp label="Piesa (poziția generată din profil)">
        <select value={pozitieCod} onChange={e => { setPozitieCod(e.target.value); setUnitate(''); setExtra([]) }} style={inputSt}>
          {!emitibile.length && <option value="">— nicio piesă emisibilă în configurația activă —</option>}
          {emitibile.map(p => <option key={p.cod} value={p.cod}>{ETICHETE_TIPURI_DOC[p.tip] || p.tip} · {p.denumire} · {eticheta(p.volum)}</option>)}
        </select>
      </Camp>
      {poz && (
        <div style={{ fontSize: 12, margin: '-4px 0 12px', color: pol?.poateTipari ? G.text : G.yellow }}>
          Numerotare: <b>{ETICHETE_POLITICA[pol?.politica] || pol?.politica || '—'}</b>{pol?.poateTipari ? '' : ` — ${pol?.motiv}; se poate emite doar ca ciornă (serverul refuză tipărirea)`}
          <div style={{ color: G.muted, marginTop: 4 }}>Semnatari ceruți: {(poz.roluri || []).map(etichetaRol).join(', ') || '—'}</div>
        </div>
      )}
      <Camp label="Unitatea cărții (opțional, din volumul piesei)">
        <select value={unitate} onChange={e => setUnitate(e.target.value)} style={inputSt}>
          <option value="">— fără unitate —</option>
          {unitatiVolum.map(u => <option key={u.id} value={u.id}>{u.cod} · {u.denumire}</option>)}
        </select>
      </Camp>
      {rolInPlus.length > 0 && (
        <Camp label="Roluri de semnătură în plus (ex. ISC la FD-urile cu participare)">
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
            {rolInPlus.map(r => (
              <label key={r} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <input type="checkbox" checked={extra.includes(r)} onChange={e => setExtra(e.target.checked ? [...extra, r] : extra.filter(x => x !== r))} />{etichetaRol(r)}
              </label>
            ))}
          </div>
        </Camp>
      )}
      <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5, marginBottom: 14, opacity: pol?.poateTipari ? 1 : 0.5 }}>
        <input type="checkbox" checked={tipareste && !!pol?.poateTipari} disabled={!pol?.poateTipari} onChange={e => setTipareste(e.target.checked)} />
        Tipărește acum (alocă numărul); nebifat = doar ciornă
      </label>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button onClick={onClose} style={btn(G.muted)}>Renunță</button>
        <button onClick={() => onEmite(payload)} disabled={!!eroare || busy} style={{ ...btn(G.ctc, true), opacity: eroare || busy ? 0.5 : 1 }} title={eroare || ''}>{busy ? 'Se trimite…' : payload.tipareste ? '🔢 Emite și tipărește' : '📝 Emite ciorna'}</button>
      </div>
    </Modal>
  )
}

export default function CtcRegistru({ carte, activa, pozitii, unitati, showToast }) {
  const carteId = carte?.id ?? null
  const [st, setSt] = useState({ stare: 'incarc', mesaj: '', date: null })
  const [filtre, setFiltre] = useState({ volum: '', tip: '', stare: '', doarVii: true, text: '' })
  const [deschis, setDeschis] = useState(null)          // document_uid extins (istoric + bife)
  const [modal, setModal] = useState(null)              // { tip: 'emite' } | { tip: 'anuleaza', d }
  const [busy, setBusy] = useState(false)
  const [locale, setLocale] = useState([])              // intențiile locale rămase pe carte, reconciliate cu jurnalul
  const gen = useRef(0)                                 // L24: jetonul încărcărilor / acțiunilor
  const carteRef = useRef(carteId)
  const reg = useMemo(() => registruLocal(), [])

  const incarca = useCallback(async () => {
    const t = ++gen.current, c = carteId
    if (c == null) { setSt({ stare: 'eroare', mesaj: 'Nicio carte aleasă.', date: null }); return }
    setSt(s => ({ ...s, stare: s.date ? 'gata' : 'incarc' }))
    try {
      const localeCarte = reg ? reg.pentruCarte(c) : []
      const d = await incarcaRegistru(c, localeCarte.map(i => i.cheie))
      if (t !== gen.current || c !== carteRef.current) return
      // reconcilierea: intențiile găsite în jurnal cu rezultat ies din registrul local; restul rămân de lămurit de om
      const rec = reconciliazaIntentii(localeCarte, d.jurnal)
      for (const i of rec) {
        if (i.rezultat === 'inregistrata') { reg?.scoate(i.cheie); showToast(`O acțiune trimisă mai devreme (${i.operatie}) s-a înregistrat pe server (#${i.rezultat_id}).`, 'warn') }
      }
      setLocale(rec.filter(i => i.rezultat !== 'inregistrata'))
      setSt({ stare: 'gata', mesaj: '', date: d })
    } catch (e) {
      if (t !== gen.current || c !== carteRef.current) return
      const cl = clasificaEroare(e)
      setSt(s => (s.date && cl.tip === 'eroare'
        ? { ...s, stare: 'gata', mesaj: 'Recitirea registrului a eșuat: ' + (e?.message || 'eroare') + '. Datele afișate pot fi vechi.' }
        : { stare: cl.tip === 'neactivat' ? 'neactivat' : 'eroare', mesaj: cl.tip === 'neactivat' ? MESAJ_NEACTIV : 'Registrul nu a putut fi încărcat: ' + (e?.message || 'eroare necunoscută'), date: null }))
    }
  }, [carteId, reg])  // eslint-disable-line react-hooks/exhaustive-deps

  // schimbarea cărții: invalidează tot ce era în zbor și reîncarcă; demontarea invalidează
  useEffect(() => { carteRef.current = carteId; setDeschis(null); setModal(null); setBusy(false); setSt({ stare: 'incarc', mesaj: '', date: null }); incarca() }, [carteId])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { gen.current++; carteRef.current = null }, [])

  // O acțiune de scriere cu cheie (L04 / L05): intenția se scrie local ÎNAINTE; rezultatul dovedit o scoate; necunoscut o păstrează + recitire
  const trimite = async (intentie, rpc, args, succes, { trimisaAnterior = false } = {}) => {
    if (!reg) { showToast('Registrul local al intențiilor nu e disponibil în acest browser: nu trimit (rezultatul n-ar mai putea fi lămurit).', 'error'); return false }
    const c = carteId
    try { reg.adauga(intentie) } catch (e) { showToast(e.message, 'error'); return false }
    setBusy(true)
    let res
    try { res = await supabase.rpc(rpc, args) } catch (e) { res = { error: { message: e?.message || 'rețea' } } }
    reg.marcheazaTrimisa(intentie.cheie)
    const err = res.error ? { ...res.error, status: res.status } : null
    const dec = decizieIntentie(err, { trimisaAnterior })
    if (dec.actiune === 'scoate') reg.scoate(intentie.cheie)
    if (c !== carteRef.current) return false                     // altă carte între timp: nimic pe ecran (intenția rămâne dacă e necunoscută)
    setBusy(false)
    if (!err) showToast(succes(res.data))
    else if (dec.tip === 'refuz') showToast(mesajRefuzRegistru(err), 'error')
    else showToast('Rezultatul e necunoscut (rețea / server): registrul se recitește și acțiunea rămâne în lista „de lămurit” până se vede pe server. Nu o repeta cu altă cerere.', 'warn')
    await incarca()
    return !err
  }

  const emite = async (payload) => {
    let cheie; try { cheie = cheieNoua() } catch (e) { showToast(e.message, 'error'); return }
    const intentie = { cheie, operatie: 'emite', carte: carteId, payload }
    const ok = await trimite(intentie, 'fn_ctc_registru_emite', argumenteEmitere(intentie),
      (d) => d?.numar != null ? `✓ Document emis: ${ETICHETE_TIPURI_DOC[d.tip_document] || d.tip_document} nr. ${d.numar}.` : `✓ Document emis (${etichetaStare(d?.stare)}${d?.politica === 'fara_numar' ? ', fără număr' : ''}).`)
    if (ok) setModal(null)
  }
  const anuleaza = async (d, motiv) => {
    let cheie; try { cheie = cheieNoua() } catch (e) { showToast(e.message, 'error'); return }
    const intentie = { cheie, operatie: 'anuleaza', carte: carteId, payload: { document: d.id, motiv } }
    const ok = await trimite(intentie, 'fn_ctc_registru_anuleaza', argumenteAnulare(intentie), () => '✓ Document anulat (numărul rămâne ocupat, în istoric).')
    if (ok) setModal(null)
  }
  // retrimiterea IDENTICĂ a unei intenții rămase (aceeași cheie, aceeași cerere): serverul dă același rezultat dacă prima a ajuns
  const retrimite = (i) => {
    const [rpc, args] = i.operatie === 'emite' ? ['fn_ctc_registru_emite', argumenteEmitere(i)] : ['fn_ctc_registru_anuleaza', argumenteAnulare(i)]
    return trimite(i, rpc, args, () => '✓ Acțiunea s-a lămurit: rezultatul e înregistrat pe server.', { trimisaAnterior: true })
  }
  const renunta = (i) => { reg?.scoate(i.cheie); setLocale(l => l.filter(x => x.cheie !== i.cheie)); showToast('Acțiunea a fost scoasă din lista „de lămurit” (nu s-a retrimis).', 'warn') }

  const d = st.date
  const grupe = useMemo(() => grupeazaRegistru(d?.documente), [d])
  const vizibile = useMemo(() => filtreazaGrupe(grupe, filtre), [grupe, filtre])
  const rez = useMemo(() => rezumatRegistru(grupe), [grupe])
  const emitibile = useMemo(() => pozitiiEmitibile({ optiuniRegistru: d?.optiuni, pozitii, activa }), [d, pozitii, activa])
  const semnaturi = (docId) => (d?.semnaturi || []).filter(z => z.document_id === docId).sort((a, b) => a.rol.localeCompare(b.rol) || a.id - b.id)
  const unitateCod = (id) => (unitati || []).find(u => u.id === id)?.cod

  if (st.stare === 'incarc') return <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16, color: G.muted, fontSize: 12.5 }}>Se încarcă registrul…</section>
  if (st.stare === 'neactivat' || st.stare === 'eroare') {
    return <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16, color: st.stare === 'eroare' ? G.red : G.yellow, fontSize: 12.5 }}>🔢 {st.mesaj}</section>
  }
  return (
    <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
        <h4 style={{ margin: 0 }}>🔢 Registrul documentelor emise</h4>
        <Chip text={`${rez.vii} vii · ${rez.anulate} anulate`} c="muted" />
        {rez.coliziuni > 0 && <Chip text={`${rez.coliziuni} coliziuni istorice`} c="red" title="Aceeași serie istorică și același număr canonic pe documente distincte (§5.10): se rezolvă de CTC (anulare / versiune), nu se repară automat." />}
        {rez.faraBife > 0 && <Chip text={`${rez.faraBife} tipărite fără toate bifele`} c="yellow" />}
        <div style={{ flex: 1 }} />
        {d.poateScrie === true && <button onClick={() => setModal({ tip: 'emite' })} disabled={!activa || busy} title={activa ? '' : 'Configurează cartea întâi'} style={{ ...btn(G.ctc, true), opacity: activa && !busy ? 1 : 0.5 }}>➕ Emite un număr</button>}
        <button onClick={incarca} disabled={busy} style={btnMic(G.muted)}>↻ Recitește</button>
      </div>
      <div style={{ fontSize: 12, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>
        Numerele le alocă serverul, pe serii (politica tipului din configurația activă); o anulare nu eliberează numărul, o corectură e o versiune nouă cu același număr.
        {d.poateScrie === false && ' Contul are doar citire în CTC: emiterea și anularea sunt ascunse.'}
        {d.poateScrie === null && ` Dreptul de scriere nu s-a putut verifica (${d.dreptEroare}): emiterea și anularea sunt ascunse până la recitire.`}
      </div>
      {st.mesaj && <div style={{ fontSize: 12, color: G.red, marginBottom: 10 }}>⚠ {st.mesaj}</div>}

      {locale.length > 0 && (
        <div style={{ fontSize: 12.5, color: G.yellow, background: G.yellow + '14', border: `1px solid ${G.yellow}55`, borderRadius: 8, padding: '8px 12px', marginBottom: 12 }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>⏳ Acțiuni de lămurit (trimise din acest browser, rezultat necunoscut; nu apar încă în jurnalul serverului)</div>
          {locale.map(i => (
            <div key={i.cheie} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
              <span>{i.operatie === 'emite' ? `emitere ${i.payload?.pozitie_cod}${i.payload?.tipareste ? ' (tipărită)' : ' (ciornă)'}` : `anulare document #${i.payload?.document}`} · {fmtData(i.la)}</span>
              {d.poateScrie === true && <button onClick={() => retrimite(i)} disabled={busy} style={btnMic(G.ctc)} title="Aceeași cheie, aceeași cerere: dacă prima a ajuns, serverul întoarce același rezultat">↻ Retrimite identic</button>}
              <button onClick={() => renunta(i)} disabled={busy} style={btnMic(G.muted)} title="Doar dacă știi sigur că nu a ajuns (registrul nu o arată)">✕ Renunță</button>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10, alignItems: 'center' }}>
        <select value={filtre.volum} onChange={e => setFiltre({ ...filtre, volum: e.target.value })} style={{ ...inputSt, width: 170, padding: '6px 8px' }}>
          <option value="">toate volumele</option>
          {[...new Set((d.documente || []).map(x => x.volum))].map(v => <option key={v} value={v}>{eticheta(v)}</option>)}
        </select>
        <select value={filtre.tip} onChange={e => setFiltre({ ...filtre, tip: e.target.value })} style={{ ...inputSt, width: 180, padding: '6px 8px' }}>
          <option value="">toate tipurile</option>
          {[...new Set(Object.values(d.optiuni.pozitii_tip))].map(t => <option key={t} value={t}>{ETICHETE_TIPURI_DOC[t] || t}</option>)}
        </select>
        <select value={filtre.stare} onChange={e => setFiltre({ ...filtre, stare: e.target.value })} style={{ ...inputSt, width: 150, padding: '6px 8px' }}>
          <option value="">toate stările</option>
          {d.optiuni.stari.map(s => <option key={s} value={s}>{etichetaStare(s)}</option>)}
        </select>
        <input value={filtre.text} onChange={e => setFiltre({ ...filtre, text: e.target.value })} placeholder="caută număr / piesă / serie" style={{ ...inputSt, width: 220, padding: '6px 8px' }} />
        <label style={{ fontSize: 12, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={filtre.doarVii} onChange={e => setFiltre({ ...filtre, doarVii: e.target.checked })} />doar documentele vii</label>
        <span style={{ fontSize: 11.5, color: G.muted }}>{vizibile.length} din {grupe.length}</span>
      </div>

      {!grupe.length && <div style={{ fontSize: 12.5, color: G.muted }}>Niciun document în registru încă.</div>}
      {grupe.length > 0 && !vizibile.length && <div style={{ fontSize: 12.5, color: G.muted }}>Niciun document nu corespunde filtrelor.</div>}
      {vizibile.length > 0 && (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Tip', 'Număr', 'Seria', 'Piesa', 'Unitate', 'Stare', 'v', 'Bife lipsă', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>{vizibile.map(g => {
            const x = g.curent
            const ext = deschis === g.document_uid
            return [
              <tr key={g.document_uid} style={{ opacity: g.vie ? 1 : 0.55 }}>
                <td style={{ ...td, fontWeight: 700 }}>{ETICHETE_TIPURI_DOC[x.tip_document] || x.tip_document}<div style={{ fontWeight: 400, color: G.muted, fontSize: 11 }}>{eticheta(x.volum)}</div></td>
                <td style={{ ...td, fontFamily: 'monospace' }}>{numarAfisat(x)}{x.coliziune_istorica && <div><Chip text="coliziune" c="red" title="Același număr canonic pe altă piesă a aceleiași serii istorice" /></div>}</td>
                <td style={td}>{etichetaSerie(x) || '—'}</td>
                <td style={td} title={x.pozitie_cod}>{x.pozitie_denumire}</td>
                <td style={td}>{x.unitate_id ? (unitateCod(x.unitate_id) || `#${x.unitate_id}`) : '—'}</td>
                <td style={td}><Chip text={etichetaStare(x.stare)} c={CULOARE_STARE_DOC[x.stare]} /></td>
                <td style={td}>{x.versiune}{g.versiuni.length > 1 ? <span style={{ color: G.muted }}> / {g.versiuni.length}</span> : ''}</td>
                <td style={td}>{x.stare === 'anulat' ? '—' : (x.roluri_lipsa || []).length ? (x.roluri_lipsa || []).map(etichetaRol).join(', ') : <span style={{ color: G.green }}>toate</span>}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>
                  <button onClick={() => setDeschis(ext ? null : g.document_uid)} style={btnMic(G.muted)}>{ext ? '▴ Ascunde' : '▾ Istoric'}</button>
                  {d.poateScrie === true && g.vie && <button onClick={() => setModal({ tip: 'anuleaza', d: x })} disabled={busy} style={{ ...btnMic(G.red), marginLeft: 6 }} title="Anulează cu motiv (numărul rămâne ocupat)">⊘ Anulează</button>}
                </td>
              </tr>,
              ext && (
                <tr key={g.document_uid + ':ist'}>
                  <td colSpan={9} style={{ ...td, background: G.card2 }}>
                    {g.versiuni.map(v => (
                      <div key={v.id} style={{ marginBottom: 8 }}>
                        <div style={{ fontSize: 12, fontWeight: 700 }}>
                          v{v.versiune} · {etichetaStare(v.stare)} · creat {fmtData(v.creat_la)}{v.politica ? ` · ${ETICHETE_POLITICA[v.politica] || v.politica}` : ''}{v.origine === 'import_istoric' ? ` · import istoric (canonic „${v.numar_canonic}”)` : ''}
                        </div>
                        {v.motiv_versiune && <div style={{ fontSize: 12 }}>Motivul versiunii: {v.motiv_versiune}</div>}
                        {v.stare === 'anulat' && <div style={{ fontSize: 12, color: G.red }}>Anulat {fmtData(v.anulat_la)}: {v.motiv_anulare}</div>}
                        <div style={{ fontSize: 11.5, color: G.muted }}>Semnatari ceruți: {(v.roluri_cerute || []).map(etichetaRol).join(', ')}{v.sursa_fisier ? ' · scan încărcat' : ' · fără scan'}</div>
                        {semnaturi(v.id).length > 0 && (
                          <div style={{ fontSize: 11.5, marginTop: 2 }}>
                            {semnaturi(v.id).map(z => (
                              <span key={z.id} style={{ marginRight: 12, opacity: z.stare === 'activa' ? 1 : 0.55 }} title={z.stare === 'retrasa' ? `retrasă: ${z.motiv_retragere}` : ''}>
                                ✓ {etichetaRol(z.rol)}: {z.employee_id ? `angajat #${z.employee_id}` : z.extern_nume} · {fmtData(z.data_semnare)}{z.stare === 'retrasa' ? ' (retrasă)' : ''}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </td>
                </tr>
              ),
            ]
          })}</tbody>
        </table>
      )}

      {modal?.tip === 'emite' && <EmitereModal emitibile={emitibile} activa={activa} optiuni={d.optiuni} unitati={unitati} busy={busy} onClose={() => setModal(null)} onEmite={emite} />}
      {modal?.tip === 'anuleaza' && (
        <MotivModal titlu={`⊘ Anulează ${ETICHETE_TIPURI_DOC[modal.d.tip_document] || modal.d.tip_document} ${numarAfisat(modal.d)}`} busy={busy}
          text="Documentul rămâne în registru ca anulat, cu motivul; numărul NU se eliberează. Pentru o corectură a unui document semnat se face o versiune nouă (același număr), nu o anulare."
          onClose={() => setModal(null)} onConfirma={m => anuleaza(modal.d, m)} />
      )}
    </section>
  )
}
