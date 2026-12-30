// EchipeExport.jsx — fereastra „Exportă / Trimite” a filei „👥 Echipe”: alegi CE (o echipă / echipele complete / tot planul), PERIOADA (ziua aleasă /
// săptămâna) și FORMATUL (Excel / PDF), pregătești fișierul, apoi alegi singur canalul: meniul telefonului, chat-ul ERP, descărcare + mail / WhatsApp Web.
// Nimic nu pleacă automat: fiecare trimitere e apăsarea omului. Fișierul arată planul de pe ecran (fără avertismente, concedii sau date personale).
// Chat-ul ERP: motorul existent (src/chat/chatMotor.js), pornit DOAR când omul deschide secțiunea și NICIODATĂ în simulare; cheile trimiterii sunt
// stabile (echipeTrimitere.cheiChat), deci reîncercarea / dublu-clicul nu dublează mesajul.
import { useState, useEffect, useRef, useSyncExternalStore, useMemo, useCallback } from 'react'
import { intrareDinPlan, pregatesteExport, construiesteFisier, fmtGenerat } from './echipePlanExport.js'
import { poatePartajaFisier, partajeazaFisier, descarcaFisier, subiectMesaj, textMesaj, legaturaMail, legaturaWhatsApp, cheiChat, stareDocChat, stareTextChat } from './echipeTrimitere.js'
import { creeazaMotorChat, STARE_GOALA } from '../chat/chatMotor.js'
import { formatMarime } from '../chat/chatDocumente.js'
import { potrivesteCautarea, LUNGIME_MAXIMA } from '../chat/chatLogica.js'

const G = { bg: '#0D1117', surface: '#161B22', card: '#1C2128', card2: '#21262D', text: '#E6EDF3', muted: '#8B949E', border: '#30363D', blue: '#58A6FF', green: '#2EA043', yellow: '#D29922', orange: '#F0883E', red: '#F85149', teal: '#2DD4BF' }
const S = {
  btn: { padding: '8px 12px', borderRadius: 8, border: `1px solid ${G.border}`, background: G.card2, color: G.text, cursor: 'pointer', fontSize: 13, fontWeight: 600, textDecoration: 'none', display: 'inline-block' },
  chip: { padding: '6px 10px', borderRadius: 999, border: `1px solid ${G.border}`, background: G.card, color: G.text, fontSize: 12.5, cursor: 'pointer' },
  input: { padding: '7px 10px', borderRadius: 8, border: `1px solid ${G.border}`, background: G.bg, color: G.text, fontSize: 13, minWidth: 0 },
  sectiune: { fontSize: 12, color: G.muted, fontWeight: 700, margin: '10px 0 6px' },
}
const ZI_LUNGA = ['luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă', 'duminică']
const fmtZi = z => `${z.slice(8, 10)}.${z.slice(5, 7)}`
const faraMotor = () => () => {}
const faraPunct = m => String(m ?? '').trim().replace(/[.\s]+$/, '')   // motivele motorului se termină deja cu punct
const stareGoala = () => STARE_GOALA
export const TEXT_OPRIRE_TRIMITERE = 'Trimiterea în chat nu s-a terminat. Dacă oprești acum, nu se știe sigur dacă fișierul a ajuns: verifică în conversație înainte să-l trimiți din nou. Oprești?'

