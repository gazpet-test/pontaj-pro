// ═══════════════════════════════════════════════════════════════════════════
// HrConturiPortal.jsx — HR → „Conturi portal” (portal angajat F1c; spec 5 + 6.1; migrarea 20270306b, NEAPLICATĂ).
// Lista fișelor (fn_portal_conturi_lista, pe pagini, doar HR / owner): propunerile de cont (angajați noi / reactivați), starea contului,
// a telefonului (fără numărul întreg) și dispozitivele. Acțiuni, toate prin RPC-uri cu dreptul verificat în BD:
//   • confirmarea numărului față în față (HR tastează numărul văzut; se confirmă doar dacă e cel din fișă) — calea B (SMS) doar pentru
//     numere confirmate; • codul de activare pe hârtie (7 zile) / QR (10 min), afișat O SINGURĂ DATĂ; • revocarea unui dispozitiv;
//   • resetarea accesului (PIN uitat / telefon pierdut); • respingerea unei propuneri (cu motiv).
// „Creează cont” (fluxul existent fn_portal_cont_pregateste + edge-ul portal-cont-creeaza) e activ DOAR când edge-ul e publicat și pornit:
// starea reală se verifică cu o sondă (stareCreare, nu rezervă nimic) la deschidere și din nou înaintea fiecărei rezervări. Oprit / necunoscut
// = buton dezactivat, cu motivul scris. Niciun mesaj nu pleacă de aici.
// ═══════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { supabase } from './lib/supabase.js'
import { toateConturile, stareCont, STARI_CONT, FILTRE, filtreaza, actiuni, TELEFON, etichetaTelefon, valideazaMotiv, mesaj, rezultat,
  adresaActivare, expiraText, cheieCreare, stergeCheieCreare, rezultatEdge, areCheieCreare, stareCreare, MOTIVE_CREARE } from './portal/hrConturiLogica.js'

