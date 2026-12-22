// ═══════════════════════════════════════════════════════════════════════════
// PortalObservatii.jsx — secțiunea „Observații” din portalul angajatului (/m, cont „teren”; spec 3.3 / 4.2, F1b).
// Mesaj liber: ziua (din ultimele 62, în fusul României), tipul, textul (cel mult 500 de caractere). Nimic nu e preumplut din pontaj
// și ecranul nu citește pontajul. Poza (opțională, 20270307c): urcată ÎNAINTEA trimiterii prin funcția edge poze-upload (src/lib/pozeIncarcare.js:
// URL semnat + verificare pe server; contul teren nu are drepturi Storage); id-ul pozei confirmate intră în conținutul intenției, deci
// retrimiterea folosește ACEEAȘI poză; fără poză p_poza = NULL, ca în F1b. Poza vine din „Fă poza” (camera) sau „Din galerie” (21.12.2026),
// pe aceeași cale.
// Doar RPC-urile fn_portal_observatie_depune / _lista (20270305a). Răspunsul HR se afișează ca text simplu (React îl escapează).
// L04 / L05: cheia (uuid) intră în registrul local înaintea trimiterii, sub lacătul formularului (Web Locks, comun taburilor); la
//   rezultat necunoscut formularul rămâne blocat pe aceeași observație și o retrimite identic, cu aceeași cheie (serverul întoarce
//   observația existentă, fără dublură și fără a doua notificare); o observație NOUĂ identică cu ultima trimisă cere confirmare.
// ═══════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useRef, useState } from 'react'
import { G, S, culoare } from './portalStil.js'
import {
  TIPURI_OBS, etichetaTip, STARI_OBS, OBS_MAX, fmtZi, ziBucuresti, fereastraObservatie, valideazaObservatie, lungimeText, mesajPortal,
  mesajTrimitere, intentieDeschisa, intentiePastrata, trimiteIntentie, renuntaIntentie, ramaneIntentia, renuntareReusita, mesajRenuntare, continutIntentie, toatePaginile,
  uuidNou,
} from './portalLogica.js'
import { comprima, incarcaPoza } from '../lib/pozeIncarcare.js'

const FORMULAR = 'observatie'
const apel = async (p) => { try { return await p } catch (e) { return { data: null, error: e || new Error('RETEA'), status: 0 } } }

