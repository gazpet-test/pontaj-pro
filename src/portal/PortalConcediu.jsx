// ═══════════════════════════════════════════════════════════════════════════
// PortalConcediu.jsx — secțiunea „Concediu” din portalul angajatului (/m, cont „teren”; spec 3.1, F1b).
// Doar RPC-urile portalului (20270305a): fn_portal_concediu_sold / _lista / _depune / _anuleaza. Identitatea o ia serverul din
// sesiune (auth.uid()); ecranul nu trimite niciun id de angajat și nu citește nimic din pontaj (doar numărul de zile CO luate, din sold).
// L04 / L05: cererea nouă are o cheie (uuid) scrisă în registrul local ÎNAINTEA trimiterii, sub lacătul formularului (Web Locks, comun
//   taburilor), și închisă doar la un rezultat dovedit, doar pe cheia ei (trimiteIntentie în portalLogica.js); la un rezultat necunoscut
//   formularul rămâne pe aceeași cerere și o retrimite IDENTIC, cu aceeași cheie, chiar dacă alt tab a lămurit-o între timp (serverul
//   întoarce cererea existentă). Anularea trimite versiunea văzută (CAS): un conflict reîncarcă lista.
// L18: o eroare de citire se arată cu „Reîncearcă”, nu devine listă goală. L23: istoricul pe pagini, până la pagina goală.
// L24: fiecare încărcare are generația ei; un răspuns vechi nu se aplică, nimic după demontare.
// ═══════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useRef, useState } from 'react'
import { G, S, culoare } from './portalStil.js'
import CalendarPerioada from './CalendarPerioada.jsx'
import {
  STARI_CONCEDIU, cuiAjunge, fmtZi, ziBucuresti, anDin, valideazaPerioada, zileCalendaristice, mesajPortal, mesajTrimitere,
  intentieDeschisa, intentiePastrata, trimiteIntentie, renuntaIntentie, ramaneIntentia, renuntareReusita, mesajRenuntare, continutIntentie, toatePaginile, clasificaRezultat,
} from './portalLogica.js'

const FORMULAR = 'concediu'
const apel = async (p) => { try { return await p } catch (e) { return { data: null, error: e || new Error('RETEA'), status: 0 } } }