const G = {
  surface:'#161B22', card:'#1C2128', card2:'#21262D', text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681', border:'#30363D',
  blue:'#58A6FF', green:'#2EA043', yellow:'#D29922', orange:'#F0883E', red:'#F85149', hr:'#F778BA',
}
const S = {
  input: { width:'100%', padding:'10px 12px', background:G.card2, border:`1px solid ${G.border}`, borderRadius:8, color:G.text, fontSize:14, boxSizing:'border-box' },
  btnP:  { padding:'8px 14px', background:G.hr, color:'#0D1117', border:0, borderRadius:8, fontWeight:700, fontSize:13, cursor:'pointer' },
  btnS:  { padding:'7px 11px', background:'transparent', color:G.muted, border:`1px solid ${G.border}`, borderRadius:8, fontSize:12, cursor:'pointer' },
}
const CULORI = { green: G.green, yellow: G.yellow, orange: G.orange, red: G.red, blue: G.blue, muted: G.muted }
const apel = async (p) => { try { return await p } catch (e) { return { data: null, error: e || new Error('RETEA'), status: 0 } } }
const fmt = iso => (iso ? new Date(iso).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—')

// client / stocare: injectabile pentru testul de ecran (src/HrConturiPortal.dom.test.jsx); implicit clientul aplicației și localStorage.
export default function HrConturiPortal({ showToast, client = supabase, stocare = null }) {
  // localStorage poate arunca (mod privat / origine opaca): fara depozit = fara cheie = crearea nu porneste (nimic trimis)
  const depozit = () => { if (stocare) return stocare; try { return window.localStorage } catch { return null } }
  const [filtru, setFiltru] = useState('de_lucru')
  const [lista, setLista] = useState({ stare: 'incarcare', randuri: [] })
  const [busy, setBusy] = useState(null)
  const [dialog, setDialog] = useState(null)        // { tip: 'telefon' | 'motiv' | 'cod', rand, ... }
  const gen = useRef(0)
  const viuRef = useRef(true)
  useEffect(() => { viuRef.current = true; return () => { viuRef.current = false; gen.current++ } }, [])

  // L24: rezultatul se aplică doar dacă e ultima încărcare și ecranul e montat
  const incarca = useCallback(async () => {
    const g = ++gen.current
    const viu = () => viuRef.current && g === gen.current
    setLista(l => ({ stare: 'incarcare', randuri: l.randuri }))
    try {
      const r = await toateConturile((dupa, lim) => apel(client.rpc('fn_portal_conturi_lista', { p_dupa_id: dupa, p_limita: lim })), viu)
      if (r === null || !viu()) return
      // starea terminala confirmata de server = contul FINALIZAT (conturi_teren 'activ'); 'in_creare' (Auth creat, finalizarea neconfirmata)
      // pastreaza cheia: "Continua crearea" reia finalizarea pe acelasi provisioning_id (Jakarinos r3 P1)
      const dep = depozit()
      for (const x of r) if (x.cont_stare === 'activ' && dep) stergeCheieCreare(dep, x.employee_id)
      setLista({ stare: 'ok', randuri: r })
    } catch (e) { if (viu()) setLista({ stare: 'eroare', randuri: [], eroare: mesaj(e) }) }
  }, [])
  useEffect(() => { incarca() }, [incarca])

  // Starea funcției de creare (sonda nu rezervă nimic). L24: doar ultimul răspuns, doar cu ecranul montat.
  const [creare, setCreare] = useState('verificare')
  const genCreare = useRef(0)
  const verificaCreare = useCallback(async () => {
    const g = ++genCreare.current
    setCreare('verificare')
    const st = await stareCreare(client)
    if (viuRef.current && g === genCreare.current) setCreare(st)
    return st
  }, [client])
  useEffect(() => { verificaCreare() }, [verificaCreare])
  const creareActiva = creare === 'activ'

  // O acțiune: un singur apel în zbor; rezultatul clasificat (ok / conflict / refuz / necunoscut), apoi lista se reîncarcă mereu (L01 / L05).
  const actioneaza = async (cheie, promisiune, okText) => {
    if (busy) return null
    setBusy(cheie)
    const res = await apel(promisiune)
    if (!viuRef.current) return null
    setBusy(null)
    const rz = rezultat(res)
    if (rz === 'ok') { if (okText) showToast?.(okText, 'success') }
    else if (rz === 'necunoscut') showToast?.('Rezultat necunoscut (rețea). Lista s-a reîncărcat: verifică starea înainte să repeți.', 'warning')
    else showToast?.(mesaj(res.error), rz === 'conflict' ? 'warning' : 'error')
    incarca()
    return rz === 'ok' ? res.data : null
  }

  // Crearea (doar cu sonda 'activ', reverificată aici): cheia per fișă păstrată ÎNAINTE de apel; fluxul existent rezervă (JWT HR; aceeași cheie = aceeași rezervare),
  // edge-ul creează și finalizează pe provisioning_id. Cheia se șterge DOAR când contul există (finalizat aici, sau văzut de server la încărcarea
  // listei): un refuz al unei reîncercări (sesiune expirată, drept retras) nu dovedește că rezervarea anterioară nu există (Jakarinos r2 P1).
  const creeaza = async (r) => {
    if (!creareActiva || busy) return
    setBusy(`cre-${r.employee_id}`)
    // Sonda din nou, ÎNAINTEA rezervării: comutatorul poate fi oprit între timp; oprit / necunoscut = nimic rezervat, nicio cheie nouă.
    const st = await verificaCreare()
    if (!viuRef.current) return
    if (st !== 'activ') { setBusy(null); showToast?.(`${MOTIVE_CREARE[st] || MOTIVE_CREARE.necunoscut} Nu s-a rezervat nimic.`, 'warning'); return }
    const cheie = cheieCreare(depozit(), r.employee_id)
    if (!cheie) { setBusy(null); showToast?.('Browserul nu poate păstra cheia cererii; nu s-a trimis nimic.', 'error'); return }
    const p = await apel(client.rpc('fn_portal_cont_pregateste', { p_employee_id: r.employee_id, p_cheie: cheie }))
    if (!viuRef.current) return
    const rp = rezultat(p)
    if (rp !== 'ok' || !p.data?.provisioning_id) {
      setBusy(null)
      if (rp === 'refuz') showToast?.(mesaj(p.error) + ' Cererea locală se păstrează până se vede contul creat.', 'error')
      else showToast?.('Rezultat necunoscut la rezervare. Apasă din nou: se folosește aceeași cerere.', 'warning')
      incarca()
      return
    }
    const e = await apel(client.functions.invoke('portal-cont-creeaza', { body: { provisioning_id: p.data.provisioning_id } }))
    if (!viuRef.current) return
    setBusy(null)
    const rz = rezultatEdge(e)
    if (rz === 'ok') {
      stergeCheieCreare(depozit(), r.employee_id)
      let inchisa = true
      if (r.propunere_id != null) inchisa = rezultat(await apel(client.rpc('fn_portal_propunere_inchide', { p_id: r.propunere_id, p_stare: 'rezolvat', p_motiv: null,
        p_versiune_asteptata: r.propunere_versiune }))) === 'ok'
      showToast?.(inchisa ? 'Contul a fost creat. Urmează activarea pe telefon (cod).'
        : 'Contul a fost creat, dar propunerea nu s-a închis: folosește „Marchează rezolvat”.', inchisa ? 'success' : 'warning')
    } else if (rz === 'refuz') {
      showToast?.('Crearea a fost refuzată (rezervarea rămâne). Verifică fișa; „Continuă crearea” reia aceeași cerere.', 'error')
    } else showToast?.('Rezultat necunoscut. Apasă „Continuă crearea”: se reia aceeași cerere, fără dublură.', 'warning')
    incarca()
  }

  const emiteCod = async (r, tip) => {
    const d = await actioneaza(`cod-${r.employee_id}`, client.rpc('fn_portal_activare_emite', { p_employee_id: r.employee_id, p_tip: tip }))
    if (!d?.cod) return
    let qr = null
    if (tip === 'qr') { try { qr = await QRCode.toDataURL(adresaActivare(window.location.origin, d.cod), { margin: 1, width: 240 }) } catch { qr = null } }
    if (viuRef.current) setDialog({ tip: 'cod', rand: r, cod: d.cod, expira: d.expira_la, tipCod: tip, qr })
  }
  const trimiteDialog = async () => {
    const d = dialog
    if (!d) return
    if (d.tip === 'telefon') {
      if (!String(d.valoare || '').trim()) { showToast?.('Scrie numărul văzut pe telefon.', 'warning'); return }
      const ok = await actioneaza(`tel-${d.rand.employee_id}`, client.rpc('fn_portal_telefon_confirma', { p_employee_id: d.rand.employee_id, p_telefon: d.valoare || '' }),
        'Numărul a fost confirmat.')
      if (ok) setDialog(null)
      return
    }
    const err = valideazaMotiv(d.valoare)
    if (err) { showToast?.(err, 'warning'); return }
    let ok = null
    if (d.actiune === 'reseteaza') ok = await actioneaza(`res-${d.rand.employee_id}`,
      client.rpc('fn_portal_acces_reseteaza', { p_employee_id: d.rand.employee_id, p_motiv: d.valoare.trim() }), 'Accesul a fost resetat.')
    else if (d.actiune === 'revoca') ok = await actioneaza(`rev-${d.dispozitiv}`,
      client.rpc('fn_portal_dispozitiv_revoca', { p_dispozitiv: d.dispozitiv, p_motiv: d.valoare.trim() }), 'Dispozitivul a fost revocat.')
    else if (d.actiune === 'respinge') ok = await actioneaza(`resp-${d.rand.employee_id}`,
      client.rpc('fn_portal_propunere_inchide', { p_id: d.rand.propunere_id, p_stare: 'respins', p_motiv: d.valoare.trim(),
        p_versiune_asteptata: d.rand.propunere_versiune }), 'Propunerea a fost închisă.')
    if (ok) setDialog(null)
  }

  const randuri = filtreaza(lista.randuri, filtru)
  return (
    <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
      <div style={{ background:G.card, border:`1px solid ${G.border}`, borderRadius:10, padding:12, color:G.muted, fontSize:12.5, lineHeight:1.5 }}>
        Conturile de portal ale angajaților (concediu și observații de pe telefon). Activarea se face cu un cod: prin SMS doar pentru numerele
        confirmate aici, față în față; altfel cu un cod pe hârtie sau QR dat de HR. Codul se afișează o singură dată — dă-l doar angajatului.
        {!creareActiva && <div role="status" style={{ marginTop:6, color:G.yellow, display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
          <span style={{ flex:'1 1 220px' }}>{MOTIVE_CREARE[creare] || MOTIVE_CREARE.necunoscut}</span>
          {creare !== 'verificare' && <button onClick={verificaCreare} disabled={!!busy} style={S.btnS}>Verifică din nou</button>}
        </div>}
      </div>
      <div style={{ display:'flex', gap:6, flexWrap:'wrap', alignItems:'center' }}>
        {Object.entries(FILTRE).map(([k, f]) => (
          <button key={k} onClick={() => setFiltru(k)} style={{ ...S.btnS, ...(filtru === k ? { color:G.text, borderColor:G.hr } : {}) }}>{f.label}</button>
        ))}
        <button onClick={incarca} style={{ ...S.btnS, marginLeft:'auto' }}>↻ Reîncarcă</button>
      </div>
      {lista.stare === 'eroare' && <div style={{ color:G.red, fontSize:13 }}>Lista nu s-a putut încărca: {lista.eroare}</div>}
      {lista.stare === 'incarcare' && lista.randuri.length === 0 && <div style={{ color:G.muted, fontSize:13 }}>Se încarcă…</div>}
      {lista.stare === 'ok' && randuri.length === 0 && <div style={{ color:G.muted, fontSize:13 }}>Nimic de afișat pentru filtrul ales.</div>}
      {randuri.map(r => {
        const s = stareCont(r), a = actiuni(r, areCheieCreare(depozit(), r.employee_id), creareActiva), st = STARI_CONT[s], tel = TELEFON[r.telefon_stare]
        return (
          <div key={r.employee_id} style={{ background:G.card, border:`1px solid ${G.border}`, borderRadius:10, padding:12, display:'flex', flexDirection:'column', gap:6 }}>
            <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
              <span style={{ color:G.text, fontWeight:700, fontSize:14 }}>{r.nume}</span>
              <span style={{ fontSize:11, padding:'2px 8px', borderRadius:10, border:`1px solid ${CULORI[st.culoare]}`, color:CULORI[st.culoare] }}>{st.label}</span>
              {r.propunere_sursa && s === 'propus' && <span style={{ fontSize:11, color:G.dim }}>{r.propunere_sursa === 'reactivare' ? 'fișă reactivată' : 'angajat nou'} · {fmt(r.propunere_la)}</span>}
            </div>
            <div style={{ fontSize:12, color:tel ? CULORI[tel.culoare] : G.muted }}>
              Telefon: {etichetaTelefon(r.telefon_stare)}{r.telefon_final ? ` (…${r.telefon_final})` : ''}
            </div>
            {r.cont_stare === 'activ' && <div style={{ fontSize:12, color:G.muted }}>
              PIN {r.pin_setat ? 'ales' : 'neales'}{r.pin_blocat_pana_la && Date.parse(r.pin_blocat_pana_la) > Date.now() ? ` · blocat până la ${fmt(r.pin_blocat_pana_la)}` : ''}
              {r.cod_activ_tip ? ` · cod ${r.cod_activ_tip === 'qr' ? 'QR' : 'pe hârtie'} activ (${expiraText(r.cod_activ_expira_la)})` : ''}
            </div>}
            {(r.dispozitive || []).map(d => (
              <div key={d.id} style={{ display:'flex', gap:8, alignItems:'center', fontSize:12, color:G.muted }}>
                <span>📱 telefon activat {fmt(d.creat_la)} ({d.creat_prin === 'sms' ? 'SMS' : d.creat_prin === 'qr' ? 'QR' : 'cod pe hârtie'}) · ultima intrare {fmt(d.ultima_logare_la)}</span>
                <button disabled={!!busy} onClick={() => setDialog({ tip: 'motiv', actiune: 'revoca', rand: r, dispozitiv: d.id, valoare: '' })} style={S.btnS}>Revocă</button>
              </div>
            ))}
            <div style={{ display:'flex', gap:6, flexWrap:'wrap' }}>
              {(s === 'propus' || s === 'fara_cont' || a.continua) && <button disabled={!a.creeaza || !!busy} onClick={() => creeaza(r)} title={creareActiva ? '' : (MOTIVE_CREARE[creare] || MOTIVE_CREARE.necunoscut)}
                style={{ ...S.btnP, opacity: a.creeaza ? 1 : 0.45, cursor: a.creeaza ? 'pointer' : 'not-allowed' }}>{a.continua ? 'Continuă crearea' : 'Creează cont'}</button>}
              {a.rezolva && <button disabled={!!busy} onClick={() => actioneaza('rez-' + r.employee_id, client.rpc('fn_portal_propunere_inchide', { p_id: r.propunere_id,
                p_stare: 'rezolvat', p_motiv: null, p_versiune_asteptata: r.propunere_versiune }), 'Propunerea a fost închisă (cont creat).')} style={S.btnS}>Marchează rezolvat</button>}
              {a.respinge && <button disabled={!!busy} onClick={() => setDialog({ tip: 'motiv', actiune: 'respinge', rand: r, valoare: '' })} style={S.btnS}>Nu crea (motiv)</button>}
              {a.confirmaTelefon && r.telefon_stare !== 'confirmat' && <button disabled={!!busy} onClick={() => setDialog({ tip: 'telefon', rand: r, valoare: '' })} style={S.btnS}>Confirmă telefonul</button>}
              {a.codHartie && <button disabled={!!busy} onClick={() => emiteCod(r, 'hartie')} style={S.btnS}>Cod pe hârtie</button>}
              {a.codQr && <button disabled={!!busy} onClick={() => emiteCod(r, 'qr')} style={S.btnS}>Cod QR</button>}
              {a.reseteaza && <button disabled={!!busy} onClick={() => setDialog({ tip: 'motiv', actiune: 'reseteaza', rand: r, valoare: '' })} style={{ ...S.btnS, color:G.orange }}>Resetează accesul</button>}
            </div>
          </div>
        )
      })}

      {dialog && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.6)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}
          onClick={() => dialog.tip !== 'cod' && setDialog(null)}>
          <div onClick={e => e.stopPropagation()} style={{ background:G.surface, border:`1px solid ${G.border}`, borderRadius:12, padding:18, width:'min(420px, 92vw)', display:'flex', flexDirection:'column', gap:10 }}>
            <div style={{ color:G.text, fontWeight:700 }}>{dialog.rand.nume}</div>
            {dialog.tip === 'cod' && <>
              <div style={{ color:G.muted, fontSize:12.5 }}>Cod de activare {dialog.tipCod === 'qr' ? 'QR' : 'pe hârtie'} · {expiraText(dialog.expira)}. Se afișează o singură dată; dă-l doar angajatului, față în față.</div>
              {dialog.qr && <img src={dialog.qr} alt="Cod QR de activare" style={{ alignSelf:'center', width:240, height:240, background:'#fff', borderRadius:8 }} />}
              <div style={{ fontFamily:'monospace', fontSize: dialog.tipCod === 'qr' ? 15 : 26, letterSpacing:2, color:G.text, textAlign:'center', wordBreak:'break-all' }}>{dialog.cod}</div>
              <button onClick={() => setDialog(null)} style={S.btnP}>Am dat codul, închide</button>
            </>}
            {dialog.tip === 'telefon' && <>
              <div style={{ color:G.muted, fontSize:12.5 }}>Scrie numărul pe care îl vezi acum pe telefonul angajatului (față în față). Se confirmă doar dacă e același cu cel din fișă.</div>
              <input autoFocus value={dialog.valoare} inputMode="tel" onChange={e => setDialog({ ...dialog, valoare: e.target.value })} placeholder="07xx xxx xxx" style={S.input} />
              <div style={{ display:'flex', gap:8 }}><button disabled={!!busy} onClick={trimiteDialog} style={S.btnP}>Confirmă</button><button onClick={() => setDialog(null)} style={S.btnS}>Renunță</button></div>
            </>}
            {dialog.tip === 'motiv' && <>
              <div style={{ color:G.muted, fontSize:12.5 }}>
                {dialog.actiune === 'reseteaza' ? 'Resetarea șterge PIN-ul și deconectează toate telefoanele angajatului; reactivarea se face cu un cod nou.'
                  : dialog.actiune === 'revoca' ? 'Telefonul nu va mai putea intra în portal; un telefon nou se activează cu un cod nou.'
                  : 'Propunerea se închide fără cont (de ex. colaborator extern).'} Motivul rămâne în jurnal.
              </div>
              <textarea autoFocus value={dialog.valoare} maxLength={300} onChange={e => setDialog({ ...dialog, valoare: e.target.value })} placeholder="Motivul" style={{ ...S.input, minHeight:70, resize:'vertical' }} />
              <div style={{ display:'flex', gap:8 }}><button disabled={!!busy} onClick={trimiteDialog} style={S.btnP}>Confirmă</button><button onClick={() => setDialog(null)} style={S.btnS}>Renunță</button></div>
            </>}
          </div>
        </div>
      )}
    </div>
  )
}
