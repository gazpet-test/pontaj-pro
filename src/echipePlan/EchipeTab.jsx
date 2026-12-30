// EchipeTab.jsx — fila „👥 Echipe” din Execuție: planificarea oamenilor, utilajelor și mașinilor pe echipe, pe săptămână, cu modificări pe zi.
// DOAR planificare și DOAR citiri: nicio scriere în BD (salvarea vine în pasul 2, prin RPC, cu versiune). Fila o vede doar owner-ul până atunci.
// Echipele rămân de pe o zi pe alta: săptămâna fără plan propriu pornește din ultima zi planificată (banda „Preluat din …”); zilele trecute nu se schimbă.
// Oamenii în ordinea pontării din ultima zi cu prezenți, utilajele în ordinea alimentărilor pe șantier (echipePlanListe.js), ca nimeni să nu caute prin sute.
// Tras cu degetul / mouse-ul (tragere.js, fără librărie) + alternativa fără tras („Mută în…”, pentru tastatură și telefoane slabe).
// Mod simulare: aceleași ecrane pe datele CITITE ale proiectului sau pe date sintetice; săptămânile modificate rămân în memoria simulării (nu în BD),
// ca preluarea în săptămâna următoare să se poată încerca; generatorul cu sămânță fixă rulează N mutări și raportează.
import { useState, useEffect, useMemo, useRef, useCallback, memo } from 'react'
import {
  ziRoAzi, luniaSaptamanii, adaugaZile, ZILE_SCURT, fmtZi, fmtZiAn, MODURI, MOD_IMPLICIT, TIPURI_SARCINA, muta, echipaNoua, editeazaEchipa, dizolva,
  coloaneZi, istoricNou, aplica, anuleaza, reface, diferente, calculeazaAvertismente, rezumatAvertismente, graveDeConfirmat, NIVELURI,
  numaratori, potrivesteFiltru, numeEchipa, eSudor, genereazaSintetic, ruleazaMutariAleatoare, preiaPlan, ultimaZiPlanificata, ziTrecuta, eExceptie, schimbaTrecutul,
  marcheazaCompleta, echipeComplete, bifePierdute, avertismenteEchipa,
} from './echipePlanLogica.js'
import EchipeExport from './EchipeExport.jsx'
import { incarcaPlanProiect, FEREASTRA_PONTAJ_ZILE } from './echipePlanDate.js'
import { pontajPeZile, ordineUtilaje, sectiuniNealocati, marcajeZi } from './echipePlanListe.js'
import { activa, ultimulCastiga } from '../instruiriZilnice/utilajeMpApi.js'
import { creeazaTragere, TINTA_NEALOCATI } from './tragere.js'
import { seteazaGarda, armeazaInapoi } from './gardaParasire.js'

