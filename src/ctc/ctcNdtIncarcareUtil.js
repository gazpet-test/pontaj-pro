// Încărcarea autorizațiilor firmelor de control nedistructiv DIRECT din CTC (decizia owner-ului 07.12.2026, migrarea 20270212a) — logica din
// client, testată în src/ctcNdtIncarcare.test.js (+ ecranul în src/CtcNdtIncarcare.test.jsx).
// Calea îngustă: nimic nu se scrie direct în tabelele / bucket-ul Ofertării. Firma nouă, corectarea datelor și starea unei cereri = RPC-urile
// fn_ndt_aut_* (dreptul de scriere CTC verificat în BD); fișierul = funcția edge ctc-ndt-incarca (rezervă → urcă → finalizează, în BD).
// Regula datelor și a CUI-ului = ACEEAȘI ca în BD (fn_ndt_aut_date_valide / fn_ndt_aut_cui_valid), probată pe tabelul comun
// supabase/tests/20270212a_ctc_ndt_incarcare_cazuri.json (L19). Ecranul verifică doar ca să spună devreme ce e greșit; decide BD-ul.
import { paginareKeyset } from '../hrDeciziiUtil.js'

export const METODE = ['RT', 'UT', 'PT', 'MT', 'VT']
export const MAX_PDF = 20 * 1024 * 1024          // = limita din BD (fn_ndt_aut_rezerva) și din edge
export const EDGE = 'ctc-ndt-incarca'

// caracterele de control din garda de cale (lista explicită, nu clase dependente de colaționare): U+0001–U+001F, U+007F–U+009F
const eControl = c => (c >= 1 && c <= 31) || (c >= 127 && c <= 159)
const areControl = s => { for (let i = 0; i < s.length; i++) if (eControl(s.charCodeAt(i))) return true; return false }
// doar spațiul (U+0020) se scoate de la capete, ca btrim(x, ' ') din BD
const tai = s => s.replace(/^ +/, '').replace(/ +$/, '')
const ZI = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/
// 'AAAA-LL-ZZ' → zi existentă între 1990 și 2100, fără new Date('…') (fus orar, L17): calendarul gregorian calculat
function ziValida(s) {
  if (!ZI.test(s)) return false
  const [a, l, z] = s.split('-').map(Number)
  if (a < 1990 || a > 2100 || l < 1 || l > 12 || z < 1) return false
  const bisect = (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0
  const zile = [31, bisect ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][l - 1]
  return z <= zile
}
export const CHEI_DATE = ['data_emitere', 'data_valabilitate', 'emitent', 'fara_expirare', 'metoda', 'numar_document']

// datele unei autorizații → { ok: true, date } (normalizate exact ca BD-ul) sau { ok: false, eroare }
export function valideazaDate(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, eroare: 'Datele autorizației lipsesc.' }
  const chei = Object.keys(d).sort()
  if (JSON.stringify(chei) !== JSON.stringify(CHEI_DATE)) return { ok: false, eroare: 'Câmpurile cererii nu sunt cele așteptate.' }
  const rez = {}
  for (const [k, maxim, oblig, eticheta] of [['numar_document', 100, true, 'Numărul'], ['metoda', 100, true, 'Metoda'], ['emitent', 200, false, 'Emitentul']]) {
    const v = d[k]
    if (v !== null && typeof v !== 'string') return { ok: false, eroare: `${eticheta} trebuie să fie text.` }
    const s = v === null ? null : (tai(v) || null)
    if (s === null && oblig) return { ok: false, eroare: `${eticheta} e obligatoriu.` }
    // lungimea în PUNCTE DE COD, ca char_length din BD (nu în unități UTF-16: un caracter din afara BMP ar conta dublu; ecran r1 P2)
    if (s !== null && ([...s].length > maxim || areControl(s))) return { ok: false, eroare: `${eticheta} e prea lung sau are caractere nepermise.` }
    rez[k] = s
  }
  for (const k of ['data_emitere', 'data_valabilitate']) {
    const v = d[k]
    if (v !== null && (typeof v !== 'string' || !ziValida(v))) return { ok: false, eroare: `${k === 'data_emitere' ? 'Data emiterii' : 'Data de valabilitate'} nu e o zi existentă (1990–2100).` }
    rez[k] = v
  }
  if (typeof d.fara_expirare !== 'boolean') return { ok: false, eroare: '„Fără expirare” trebuie să fie da / nu.' }
  if (d.fara_expirare && rez.data_valabilitate !== null) return { ok: false, eroare: 'O autorizație fără expirare nu are dată de valabilitate.' }
  if (!d.fara_expirare && rez.data_valabilitate === null) return { ok: false, eroare: 'Data de valabilitate e obligatorie (sau bifează „fără expirare”).' }
  if (rez.data_emitere !== null && rez.data_valabilitate !== null && rez.data_emitere > rez.data_valabilitate) return { ok: false, eroare: 'Data emiterii e după data de valabilitate.' }
  rez.fara_expirare = d.fara_expirare
  return { ok: true, date: rez }
}