export default function PortalConcediu({ client, uid, storage = globalThis.localStorage, locks = globalThis.navigator?.locks, onBack }) {
  const [sold, setSold] = useState({ stare: 'incarcare' })
  const [lista, setLista] = useState({ stare: 'incarcare', randuri: [] })
  const [vedere, setVedere] = useState('principal')       // principal | cerere
  const [mesaj, setMesaj] = useState(null)                 // { tip: 'ok' | 'eroare' | 'info', text }
  const [anulez, setAnulez] = useState(null)
  const gen = useRef(0)
  const viuRef = useRef(true)
  useEffect(() => { viuRef.current = true; return () => { viuRef.current = false; gen.current++ } }, [])

  const incarca = useCallback(async () => {
    const g = ++gen.current
    const viu = () => viuRef.current && g === gen.current
    setSold({ stare: 'incarcare' }); setLista(l => ({ stare: 'incarcare', randuri: l.randuri }))
    const s = await apel(client.rpc('fn_portal_concediu_sold'))
    if (!viu()) return
    if (s.error) setSold({ stare: 'eroare', eroare: mesajPortal(s.error) })
    else if (!Array.isArray(s.data) || s.data.length !== 1) setSold({ stare: 'eroare', eroare: 'Răspuns neașteptat de la server' })
    else setSold({ stare: 'ok', date: s.data[0] })
    try {
      const r = await toatePaginile((dupa, lim) => apel(client.rpc('fn_portal_concediu_lista', { p_dupa_id: dupa, p_limita: lim })), viu)
      if (r === null || !viu()) return
      setLista({ stare: 'ok', randuri: r })
    } catch (e) { if (viu()) setLista({ stare: 'eroare', randuri: [], eroare: mesajPortal(e) }) }
  }, [client])
  useEffect(() => { incarca() }, [incarca])

  // dacă a rămas o cerere cu rezultat necunoscut (aplicația închisă în timpul trimiterii), se deschide direct formularul pe ea
  useEffect(() => { if (intentieDeschisa(storage, uid, FORMULAR)) setVedere('cerere') }, [uid, storage])

  const anuleaza = async (c) => {
    if (anulez) return
    if (!window.confirm(`Anulezi cererea ${fmtZi(c.data_start)} – ${fmtZi(c.data_sfarsit)}?`)) return
    setAnulez(c.id); setMesaj(null)
    const res = await apel(client.rpc('fn_portal_concediu_anuleaza', { p_cerere: c.id, p_versiune_asteptata: c.versiune }))
    if (!viuRef.current) return
    const cl = clasificaRezultat(res)
    if (cl === 'ok') setMesaj({ tip: 'ok', text: 'Cererea a fost anulată.' })
    else if (cl === 'conflict') setMesaj({ tip: 'eroare', text: mesajPortal(res.error) })
    else if (cl === 'refuz') setMesaj({ tip: 'eroare', text: mesajPortal(res.error) })
    else setMesaj({ tip: 'eroare', text: 'Nu știm dacă anularea a ajuns (problemă de legătură). Am reîncărcat lista: verifică starea cererii.' })
    setAnulez(null)
    incarca()
  }

  if (vedere === 'cerere') {
    return <CerereNoua client={client} uid={uid} storage={storage} locks={locks} sold={sold.stare === 'ok' ? sold.date : null}
      onInchide={(m) => { setVedere('principal'); if (m) setMesaj(m); incarca() }} />
  }

  return (
    <div>
      <button onClick={onBack} style={S.inapoi}>← Înapoi</button>
      <div style={{ fontSize: 22, fontWeight: 800, color: G.text, marginBottom: 12 }}>🌴 Concediu</div>
      {mesaj && <div style={mesaj.tip === 'eroare' ? S.eroare : S.info}>{mesaj.text}</div>}

      <div style={S.card}>
        <div style={{ fontSize: 13, color: G.muted, fontWeight: 700, marginBottom: 8 }}>Concediul de odihnă{sold.stare === 'ok' ? ` — ${sold.date.an}` : ''}</div>
        {sold.stare === 'incarcare' && <div style={{ color: G.dim }}>Se încarcă…</div>}
        {sold.stare === 'eroare' && <div style={{ color: G.red }}>{sold.eroare} <button onClick={incarca} style={{ ...S.btnS, marginLeft: 8, padding: '4px 10px' }}>Reîncearcă</button></div>}
        {sold.stare === 'ok' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Cifra eticheta="Drept anual" valoare={sold.date.drept_zile} />
            <Cifra eticheta="Zile CO luate" valoare={sold.date.zile_luate} />
            <Cifra eticheta="Cereri în curs" valoare={sold.date.zile_in_curs} />
            <Cifra eticheta="Rămase" valoare={sold.date.zile_ramase} culoareValoare={sold.date.zile_ramase < 0 ? G.red : G.green} />
          </div>
        )}
      </div>

      <button onClick={() => { setMesaj(null); setVedere('cerere') }} style={{ ...S.btnP, marginBottom: 16 }}>➕ Cerere nouă de concediu</button>

      <div style={{ fontSize: 15, fontWeight: 700, color: G.text, marginBottom: 8 }}>Cererile mele</div>
      {lista.stare === 'eroare' && <div style={S.eroare}>{lista.eroare} <button onClick={incarca} style={{ ...S.btnS, marginLeft: 8, padding: '4px 10px' }}>Reîncearcă</button></div>}
      {lista.stare === 'incarcare' && lista.randuri.length === 0 && <div style={{ color: G.dim }}>Se încarcă…</div>}
      {lista.stare === 'ok' && lista.randuri.length === 0 && <div style={{ color: G.dim }}>Nu ai nicio cerere.</div>}
      {lista.stare !== 'eroare' && lista.randuri.map(c => {
        const st = STARI_CONCEDIU[c.stare] || { label: c.stare, culoare: 'muted' }
        const cui = cuiAjunge(c.destinatar_rol, c.destinatar_nume)
        return (
          <div key={c.id} style={S.card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
              <div style={{ color: G.text, fontWeight: 700, fontSize: 15 }}>{fmtZi(c.data_start)} – {fmtZi(c.data_sfarsit)}</div>
              <div style={{ color: G.muted, fontSize: 13, whiteSpace: 'nowrap' }}>{c.nr_zile_lucratoare} zile lucr.</div>
            </div>
            <div style={{ marginTop: 6, fontSize: 13, fontWeight: 700, color: culoare(st.culoare) }}>{st.label}</div>
            {cui && <div style={{ marginTop: 4, fontSize: 13, color: G.muted }}>Cui ajunge: {cui}</div>}
            {c.motiv_respingere && <div style={{ marginTop: 4, fontSize: 13, color: G.red, whiteSpace: 'pre-wrap' }}>Motiv: {c.motiv_respingere}</div>}
            {c.se_poate_anula === true && (
              <button disabled={anulez != null} onClick={() => anuleaza(c)} style={{ ...S.btnS, marginTop: 10, color: G.red, borderColor: G.red + '66' }}>
                {anulez === c.id ? 'Se anulează…' : 'Anulează cererea'}
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

function Cifra({ eticheta, valoare, culoareValoare }) {
  return (
    <div style={{ background: G.bg, borderRadius: 10, padding: '10px 12px' }}>
      <div style={{ fontSize: 12, color: G.muted }}>{eticheta}</div>
      <div style={{ fontSize: 22, fontWeight: 800, color: culoareValoare || G.text }}>{Number.isFinite(valoare) ? valoare : '—'}</div>
    </div>
  )
}

// ── Cerere nouă ──
function CerereNoua({ client, uid, storage, locks, sold, onInchide }) {
  const azi = ziBucuresti()
  // recuperarea (care reține intenția în depozitul paginii) rulează O SINGURĂ DATĂ, la inițializarea formularului, nu la fiecare randare
  const [{ existenta, dovedit }] = useState(() => ({ existenta: intentieDeschisa(storage, uid, FORMULAR), dovedit: intentiePastrata(storage, uid, FORMULAR)?.dovedit || null }))
  const [sel, setSel] = useState(existenta?.continut?.start ? { start: existenta.continut.start, sfarsit: existenta.continut.sfarsit } : { start: null, sfarsit: null })
  const [intentie, setIntentie] = useState(existenta)        // intenția pornită (rezultat necunoscut): blochează perioada, se retrimite CU EA
  const [busy, setBusy] = useState(false)
  const [eroare, setEroare] = useState(existenta?.corupt ? 'Registrul local al cererii e deteriorat. Verifică istoricul, apoi apasă „Renunț”.'
    : dovedit ? mesajTrimitere({ stare: dovedit.stare + '_nesalvat', res: dovedit.res }, 'cererea') : null)
  const [rezultat, setRezultat] = useState(null)
  const trimitRef = useRef(false)
  const viuRef = useRef(true)
  useEffect(() => { viuRef.current = true; return () => { viuRef.current = false } }, [])

  // Toată trimiterea (registru, cheie, apel, decizie) e în trimiteIntentie, sub lacătul formularului (portalLogica.js); aici doar ecranul.
  const trimite = async (confirmIdentica = false) => {
    if (trimitRef.current) return
    trimitRef.current = true                       // înaintea primului await: un dublu-clic nu trimite de două ori
    let reconfirma = false
    try {
      setEroare(null)
      if (!uid) { setEroare('Contul nu e încărcat. Închide și redeschide aplicația.'); return }
      if (intentie?.corupt) { setEroare('Registrul local al cererii e deteriorat. Verifică istoricul, apoi apasă „Renunț”.'); return }
      const peEcran = intentie || null
      let continut = null
      if (!peEcran) {
        const v = valideazaPerioada(sel.start, sel.sfarsit)
        if (v) { setEroare(mesajPortal(v)); return }
        continut = continutIntentie(FORMULAR, sel)
      }
      setBusy(true)
      const r = await trimiteIntentie({ storage, locks, uid, formular: FORMULAR, continut, peEcran, confirmIdentica: confirmIdentica === true,
        apel: i => client.rpc('fn_portal_concediu_depune', { p_cheie: i.cheie, p_data_start: i.continut.start, p_data_sfarsit: i.continut.sfarsit }) })
      if (!viuRef.current) return
      if (r.stare === 'gata') { setIntentie(null); setRezultat(r.res.data) }
      else if (r.stare === 'refuz') { setIntentie(null); setEroare(mesajPortal(r.res.error)) }
      // necunoscut / rezultat dovedit dar evidența locală nesalvată: intenția rămâne pe ecran, blocată pe aceeași cheie
      else if (ramaneIntentia(r)) { setIntentie(r.intentie); setEroare(mesajTrimitere(r, 'cererea')) }
      else if (r.stare === 'identica_recenta') reconfirma = window.confirm('Ai trimis deja o cerere pentru exact aceste zile. Trimiți încă una?')
      else {
        // blocat de o intenție nelămurită (a paginii sau a altui tab): ea vine pe ecran, cu Retrimite / Renunț (Jakarinos r10 P2) - DOAR dacă
        // ecranul nu ține deja o intenție (aceea rămâne, r12 P1)
        if (r.stare === 'blocat' && !peEcran && r.intentie && !r.intentie.corupt) { setIntentie(r.intentie); setSel({ start: r.intentie.continut.start, sfarsit: r.intentie.continut.sfarsit }) }
        setEroare(mesajTrimitere(r, 'cererea'))
      }
    } finally { trimitRef.current = false; if (viuRef.current) setBusy(false) }
    if (reconfirma && viuRef.current) trimite(true)
  }

  const renunta = async () => {
    if (!window.confirm('Renunți la cererea cu rezultat necunoscut?\n\nE posibil ca ea să fi ajuns totuși: verifică lista „Cererile mele” și anuleaz-o de acolo dacă apare.')) return
    const r = await renuntaIntentie({ storage, locks, uid, formular: FORMULAR, intentie })
    if (!viuRef.current) return
    // renunțare nereușită (registru nescris, fără lacăt, ocupat) = intenția rămâne pornită, cu mesaj; doar un rezultat clar deblochează
    if (!renuntareReusita(r)) { setEroare(mesajRenuntare(r, 'cererea')); return }
    setIntentie(null); setEroare(null)
  }

  if (rezultat) {
    const cui = cuiAjunge(rezultat.destinatar_rol, rezultat.destinatar_nume)
    return (
      <div>
        <div style={{ fontSize: 22, fontWeight: 800, color: G.text, marginBottom: 12 }}>✅ Cerere trimisă</div>
        <div style={S.card}>
          <div style={{ color: G.text, fontSize: 16, fontWeight: 700 }}>{fmtZi(rezultat.data_start)} – {fmtZi(rezultat.data_sfarsit)}</div>
          <div style={{ color: G.text, marginTop: 6 }}><b>{rezultat.nr_zile_lucratoare}</b> zile lucrătoare (calculate de sistem, fără weekend și sărbători)</div>
          {cui && <div style={{ color: G.muted, marginTop: 6 }}>Cui ajunge: {cui}</div>}
          {rezultat.depasire === true && <div style={{ color: G.yellow, marginTop: 6 }}>⚠️ Cererea depășește zilele rămase ({rezultat.zile_ramase}).</div>}
          {rezultat.deja === true && <div style={{ color: G.muted, marginTop: 6 }}>Cererea ajunsese deja; nu s-a dublat.</div>}
        </div>
        <button onClick={() => onInchide({ tip: 'ok', text: 'Cererea a fost trimisă.' })} style={S.btnP}>Gata</button>
      </div>
    )
  }

  const blocat = !!intentie
  const anAzi = anDin(azi)
  return (
    <div>
      <button onClick={() => onInchide(null)} disabled={busy} style={S.inapoi}>← Înapoi</button>
      <div style={{ fontSize: 22, fontWeight: 800, color: G.text, marginBottom: 12 }}>Cerere nouă de concediu</div>
      {blocat && !intentie.corupt && <div style={S.info}>Cererea pentru {fmtZi(intentie.continut.start)} – {fmtZi(intentie.continut.sfarsit)} a fost pornită, dar nu știm dacă a ajuns. Retrimite-o (nu se dublează) sau renunță.</div>}
      <div style={{ fontSize: 14, color: G.muted, marginBottom: 8 }}>Atinge ziua de început, apoi ziua de sfârșit.</div>
      <CalendarPerioada azi={azi} sel={sel} onSel={setSel} anMin={anAzi} anMax={anAzi + 1} dezactivat={blocat || busy} />
      <div style={{ ...S.card, marginTop: 12 }}>
        <div style={{ color: G.text, fontSize: 15 }}>
          {sel.start ? <>De la <b>{fmtZi(sel.start)}</b>{sel.sfarsit ? <> până la <b>{fmtZi(sel.sfarsit)}</b> ({zileCalendaristice(sel.start, sel.sfarsit)} zile calendaristice)</> : ' — alege ziua de sfârșit'}</> : 'Nicio zi aleasă'}
        </div>
        <div style={{ color: G.muted, fontSize: 13, marginTop: 6 }}>Zilele lucrătoare le calculează sistemul la trimitere (fără weekend și sărbători legale).</div>
        {sold && <div style={{ color: G.muted, fontSize: 13, marginTop: 4 }}>Zile rămase acum: <b style={{ color: sold.zile_ramase < 0 ? G.red : G.green }}>{sold.zile_ramase}</b></div>}
        <div style={{ color: G.muted, fontSize: 13, marginTop: 4 }}>Cererea ajunge la managerul de proiect al șantierului pe care lucrezi, apoi la HR.</div>
      </div>
      {eroare && <div style={S.eroare}>{eroare}</div>}
      <button onClick={() => trimite(false)} disabled={busy} style={{ ...S.btnP, opacity: busy ? 0.6 : 1 }}>
        {busy ? 'Se trimite…' : blocat ? 'Retrimite aceeași cerere' : 'Trimite cererea'}
      </button>
      {blocat && <button onClick={renunta} disabled={busy} style={{ ...S.btnS, width: '100%', marginTop: 10 }}>Renunț la această cerere</button>}
    </div>
  )
}