const G = {
  bg: '#0D1117', surface: '#161B22', card: '#1C2128', card2: '#21262D', text: '#E6EDF3', muted: '#8B949E', dim: '#6E7681', border: '#30363D',
  blue: '#58A6FF', green: '#2EA043', yellow: '#D29922', orange: '#F0883E', red: '#F85149', purple: '#A371F7', teal: '#2DD4BF',
}
const S = {
  btn: { padding: '7px 12px', borderRadius: 8, border: `1px solid ${G.border}`, background: G.card2, color: G.text, cursor: 'pointer', fontSize: 12.5, fontWeight: 600, whiteSpace: 'nowrap' },
  input: { padding: '7px 10px', borderRadius: 8, border: `1px solid ${G.border}`, background: G.bg, color: G.text, fontSize: 13, minWidth: 0 },
  chip: { padding: '5px 10px', borderRadius: 999, border: `1px solid ${G.border}`, background: G.card, color: G.text, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap' },
}
const ICON = { om: '👷', utilaj: '🚜', masina: '🚗' }
const CUL_NIVEL = { grav: G.red, atentie: G.yellow, neverificat: G.muted }
const SEMN_NIVEL = { grav: '⛔', atentie: '⚠', neverificat: '?', nota: '·' }
const CUL_MARCAJ = { nou: G.teal, absent: G.orange, nepontat: G.dim, alimentare: G.dim, alt_santier: G.yellow }
const LIMITA_ISTORIC = 300
const TEXT_PARASIRE = 'Ai modificări nesalvate în planul echipelor (în pasul acesta salvarea nu există încă). Pleci fără ele?'
const ETICHETA_SARCINA = { tronson: 'Tronson', activitate: 'Activitate', text: 'Text' }
const ZI_LUNGA = ['luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă', 'duminică']
const numeZi = z => { const d = new Date(z + 'T12:00:00Z').getUTCDay(); return ZI_LUNGA[(d + 6) % 7] + ' ' + fmtZiAn(z) }

// lățimea ecranului (telefon = o echipă pe ecran, cu trecere laterală)
function useIngust(prag = 720) {
  const citeste = () => (typeof window !== 'undefined' && window.innerWidth ? window.innerWidth < prag : false)
  const [ingust, setIngust] = useState(citeste)
  useEffect(() => {
    const f = () => setIngust(citeste())
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return ingust
}

// ── Cartonașul unei resurse (memo: se re-randează doar când i se schimbă selecția / avertismentele / marcajele) ──
const Cartonas = memo(function Cartonas({ r, av, marc, exceptie, selectat, onComuta, onApasa }) {
  const vizibile = av.filter(a => NIVELURI.includes(a.nivel))
  const niveluri = NIVELURI.filter(n => vizibile.some(a => a.nivel === n))
  const titlu = [...av.map(a => `${SEMN_NIVEL[a.nivel]} ${a.text}`), ...(marc || []).map(m => m.text), exceptie ? 'Doar în ziua asta (nu se preia mai departe)' : ''].filter(Boolean).join('\n')
  return (
    <div data-cartonas={r.cheie} onPointerDown={e => onApasa(e, r.cheie)} onContextMenu={e => e.preventDefault()} title={titlu || undefined}
      style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 8px', marginBottom: 6, borderRadius: 8, cursor: 'grab',
        background: selectat ? '#1F6FEB33' : G.card, border: `1px solid ${selectat ? G.blue : niveluri.includes('grav') ? G.red + '88' : G.border}`,
        userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none', touchAction: 'manipulation' }}>
      <input type="checkbox" checked={selectat} onChange={() => onComuta(r.cheie)} onPointerDown={e => e.stopPropagation()}
        aria-label={'Selectează ' + r.eticheta} data-bifa={r.cheie} style={{ width: 18, height: 18, flexShrink: 0, cursor: 'pointer' }} />
      <span style={{ fontSize: 15, flexShrink: 0 }}>{ICON[r.tip]}</span>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: 12.5, fontWeight: 600, color: G.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {r.eticheta}{eSudor(r) && <span title="Sudor" style={{ marginLeft: 4 }}>🔥</span>}
          {exceptie && <span data-exceptie={r.cheie} title="Doar în ziua asta" style={{ marginLeft: 4, fontSize: 10, color: G.purple }}>1 zi</span>}
        </div>
        <div style={{ fontSize: 11, color: G.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {r.functie || r.detaliu || ''}
          {marc?.map((m, k) => <span key={k} data-marcaj={m.ton} style={{ marginLeft: 6, color: CUL_MARCAJ[m.ton] || G.dim, fontWeight: m.ton === 'nou' ? 700 : 500 }}>{m.text}</span>)}
        </div>
        {vizibile.length > 0 && (
          <div data-avertismente={r.cheie} style={{ fontSize: 10.5, marginTop: 2, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {vizibile.slice(0, 2).map((a, k) => <span key={k} style={{ color: CUL_NIVEL[a.nivel] }}>{SEMN_NIVEL[a.nivel]} {a.text}</span>)}
            {vizibile.length > 2 && <span style={{ color: G.muted }}>+{vizibile.length - 2}</span>}
          </div>
        )}
      </div>
    </div>
  )
})

// ── Antetul unei echipe: nume, sarcină, numărători, bifa „Echipă completă”, redenumire / sarcină / dizolvare ──
function AntetEchipa({ echipa, nr, rez, onEditeaza, onDizolva, onCompleta, blocat }) {
  const [edit, setEdit] = useState(null)   // null | { nume, tip, valoare }
  const nrTxt = `👷 ${nr.oameni} · 🔥 ${nr.sudori} · 🚜 ${nr.utilaje}` + (nr.masini ? ` · 🚗 ${nr.masini}` : '')
  if (!echipa) {
    return (
      <div style={{ padding: '8px 10px', borderBottom: `1px solid ${G.border}` }}>
        <div style={{ fontSize: 13.5, fontWeight: 800, color: G.muted }}>Nealocați</div>
        <div style={{ fontSize: 11, color: G.muted, marginTop: 2 }}>{nrTxt}</div>
      </div>
    )
  }
  if (edit && !blocat) {
    return (
      <div style={{ padding: 8, borderBottom: `1px solid ${G.border}`, display: 'grid', gap: 6 }}>
        <input value={edit.nume} onChange={e => setEdit({ ...edit, nume: e.target.value })} aria-label="Numele echipei" data-test="antet-nume" style={S.input} maxLength={60} />
        <div style={{ display: 'flex', gap: 6 }}>
          <select value={edit.tip} onChange={e => setEdit({ ...edit, tip: e.target.value })} aria-label="Tipul sarcinii" style={{ ...S.input, flex: '0 0 auto' }}>
            {TIPURI_SARCINA.map(t => <option key={t} value={t}>{ETICHETA_SARCINA[t]}</option>)}
          </select>
          <input value={edit.valoare} onChange={e => setEdit({ ...edit, valoare: e.target.value })} placeholder="Sarcina (opțional)" aria-label="Sarcina echipei" data-test="antet-sarcina" style={{ ...S.input, flex: 1 }} maxLength={200} />
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button data-test="antet-salveaza" style={{ ...S.btn, background: G.blue, color: G.bg }} onClick={() => {
            // refuz (nume luat, sarcină prea lungă, miezul nopții) = nimic aplicat, mesajul rămâne, editorul rămâne deschis cu ce s-a scris
            if (onEditeaza(echipa, { nume: edit.nume, sarcina: edit.valoare.trim() ? { tip: edit.tip, valoare: edit.valoare } : null })) setEdit(null)
          }}>Gata</button>
          <button style={S.btn} onClick={() => setEdit(null)}>Renunță</button>
        </div>
      </div>
    )
  }
  return (
    <div style={{ padding: '8px 10px', borderBottom: `1px solid ${G.border}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <div style={{ fontSize: 13.5, fontWeight: 800, color: G.text, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{echipa.nume}</div>
        {!blocat && <>
          <button title="Redenumește / sarcina" aria-label={'Editează ' + echipa.nume} data-test={'edit-' + echipa.id}
            onClick={() => setEdit({ nume: echipa.nume, tip: echipa.sarcina?.tip || 'tronson', valoare: echipa.sarcina?.valoare || '' })}
            style={{ ...S.btn, padding: '3px 7px' }}>✎</button>
          <button title="Dizolvă echipa de azi încolo (membrii merg la Nealocați)" aria-label={'Dizolvă ' + echipa.nume} data-test={'dizolva-' + echipa.id}
            onClick={() => onDizolva(echipa.id)} style={{ ...S.btn, padding: '3px 7px', color: G.red }}>✕</button>
        </>}
      </div>
      {echipa.sarcina && <div style={{ fontSize: 11, color: G.teal, marginTop: 2 }}>{ETICHETA_SARCINA[echipa.sarcina.tip]}: {echipa.sarcina.valoare}</div>}
      <div style={{ fontSize: 11, color: G.muted, marginTop: 2 }}>
        {nrTxt}
        {rez && rez.grav > 0 && <span style={{ color: G.red, marginLeft: 6 }}>⛔ {rez.grav}</span>}
        {rez && rez.atentie > 0 && <span style={{ color: G.yellow, marginLeft: 6 }}>⚠ {rez.atentie}</span>}
      </div>
      <label data-test={'completa-' + echipa.id} style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 5, fontSize: 12, fontWeight: 700, cursor: blocat ? 'default' : 'pointer',
        color: echipa.completa ? G.green : G.muted }} title={blocat ? 'Săptămână trecută: doar citire' : 'Bifează când echipa e gata pe săptămâna aceasta; orice schimbare a echipei scoate bifa'}>
        <input type="checkbox" checked={echipa.completa === true} disabled={blocat} onChange={e => onCompleta(echipa.id, e.target.checked)}
          aria-label={'Echipă completă: ' + echipa.nume} style={{ width: 17, height: 17, margin: 0 }} />
        {echipa.completa ? '✓ Echipă completă' : 'Echipă completă'}
      </label>
    </div>
  )
}

// ── O coloană (Nealocați sau o echipă) = țintă de tras. Nealocați are secțiuni (deschise / pliate); căutarea le deschide pe toate. ──
const Coloana = memo(function Coloana({ idTinta, echipa, chei, sectiuni, deschise, onPliaza, cautareActiva, totalChei, resurse, harta, marcaje, plan, ziIdx, selectie, onComuta, onApasa, nr, rez, ingust, onEditeaza, onDizolva, onCompleta, blocat }) {
  const card = c => <Cartonas key={c} r={resurse[c]} av={harta[c]?.[ziIdx] || []} marc={marcaje[c]} exceptie={eExceptie(plan, c, ziIdx)} selectat={selectie.has(c)} onComuta={onComuta} onApasa={onApasa} />
  const nimic = <div style={{ fontSize: 12, color: G.dim, textAlign: 'center', padding: '14px 4px' }}>{totalChei ? 'Nimic pe filtrul ales' : 'Trage aici'}</div>
  return (
    <div data-tinta={idTinta} data-coloana={idTinta}
      style={{ flex: ingust ? '0 0 100%' : '0 0 260px', width: ingust ? '100%' : 260, scrollSnapAlign: 'start', background: G.surface,
        border: `1px solid ${G.border}`, borderRadius: 10, display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
      <AntetEchipa echipa={echipa} nr={nr} rez={rez} onEditeaza={onEditeaza} onDizolva={onDizolva} onCompleta={onCompleta} blocat={blocat} />
      <div data-derulare="1" style={{ padding: 8, overflowY: 'auto', maxHeight: ingust ? '62vh' : '64vh', minHeight: 80 }}>
        {sectiuni ? (<>
          {sectiuni.map(s => {
            const deschisa = s.id in deschise ? deschise[s.id] : (cautareActiva || !s.pliat)
            return (
              <div key={s.id} data-sectiune={s.id} style={{ marginBottom: 6 }}>
                <button data-test={'sectiune-' + s.id} aria-expanded={deschisa} onClick={() => onPliaza(s, deschisa)}
                  style={{ width: '100%', textAlign: 'left', background: 'transparent', border: 'none', color: G.muted, fontSize: 11.5, fontWeight: 700, padding: '4px 2px', cursor: 'pointer' }}>
                  {deschisa ? '▾' : '▸'} {s.titlu} <span style={{ fontWeight: 500 }}>({s.chei.length})</span>
                </button>
                {deschisa && s.chei.map(card)}
              </div>
            )
          })}
          {!sectiuni.length && nimic}
        </>) : (<>
          {chei.map(card)}
          {!chei.length && nimic}
        </>)}
      </div>
    </div>
  )
})

// optiuniPdf / nav / creeazaMotor: doar pentru teste (măsurarea PDF-ului, navigator.share, motorul chat-ului)
export default function EchipeTab({ proiect, client, isOwner = false, acum = () => new Date(), intarziereTactil = 400, verificaZiMs = 60000, optiuniPdf, nav, creeazaMotor }) {
  const proiectId = proiect?.id ?? null
  const [luni, setLuni] = useState(() => luniaSaptamanii(ziRoAzi(acum())))
  const [simulare, setSimulare] = useState(false)
  const [sursa, setSursa] = useState('proiect')   // în simulare: 'proiect' (datele citite) | 'sintetic'
  const [reincarcare, setReincarcare] = useState(0)
  const [date, setDate] = useState(null)          // { plan0, ctx, corectii, liste, cheie, dinMemorie }
  const [eroare, setEroare] = useState(null)
  const [ist, setIst] = useState(null)
  const [ziIdx, setZiIdx] = useState(0)
  const [modMutare, setModMutare] = useState(MOD_IMPLICIT)
  const [tipuri, setTipuri] = useState({ om: true, utilaj: true, masina: true })
  const [cautare, setCautare] = useState('')
  const [selectie, setSelectie] = useState(() => new Set())
  const [confirmare, setConfirmare] = useState(null)
  const [confirmaCompleta, setConfirmaCompleta] = useState(null)   // { id, nume, av, plan }: bifa unei echipe cu avertismente GRAVE
  const [exportDeschis, setExportDeschis] = useState(false)
  const [mesaj, setMesaj] = useState(null)
  const [raport, setRaport] = useState(null)
  const [gen, setGen] = useState({ n: '1000', samanta: '7' })
  const [numeNou, setNumeNou] = useState(null)
  const [mutaIn, setMutaIn] = useState('')
  const [deschise, setDeschise] = useState({})     // { idSecțiune: true | false } = alegerea omului; lipsă = implicit (pliată / deschisă; căutarea le deschide)
  const [unelte, setUnelte] = useState(false)     // pe telefon: căutarea, filtrele, echipa nouă, generatorul stau sub „⚙ Unelte”
  const ingust = useIngust()
  const cuUnelte = !ingust || unelte
  // ziua de azi (ora României) = STARE: ce arată ecranul. Ceasul se recitește la fiecare aplicare (ziuaCurenta) și periodic (miezul nopții cu fila deschisă)
  const [azi, setAzi] = useState(() => ziRoAzi(acum()))
  const acumRef = useRef(acum); acumRef.current = acum

  // memoria simulării: săptămânile modificate în simulare ({ cheieSursa: { luni: plan } }); NU se scrie nicăieri, se pierde la ieșirea din simulare
  const memorie = useRef({})
  const cheieMem = `${proiectId}|${sursa}`

  // refs pentru gesturi și acțiuni (callback-uri stabile → cartonașele nu se re-randează inutil)
  const istRef = useRef(null); istRef.current = ist
  const dateRef = useRef(null); dateRef.current = date
  const selRef = useRef(selectie); selRef.current = selectie
  const ziRef = useRef(ziIdx); ziRef.current = ziIdx
  const modRef = useRef(modMutare); modRef.current = modMutare
  const aziRef = useRef(azi); aziRef.current = azi
  const plan = ist?.prezent || null
  const modificat = !!(ist && date && ist.prezent !== date.plan0)
  const inMemorie = simulare && Object.keys(memorie.current[cheieMem] || {}).length > 0
  const arePierderi = modificat || inMemorie
  const modRefM = useRef(false); modRefM.current = arePierderi

  const arata = useCallback((text, tip = 'ok') => setMesaj({ text, tip }), [])
  // Ziua recitită din ceas în momentul APLICĂRII (mutare, confirmare, anulare, refacere, dizolvare, sarcină, redenumire, echipă nouă).
  // `vazuta` = ziua pe care o arăta ecranul când omul a pornit operația (implicit: cea randată acum). Dacă între timp a trecut miezul nopții:
  // NIMIC nu se aplică, ecranul se re-randează cu ziua nouă (zilele de dinainte primesc 🔒) și omul reia operația pe ce vede.
  const ziuaCurenta = useCallback((vazuta = aziRef.current) => {
    const z = ziRoAzi(acumRef.current())
    if (z === vazuta && z === aziRef.current) return z
    setAzi(z)
    arata(`Nu s-a schimbat nimic: a trecut miezul nopții (azi e ${numeZi(z)}), iar zilele de dinainte nu se mai schimbă. Ecranul s-a actualizat; reia operația.`, 'err')
    return null
  }, [arata])
  // fila lăsată deschisă peste miezul nopții, fără nicio acțiune: ecranul se actualizează singur
  useEffect(() => {
    if (!isOwner) return undefined
    const t = setInterval(() => {
      const z = ziRoAzi(acumRef.current())
      if (z !== aziRef.current) { setAzi(z); arata(`A trecut miezul nopții: azi e ${numeZi(z)}; zilele de dinainte nu se mai schimbă.`, 'info') }
    }, verificaZiMs)
    return () => clearInterval(t)
  }, [isOwner, verificaZiMs, arata])

  // ── încărcarea (L24: generație + id-ul proiectului; schimbarea proiectului / săptămânii în timpul citirii nu amestecă datele) ──
  const cititor = useRef(null)
  if (!cititor.current) cititor.current = ultimulCastiga()
  useEffect(() => {
    if (!isOwner || proiectId == null) return undefined
    const g = cititor.current.nou()
    setDate(null); setIst(null); setEroare(null); setSelectie(new Set()); setRaport(null); setConfirmare(null); setConfirmaCompleta(null); setExportDeschis(false); setMesaj(null)
    const mem = simulare ? (memorie.current[cheieMem] ||= {}) : {}
    const ziPreluare = ultimaZiPlanificata(mem, luni)   // în pasul 2: ultima zi planificată din BD; acum doar memoria simulării
    ;(async () => {
      try {
        let rez
        const aziAcum = ziRoAzi(acum())
        if (simulare && sursa === 'sintetic') {
          const s = genereazaSintetic({ saptamana: luni, samanta: 1 })
          const p = ziPreluare ? preiaPlan({ sursa: ziPreluare, saptamana: luni, resurse: s.plan.ordine.map(c => s.plan.resurse[c]) }).plan : s.plan
          rez = { plan0: p, ctx: s.ctx, corectii: [], liste: { siteId: s.siteId, pz: pontajPeZile(s.pontaj, s.siteId), activeMeta: s.active, alimentari: s.alimentari, alocariUtilaje: [],
            pontaj: { stare: 'ok' }, alimentare: { stare: 'ok' }, instruiri: { stare: 'ok' } } }
        } else {
          const r = await incarcaPlanProiect(client, { proiectId, luni, esteOwner: isOwner === true, ziPreluare, azi: aziAcum })
          rez = { plan0: r.plan, ctx: r.ctx, corectii: r.corectii, liste: r.liste }
        }
        if (!cititor.current.curent(g)) return
        if (mem[luni]) rez = { ...rez, plan0: mem[luni], dinMemorie: true }   // săptămâna planificată deja în simulare
        setDate({ ...rez, cheie: `${proiectId}|${luni}|${simulare ? sursa : 'real'}` })
        setIst(istoricNou(rez.plan0))
        const iAzi = rez.plan0.zile.indexOf(aziAcum)
        setZiIdx(iAzi >= 0 ? iAzi : 0)
        setAzi(aziAcum)   // datele noi se arată cu ziua citită la încărcare
      } catch (e) {
        if (cititor.current.curent(g)) setEroare(e?.message || String(e))
      }
    })()
    return () => cititor.current.invalideaza()
  }, [client, proiectId, luni, simulare, sursa, reincarcare, isOwner]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── fereastra „Exportă / trimite”: ACEEAȘI gardă ca în fereastră (trimitere în chat în curs = întrebare) pe orice cale care o închide
  // din afară: săptămâna, simularea, sursa, fila / proiectul în Execuție, închiderea paginii, butonul „Înapoi” ──
  const gardaExport = useRef(null)
  const [exportInCurs, setExportInCurs] = useState(false)
  const exportInCursRef = useRef(false)
  const laExportInCurs = useCallback(v => { exportInCursRef.current = v; setExportInCurs(v) }, [])
  // butoanele din AFARA filei (bara modulelor, fila din Execuție etc.; cu fereastra deschisă se ajunge la ele din tastatură): se întreabă ÎNAINTE ca
  // apăsarea să ajungă la buton; „nu” = apăsarea nu se execută. După „da”, aceeași apăsare nu mai întreabă a doua oară.
  const oprireAcceptata = useRef(false)
  const potOpriExportul = () => oprireAcceptata.current || !gardaExport.current || gardaExport.current() === true
  useEffect(() => {
    if (!exportInCurs) return undefined
    const w = window
    const laClic = e => {
      const t = e.target
      if (!exportInCursRef.current || t?.closest?.('[data-test="echipe-tab"], a[download]')) return
      if (potOpriExportul()) { oprireAcceptata.current = true; w.setTimeout(() => { oprireAcceptata.current = false }, 0) } else { e.preventDefault(); e.stopImmediatePropagation() }
    }
    w.addEventListener('click', laClic, true)
    return () => w.removeEventListener('click', laClic, true)
  }, [exportInCurs]) // eslint-disable-line react-hooks/exhaustive-deps
  // ── „modificări nesalvate”: întrebare înainte de a pleca (fila / proiectul în Execuție, închiderea paginii, butonul „Înapoi” al browserului) ──
  const potPleca = () => potOpriExportul() && (!modRefM.current || window.confirm(TEXT_PARASIRE))
  useEffect(() => {
    seteazaGarda(potPleca)
    const laInchidere = e => { if (modRefM.current || exportInCursRef.current) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', laInchidere)
    return () => { seteazaGarda(null); window.removeEventListener('beforeunload', laInchidere) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const pazit = arePierderi || exportInCurs
  useEffect(() => {
    if (!pazit) return undefined
    const g = armeazaInapoi(window, potPleca)
    // dezarmare: dacă modificările au dispărut (anulare, ieșire din simulare) și nicio trimitere nu e în curs, santinela se scoate;
    // la părăsirea filei rămâne (vezi gardaParasire.js)
    return () => g.dezarmeaza(!modRefM.current && !exportInCursRef.current)
  }, [pazit]) // eslint-disable-line react-hooks/exhaustive-deps
  const potPierde = potPleca

  const harta = useMemo(() => (date ? calculeazaAvertismente(date.plan0, date.ctx) : null), [date])
  const hartaRef = useRef(null); hartaRef.current = harta

  // ── operațiile pe plan (refuz = mesaj, planul neschimbat); `fn(plan, azi)` primește ziua RECITITĂ din ceas (null = a trecut miezul nopții: nimic) ──
  // Orice operație care schimbă o echipă bifată „completă” îi scoate bifa (logica): mesajul o spune VIZIBIL (galben), cu numele echipelor.
  const ruleaza = useCallback((fn, textOk, { vazuta, bifaExplicita = false } = {}) => {
    const cur = istRef.current
    if (!cur) return null
    const z = ziuaCurenta(vazuta)
    if (!z) return null
    const r = fn(cur.prezent, z)
    if (!r.ok) { arata('Nu s-a schimbat nimic: ' + r.motiv, r.motiv === 'deja acolo' ? 'info' : 'err'); return r }
    const nou = aplica(cur, r, { limita: LIMITA_ISTORIC })
    istRef.current = nou; setIst(nou)
    const pierdute = bifaExplicita ? [] : bifePierdute(cur.prezent, r.plan)
    const txtP = pierdute.length ? `${pierdute.map(e => `„${e.nume}”`).join(', ')} nu mai ${pierdute.length === 1 ? 'e marcată completă' : 'sunt marcate complete'}: echipa s-a schimbat (bifează din nou când e gata)` : ''
    const txt = textOk ? (typeof textOk === 'function' ? textOk(r) : textOk) : ''
    if (txt || txtP) arata([txt, txtP].filter(Boolean).join(' · '), txtP ? 'warn' : 'ok')
    return r
  }, [arata, ziuaCurenta])
  // `optiuni.azi` = ziua cu care s-a cerut mutarea (și s-au calculat avertismentele de confirmat): dacă ceasul a trecut între timp de miezul nopții
  // (ex. confirmarea apăsată după 00:00), mutarea NU se aplică
  const aplicaMutarea = useCallback((chei, tinta, optiuni) => {
    const p0 = istRef.current?.prezent
    const r = ruleaza((p, z) => muta(p, chei, tinta, { ...optiuni, azi: z }), () => `${chei.length === 1 ? p0.resurse[chei[0]].eticheta : chei.length + ' resurse'} → ${numeEchipa(p0, tinta)} (${MODURI[optiuni.mod].toLowerCase()}${optiuni.mod === 'saptamana' ? '' : ', ' + fmtZi(optiuni.zi)})`, { vazuta: optiuni.azi })
    if (r?.ok) setSelectie(new Set())
  }, [ruleaza])
  // mutarea cerută (tras sau „Mută în…”): ziua recitită din ceas ÎNAINTE de avertismente; avertismentele GRAVE se confirmă, restul nu blochează
  const cereMutare = useCallback((chei, tinta, vazuta = aziRef.current) => {
    const cur = istRef.current
    if (!cur || !chei.length) return
    const z = ziuaCurenta(vazuta)
    if (!z) return
    const optiuni = { mod: modRef.current, zi: cur.prezent.zile[ziRef.current], azi: z }
    const grave = graveDeConfirmat(cur.prezent, hartaRef.current, chei, tinta, optiuni)
    if (grave.length) { setConfirmare({ chei, tinta, optiuni, grave }); return }
    aplicaMutarea(chei, tinta, optiuni)
  }, [aplicaMutarea, ziuaCurenta])
  const cereRef = useRef(cereMutare); cereRef.current = cereMutare

  // contextul gestului = DATELE încărcate (obiectul, nu doar cheia: o reîncărcare a aceleiași săptămâni e alt context) + ziua:
  // o tragere începută într-un context NU se aplică în altul (proiect, săptămână, sursă, simulare, reîncărcare, zi)
  const gestRef = useRef(null)
  const tragere = useRef(null)
  if (!tragere.current) {
    tragere.current = creeazaTragere({ intarziereTactil, onLasa: (chei, tinta) => {
      const g = gestRef.current; gestRef.current = null
      if (!g || g.date !== dateRef.current || g.zi !== ziRef.current) { arata('Nu s-a schimbat nimic: datele, săptămâna sau ziua s-au schimbat în timpul tragerii', 'err'); return }
      cereRef.current(chei, tinta, g.azi)   // ziua de azi de la începutul gestului: miezul nopții trecut între timp = nimic mutat
    } })
  }
  useEffect(() => () => tragere.current?.anuleaza(), [])
  // orice schimbare a datelor (săptămână / sursă / proiect / simulare / reîncărcare), a zilei alese sau a zilei de azi (miezul nopții) anulează gestul în curs
  useEffect(() => { tragere.current?.anuleaza(); gestRef.current = null }, [date, ziIdx, azi])
  const laApasare = useCallback((e, cheie) => {
    const p = istRef.current?.prezent
    if (!p) return
    const sel = selRef.current
    const chei = sel.has(cheie) ? p.ordine.filter(c => sel.has(c)) : [cheie]
    gestRef.current = { date: dateRef.current, zi: ziRef.current, azi: aziRef.current }
    tragere.current.apasa(e, chei, p.resurse[cheie].eticheta)
  }, [])
  const comuta = useCallback(cheie => setSelectie(prev => { const n = new Set(prev); if (n.has(cheie)) n.delete(cheie); else n.add(cheie); return n }), [])

  // întoarce true = editorul se poate închide (aplicat sau nimic de schimbat); false = refuz, editorul rămâne deschis
  const laEditare = useCallback((echipa, v) => {
    const p = istRef.current?.prezent
    if (p && editeazaEchipa(p, echipa.id, v).motiv === 'nimic de schimbat') return true
    return !!ruleaza((q, z) => editeazaEchipa(q, echipa.id, v, { azi: z }), 'Echipa a fost actualizată')?.ok
  }, [ruleaza])
  const laDizolvare = useCallback(id => {
    const p = istRef.current?.prezent
    const e = p?.echipe.find(x => x.id === id)
    const vazuta = aziRef.current   // ziua de când s-a deschis întrebarea (miezul nopții poate trece cât stă deschisă)
    if (!e || !window.confirm(`Dizolvi „${e.nume}” de azi încolo? Membrii ei merg la Nealocați; zilele trecute rămân cum au fost. Se poate anula.`)) return
    ruleaza((x, z) => dizolva(x, id, { azi: z }), r => (r.ramane ? `„${e.nume}” e goală de azi încolo (rămâne în zilele trecute)` : `„${e.nume}” dizolvată; membrii sunt la Nealocați`), { vazuta })
  }, [ruleaza])
  // bifa „Echipă completă”: ziua recitită din ceas ÎNAINTE de avertismente (săptămâna trecută între timp = refuz în logică);
  // la bifare se arată avertismentele echipei (zilele în care se mai poate schimba); cele GRAVE se confirmă într-o fereastră
  const laCompleta = useCallback((id, val) => {
    const p = istRef.current?.prezent
    const e = p?.echipe.find(x => x.id === id)
    if (!e) return
    const z = ziuaCurenta()
    if (!z) return
    if (!val) { ruleaza((x, zz) => marcheazaCompleta(x, id, false, { azi: zz }), `„${e.nume}” nu mai e marcată completă`, { vazuta: z, bifaExplicita: true }); return }
    const av = avertismenteEchipa(p, hartaRef.current, id, { azi: z })
    if (av.grav.length) { setConfirmaCompleta({ id, nume: e.nume, av, plan: p, azi: z }); return }
    const rest = [av.atentie.length && `⚠ ${av.atentie.length} de atenție`, av.neverificat.length && `? ${av.neverificat.length} neverificate`].filter(Boolean)
    ruleaza((x, zz) => marcheazaCompleta(x, id, true, { azi: zz }), `„${e.nume}” e marcată completă` + (rest.length ? ` (avertismente: ${rest.join(', ')} — vezi cartonașele)` : ' (fără avertismente)'), { vazuta: z, bifaExplicita: true })
  }, [ruleaza, ziuaCurenta])
  // anulare / refacere: ziua recitită; un pas care ar schimba o zi devenită între timp trecută NU se face (rămâne în istoric)
  const pasIstoric = useCallback(inapoi => {
    const cur = istRef.current
    if (!cur || !(inapoi ? cur.trecut.length : cur.viitor.length)) return
    const z = ziuaCurenta()
    if (!z) return
    const nou = inapoi ? anuleaza(cur) : reface(cur)
    if (schimbaTrecutul(cur.prezent, nou.prezent, z)) { arata(`Nu s-a ${inapoi ? 'anulat' : 'refăcut'} nimic: pasul acesta schimbă o zi care a trecut între timp (zilele trecute nu se mai schimbă).`, 'err'); return }
    istRef.current = nou; setIst(nou)
  }, [arata, ziuaCurenta])
  const laPliere = useCallback((s, deschisa) => setDeschise(prev => ({ ...prev, [s.id]: !deschisa })), [])
  // căutarea nouă: secțiunile revin la implicit (toate deschise cât se caută), ca rezultatul să nu stea ascuns într-o secțiune pliată
  useEffect(() => { setDeschise({}) }, [cautare])

  // ── coloanele zilei alese, cu filtrul; listele din Nealocați și marcajele zilei ──
  const coloane = useMemo(() => (plan ? coloaneZi(plan, ziIdx) : null), [plan, ziIdx])
  const filtreaza = useCallback(l => l.filter(c => potrivesteFiltru(plan.resurse[c], { tipuri, text: cautare })), [plan, tipuri, cautare])
  const filtrate = useMemo(() => {
    if (!coloane) return null
    const o = {}
    for (const [k, lista] of Object.entries(coloane)) o[k] = filtreaza(lista)
    return o
  }, [coloane, filtreaza])
  const liste = date?.liste || null
  const utilajeZi = useMemo(() => {
    if (!plan || !liste?.alimentari) return null
    const zi = plan.zile[ziIdx]
    return ordineUtilaje({ zi, siteId: liste.siteId, alimentari: liste.alimentari, active: liste.activeMeta,
      alocateLogistica: (liste.alocariUtilaje || []).filter(a => activa(a, zi)).map(a => Number(a.active_id)), ziEticheta: zi < azi ? zi : azi })
  }, [plan?.zile, ziIdx, liste, azi]) // eslint-disable-line react-hooks/exhaustive-deps
  const echipaLaZi = useCallback((c, z) => { const k = plan.zile.indexOf(z); return k >= 0 ? plan.alocare[c][k] : plan.baza[c][0] }, [plan])
  const sectiuni = useMemo(() => {
    if (!plan || !coloane) return null
    return sectiuniNealocati({ plan, i: ziIdx, pz: liste?.pz || null, echipaLaZi, utilaje: utilajeZi, cheiNealocati: coloane.null })
      .map(s => ({ ...s, chei: filtreaza(s.chei) })).filter(s => s.chei.length)
  }, [plan, coloane, ziIdx, liste, echipaLaZi, utilajeZi, filtreaza])
  const marcaje = useMemo(() => (plan ? marcajeZi({ plan, i: ziIdx, pz: liste?.pz || null, utilaje: utilajeZi }) : {}), [plan, ziIdx, liste, utilajeZi])
  const rezumat = useMemo(() => (plan && harta ? rezumatAvertismente(plan, harta, ziIdx) : null), [plan, harta, ziIdx])
  // resursele zilei (oricare coloană) cu cel puțin o verificare lipsă: „toate verificările” apare doar la zero
  const resurseNeverificate = useMemo(() => (date && harta ? date.plan0.ordine.filter(c => (harta[c]?.[ziIdx] || []).some(a => a.nivel === 'neverificat')).length : 0), [date, harta, ziIdx])
  const dif = useMemo(() => (modificat ? diferente(date.plan0, plan) : null), [modificat, date, plan])

  // schimbarea săptămânii: în simulare săptămâna modificată rămâne în memoria simulării (ca următoarea s-o preia); altfel se întreabă
  const schimbaSaptamana = d => {
    if (!potOpriExportul()) return
    if (simulare) {
      const cur = istRef.current, mem = (memorie.current[cheieMem] ||= {})
      if (cur && dateRef.current && (cur.prezent !== dateRef.current.plan0 || mem[luni])) mem[luni] = cur.prezent
    } else if (modRefM.current && !window.confirm(TEXT_PARASIRE)) return
    setLuni(l => adaugaZile(l, 7 * d))
  }
  const comutaSimulare = () => { if (!potPierde()) return; memorie.current = {}; setSimulare(s => !s); setSursa('proiect') }
  const alegeSursa = s => { if (s === sursa || !potPierde()) return; memorie.current = {}; setSursa(s) }

  const adaugaEchipa = () => { const r = ruleaza((p, z) => echipaNoua(p, numeNou, null, { azi: z }), 'Echipă nouă adăugată'); if (r?.ok) setNumeNou(null) }
  const ruleazaGenerator = () => {
    const n = Math.trunc(Number(gen.n)), sam = Math.trunc(Number(gen.samanta))
    if (!Number.isFinite(n) || n < 1 || n > 20000 || !Number.isFinite(sam)) { arata('Alege între 1 și 20.000 de mutări și o sămânță numerică', 'err'); return }
    const ceas = () => (globalThis.performance?.now ? globalThis.performance.now() : Date.now())
    setRaport({ ...ruleazaMutariAleatoare(plan, harta, { n, samanta: sam, ceas, azi }), n, samanta: sam })
  }

  if (!isOwner) {
    return <div data-test="echipe-ascunsa" style={{ padding: '24px 28px', color: G.muted, fontSize: 13 }}>Fila „Echipe” e în pregătire; deocamdată o vede doar administratorul.</div>
  }

  const zile = plan?.zile || []
  const nrSel = selectie.size
  const saptTrecuta = !!plan && zile[6] < azi
  const ziBlocata = !!plan && ziTrecuta(plan, ziIdx, azi)
  const butonAnuleaza = <button style={S.btn} disabled={!ist?.trecut.length} onClick={() => pasIstoric(true)} data-test="anuleaza" title="Anulează ultima modificare" aria-label="Anulează">↶{ingust ? '' : ' Anulează'}</button>
  const butonReface = <button style={S.btn} disabled={!ist?.viitor.length} onClick={() => pasIstoric(false)} data-test="reface" title="Refă" aria-label="Refă">↷{ingust ? '' : ' Refă'}</button>
  const tinteMuta = plan ? [{ id: TINTA_NEALOCATI, nume: 'Nealocați' }, ...plan.echipe] : []

  return (
    <div style={{ padding: ingust ? '12px 10px' : '18px 28px', color: G.text }} data-test="echipe-tab">
      {simulare && (
        <div data-test="banda-simulare" style={{ background: G.orange + '22', border: `1px solid ${G.orange}`, color: G.orange, borderRadius: 10, padding: '8px 12px', marginBottom: 12, fontWeight: 800, fontSize: 13 }}>
          🧪 Simulare — nu se salvează nimic
        </div>
      )}
      {/* ── antet: săptămâna, simulare, salvare ── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <div style={{ fontSize: ingust ? 17 : 20, fontWeight: 800, marginRight: 'auto' }}>👥 Echipe</div>
        <button style={S.btn} onClick={() => schimbaSaptamana(-1)} aria-label="Săptămâna anterioară" data-test="sapt-inapoi">‹</button>
        <div style={{ fontSize: 13, fontWeight: 700 }} data-test="saptamana">{fmtZi(luni)} – {fmtZiAn(adaugaZile(luni, 6))}</div>
        <button style={S.btn} onClick={() => schimbaSaptamana(1)} aria-label="Săptămâna următoare" data-test="sapt-inainte">›</button>
        <button style={{ ...S.btn, background: simulare ? G.orange : G.card2, color: simulare ? G.bg : G.orange, borderColor: G.orange }} onClick={comutaSimulare} data-test="buton-simulare">
          🧪 {simulare ? 'Ieși din simulare' : 'Simulare'}
        </button>
        <button disabled={!plan} onClick={() => setExportDeschis(true)} data-test="buton-export" title="Excel sau PDF; apoi îl trimiți tu: telefon, chat-ul ERP, mail, WhatsApp"
          style={{ ...S.btn, color: G.teal, borderColor: G.teal + '88' }}>📤 Exportă / Trimite</button>
        <button disabled title="Salvarea vine în pasul următor" data-test="buton-salveaza" style={{ ...S.btn, opacity: 0.55, cursor: 'not-allowed' }}>💾 Salvează</button>
        <span style={{ fontSize: 11, color: G.muted }}>Salvarea vine în pasul următor</span>
      </div>

      {simulare && cuUnelte && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10, fontSize: 12.5 }}>
          <span style={{ color: G.muted }}>Pornește din:</span>
          <button data-test="sursa-proiect" onClick={() => alegeSursa('proiect')} style={{ ...S.chip, borderColor: sursa === 'proiect' ? G.orange : G.border }}>datele proiectului (citite)</button>
          <button data-test="sursa-sintetic" onClick={() => alegeSursa('sintetic')} style={{ ...S.chip, borderColor: sursa === 'sintetic' ? G.orange : G.border }}>date sintetice (150 oameni · 80 utilaje · 20 mașini · 12 echipe)</button>
          {plan && (
            <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ color: G.muted }}>Generator:</span>
              <input aria-label="Număr de mutări" data-test="gen-n" value={gen.n} onChange={e => setGen({ ...gen, n: e.target.value })} style={{ ...S.input, width: 70 }} inputMode="numeric" />
              <input aria-label="Sămânța" data-test="gen-samanta" value={gen.samanta} onChange={e => setGen({ ...gen, samanta: e.target.value })} style={{ ...S.input, width: 56 }} inputMode="numeric" />
              <button data-test="gen-ruleaza" style={{ ...S.btn, color: G.orange }} onClick={ruleazaGenerator}>▶ Rulează mutări aleatoare</button>
            </span>
          )}
        </div>
      )}
      {raport && (
        <div data-test="raport-generator" style={{ background: G.card, border: `1px solid ${raport.pierduti || raport.dublati || raport.refuzuriCuSchimbare || raport.trecutSchimbat || !raport.anulareCompleta || !raport.preluareCorecta || !raport.diferentaCorecta ? G.red : G.green}`, borderRadius: 10, padding: '8px 12px', marginBottom: 10, fontSize: 12.5 }}>
          <b>Raport ({raport.n} încercări, sămânța {raport.samanta}):</b> mutări aplicate {raport.mutari} · refuzate {raport.refuzate} · pierduți {raport.pierduti} · dublați {raport.dublati}
          {' '}· zile trecute schimbate {raport.trecutSchimbat} · avertismente grave întâlnite {raport.avertismenteGrave} · timp {Math.round(raport.timpMs)} ms
          {' '}· anulare până la început: {raport.anulareCompleta ? 'da' : 'NU'} · preluarea în săptămâna următoare: {raport.preluareCorecta ? 'corectă' : 'GREȘITĂ'}
          {' '}· diferența de salvat reface planul: {raport.diferentaCorecta ? 'da' : 'NU'} · bife „completă” schimbate {raport.bife ?? 0} · editări de echipă {raport.editari ?? 0}
          <span style={{ color: G.muted }}> (planul de pe ecran nu s-a schimbat)</span>
        </div>
      )}

      {eroare && (
        <div data-test="echipe-eroare" style={{ background: G.red + '18', border: `1px solid ${G.red}`, color: G.red, borderRadius: 10, padding: '10px 12px', marginBottom: 10, fontSize: 13 }}>
          Datele nu s-au putut citi: {eroare} <button style={{ ...S.btn, marginLeft: 8 }} onClick={() => setReincarcare(k => k + 1)}>↻ Reîncearcă</button>
        </div>
      )}
      {!plan && !eroare && <div data-test="echipe-incarcare" style={{ color: G.muted, fontSize: 13, padding: '20px 0' }}>Se încarcă planul…</div>}

      {plan && (<>
        <BandaPreluare plan={plan} date={date} saptTrecuta={saptTrecuta} modificat={modificat} />
        {plan.echipe.length > 0 && (() => {
          const n = echipeComplete(plan)
          return <div data-test="numarator-complete" style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8, color: n.complete === n.total ? G.green : G.text }}>
            {n.complete === n.total ? '✅' : '☐'} {n.complete} din {n.total} {n.total === 1 ? 'echipă completă' : 'echipe complete'}
            <span style={{ fontWeight: 500, color: G.muted }}> (pe săptămâna aceasta)</span>
          </div>
        })()}
        {/* ── ziua + modul mutării ── */}
        <div style={{ display: 'flex', gap: 6, flexWrap: ingust ? 'nowrap' : 'wrap', overflowX: 'auto', marginBottom: 8, paddingBottom: 2 }}>
          {zile.map((z, i) => (
            <button key={z} data-test={'zi-' + i} onClick={() => setZiIdx(i)} aria-pressed={i === ziIdx} title={z < azi ? 'Zi trecută: nu se mai schimbă' : undefined}
              style={{ ...S.chip, flexShrink: 0, background: i === ziIdx ? G.blue : G.card, color: i === ziIdx ? G.bg : z < azi ? G.dim : G.text, fontWeight: i === ziIdx ? 800 : 500, borderColor: z === azi ? G.teal : G.border }}>
              {z < azi ? '🔒 ' : ''}{ZILE_SCURT[i]} {fmtZi(z)}
            </button>
          ))}
        </div>
        {ingust ? (
          // telefon: un singur rând compact (modul ca listă, anulare / refacere, unelte la cerere)
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
            <select value={modMutare} onChange={e => setModMutare(e.target.value)} aria-label="Mutarea se aplică" data-test="mod-select" style={{ ...S.input, flex: 1, fontSize: 12.5 }}>
              {Object.entries(MODURI).map(([k, t]) => <option key={k} value={k}>{t}{k !== 'saptamana' ? ` (${ZILE_SCURT[ziIdx]})` : ''}</option>)}
            </select>
            {butonAnuleaza}{butonReface}
            <button style={{ ...S.btn, borderColor: unelte ? G.blue : G.border }} onClick={() => setUnelte(x => !x)} aria-expanded={unelte} data-test="unelte">⚙ Unelte</button>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontSize: 12, color: G.muted }}>Mutarea se aplică:</span>
            {Object.entries(MODURI).map(([k, t]) => (
              <button key={k} data-test={'mod-' + k} onClick={() => setModMutare(k)} aria-pressed={modMutare === k}
                style={{ ...S.chip, background: modMutare === k ? G.purple + '33' : G.card, borderColor: modMutare === k ? G.purple : G.border }}>
                {t}{k !== 'saptamana' ? ` (${ZILE_SCURT[ziIdx]})` : ''}
              </button>
            ))}
          </div>
        )}
        {ziBlocata && <div data-test="zi-blocata" style={{ fontSize: 11.5, color: G.muted, marginBottom: 6 }}>🔒 {numeZi(zile[ziIdx])} a trecut: planul ei nu se mai schimbă{saptTrecuta ? '' : '; mutările „de la ziua asta încolo” / „toată săptămâna” se aplică de azi'}.</div>}
        {/* ── căutare, filtre, anulare (pe telefon: sub „⚙ Unelte”) ── */}
        {cuUnelte && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
          <input placeholder="Caută nume, funcție, utilaj…" value={cautare} onChange={e => setCautare(e.target.value)} aria-label="Caută" data-test="cautare" style={{ ...S.input, flex: ingust ? '1 1 100%' : '0 1 260px' }} />
          {[['om', '👷 Oameni'], ['utilaj', '🚜 Utilaje'], ['masina', '🚗 Mașini']].map(([k, t]) => (
            <button key={k} data-test={'filtru-' + k} aria-pressed={tipuri[k]} onClick={() => setTipuri(x => ({ ...x, [k]: !x[k] }))}
              style={{ ...S.chip, opacity: tipuri[k] ? 1 : 0.45, borderColor: tipuri[k] ? G.blue : G.border }}>{t}</button>
          ))}
          {!ingust && butonAnuleaza}{!ingust && butonReface}
          {!saptTrecuta && (numeNou === null
            ? <button style={{ ...S.btn, color: G.green }} onClick={() => setNumeNou('')} data-test="echipa-noua">＋ Echipă nouă</button>
            : (
              <span style={{ display: 'inline-flex', gap: 6 }}>
                <input autoFocus value={numeNou} onChange={e => setNumeNou(e.target.value)} placeholder="Numele echipei" aria-label="Numele echipei noi" data-test="echipa-noua-nume" maxLength={60} style={{ ...S.input, width: 160 }}
                  onKeyDown={e => { if (e.key === 'Enter') adaugaEchipa(); if (e.key === 'Escape') setNumeNou(null) }} />
                <button style={{ ...S.btn, background: G.green, color: G.bg }} data-test="echipa-noua-ok" onClick={adaugaEchipa}>Adaugă</button>
                <button style={S.btn} onClick={() => setNumeNou(null)}>✕</button>
              </span>
            ))}
        </div>}
        {modificat && <div data-test="nesalvat" style={{ fontSize: 11.5, color: G.yellow, marginBottom: 6 }}>● {dif ? dif.mutari.length + dif.echipeNoi.length + dif.echipeDizolvate.length + dif.redenumite.length + dif.sarcini.length + (dif.complete?.length || 0) : 0} modificări nesalvate</div>}

        {/* ── rezumatul verificărilor și al avertismentelor zilei ── */}
        <RezumatVerificari ctx={date.ctx} liste={liste} rezumat={rezumat} corectii={date.corectii} zi={zile[ziIdx]} resurseNeverificate={resurseNeverificate} compact={ingust} />

        {/* ── selecția + alternativa fără tras ── */}
        {nrSel > 0 && (
          <div data-test="bara-selectie" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', background: G.blue + '18', border: `1px solid ${G.blue}55`, borderRadius: 10, padding: '6px 10px', marginBottom: 8, position: ingust ? 'sticky' : 'static', top: 60, zIndex: 20 }}>
            <b style={{ fontSize: 12.5 }}>{nrSel} selectat{nrSel === 1 ? '' : 'e'}</b>
            <select value={mutaIn} onChange={e => setMutaIn(e.target.value)} aria-label="Mută în" data-test="muta-in" style={S.input}>
              <option value="">Mută în…</option>
              {tinteMuta.map(t => <option key={t.id} value={t.id}>{t.nume}</option>)}
            </select>
            <button style={{ ...S.btn, background: G.blue, color: G.bg }} disabled={!mutaIn} data-test="muta-in-ok"
              onClick={() => { const chei = plan.ordine.filter(c => selectie.has(c)); const t = mutaIn === TINTA_NEALOCATI ? null : mutaIn; setMutaIn(''); cereMutare(chei, t) }}>Mută</button>
            <button style={S.btn} onClick={() => setSelectie(new Set())} data-test="deselecteaza">Deselectează</button>
          </div>
        )}
        {mesaj && <div data-test="echipe-mesaj" data-tip={mesaj.tip} style={{ fontSize: 12.5, marginBottom: 8, color: mesaj.tip === 'err' ? G.red : mesaj.tip === 'info' ? G.muted : mesaj.tip === 'warn' ? G.yellow : G.green,
          ...(mesaj.tip === 'warn' ? { background: G.yellow + '18', border: `1px solid ${G.yellow}88`, borderRadius: 8, padding: '6px 10px' } : {}) }}>{mesaj.text}</div>}

        {/* ── bara de echipe: ținte de tras + navigare (pe telefon: o echipă pe ecran) ── */}
        <BaraEchipe plan={plan} coloane={coloane} ingust={ingust} />
        <div data-derulare="1" data-tabla="1" id="echipe-tabla"
          style={{ display: 'flex', gap: ingust ? 0 : 10, overflowX: 'auto', scrollSnapType: ingust ? 'x mandatory' : 'none', paddingBottom: 8, alignItems: 'flex-start' }}>
          {[null, ...plan.echipe].map(e => {
            const id = e ? e.id : 'null'   // cheia din coloaneZi (null = Nealocați)
            return (
              <Coloana key={id} idTinta={e ? e.id : TINTA_NEALOCATI} echipa={e} chei={filtrate[id]} sectiuni={e ? null : sectiuni} deschise={deschise} onPliaza={laPliere}
                cautareActiva={!!cautare.trim()} totalChei={coloane[id].length} resurse={plan.resurse} harta={harta} marcaje={marcaje} plan={plan} ziIdx={ziIdx}
                selectie={selectie} onComuta={comuta} onApasa={laApasare} nr={numaratori(plan, coloane[id])} rez={e ? rezumat?.peEchipa[e.id] : null} ingust={ingust}
                onEditeaza={laEditare} onDizolva={laDizolvare} onCompleta={laCompleta} blocat={saptTrecuta} />
            )
          })}
        </div>
      </>)}

      {confirmare && (
        <div data-test="confirmare" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: G.surface, border: `1px solid ${G.red}`, borderRadius: 12, padding: 16, maxWidth: 520, width: '100%', maxHeight: '80vh', overflowY: 'auto' }}>
            <div style={{ fontWeight: 800, color: G.red, marginBottom: 8 }}>⛔ Avertismente grave — confirmi mutarea în {numeEchipa(plan, confirmare.tinta)}?</div>
            <ul style={{ margin: '0 0 12px 18px', padding: 0, fontSize: 12.5 }}>
              {confirmare.grave.slice(0, 12).map((g, k) => <li key={k}>{plan.resurse[g.cheie].eticheta} · {fmtZi(g.zi)}: {g.text}</li>)}
              {confirmare.grave.length > 12 && <li>… și încă {confirmare.grave.length - 12}</li>}
            </ul>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button style={S.btn} data-test="confirmare-nu" onClick={() => { setConfirmare(null); arata('Mutare renunțată; nimic schimbat', 'info') }}>Renunță</button>
              <button style={{ ...S.btn, background: G.red, color: '#fff' }} data-test="confirmare-da" onClick={() => { const c = confirmare; setConfirmare(null); aplicaMutarea(c.chei, c.tinta, c.optiuni) }}>Mută oricum</button>
            </div>
          </div>
        </div>
      )}
      {confirmaCompleta && plan && (
        <div data-test="confirmare-completa" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: G.surface, border: `1px solid ${G.red}`, borderRadius: 12, padding: 16, maxWidth: 540, width: '100%', maxHeight: '80vh', overflowY: 'auto' }}>
            <div style={{ fontWeight: 800, color: G.red, marginBottom: 8 }}>⛔ „{confirmaCompleta.nume}” are avertismente grave — o marchezi completă?</div>
            {[['grav', '⛔', G.red], ['atentie', '⚠', G.yellow], ['neverificat', '?', G.muted]].map(([k, semn, cul]) => confirmaCompleta.av[k].length > 0 && (
              <ul key={k} data-test={'completa-av-' + k} style={{ margin: '0 0 10px 18px', padding: 0, fontSize: 12.5, color: cul }}>
                {confirmaCompleta.av[k].slice(0, 12).map((g, i) => <li key={i}>{semn} {plan.resurse[g.cheie]?.eticheta} · {fmtZi(g.zi)}: {g.text}</li>)}
                {confirmaCompleta.av[k].length > 12 && <li>… și încă {confirmaCompleta.av[k].length - 12}</li>}
              </ul>
            ))}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button style={S.btn} data-test="completa-nu" onClick={() => { setConfirmaCompleta(null); arata('Bifa nu s-a pus; nimic schimbat', 'info') }}>Renunță</button>
              <button style={{ ...S.btn, background: G.red, color: '#fff' }} data-test="completa-da" onClick={() => {
                const c = confirmaCompleta; setConfirmaCompleta(null)
                // planul s-a schimbat între timp (alt gest, anulare): avertismentele confirmate nu mai sunt cele de acum → nimic, se bifează din nou
                if (istRef.current?.prezent !== c.plan) { arata('Planul s-a schimbat între timp: bifa nu s-a pus; bifează din nou', 'err'); return }
                // miezul nopții trecut cât a stat fereastra deschisă = nimic (ziua văzută la cerere)
                ruleaza((x, z) => marcheazaCompleta(x, c.id, true, { azi: z }), `„${c.nume}” e marcată completă (avertismentele grave confirmate)`, { vazuta: c.azi, bifaExplicita: true })
              }}>Marchează completă oricum</button>
            </div>
          </div>
        </div>
      )}
      {exportDeschis && plan && (
        <EchipeExport plan={plan} ziIdx={ziIdx} simulare={simulare} client={client} acum={acum} onInchide={() => setExportDeschis(false)} garda={gardaExport} onInCurs={laExportInCurs}
          proiect={simulare && sursa === 'sintetic' ? { cod_intern: 'SINTETIC', nume: 'Date sintetice' } : proiect}
          optiuniPdf={optiuniPdf} {...(nav ? { nav } : {})} {...(creeazaMotor ? { creeazaMotor } : {})} />
      )}
    </div>
  )
}

// banda discretă „Preluat din <zi>”: de unde a pornit săptămâna (ultima zi planificată / ultima zi cu pontaj) + săptămâna trecută = doar citire
// Ziua de referință fără echipe în instruiri (runda 2, varianta B): echipele vin din ultima zi anterioară cu echipe, iar banda o spune clar (galben).
function BandaPreluare({ plan, date, saptTrecuta, modificat }) {
  const p = plan.preluatDin
  const ins = date?.liste?.instruiri
  const dinAltaZi = plan.sursaPreluare === 'pontaj' && !date?.dinMemorie && ins?.stare === 'ok' && ins.cautatInapoi === true
  const fereastra = 'ultimele ' + FEREASTRA_PONTAJ_ZILE + ' de zile'
  const text = date?.dinMemorie ? 'Săptămână planificată în simularea curentă'
    : !p ? `Nicio zi planificată și nicio zi cu pontaj în ${fereastra}: echipele pornesc goale`
      : plan.sursaPreluare === 'pontaj' ? `Preluat din ${numeZi(p)} (ultima zi cu oameni pontați; ${
        ins?.stare && ins.stare !== 'ok' ? 'echipele din instruiri nu s-au putut citi'
          : dinAltaZi && !ins.ziEchipe ? `ziua aceea nu are echipe în instruiri și nici o zi dinainte, în ${fereastra}: toți sunt la Nealocați`
            : dinAltaZi && !date?.plan0?.echipe.length ? `ziua aceea nu are echipe în instruiri; în ${numeZi(ins.ziEchipe)} erau echipe, dar fără oamenii pontați acum`
              : dinAltaZi ? `ziua aceea nu are echipe în instruiri: oamenii sunt cei pontați atunci, ECHIPELE vin din instruirile de ${numeZi(ins.ziEchipe)}`
                : date?.plan0?.echipe.length === 0 ? 'în instruiri nu sunt echipe pentru ziua aceea' : 'echipele din instruiri'})`
        : plan.sursaPreluare === 'sintetic' ? `Preluat din ${numeZi(p)} (date sintetice)`
          : `Preluat din ${numeZi(p)} (ultima zi planificată)`
  return (
    <div data-test="banda-preluare" data-alta-zi={dinAltaZi ? '1' : undefined}
      style={dinAltaZi ? { fontSize: 12, color: G.yellow, background: G.yellow + '18', border: `1px solid ${G.yellow}`, borderRadius: 8, padding: '6px 10px', marginBottom: 8 }
        : { fontSize: 11.5, color: G.muted, marginBottom: 8 }}>
      ↪ {text}{modificat ? ' · modificat' : ''}{saptTrecuta ? ' · săptămână trecută: doar citire' : ''}
    </div>
  )
}

// numărătorile de pe bara de echipe se calculează din coloanele zilei (nu se re-randează la mișcarea degetului: nu depind de tragere)
function BaraEchipe({ plan, coloane, ingust }) {
  const duLa = id => globalThis.document?.querySelector(`[data-coloana="${id}"]`)?.scrollIntoView?.({ behavior: 'smooth', inline: 'start', block: 'nearest' })
  return (
    <div data-derulare="1" data-test="bara-echipe" style={{ display: 'flex', gap: 6, overflowX: 'auto', marginBottom: 8, paddingBottom: 2, position: ingust ? 'sticky' : 'static', top: ingust ? 60 : undefined, zIndex: 15, background: G.bg }}>
      {[{ id: TINTA_NEALOCATI, col: 'null', nume: 'Nealocați' }, ...plan.echipe.map(e => ({ id: e.id, col: e.id, nume: (e.completa ? '✓ ' : '') + e.nume }))].map(e => (
        <button key={e.id} data-tinta={e.id} data-bara={e.id} onClick={() => duLa(e.id)} style={{ ...S.chip, flexShrink: 0, padding: ingust ? '9px 12px' : '5px 10px' }}
          title={ingust ? 'Apasă ca să mergi la echipă; trage aici ca să muți în ea' : 'Trage aici ca să muți în echipă'}>
          {e.nume} <span style={{ color: G.muted }}>({coloane[e.col]?.length ?? 0})</span>
        </button>
      ))}
    </div>
  )
}

// rezumatul zilei + starea fiecărei verificări / citiri; pe telefon (compact) se arată doar ce NU s-a putut citi (restul = o bifă)
function RezumatVerificari({ ctx, liste, rezumat, corectii, zi, resurseNeverificate = 0, compact = false }) {
  // ITP: citire eșuată = eroare; citire fără eroare dar fără unele utilaje / mașini = neverificat (câte lipsesc), nu „✓”
  const u = ctx?.utilaje
  const itp = !u ? null
    : u.motivItp ? { stare: 'eroare', motiv: u.motivItp }
    : u.faraItp > 0 ? { stare: 'neverificat', motiv: `${u.faraItp} ${u.faraItp === 1 ? 'utilaj / mașină lipsește' : 'utilaje / mașini lipsesc'} din verificare` }
    : { stare: u.stare, motiv: u.motiv }
  const verificari = [['concedii', ctx?.concedii], ['autorizații sudori', ctx?.autorizatii], ['stare / ITP utilaje', itp], ['dubluri pe alte proiecte', ctx?.externeStare],
    ['pontajul', liste?.pontaj], ['alimentările', liste?.alimentare], ['echipele din instruiri', liste?.instruiri]]
  const linie = (eticheta, st) => {
    const ok = st?.stare === 'ok'
    const necitit = ['pontajul', 'alimentările', 'echipele din instruiri'].includes(eticheta)
    return <span key={eticheta} data-verificare={eticheta} style={{ color: ok ? G.green : G.yellow }} title={ok ? '' : st?.motiv || 'necitit'}>
      {ok ? '✓' : '?'} {ok ? eticheta : (necitit ? `nu am putut citi ${eticheta}` : `${eticheta}: neverificat`) + (st?.motiv ? ` (${st.motiv})` : '')}
    </span>
  }
  const neverificate = verificari.filter(([, st]) => st?.stare !== 'ok')
  // „✓ toate verificările” = toate citirile reușite ȘI nicio resursă a zilei (din echipe sau din Nealocați) cu ceva neverificat
  const toateOk = !neverificate.length && resurseNeverificate === 0
  return (
    <div data-test="rezumat" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', fontSize: 11.5, background: G.surface, border: `1px solid ${G.border}`, borderRadius: 10, padding: '6px 10px', marginBottom: 8 }}>
      <b style={{ fontSize: 12 }}>{fmtZiAn(zi)} în echipe:</b>
      <span data-test="rezumat-grav" style={{ color: G.red }}>⛔ {rezumat?.total.grav ?? 0} grave</span>
      <span style={{ color: G.yellow }}>⚠ {rezumat?.total.atentie ?? 0} atenție</span>
      <span style={{ color: G.muted }}>? {rezumat?.total.neverificat ?? 0} neverificate</span>
      <span style={{ color: G.border }}>|</span>
      {compact && toateOk
        ? <span data-test="toate-verificarile" style={{ color: G.green }} title={verificari.map(([e]) => e).join(', ')}>✓ toate verificările</span>
        : (compact ? neverificate : verificari).map(([e, st]) => linie(e, st))}
      {resurseNeverificate > 0 && <span data-test="resurse-neverificate" style={{ color: G.yellow }}>? {resurseNeverificate} {resurseNeverificate === 1 ? 'resursă' : 'resurse'} cu verificări lipsă (inclusiv în Nealocați)</span>}
      {corectii?.length > 0 && <span style={{ color: G.yellow }}>⚠ {corectii.length} alocări preluate fără echipă / resursă validă (puse la Nealocați)</span>}
    </div>
  )
}