// garda (opțional, ref): fila „Echipe” primește aici funcția care spune dacă fereastra se poate închide (aceeași gardă ca în fereastră);
// onInCurs (opțional): fila află când o trimitere în chat e în curs (beforeunload, butonul „Înapoi” al browserului)
export default function EchipeExport({ plan, ziIdx, proiect, simulare, client, onInchide, acum = () => new Date(), optiuniPdf = {}, nav = globalThis.navigator, creeazaMotor = creeazaMotorChat, garda = null, onInCurs = null }) {
  const complete = plan.echipe.filter(e => e.completa)
  const [ce, setCe] = useState(complete.length ? 'complete' : 'toate')
  const [echipaId, setEchipaId] = useState(plan.echipe[0]?.id || '')
  const [perioada, setPerioada] = useState('saptamana')
  const [format, setFormat] = useState('pdf')
  const [fisier, setFisier] = useState(null)      // { file, date, pagini, octeti }
  const [lucreaza, setLucreaza] = useState(false)
  const [eroare, setEroare] = useState(null)
  const [info, setInfo] = useState(null)
  const [chat, setChat] = useState(false)
  const gen = useRef(0)
  useEffect(() => () => { gen.current++ }, [])
  // trimiterea în chat în curs: citită SINCRON de gardă (ref), anunțată filei
  const inCurs = useRef(false)
  const onInCursRef = useRef(onInCurs); onInCursRef.current = onInCurs
  const laInCurs = useCallback(v => { inCurs.current = v; onInCursRef.current?.(v) }, [])
  // ── O SINGURĂ gardă pentru ORICE cale care oprește o trimitere sau o generare: format, perioadă, echipe, „Pregătește din nou”, închiderea,
  // schimbarea săptămânii / filei / proiectului (fila o cheamă prin `garda`). Trimitere în chat în curs / nelămurită = întrebare; „nu” = nimic schimbat.
  const poateOpri = () => !inCurs.current || globalThis.window?.confirm(TEXT_OPRIRE_TRIMITERE) === true
  // după gardă: generarea în curs se abandonează (rezultatul ei nu se mai arată) și ELIBEREAZĂ butonul; fișierul și chat-ul se închid
  const abandoneaza = () => { gen.current++; setLucreaza(false); setFisier(null); setEroare(null); setInfo(null); setChat(false) }
  const poateOpriRef = useRef(poateOpri); poateOpriRef.current = poateOpri
  useEffect(() => {
    if (!garda) return undefined
    const f = () => poateOpriRef.current()
    garda.current = f
    return () => { if (garda.current === f) garda.current = null }
  }, [garda])
  // orice schimbare a alegerii = fișier nou (cel vechi nu mai corespunde)
  const alege = f => v => { if (!poateOpri()) return; abandoneaza(); f(v) }
  const etProiect = [proiect?.cod_intern, proiect?.nume].map(x => String(x ?? '').trim()).filter(Boolean).join(' — ') || (simulare ? 'Proiect (simulare)' : 'Proiect')

  const pregateste = async () => {
    if (!poateOpri()) return
    abandoneaza()
    const g = gen.current
    setLucreaza(true)
    try {
      const intrare = intrareDinPlan(plan, { proiect: etProiect, generatLa: fmtGenerat(acum()), simulare })
      const indici = ce === 'toate' ? null : ce === 'complete' ? plan.echipe.flatMap((e, i) => (e.completa ? [i] : [])) : [plan.echipe.findIndex(e => e.id === echipaId)]
      if (indici && (!indici.length || indici.includes(-1))) throw new Error(ce === 'complete' ? 'Nicio echipă nu e marcată completă.' : 'Alege echipa.')
      const date = pregatesteExport(intrare, { echipeAlese: indici, zi: perioada === 'zi' ? ziIdx : null })
      const r = await construiesteFisier(date, format, optiuniPdf)
      if (g !== gen.current) return
      setFisier({ file: new File([r.octeti], r.nume, { type: r.mime }), date, pagini: r.pagini, octeti: r.octeti })
    } catch (e) {
      if (g === gen.current) setEroare(e?.message || String(e))
    } finally { if (g === gen.current) setLucreaza(false) }
  }

  const ciorne = fisier ? fisier.date.echipe.filter(e => !e.completa).length : 0
  const subiect = fisier ? subiectMesaj({ proiect: fisier.date.proiect, perioadaText: fisier.date.perioadaText, simulare }) : ''
  const corp = fisier ? textMesaj({ proiect: fisier.date.proiect, perioadaText: fisier.date.perioadaText, simulare, numeFisier: fisier.file.name, ciorne }) : ''
  const share = fisier ? poatePartajaFisier(fisier.file, nav) : false
  // telefonul: share PORNIT DIRECT din apăsare (fără await înainte), cu fișierul deja pregătit
  const laPartajare = () => {
    if (!fisier) return
    setInfo(null); setEroare(null)
    partajeazaFisier(fisier.file, { titlu: subiect, text: corp }, nav)
      .then(r => setInfo(r === 'anulat' ? { tip: 'info', text: 'Partajarea a fost anulată; nu s-a trimis nimic.' } : { tip: 'ok', text: 'Fișierul a fost dat aplicației alese.' }))
      .catch(e => setEroare('Partajarea nu a mers: ' + faraPunct(e?.message || e) + '. Descarcă fișierul și trimite-l de mână.'))
  }
  const inchide = () => {
    if (!poateOpri()) return
    abandoneaza()
    onInchide()
  }

  const optiune = (val, cur, set, eticheta, dt, dezact = false) => (
    <button key={val} data-test={dt} disabled={dezact} aria-pressed={cur === val} onClick={() => alege(set)(val)}
      style={{ ...S.chip, opacity: dezact ? 0.45 : 1, background: cur === val ? G.blue + '33' : G.card, borderColor: cur === val ? G.blue : G.border }}>{eticheta}</button>
  )
  const zi = plan.zile[ziIdx]
  return (
    <div data-test="export" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16, maxWidth: 560, width: '100%', maxHeight: '90vh', overflowY: 'auto', color: G.text }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 6 }}>
          <div style={{ fontWeight: 800, fontSize: 16, flex: 1 }}>📤 Exportă / trimite planul</div>
          <button style={S.btn} onClick={inchide} data-test="export-inchide" aria-label="Închide">✕</button>
        </div>
        {simulare && <div data-test="export-simulare" style={{ fontSize: 12, color: G.orange, marginBottom: 6 }}>🧪 Simulare: fișierul poartă „SIMULARE” pe fiecare pagină / foaie, iar trimiterea în chat e oprită.</div>}
        <div style={{ fontSize: 11.5, color: G.muted }}>Fișierul arată planul de pe ecran. Avertismentele, concediile și datele personale nu intră în fișier.</div>

        <div style={S.sectiune}>Ce exporți</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {optiune('complete', ce, setCe, `Echipele complete (${complete.length})`, 'export-ce-complete', !complete.length)}
          {optiune('toate', ce, setCe, `Tot planul (${plan.echipe.length} echipe)`, 'export-ce-toate', !plan.echipe.length)}
          {optiune('echipa', ce, setCe, 'O echipă', 'export-ce-echipa', !plan.echipe.length)}
          {ce === 'echipa' && (
            <select value={echipaId} onChange={e => alege(setEchipaId)(e.target.value)} aria-label="Echipa exportată" data-test="export-echipa" style={S.input}>
              {plan.echipe.map(e => <option key={e.id} value={e.id}>{e.nume}{e.completa ? ' ✓' : ''}</option>)}
            </select>
          )}
        </div>
        <div style={S.sectiune}>Perioada</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {optiune('saptamana', perioada, setPerioada, `Săptămâna ${fmtZi(plan.zile[0])} – ${fmtZi(plan.zile[6])}`, 'export-sapt')}
          {optiune('zi', perioada, setPerioada, `Ziua aleasă (${ZI_LUNGA[ziIdx]} ${fmtZi(zi)})`, 'export-zi')}
        </div>
        <div style={S.sectiune}>Formatul</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {optiune('pdf', format, setFormat, 'PDF (de tipărit / trimis)', 'export-pdf')}
          {optiune('xlsx', format, setFormat, 'Excel', 'export-xlsx')}
        </div>
        <div style={{ marginTop: 12 }}>
          <button data-test="export-pregateste" disabled={lucreaza} onClick={pregateste} style={{ ...S.btn, background: G.blue, color: G.bg, borderColor: G.blue }}>
            {lucreaza ? 'Se pregătește…' : fisier ? '↻ Pregătește din nou' : 'Pregătește fișierul'}
          </button>
        </div>
        {eroare && <div data-test="export-eroare" style={{ color: G.red, fontSize: 12.5, marginTop: 8 }}>{eroare}</div>}

        {fisier && (<>
          <div data-test="export-fisier" style={{ marginTop: 12, background: G.card, border: `1px solid ${G.border}`, borderRadius: 10, padding: '8px 10px', fontSize: 12.5 }}>
            <div style={{ fontWeight: 700, wordBreak: 'break-all' }}>📎 {fisier.file.name}</div>
            <div style={{ color: G.muted }}>{formatMarime(fisier.file.size)}{fisier.pagini ? ` · ${fisier.pagini} ${fisier.pagini === 1 ? 'pagină' : 'pagini'}` : ''} · {fisier.date.echipe.length} {fisier.date.echipe.length === 1 ? 'echipă' : 'echipe'}</div>
            {ciorne > 0 && <div data-test="export-ciorne" style={{ color: G.yellow }}>⚠ {ciorne === 1 ? 'O echipă nu e marcată completă' : `${ciorne} echipe nu sunt marcate complete`}: în fișier poartă „CIORNA - echipa incompleta”.</div>}
          </div>
          <div style={S.sectiune}>Trimite (alegi tu unde; nimic nu pleacă singur)</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {share && <button data-test="trimite-telefon" style={{ ...S.btn, background: G.green, color: G.bg, borderColor: G.green }} onClick={laPartajare}>📱 Trimite din telefon (WhatsApp, mail…)</button>}
            <button data-test="trimite-descarca" style={S.btn} onClick={() => { descarcaFisier(fisier.file); setInfo({ tip: 'ok', text: 'Fișierul s-a descărcat (vezi „Descărcări”).' }) }}>⬇ Descarcă</button>
            <button data-test="trimite-chat" style={{ ...S.btn, opacity: simulare ? 0.5 : 1 }} disabled={simulare} title={simulare ? 'În simulare nu se trimite nimic în chat' : undefined}
              onClick={() => setChat(true)}>💬 Trimite în chat-ul ERP</button>
            <a data-test="trimite-mail" href={legaturaMail(subiect, corp + '\n\n(atașează fișierul descărcat)')} style={S.btn}>✉ Deschide mailul</a>
            <a data-test="trimite-whatsapp" href={legaturaWhatsApp(corp)} target="_blank" rel="noopener noreferrer" style={S.btn}>🟢 Deschide WhatsApp Web</a>
          </div>
          <div data-test="atasare-manuala" style={{ fontSize: 11.5, color: G.muted, marginTop: 6 }}>
            Mailul și WhatsApp Web se deschid doar cu textul: <b>fișierul nu se atașează singur</b>. Descarcă-l întâi, apoi atașează-l de mână{share ? ' (sau folosește „Trimite din telefon”, care îl trimite direct)' : ''}.
          </div>
          {info && <div data-test="export-info" style={{ fontSize: 12.5, marginTop: 6, color: info.tip === 'ok' ? G.green : G.muted }}>{info.text}</div>}
          {simulare && <div data-test="chat-oprit" style={{ fontSize: 12, color: G.orange, marginTop: 6 }}>În simulare nu se trimite nimic în chat-ul ERP.</div>}
          {chat && !simulare && <TrimiteInChat key={fisier.file.name + fisier.file.size} client={client} fisier={fisier} textImplicit={corp} creeazaMotor={creeazaMotor} onInCurs={laInCurs} />}
        </>)}
      </div>
    </div>
  )
}

