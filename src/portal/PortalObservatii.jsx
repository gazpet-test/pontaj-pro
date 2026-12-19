// ═══════════════════════════════════════════════════════════════════════════
// PortalObservatii.jsx — secțiunea „Observații” din portalul angajatului (/m, cont „teren”; spec 3.3 / 4.2, F1b).
// Mesaj liber: ziua (din ultimele 62, în fusul României), tipul, textul (cel mult 500 de caractere). Nimic nu e preumplut din pontaj
// și ecranul nu citește pontajul. Poza NU se încarcă în F1b (decizia despre poză e deschisă): p_poza se trimite mereu NULL.
// Doar RPC-urile fn_portal_observatie_depune / _lista (20270305a). Răspunsul HR se afișează ca text simplu (React îl escapează).
// L04 / L05: cheia (uuid) intră în registrul local înaintea trimiterii; la rezultat necunoscut formularul rămâne blocat pe aceeași
//   observație și o retrimite identic (serverul întoarce observația existentă, fără dublură și fără a doua notificare).
// ═══════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useRef, useState } from 'react'
import { G, S, culoare } from './portalStil.js'
import {
  TIPURI_OBS, etichetaTip, STARI_OBS, OBS_MAX, fmtZi, ziBucuresti, fereastraObservatie, valideazaObservatie, lungimeText, mesajPortal,
  clasificaRezultat, decizieIntentie, citesteIntentie, scrieIntentie, stergeIntentie, intentiePentru, continutIntentie, uuidNou, toatePaginile,
} from './portalLogica.js'

const FORMULAR = 'observatie'
const apel = async (p) => { try { return await p } catch (e) { return { data: null, error: e || new Error('RETEA'), status: 0 } } }

export default function PortalObservatii({ client, uid, storage = globalThis.localStorage, onBack }) {
  const azi = ziBucuresti()
  const fer = fereastraObservatie(azi)
  const existenta = uid ? citesteIntentie(storage, uid, FORMULAR) : null
  const [form, setForm] = useState(existenta?.continut ? { ...existenta.continut } : { data: azi, tip: '', text: '' })
  const [intentie, setIntentie] = useState(existenta)
  const [lista, setLista] = useState({ stare: 'incarcare', randuri: [] })
  const [busy, setBusy] = useState(false)
  const [mesaj, setMesaj] = useState(existenta?.corupt ? { tip: 'eroare', text: 'Registrul local al observației e deteriorat. Verifică lista, apoi apasă „Renunț”.' } : null)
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

  const trimite = async () => {
    if (trimitRef.current) return
    trimitRef.current = true
    try {
      setMesaj(null)
      if (!uid) { setMesaj({ tip: 'eroare', text: 'Contul nu e încărcat. Închide și redeschide aplicația.' }); return }
      const v = valideazaObservatie(form, azi)
      // o observație deja pornită (rezultat necunoscut) se retrimite identic chiar dacă ziua ei a ieșit între timp din fereastră:
      // serverul caută întâi cheia și o întoarce pe cea salvată
      if (v && !(intentie && !intentie.corupt && v === 'PORTAL_OBS_DATA')) { setMesaj({ tip: 'eroare', text: mesajPortal(v) }); return }
      const continut = continutIntentie(FORMULAR, form)
      const alegere = intentiePentru(citesteIntentie(storage, uid, FORMULAR), continut, uuidNou)
      if (alegere.stare === 'blocat') { setMesaj({ tip: 'eroare', text: 'Ai o observație trimisă cu rezultat necunoscut. Retrimite-o sau renunță la ea întâi.' }); return }
      if (!scrieIntentie(storage, uid, FORMULAR, alegere.intentie)) { setMesaj({ tip: 'eroare', text: 'Telefonul nu a putut salva observația înainte de trimitere. Nu s-a trimis nimic.' }); return }
      setIntentie(alegere.intentie); setBusy(true)
      const res = await apel(client.rpc('fn_portal_observatie_depune', { p_cheie: alegere.intentie.cheie, p_data: continut.data, p_tip: continut.tip, p_text: continut.text, p_poza: null }))
      const d = decizieIntentie(FORMULAR, res)
      if (d === 'gata' || d === 'refuz') {
        stergeIntentie(storage, uid, FORMULAR)
        if (!viuRef.current) return
        setIntentie(null)
        if (d === 'gata') {
          setForm({ data: azi, tip: '', text: '' })
          setMesaj({ tip: 'ok', text: res.data.deja === true ? 'Observația ajunsese deja; nu s-a dublat.' : 'Observația a fost trimisă la HR.' })
          incarca()
        } else setMesaj({ tip: 'eroare', text: mesajPortal(res.error) })
      } else if (viuRef.current) {
        const cl = clasificaRezultat(res)
        setMesaj({ tip: 'eroare', text: cl === 'refuz' || cl === 'conflict'
          ? `${mesajPortal(res.error)} Observația rămâne pregătită: poți apăsa din nou „Retrimite”.`
          : 'Nu știm dacă observația a ajuns (problemă de legătură sau de server). Apasă „Retrimite aceeași observație”: nu se dublează.' })
      }
    } finally { trimitRef.current = false; if (viuRef.current) setBusy(false) }
  }

  const renunta = () => {
    if (!window.confirm('Renunți la observația cu rezultat necunoscut?\n\nE posibil ca ea să fi ajuns totuși: verifică lista de mai jos.')) return
    stergeIntentie(storage, uid, FORMULAR)
    setIntentie(null); setMesaj(null)
    incarca()
  }

  const blocat = !!intentie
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
        <button onClick={trimite} disabled={busy} style={{ ...S.btnP, marginTop: 10, opacity: busy ? 0.6 : 1 }}>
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
              <div style={{ color: G.text, fontWeight: 700 }}>{fmtZi(o.data)} · {etichetaTip(o.tip)}</div>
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