// CUI românesc: „RO” opțional, spațiile ignorate, 2–10 cifre fără 0 în față, cifra de control (cheia 753217532) → cifrele sau null
export function cuiValid(cui) {
  if (typeof cui !== 'string') return null
  let v = cui.split(' ').join('').toUpperCase()
  if (v.startsWith('RO')) v = v.slice(2)
  if (!/^[1-9][0-9]{1,9}$/.test(v)) return null
  const corp = v.slice(0, -1).padStart(9, '0')
  const cheie = [7, 5, 3, 2, 1, 7, 5, 3, 2]
  let s = 0
  for (let i = 0; i < 9; i++) s += Number(corp[i]) * cheie[i]
  s = (s * 10) % 11
  if (s === 10) s = 0
  return s === Number(v[v.length - 1]) ? v : null
}

// fișierul: doar PDF (tipul declarat ȘI semnătura %PDF- din primii octeți), 1 B – 20 MiB
export async function verificaPdf(file) {
  if (!file) return 'Alege fișierul PDF al autorizației.'
  if (file.type !== 'application/pdf') return 'Doar fișiere PDF.'
  if (!(file.size > 0)) return 'Fișierul e gol.'
  if (file.size > MAX_PDF) return `Fișierul are ${(file.size / 1048576).toFixed(1)} MB; limita e 20 MB.`
  const cap = new Uint8Array(await file.slice(0, 5).arrayBuffer())
  if (String.fromCharCode(...cap) !== '%PDF-') return 'Fișierul nu e un PDF valid.'
  return null
}