// ── Trimiterea în chat-ul ERP: alegi conversația (doar cele în care ești membru, din lista motorului), vezi fișierul și textul, confirmi ──
function TrimiteInChat({ client, fisier, textImplicit, creeazaMotor, onInCurs }) {
  const [uid, setUid] = useState(undefined)        // undefined = se citește, null = fără sesiune
  const [motor, setMotor] = useState(null)
  useEffect(() => {
    let viu = true
    ;(async () => {
      try { const s = await client?.auth?.getSession?.(); if (viu) setUid(s?.data?.session?.user?.id || null) } catch { if (viu) setUid(null) }
    })()
    return () => { viu = false }
  }, [client])
  useEffect(() => {
    if (!uid) return undefined
    const m = creeazaMotor({ client, userId: uid })
    m.porneste()
    setMotor(m)
    return () => { m.opreste(); setMotor(cur => (cur === m ? null : cur)) }
  }, [uid, client, creeazaMotor])
  const st = useSyncExternalStore(motor ? motor.aboneaza : faraMotor, motor ? motor.stare : stareGoala)
  const [cauta, setCauta] = useState('')
  const [ales, setAles] = useState(null)
  const [text, setText] = useState(textImplicit)
  const [trimis, setTrimis] = useState(null)        // { chatId, chei, cuText }
  const [eroare, setEroare] = useState(null)
  const [pornind, setPornind] = useState(false)    // de la „Trimite” până la răspunsul motorului (cheile, verificarea fișierului, punerea în coadă)
  const blocat = useRef(false)

  const doc = trimis ? stareDocChat(st, trimis.chei.doc, true) : { stare: 'nepornit' }
  const txt = trimis?.cuText ? stareTextChat(st, trimis.chei.text, true) : { stare: 'trimis' }
  // „în curs” pentru gardă: și cât trimiterea PORNEȘTE (înainte să existe elementele în coadă), nu doar după
  const inCurs = pornind || (!!trimis && [doc.stare, txt.stare].some(s => s === 'in_curs' || s === 'nesigur'))
  useEffect(() => { onInCurs(inCurs) }, [inCurs, onInCurs])
  useEffect(() => () => onInCurs(false), [onInCurs])

  const conv = useMemo(() => (st.chats || []).map(c => ({ id: c.id, nume: c.name || '', blocat: c.direct === true && c.poate_scrie === false, cand: new Date(c.last_message_at || c.created_at || 0).getTime() || 0 }))
    .filter(c => potrivesteCautarea(c.nume, cauta)).sort((a, b) => b.cand - a.cand), [st.chats, cauta])
  // ținta = conversația aleasă, cât e încă în lista motorului și se poate scrie în ea (căutarea nu o deselectează)
  const tinta = (st.chats || []).filter(c => c.id === ales && !(c.direct === true && c.poate_scrie === false)).map(c => ({ id: c.id, nume: c.name || '' }))[0] || null
  const t = text.trim()

  const trimite = async () => {
    if (blocat.current || !motor || !tinta) return
    if (t.length > LUNGIME_MAXIMA) { setEroare(`Textul are ${t.length} caractere; se pot trimite cel mult ${LUNGIME_MAXIMA}.`); return }
    blocat.current = true
    setPornind(true); onInCurs(true)                // garda o vede IMEDIAT (înaintea primei așteptări)
    setEroare(null)
    try {
      const chei = await cheiChat(fisier.octeti, tinta.id)
      // aceeași conversație, aceleași chei: un element deja în coadă (eșuat) se reia, nu se pune a doua oară
      const reia = cid => { motor.reincearca(cid); return { ok: true } }
      // întâi FIȘIERUL (verificat local înainte de încărcare: tip, mărime, conținut): un refuz aici = nimic trimis, nici textul
      const dejaD = (motor.stare().documente || []).some(x => x.client_id === chei.doc)
      const rd = dejaD ? reia(chei.doc) : await motor.trimiteDocument(tinta.id, fisier.file, { clientId: chei.doc })
      if (!rd?.ok) { setEroare('Fișierul nu s-a putut trimite: ' + faraPunct(rd?.motiv || 'eroare necunoscută') + '. Nu s-a trimis nimic.'); return }
      let cuText = false
      if (t) {
        const dejaT = (motor.stare().coada || []).some(x => x.client_id === chei.text)
        const rt = dejaT ? reia(chei.text) : motor.trimiteText(tinta.id, t, { clientId: chei.text })
        if (rt?.ok) cuText = true
        else setEroare('Fișierul pleacă, dar textul nu s-a putut pune în coadă: ' + (rt?.motiv || 'eroare necunoscută'))
      }
      setTrimis({ chatId: tinta.id, nume: tinta.nume, chei, cuText })
    } catch (e) {
      setEroare('Trimiterea nu a pornit: ' + faraPunct(e?.message || e) + '. Nu s-a trimis nimic.')
    } finally { blocat.current = false; setPornind(false) }
  }
  const linie = (eticheta, s, cid) => (
    <div data-test={'chat-stare-' + eticheta} data-stare={s.stare} style={{ fontSize: 12.5, color: s.stare === 'trimis' ? G.green : s.stare === 'esuat' ? G.red : s.stare === 'nesigur' ? G.yellow : G.muted }}>
      {eticheta === 'doc' ? '📎 Fișierul' : '💬 Textul'}:{' '}
      {s.stare === 'trimis' ? 'trimis ✓'
        : s.stare === 'esuat' ? <>nu s-a trimis ({s.motiv}) <button data-test={'chat-reia-' + eticheta} style={{ ...S.btn, padding: '3px 8px', fontSize: 12 }} onClick={() => motor?.reincearca(cid)}>Reîncearcă</button></>
          : s.stare === 'nesigur' ? 'nu se știe încă dacă a ajuns (legătura s-a întrerupt); se verifică singur, cu aceeași cheie, fără să se dubleze'
            : `se trimite…${s.progres ? ` ${Math.round(s.progres * 100)}%` : ''}`}
    </div>
  )

  if (uid === undefined) return <div style={{ fontSize: 12.5, color: G.muted, marginTop: 8 }}>Se pregătește chat-ul…</div>
  if (!uid) return <div data-test="chat-fara-sesiune" style={{ fontSize: 12.5, color: G.red, marginTop: 8 }}>Nu ești logat în ERP: chat-ul nu e disponibil.</div>
  return (
    <div data-test="chat-trimitere" style={{ marginTop: 10, background: G.card, border: `1px solid ${G.border}`, borderRadius: 10, padding: 10 }}>
      {trimis ? (<>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>În „{trimis.nume}”</div>
        {trimis.cuText && linie('text', txt, trimis.chei.text)}
        {linie('doc', doc, trimis.chei.doc)}
      </>) : (<>
        <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>Alege conversația (doar cele în care ești membru)</div>
        {st.chatsEroare && <div style={{ color: G.red, fontSize: 12 }}>Lista conversațiilor nu s-a putut citi: {st.chatsEroare}</div>}
        <input value={cauta} onChange={e => setCauta(e.target.value)} placeholder="Caută conversația…" aria-label="Caută conversația" data-test="chat-cauta" style={{ ...S.input, width: '100%', boxSizing: 'border-box', marginBottom: 6 }} />
        <div style={{ maxHeight: 180, overflowY: 'auto', display: 'grid', gap: 4 }}>
          {!st.chatsIncarcat && !st.chatsEroare && <div style={{ fontSize: 12, color: G.muted }}>Se încarcă…</div>}
          {st.chatsIncarcat && !conv.length && <div style={{ fontSize: 12, color: G.muted }}>Nicio conversație.</div>}
          {conv.map(c => (
            <button key={c.id} data-test={'chat-conv-' + c.id} disabled={c.blocat} onClick={() => setAles(c.id)} aria-pressed={ales === c.id}
              style={{ ...S.chip, textAlign: 'left', borderRadius: 8, opacity: c.blocat ? 0.45 : 1, background: ales === c.id ? G.blue + '33' : G.card, borderColor: ales === c.id ? G.blue : G.border }}>
              {c.nume || 'conversație'}{c.blocat ? ' (doar citire)' : ''}
            </button>
          ))}
        </div>
        {tinta && (
          <div data-test="chat-previzualizare" style={{ marginTop: 8 }}>
            <div style={{ fontSize: 12.5 }}>Se trimite în <b>„{tinta.nume}”</b>: <b>📎 {fisier.file.name}</b> ({formatMarime(fisier.file.size)})</div>
            <textarea value={text} onChange={e => setText(e.target.value)} rows={4} aria-label="Textul mesajului" data-test="chat-text" style={{ ...S.input, width: '100%', boxSizing: 'border-box', marginTop: 6, fontFamily: 'inherit' }} />
            <div style={{ fontSize: 11, color: G.muted }}>Textul e opțional (gol = doar fișierul).</div>
            <button data-test="chat-confirma" onClick={trimite} disabled={!motor} style={{ ...S.btn, marginTop: 6, background: G.blue, color: G.bg, borderColor: G.blue }}>Trimite în „{tinta.nume}”</button>
          </div>
        )}
      </>)}
      {eroare && <div data-test="chat-eroare" style={{ color: G.red, fontSize: 12.5, marginTop: 6 }}>{eroare}</div>}
    </div>
  )
}
