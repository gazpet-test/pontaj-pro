// „Am uitat parola”: formularul de cerere a linkului (ecranul de intrare din ERP, cel din Chat Web și pagina /parola-noua când linkul
// a expirat). Răspunsul e MEREU același, ca să nu se afle dacă o adresă are cont (excepții: limita de ritm și internetul căzut).
// Pauză de 60 s între cereri pe același dispozitiv (păstrată și la reîncărcare).
import { useState, useEffect, useRef } from 'react'
import { creeazaClientRecuperare } from './clientRecuperare.js'
import {
  MESAJE, emailValid, normalizeazaEmail, esteEmailTeren, clasificaCerere, mesajCerere,
  noteazaCerere, secundePauza, ceasMonoton, redirectParolaNoua,
} from './parolaLogica.js'

const stocareImplicita = () => { try { return globalThis.localStorage || null } catch { return null } }
const acumImplicit = () => Date.now()   // aceeași funcție la fiecare randare: numărătoarea nu repornește la fiecare secundă

/**
 * culori: { text, muted, dim, accent, accentText, red, green, caseta, border2 } (paleta ecranului care îl găzduiește)
 * client: clientul Supabase pentru cerere (implicit: clientul separat al recuperării); stocare / acum / loc: pentru teste
 */
export default function AmUitatParola({ culori: C, emailInitial = '', dinChat = false, onInapoi = null, client = null, stocare = stocareImplicita(), acum = acumImplicit, monoton = ceasMonoton, loc = globalThis.location, titlu = 'Ai uitat parola?' }) {
  const [email, setEmail] = useState(emailInitial || '')
  const [lucreaza, setLucreaza] = useState(false)
  const [rezultat, setRezultat] = useState(null)   // { tip: 'info' | 'eroare', text }
  const [secunde, setSecunde] = useState(() => secundePauza(stocare, acum(), monoton()))
  const viu = useRef(true)
  const inZbor = useRef(false)
  const clientRef = useRef(client)
  useEffect(() => { viu.current = true; return () => { viu.current = false } }, [])
  // numărătoarea pauzei (se oprește singură la 0 și la demontare)
  useEffect(() => {
    if (secunde <= 0) return undefined
    const t = setInterval(() => { if (viu.current) setSecunde(secundePauza(stocare, acum(), monoton())) }, 1000)
    return () => clearInterval(t)
  }, [secunde > 0, stocare, acum, monoton])  // eslint-disable-line react-hooks/exhaustive-deps

  const trimite = async e => {
    e?.preventDefault?.()
    if (inZbor.current) return
    const ramase = secundePauza(stocare, acum(), monoton())
    if (ramase > 0) { setSecunde(ramase); return }
    const adresa = normalizeazaEmail(email)
    if (!emailValid(adresa)) { setRezultat({ tip: 'eroare', text: MESAJE.EMAIL_INVALID }); return }
    if (esteEmailTeren(adresa)) { setRezultat({ tip: 'eroare', text: MESAJE.CONT_PIN }); return }
    inZbor.current = true
    setLucreaza(true); setRezultat(null)
    // pauza începe ÎNAINTE de trimitere: o cerere întreruptă (fără răspuns) poate să fi plecat deja
    noteazaCerere(stocare, acum(), monoton())
    let r = null, ex = null
    try {
      if (!clientRef.current) clientRef.current = creeazaClientRecuperare()
      r = await clientRef.current.auth.resetPasswordForEmail(adresa, { redirectTo: redirectParolaNoua(loc, { dinChat }) })
    } catch (x) { ex = x || new Error('necunoscut') }
    inZbor.current = false
    if (!viu.current) return
    const c = clasificaCerere(r, ex)
    setRezultat({ tip: c === 'trimis' ? 'info' : 'eroare', text: mesajCerere(c) })
    setSecunde(secundePauza(stocare, acum(), monoton()))
    setLucreaza(false)
  }

  const camp = { width: '100%', boxSizing: 'border-box', background: C.caseta, border: `1px solid ${C.border2}`, color: C.text, borderRadius: 10, padding: '11px 14px', fontSize: 15, fontFamily: 'inherit', outline: 'none' }
  const blocat = lucreaza || secunde > 0
  return (
    <form onSubmit={trimite} data-test="am-uitat-parola" noValidate>
      <div style={{ fontSize: 17, fontWeight: 800, color: C.text, marginBottom: 6 }}>{titlu}</div>
      <div style={{ fontSize: 13, color: C.muted, marginBottom: 14, lineHeight: 1.45 }}>Scrie adresa de email a contului. Îți trimitem un link cu care alegi o parolă nouă.</div>
      <label htmlFor="parola-uitata-email" style={{ display: 'block', fontSize: 12.5, color: C.muted, marginBottom: 5 }}>Email</label>
      <input id="parola-uitata-email" type="email" autoComplete="username" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="email@gazpet.ro" style={{ ...camp, marginBottom: 14 }} />
      {rezultat && (
        <div role={rezultat.tip === 'eroare' ? 'alert' : 'status'} data-test="parola-uitata-mesaj"
          style={{ fontSize: 13, lineHeight: 1.45, marginBottom: 12, color: rezultat.tip === 'eroare' ? C.red : C.text, background: rezultat.tip === 'eroare' ? 'transparent' : `${C.green}1F`, border: rezultat.tip === 'eroare' ? 'none' : `1px solid ${C.green}55`, borderRadius: 8, padding: rezultat.tip === 'eroare' ? 0 : '9px 12px' }}>
          {rezultat.tip === 'eroare' ? '⚠ ' : ''}{rezultat.text}
        </div>
      )}
      <button type="submit" disabled={blocat} data-test="parola-uitata-trimite"
        style={{ width: '100%', background: C.accent, color: C.accentText, border: 'none', borderRadius: 10, padding: '11px 14px', fontSize: 15, fontWeight: 700, cursor: blocat ? 'default' : 'pointer', opacity: blocat ? 0.6 : 1, fontFamily: 'inherit' }}>
        {lucreaza ? 'Se trimite…' : secunde > 0 ? `Poți cere alt link peste ${secunde} s` : 'Trimite linkul'}
      </button>
      {onInapoi && (
        <button type="button" onClick={onInapoi} data-test="parola-uitata-inapoi"
          style={{ display: 'block', margin: '14px auto 0', background: 'transparent', border: 'none', color: C.legatura || C.accent, fontSize: 13.5, cursor: 'pointer', fontFamily: 'inherit', padding: 6 }}>
          ← Înapoi la intrare
        </button>
      )}
    </form>
  )
}

/** legătura „Am uitat parola” de sub butonul de intrare */
export function LegaturaAmUitat({ culori: C, onClick }) {
  return (
    <button type="button" onClick={onClick} data-test="legatura-am-uitat"
      style={{ display: 'block', margin: '12px auto 0', background: 'transparent', border: 'none', color: C.legatura || C.accent, fontSize: 13.5, cursor: 'pointer', fontFamily: 'inherit', padding: 6, textDecoration: 'underline' }}>
      Am uitat parola
    </button>
  )
}

/** mesajul de pe ecranul de intrare după schimbarea parolei */
export function MesajParolaSchimbata({ culori: C, text }) {
  if (!text) return null
  return (
    <div role="status" data-test="parola-schimbata" style={{ fontSize: 13, lineHeight: 1.45, color: C.text, background: `${C.green}1F`, border: `1px solid ${C.green}55`, borderRadius: 8, padding: '9px 12px', marginBottom: 14 }}>
      ✅ {text}
    </div>
  )
}