// ── cheia intenției și registrul din localStorage (L04 / L05): o intrare pe cheie, scrisă și verificată ÎNAINTE de trimitere (eșec = nu
//    trimite); iese doar la un rezultat dovedit (aplicat / abandonat / refuz cert); un rezultat necunoscut o păstrează, iar la următoarea
//    deschidere a secțiunii se reconciliază cu serverul (fn_ndt_aut_intentie), nu cu markerul local. Registrul e SEPARAT PE UTILIZATOR
//    (cheia de stocare conține id-ul contului): o cheie a altui cont din același browser nu e nici citită, nici ștearsă (ecran r1 P1). Fără
//    utilizator cunoscut sau fără localStorage: registrul nu primește nimic, deci formularul nu trimite. ──
const PREFIX = 'ctc_ndt_intentie:'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
// cheia unei intenții = UUID versiunea 7 (primii 48 de biți = momentul creării, ms): BD acceptă o cheie NOUĂ doar în fereastra ei de 10 minute,
// deci o cheie mai veche, absentă din jurnal, e declarată de server „expirată” (dovadă că nu mai poate fi acceptată niciodată; ecran r2)
export function cheieNoua(acum = Date.now()) {
  const b = new Uint8Array(16)
  globalThis.crypto.getRandomValues(b)
  let t = Math.floor(acum)
  for (let i = 5; i >= 0; i--) { b[i] = t % 256; t = Math.floor(t / 256) }
  b[6] = 0x70 | (b[6] & 0x0f)
  b[8] = 0x80 | (b[8] & 0x3f)
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
// localStorage citit sigur (getter-ul poate arunca SecurityError; ecran r1 P2)
export function stocareLocala() {
  try { return typeof window !== 'undefined' ? window.localStorage : undefined } catch (_) { return undefined }
}
export function registru(st, uid) {
  const valid = !!st && typeof uid === 'string' && UUID.test(uid)
  const pre = PREFIX + uid + ':'
  return {
    disponibil: valid,
    // întoarce true doar dacă intrarea s-a scris și s-a recitit identic
    adauga(cheie, info) {
      if (!valid) return false
      try {
        const text = JSON.stringify({ ...info, cheie })
        st.setItem(pre + cheie, text)
        return st.getItem(pre + cheie) === text
      } catch (_) { return false }
    },
    scoate(cheie) { if (!valid) return; try { st.removeItem(pre + cheie) } catch (_) { /* nimic de făcut */ } },
    toate() {
      const r = []
      if (!valid) return r
      try {
        for (let i = 0; i < st.length; i++) {
          const k = st.key(i)
          if (!k || !k.startsWith(pre)) continue
          try { const v = JSON.parse(st.getItem(k)); if (v && v.cheie === k.slice(pre.length)) r.push(v) } catch (_) { /* intrare stricată: o ignorăm */ }
        }
      } catch (_) { /* localStorage indisponibil */ }
      return r
    },
  }
}
// contul logat (din sesiunea locală a clientului, fără rețea); null = necunoscut
export async function utilizatorCurent(sb) {
  try { const { data } = await sb.auth.getSession(); const id = data?.session?.user?.id; return typeof id === 'string' && UUID.test(id) ? id : null } catch (_) { return null }
}

// eroarea unui RPC → { tip, mesaj, cert }. cert = refuz DOVEDIT (nimic scris): drept, date, țintă, conflict; rețea / 5xx = necunoscut (L05)
export function clasificaEroareRpc(error) {
  const cod = error?.code || ''
  const mesaj = String(error?.message || '').replace(/^ndt: /, '')
  if (cod === '42501') return { tip: 'fara_drept', cert: true, mesaj: 'Contul nu are drept de scriere în CTC.' }
  if (cod === 'PGRST202' || cod === '42883') return { tip: 'neactivat', cert: true, mesaj: 'Încărcarea din CTC nu e încă activă (se activează odată cu actualizarea bazei de date).' }
  if (cod === '22023' || cod === 'PT404' || cod === 'PT409' || cod === 'PT412') return { tip: 'refuz', cert: true, mesaj: mesaj || 'Cererea a fost refuzată.' }
  return { tip: 'necunoscut', cert: false, mesaj: 'Rezultat necunoscut (conexiune sau server): ' + (mesaj || 'fără detalii') + '. Reîncearcă identic sau reîncarcă lista.' }
}

// dreptul de scriere (owner / CTC editor / admin) — aceeași funcție ca în BD (fn_ctc_drept(true)); eroarea NU e „fără drept” (L18)
export async function poateScrie(sb) {
  const { data, error } = await sb.rpc('fn_ctc_drept', { p_scriere: true })
  if (error) throw error
  return data === true
}

// firmele (id, nume, CUI, activ, abandonat), TOATE — și cele fără autorizații NDT —, prin RPC-ul propriu fn_ndt_aut_firme (r2: contract care nu
// depinde de politica de citire a Ofertării), keyset pe id (L23)
//   continua() = false oprește bucla ÎNAINTEA următoarei cereri (formularul închis; L24, ecran r2)
export function incarcaFirme(sb, pas = 1000, continua = () => true) {
  return paginareKeyset((ultim, n) => {
    if (!continua()) throw new Error('oprit: formularul s-a închis')
    const q = sb.rpc('fn_ndt_aut_firme').order('id', { ascending: true }).limit(n)
    return ultim == null ? q : q.gt('id', ultim)
  }, pas)
}

// forma contractului unui rezultat „aplicat” (L05 / L18): un 200 fără ea = NECUNOSCUT (cheia rămâne), nu succes.
//   camp = 'partener_id' (firma nouă) sau 'document_id'; idAsteptat = id-ul cerut (corectură / fișier înlocuit), altfel orice întreg > 0
const idValid = v => typeof v === 'number' && Number.isSafeInteger(v) && v > 0
export function aplicatValid(data, camp, idAsteptat = null) {
  if (!data || typeof data !== 'object' || data.stare !== 'aplicat' || !idValid(data[camp])) return false
  return idAsteptat == null || data[camp] === Number(idAsteptat)
}
const NECUNOSCUT_FORMA = { cert: false, mesaj: 'Rezultat necunoscut (răspuns în altă formă decât cea așteptată). Reîncearcă identic sau reîncarcă lista.' }
// rezultatul unui RPC de scriere → { ok: data } doar dacă are forma contractului; altfel eroarea (cert / necunoscută)
export const rezultatScriere = (r, camp, idAsteptat = null) => (r.eroare ? r : aplicatValid(r.data, camp, idAsteptat) ? { ok: r.data } : { eroare: NECUNOSCUT_FORMA })

const rpc = async (sb, nume, arg) => {
  const { data, error } = await sb.rpc(nume, arg)
  if (error) return { eroare: clasificaEroareRpc(error) }
  return { data }
}
export const firmaNoua = (sb, cheie, nume, cui) => rpc(sb, 'fn_ndt_aut_firma_noua', { p_cheie: cheie, p_nume: nume, p_cui: cui })
export const detalii = (sb, id) => rpc(sb, 'fn_ndt_aut_detalii', { p_document_id: Number(id) })
export const corecteaza = (sb, cheie, id, versiune, date) => rpc(sb, 'fn_ndt_aut_corecteaza', { p_cheie: cheie, p_document_id: Number(id), p_versiune: versiune, p_date: date })
export const intentie = (sb, cheie) => rpc(sb, 'fn_ndt_aut_intentie', { p_cheie: cheie })
export const abandoneaza = (sb, cheie) => rpc(sb, 'fn_ndt_aut_abandoneaza', { p_cheie: cheie })

// starea unei chei rămase în registru (ecran r1 P1): stările se acceptă EXPLICIT; orice altceva = necunoscut (cheia rămâne)
//   → { decizie: 'scoate' | 'pastreaza' | 'renunta', text }. 'renunta' = încărcare neterminată (rezervat): se închide DOAR prin
//   fn_ndt_aut_abandoneaza (atomic), nu prin ștergerea cheii; o cerere nouă nu se recomandă pe baza unei fotografii.
//   (ecran r2) O cheie necunoscută iese DOAR cu dovada serverului: { stare: 'necunoscuta', expirata: true } (cheia nu mai poate fi acceptată
//   niciodată ca cerere nouă — fereastra de 10 minute, impusă de BD, cu ceasul serverului, sub lock-ul cheii). Răspunsul absent / fără `data` /
//   orice altă formă = necunoscut (L18): cheia rămâne. Ceasul ecranului nu decide nimic.
export function decizieReconciliere(c, r) {
  const d = c?.descriere || 'cererea'
  if (!r || typeof r !== 'object' || r.eroare || !Object.prototype.hasOwnProperty.call(r, 'data')) {
    return { decizie: 'pastreaza', text: `„${d}”: starea nu a putut fi verificată acum; se reverifică la următoarea deschidere.` }
  }
  const x = r.data
  if (!x || typeof x !== 'object' || Array.isArray(x)) return { decizie: 'pastreaza', text: `„${d}”: răspuns neașteptat; se reverifică la următoarea deschidere.` }
  if (x.stare === 'aplicat') return { decizie: 'scoate', text: `„${d}”: s-a salvat.` }
  if (x.stare === 'abandonat' && typeof x.motiv === 'string') return { decizie: 'scoate', text: `„${d}”: nu s-a încheiat — ${textMotiv(x.motiv)}` }
  if (x.stare === 'rezervat') return { decizie: 'renunta', text: `„${d}”: încărcare neterminată. Poți renunța la ea (nimic nu se salvează); abia apoi reia încărcarea.` }
  if (x.stare === 'necunoscuta' && x.expirata === true) return { decizie: 'scoate', text: `„${d}”: nu a ajuns la server și nu mai poate ajunge (nimic salvat).` }
  if (x.stare === 'necunoscuta' && x.expirata === false) return { decizie: 'pastreaza', text: `„${d}”: încă nu e înregistrată la server; se reverifică la următoarea deschidere.` }
  return { decizie: 'pastreaza', text: `„${d}”: stare necunoscută; se reverifică la următoarea deschidere.` }
}

// motivul unei încărcări abandonate (din BD) → text pentru om
export const MOTIVE = {
  conflict: 'Autorizația a fost modificată între timp (de altcineva). Redeschide-o și reia încărcarea.',
  document_schimbat: 'Autorizația nu mai e o autorizație NDT a acestei firme (a fost mutată sau ștearsă). Nimic salvat.',
  firma_stearsa: 'Firma a fost ștearsă între timp. Nimic salvat.',
  fisier_diferit: 'Fișierul din stocare nu e cel trimis. Nimic salvat; reia încărcarea.',
  renuntat: 'Ai renunțat la această încărcare. Nimic salvat.',
}
export const textMotiv = m => MOTIVE[m] || 'Încărcarea nu s-a putut încheia. Nimic salvat.'

// fișierul: edge fn (rezervă în BD cu JWT-ul utilizatorului → urcă DOAR pe calea rezervată → finalizează în BD).
//   { stare: 'aplicat', document_id } · { eroare, cert } — cert = refuz dovedit (4xx de la funcția noastră); 5xx / rețea = necunoscut (L05).
//   Funcția încă nepublicată: platforma răspunde 404 fără corpul nostru → „încă neactivă” (nimic nu s-a întâmplat).
export async function incarcaFisier(sb, { cheie, partener_id = null, document_id = null, versiune = null, date = null, file }) {
  const cerere = partener_id != null ? { cheie, partener_id: Number(partener_id), date } : { cheie, document_id: Number(document_id), versiune }
  const fd = new FormData()
  fd.append('cerere', JSON.stringify(cerere))
  fd.append('fisier', file, 'autorizatie.pdf')
  let data = null, error = null
  try { ({ data, error } = await sb.functions.invoke(EDGE, { body: fd })) } catch (e) { error = e }
  if (!error && aplicatValid(data, 'document_id', document_id)) return { stare: 'aplicat', document_id: data.document_id }
  let corp = data, status = error?.context?.status
  if (error) { try { corp = await error.context?.json?.() } catch (_) { corp = null } }
  // „abandonat” = starea INTENȚIEI citită din jurnal (dovadă despre toate încercările cu cheia), nu doar refuzul acestei încercări
  if (corp?.stare === 'abandonat') return { eroare: textMotiv(corp.motiv), cert: true, stareIntentie: true }
  if (corp?.neactivat === true) return { eroare: 'Încărcarea din CTC nu e încă activă (se activează odată cu actualizarea bazei de date).', cert: true }
  if (status === 404 && !corp?.error) return { eroare: 'Încărcarea fișierelor din CTC nu e încă activă (se activează odată cu actualizarea serverului).', cert: true }
  if (Number(status) >= 400 && Number(status) < 500 && corp?.error) return { eroare: corp.error, cert: true }
  return { eroare: 'Rezultat necunoscut (conexiune sau server)' + (corp?.error ? ': ' + corp.error : '') + '. Reîncearcă identic: aceeași cerere nu se salvează de două ori.', cert: false }
}