export default function PortalObservatii({ client, uid, storage = globalThis.localStorage, locks = globalThis.navigator?.locks, onBack }) {
  const azi = ziBucuresti()
  const fer = fereastraObservatie(azi)
  // recuperarea (care reține intenția în depozitul paginii) rulează O SINGURĂ DATĂ, la inițializarea formularului, nu la fiecare randare
  const [{ existenta, dovedit }] = useState(() => ({ existenta: intentieDeschisa(storage, uid, FORMULAR), dovedit: intentiePastrata(storage, uid, FORMULAR)?.dovedit || null }))
  const [form, setForm] = useState(existenta?.continut ? { ...existenta.continut } : { data: azi, tip: '', text: '' })
  // poza: { stare: 'urcare' | 'eroare', mesaj } cât se urcă / după un eșec; id-ul pozei confirmate stă în form.poza
  const [poza, setPoza] = useState(null)
  const pozaRef = useRef(null)          // { file, blob, cheie } — aceeași cheie și același fișier la reluare
  const pozaLacat = useRef(false)
  const camRef = useRef(null)           // intrarea cu camera (capture)
  const galRef = useRef(null)           // intrarea din galerie (fără capture)
  const [intentie, setIntentie] = useState(existenta)
  const [lista, setLista] = useState({ stare: 'incarcare', randuri: [] })
  const [busy, setBusy] = useState(false)
  const [mesaj, setMesaj] = useState(existenta?.corupt ? { tip: 'eroare', text: 'Registrul local al observației e deteriorat. Verifică lista, apoi apasă „Renunț”.' }
    : dovedit ? { tip: 'eroare', text: mesajTrimitere({ stare: dovedit.stare + '_nesalvat', res: dovedit.res }, 'observația') } : null)
  const gen = useRef(0)
  const viuRef = useRef(true)
  const trimitRef = useRef(false)
  useEffect(() => { viuRef.current = true; return () => { viuRef.current = false; gen.current++ } }, [])

  const incarca = useCallback(async () => {
    const g = ++gen.current
    const viu = () => viuRef.current && g === gen.current
    setLista(l => ({ stare: 'incarcare', randuri: l.randuri }))
    try {
      const r = await toatePaginile((dupa, lim) => apel(client.rpc('fn_portal_observatie_lista', { p_dupa_id: dupa, p_limita: lim })), viu)
      if (r === null || !viu()) return
      setLista({ stare: 'ok', randuri: r })
    } catch (e) { if (viu()) setLista({ stare: 'eroare', randuri: [], eroare: mesajPortal(e) }) }
  }, [client])
  useEffect(() => { incarca() }, [incarca])

  // Poza (opțională): urcată și confirmată ÎNAINTEA trimiterii; rezultatul necunoscut se reia cu aceeași cheie, un refuz care închide
  // încercarea cere o cheie nouă (aceeași poză). Nu se schimbă cât observația e pornită (intenția o poartă deja).
  const urcaPoza = async (file) => {
    if (pozaLacat.current || trimitRef.current || intentie) return
    pozaLacat.current = true
    setPoza({ stare: 'urcare' }); setMesaj(null)
    try {
      if (file) pozaRef.current = { file, blob: null, cheie: uuidNou() }
      const p = pozaRef.current
      if (!p) return
      if (!p.blob) p.blob = await comprima(p.file)
      if (!p.cheie) p.cheie = uuidNou()
      const r = await incarcaPoza(client, { tip: 'observatie' }, p.cheie, p.blob)
      if (!viuRef.current) return
      if (r.stare === 'ok') { pozaRef.current = null; setForm(f => ({ ...f, poza: r.poza_id })); setPoza(null) }
      else { if (r.cheieNoua) p.cheie = null; setPoza({ stare: 'eroare', mesaj: r.mesaj }) }
    } catch (e) {
      if (viuRef.current) setPoza({ stare: 'eroare', mesaj: e?.message || 'Poza nu a putut fi pregătită.' })
    } finally {
      pozaLacat.current = false
      if (viuRef.current) setPoza(s => (s?.stare === 'urcare' ? null : s))
    }
  }
  const scoatePoza = () => { pozaRef.current = null; setPoza(null); setForm(f => { const { poza: _p, ...rest } = f; return rest }) }

  // Toată trimiterea (registru, cheie, apel, decizie) e în trimiteIntentie, sub lacătul formularului (portalLogica.js); aici doar ecranul.
  // O observație deja pornită se retrimite CU EA (cheia + conținutul ei), fără revalidarea zilei: serverul caută întâi cheia.
  const trimite = async (confirmIdentica = false) => {
    if (trimitRef.current) return
    if (pozaLacat.current) { setMesaj({ tip: 'eroare', text: 'Așteaptă să se urce poza.' }); return }
    trimitRef.current = true
    let reconfirma = false
    try {
      setMesaj(null)
      if (!uid) { setMesaj({ tip: 'eroare', text: 'Contul nu e încărcat. Închide și redeschide aplicația.' }); return }
      if (intentie?.corupt) { setMesaj({ tip: 'eroare', text: 'Registrul local al observației e deteriorat. Verifică lista, apoi apasă „Renunț”.' }); return }
      const peEcran = intentie || null
      let continut = null
      if (!peEcran) {
        const v = valideazaObservatie(form, azi)
        if (v) { setMesaj({ tip: 'eroare', text: mesajPortal(v) }); return }
        continut = continutIntentie(FORMULAR, form)
      }
      setBusy(true)
      const r = await trimiteIntentie({ storage, locks, uid, formular: FORMULAR, continut, peEcran, confirmIdentica: confirmIdentica === true,
        apel: i => client.rpc('fn_portal_observatie_depune', { p_cheie: i.cheie, p_data: i.continut.data, p_tip: i.continut.tip, p_text: i.continut.text, p_poza: i.continut.poza ?? null }) })
      if (!viuRef.current) return
      if (r.stare === 'gata') {
        setIntentie(null); setForm({ data: azi, tip: '', text: '' }); pozaRef.current = null; setPoza(null)
        setMesaj({ tip: 'ok', text: r.res.data.deja === true ? 'Observația ajunsese deja; nu s-a dublat.' : 'Observația a fost trimisă la HR.' })
        incarca()
      } else if (r.stare === 'refuz') { setIntentie(null); setMesaj({ tip: 'eroare', text: mesajPortal(r.res.error) }) }
      // necunoscut / rezultat dovedit dar evidența locală nesalvată: intenția rămâne pe ecran, blocată pe aceeași cheie
      else if (ramaneIntentia(r)) { setIntentie(r.intentie); setMesaj({ tip: 'eroare', text: mesajTrimitere(r, 'observația') }) }
      else if (r.stare === 'identica_recenta') reconfirma = window.confirm('Ai trimis deja exact această observație. Trimiți încă una la fel?')
      else {
        // blocat de o intenție nelămurită (a paginii sau a altui tab): ea vine pe ecran, cu Retrimite / Renunț (Jakarinos r10 P2) - DOAR dacă
        // ecranul nu ține deja o intenție (aceea rămâne, r12 P1)
        if (r.stare === 'blocat' && !peEcran && r.intentie && !r.intentie.corupt) { setIntentie(r.intentie); setForm({ ...r.intentie.continut }) }
        setMesaj({ tip: 'eroare', text: mesajTrimitere(r, 'observația') })
      }
    } finally { trimitRef.current = false; if (viuRef.current) setBusy(false) }
    if (reconfirma && viuRef.current) trimite(true)
  }

  const renunta = async () => {
    if (!window.confirm('Renunți la observația cu rezultat necunoscut?\n\nE posibil ca ea să fi ajuns totuși: verifică lista de mai jos.')) return
    const r = await renuntaIntentie({ storage, locks, uid, formular: FORMULAR, intentie })
    if (!viuRef.current) return
    // renunțare nereușită (registru nescris, fără lacăt, ocupat) = intenția rămâne pornită, cu mesaj; doar un rezultat clar deblochează
    if (!renuntareReusita(r)) { setMesaj({ tip: 'eroare', text: mesajRenuntare(r, 'observația') }); return }
    setIntentie(null); setMesaj(null)
    incarca()
  }

  const blocat = !!intentie
  // ambele intrări (camera și galeria) se opresc la fel: observație pornită, trimitere în curs, poză în urcare
  const pozaOprita = blocat || busy || poza?.stare === 'urcare'
  const alege = e => { const f = e.target.files?.[0]; if (f) urcaPoza(f); e.target.value = '' }
  const n = lungimeText(form.text)
  return (
    <div>
      <button onClick={onBack} disabled={busy} style={S.inapoi}>← Înapoi</button>
      <div style={{ fontSize: 22, fontWeight: 800, color: G.text, marginBottom: 6 }}>📝 Observații</div>
      <div style={{ fontSize: 13, color: G.muted, marginBottom: 12 }}>Scrie-i lui HR despre o zi de lucru (pontaj, diurnă, șantier). Observația nu schimbă singură pontajul: HR verifică și îți răspunde aici.</div>
      {blocat && !intentie.corupt && <div style={S.info}>Observația pentru {fmtZi(intentie.continut.data)} a fost pornită, dar nu știm dacă a ajuns. Retrimite-o (nu se dublează) sau renunță.</div>}
      {mesaj && <div style={mesaj.tip === 'eroare' ? S.eroare : S.info}>{mesaj.text}</div>}

      <div style={S.card}>
        <label style={S.label}>Ziua</label>
        <input type="date" value={form.data || ''} min={fer.min} max={fer.max} disabled={blocat || busy}
          onChange={e => setForm(f => ({ ...f, data: e.target.value }))} style={{ ...S.input, marginBottom: 12 }} />
        <label style={S.label}>Tipul</label>
        <select value={form.tip} disabled={blocat || busy} onChange={e => setForm(f => ({ ...f, tip: e.target.value }))} style={{ ...S.input, marginBottom: 12 }}>
          <option value="">— alege —</option>
          {TIPURI_OBS.map(t => <option key={t.cod} value={t.cod}>{t.label}</option>)}
        </select>
        <label style={S.label}>Mesajul</label>
        <textarea value={form.text} disabled={blocat || busy} rows={5} onChange={e => setForm(f => ({ ...f, text: e.target.value }))}
          style={{ ...S.input, resize: 'vertical' }} placeholder="Ce s-a întâmplat în ziua aceea?" />
        <div style={{ textAlign: 'right', fontSize: 12, color: n > OBS_MAX ? G.red : G.dim, marginTop: 4 }}>{n} / {OBS_MAX}</div>
        <label style={S.label}>Poză (opțional)</label>
        {form.poza
          ? <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, color: G.green, fontWeight: 700 }}>
              <span>📷 Poză atașată</span>
              {!blocat && <button onClick={scoatePoza} disabled={busy} style={{ ...S.btnS, padding: '4px 10px' }}>Scoate poza</button>}
            </div>
          : <div style={{ display: 'flex', gap: 8 }}>
              {/* (21.12.2026) DOUĂ intrări: pe Android `capture` deschide DOAR camera, deci poza deja făcută se alege din a doua (fără capture).
                  Ambele duc în ACELAȘI urcaPoza (comprima -> incarcaPoza); intrările sunt ascunse, butoanele mari le deschid. */}
              <button type="button" onClick={() => camRef.current?.click()} disabled={pozaOprita} style={{ ...S.btnS, flex: 1, padding: '14px 10px', fontSize: 16, fontWeight: 700, color: G.text, opacity: pozaOprita ? 0.6 : 1 }}>📷 Fă poza</button>
              <button type="button" onClick={() => galRef.current?.click()} disabled={pozaOprita} style={{ ...S.btnS, flex: 1, padding: '14px 10px', fontSize: 16, fontWeight: 700, color: G.text, opacity: pozaOprita ? 0.6 : 1 }}>🖼️ Din galerie</button>
              <input ref={camRef} type="file" accept="image/*" capture="environment" aria-label="Poza observației" disabled={pozaOprita} onChange={alege} style={{ display: 'none' }} />
              <input ref={galRef} type="file" accept="image/*" aria-label="Poza observației din galerie" disabled={pozaOprita} onChange={alege} style={{ display: 'none' }} />
            </div>}
        {poza?.stare === 'urcare' && <div style={{ color: G.dim, fontSize: 13, marginTop: 4 }}>Se urcă poza…</div>}
        {poza?.stare === 'eroare' && <div style={S.eroare}>{poza.mesaj}{pozaRef.current && <button onClick={() => urcaPoza()} style={{ ...S.btnS, marginLeft: 8, padding: '4px 10px' }}>Reîncearcă</button>}</div>}
        <button onClick={() => trimite(false)} disabled={busy || poza?.stare === 'urcare'} style={{ ...S.btnP, marginTop: 10, opacity: busy || poza?.stare === 'urcare' ? 0.6 : 1 }}>
          {busy ? 'Se trimite…' : blocat ? 'Retrimite aceeași observație' : 'Trimite la HR'}
        </button>
        {blocat && <button onClick={renunta} disabled={busy} style={{ ...S.btnS, width: '100%', marginTop: 10 }}>Renunț la această observație</button>}
      </div>

      <div style={{ fontSize: 15, fontWeight: 700, color: G.text, margin: '6px 0 8px' }}>Observațiile mele</div>
      {lista.stare === 'eroare' && <div style={S.eroare}>{lista.eroare} <button onClick={incarca} style={{ ...S.btnS, marginLeft: 8, padding: '4px 10px' }}>Reîncearcă</button></div>}
      {lista.stare === 'incarcare' && lista.randuri.length === 0 && <div style={{ color: G.dim }}>Se încarcă…</div>}
      {lista.stare === 'ok' && lista.randuri.length === 0 && <div style={{ color: G.dim }}>Nu ai trimis nicio observație.</div>}
      {lista.stare !== 'eroare' && lista.randuri.map(o => {
        const st = STARI_OBS[o.stare] || { label: o.stare, culoare: 'muted' }
        return (
          <div key={o.id} style={S.card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ color: G.text, fontWeight: 700 }}>{fmtZi(o.data)} · {etichetaTip(o.tip)}{o.are_poza === true ? ' · 📷' : ''}</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: culoare(st.culoare), whiteSpace: 'nowrap' }}>{st.label}</div>
            </div>
            <div style={{ color: G.text, fontSize: 14, marginTop: 6, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{o.mesaj}</div>
            {o.raspuns_hr && (
              <div style={{ marginTop: 8, background: G.bg, borderLeft: `3px solid ${G.hr}`, borderRadius: 8, padding: '8px 10px' }}>
                <div style={{ fontSize: 12, color: G.hr, fontWeight: 700 }}>Răspunsul HR</div>
                <div style={{ color: G.text, fontSize: 14, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{o.raspuns_hr}</div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
