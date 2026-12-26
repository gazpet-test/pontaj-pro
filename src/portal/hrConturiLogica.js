// Logica pură a ecranului HR „Conturi portal” (portal angajat F1c; migrarea 20270306b). Fără React, fără rețea: testată în
// src/portal/hrConturiLogica.test.js. Ecranul: src/HrConturiPortal.jsx.
// RPC-urile folosite (lista e verificată static față de migrare): fn_portal_conturi_lista, fn_portal_activare_emite, fn_portal_telefon_confirma,
// fn_portal_dispozitiv_revoca, fn_portal_acces_reseteaza, fn_portal_propunere_inchide (HR) și fluxul EXISTENT fn_portal_cont_pregateste.

export const RPC_CONTURI = ['fn_portal_conturi_lista', 'fn_portal_activare_emite', 'fn_portal_telefon_confirma', 'fn_portal_dispozitiv_revoca',
  'fn_portal_acces_reseteaza', 'fn_portal_propunere_inchide', 'fn_portal_cont_pregateste']

// Crearea conturilor cere edge-ul portal-cont-creeaza PUBLICAT și PORNIT (comutatorul PORTAL_CONT_CREARE_ACTIV). Starea reală se verifică
// cu o cerere-sondă FĂRĂ provisioning_id, care nu rezervă și nu citește nimic din bază: edge-ul răspunde înaintea oricărei citiri —
// comutator oprit = 503 { eroare: 'inactiv' }; pornit = 400 { eroare: 'cerere' } (sonda nu are provisioning_id); nepublicat = 404.
// Orice altceva (rețea, sesiune expirată, 5xx, 2xx neașteptat) = necunoscut. Doar 'activ' permite crearea; sonda se repetă înaintea
// fiecărei rezervări (fn_portal_cont_pregateste), ca o rezervare să nu rămână blocată când edge-ul e oprit.
export const SONDA_CREARE = Object.freeze({ sonda: true })
export const STARI_CREARE = ['verificare', 'activ', 'oprit', 'nepublicat', 'necunoscut']
export const MOTIVE_CREARE = {
  verificare: 'Se verifică dacă se pot crea conturi…',
  oprit: 'Crearea conturilor noi e oprită: se pornește după aprobare.',
  nepublicat: 'Crearea conturilor noi nu e încă instalată: se pornește după aprobare.',
  necunoscut: 'Nu s-a putut verifica dacă se pot crea conturi (rețea sau sesiune). Apasă „Verifică din nou”.'
}
// Corpul răspunsului de eroare: la supabase.functions.invoke, error.context = Response-ul (necitit). Citire tolerantă: fără corp = null.
export async function corpEroare(ctx) {
  try {
    if (ctx && typeof ctx.clone === 'function') return await ctx.clone().json()
    if (ctx && typeof ctx.json === 'function') return await ctx.json()
  } catch { /* corp ilizibil = necunoscut */ }
  return null
}
export function clasificaSonda(res, corp) {
  if (!res || !res.error) return 'necunoscut'
  const st = Number(res.error?.context?.status)
  if (st === 503 && corp?.ok === false && corp?.eroare === 'inactiv') return 'oprit'
  if (st === 400 && corp?.ok === false && corp?.eroare === 'cerere') return 'activ'
  if (st === 404) return 'nepublicat'
  return 'necunoscut'
}
export async function stareCreare(client) {
  let res
  try { res = await client.functions.invoke('portal-cont-creeaza', { body: SONDA_CREARE }) } catch { return 'necunoscut' }
  return clasificaSonda(res, await corpEroare(res?.error?.context))
}

export const PAGINA = 200
export const MAX_PAGINI = 50

// Paginare keyset crescătoare pe employee_id până la pagina goală (L23); ordinea neașteptată sau plafonul = eroare vizibilă, nu listă tăiată.
export async function toateConturile(adu, viu = () => true, pas = PAGINA) {
  const tot = []
  let dupa = null
  for (let i = 0; i < MAX_PAGINI; i++) {
    if (!viu()) return null
    const res = await adu(dupa, pas)
    if (!viu()) return null
    if (res?.error) throw res.error
    if (!Array.isArray(res?.data)) throw new Error('Răspuns neașteptat de la server')
    if (res.data.length === 0) return tot
    for (const r of res.data) {
      if (!Number.isInteger(r?.employee_id) || (dupa != null && r.employee_id <= dupa)) throw new Error('Ordinea listei de la server e neașteptată')
      tot.push(r)
      dupa = r.employee_id
    }
  }
  throw new Error('Lista e prea lungă pentru afișare (plafon atins)')
}

export const TELEFON = {
  confirmat: { label: 'confirmat față în față', culoare: 'green' },
  neconfirmat: { label: 'neconfirmat (doar cod pe hârtie / QR)', culoare: 'yellow' },
  duplicat: { label: 'număr comun cu altă fișă (doar cod pe hârtie / QR)', culoare: 'orange' },
  invalid: { label: 'număr invalid în fișă (doar cod pe hârtie / QR)', culoare: 'orange' },
  lipsa: { label: 'fără număr în fișă (doar cod pe hârtie / QR)', culoare: 'orange' }
}
export const etichetaTelefon = s => TELEFON[s]?.label || 'necunoscut'

// Starea afișată a unei fișe (o singură definiție pentru filtre și etichete).
export function stareCont(r) {
  if (!r) return 'necunoscut'
  if (r.cont_erp) return 'cont_erp'
  if (r.cont_stare === 'activ') return (r.dispozitive || []).length > 0 ? 'activ' : 'neactivat'
  if (r.cont_stare === 'revocat') return 'revocat'
  if (r.cont_stare === 'in_creare' || r.provisioning_stare) return 'in_creare'
  if (r.propunere_id != null) return 'propus'
  return r.eligibil ? 'fara_cont' : 'neeligibil'
}
export const STARI_CONT = {
  propus: { label: 'Propus (angajat nou)', culoare: 'blue' },
  fara_cont: { label: 'Fără cont', culoare: 'muted' },
  in_creare: { label: 'În creare', culoare: 'yellow' },
  neactivat: { label: 'Cont creat, neactivat pe telefon', culoare: 'yellow' },
  activ: { label: 'Activ', culoare: 'green' },
  revocat: { label: 'Revocat', culoare: 'red' },
  cont_erp: { label: 'Cont ERP (în afara etapei 1)', culoare: 'muted' },
  neeligibil: { label: 'Fișă inactivă / încheiată', culoare: 'muted' },
  necunoscut: { label: '?', culoare: 'muted' }
}
export const FILTRE = {
  de_lucru: { label: 'De lucru', stari: ['propus', 'neactivat', 'in_creare'] },
  toate: { label: 'Toate', stari: null },
  active: { label: 'Active', stari: ['activ'] }
}
// De lucru = si propunerile ramase deschise pe o fisa care are deja cont (de inchis cu Marcheaza rezolvat, Jakarinos r4 P2)
export const filtreaza = (randuri, f) => (FILTRE[f]?.stari
  ? randuri.filter(r => FILTRE[f].stari.includes(stareCont(r)) || (f === 'de_lucru' && r?.propunere_id != null))
  : randuri)

// Ce acțiuni are o fișă (aceleași condiții ca serverul; serverul decide oricum). areCheie = browserul acesta are cheia unei creări
// începute pentru fișă (rezervarea proprie): „În creare” se poate CONTINUA cu aceeași cheie (aceeași rezervare), nu doar începe.
// creareActiva = sonda a răspuns 'activ' (implicit NU: fără verificare nu se creează nimic).
export function actiuni(r, areCheie = false, creareActiva = false) {
  const s = stareCont(r)
  const contActiv = r?.cont_stare === 'activ' && r?.eligibil
  return {
    creeaza: creareActiva && !!r?.eligibil && (s === 'propus' || s === 'fara_cont' || (s === 'in_creare' && areCheie)),
    continua: s === 'in_creare' && areCheie,
    respinge: r?.propunere_id != null && s === 'propus',
    // propunerea ramasa deschisa dupa crearea contului (raspuns pierdut / inchidere esuata): serverul o inchide doar daca fisa are cont
    rezolva: r?.propunere_id != null && r?.cont_stare != null,
    confirmaTelefon: !!r && r.telefon_stare !== 'lipsa' && r.telefon_stare !== 'invalid' && !r.cont_erp,
    codHartie: contActiv,
    codQr: contActiv,
    reseteaza: r?.cont_stare === 'activ' && (r.pin_setat || (r.dispozitive || []).length > 0),
    revocaDispozitiv: (r?.dispozitive || []).length > 0
  }
}

// Motivul obligatoriu (revocare, resetare, respingere): text netrivial, max 300 (aceeași regulă ca CHECK-ul din BD).
export function valideazaMotiv(m) {
  const t = String(m ?? '').trim()
  if (!t) return 'Scrie motivul.'
  if ([...t].length > 300) return 'Motivul are cel mult 300 de caractere.'
  return null
}

// Codurile întoarse de server (mesaj pentru om). Necunoscut ≠ refuz (L05 / L18).
const TEXTE = {
  PORTAL_ACCESS_DENIED: 'Nu ai dreptul pentru această acțiune (sau e propria ta fișă).',
  PORTAL_CONT_INDISPONIBIL: 'Fișa nu are un cont de portal activ.',
  PORTAL_TIP_COD: 'Tip de cod necunoscut.',
  PORTAL_TELEFON_DIFERIT: 'Numărul nu e cel din fișă. Corectează întâi fișa, apoi confirmă.',
  PORTAL_INEXISTENT: 'Fișa nu mai există.',
  PORTAL_MOTIV: 'Motivul e obligatoriu.',
  PORTAL_CONFLICT: 'Între timp s-a schimbat ceva: lista s-a reîncărcat.',
  PORTAL_PROPUNERE_FARA_CONT: 'Propunerea nu se poate închide ca rezolvată: fișa nu are încă cont.',
  PORTAL_CERERE_INVALIDA: 'Date invalide.',
  PORTAL_LIMITA: 'Cerere invalidă (paginare).',
  PORTAL_EMPLOYEE_UNAVAILABLE: 'Fișa nu poate primi cont (inactivă, are deja cont sau o rezervare deschisă).',
  PORTAL_EMPLOYEE_NAME_INVALID: 'Numele din fișă nu se poate transforma în nume de utilizator.'
}
export const mesaj = e => (e ? TEXTE[e.message] || 'Eroare. Reîncearcă; dacă se repetă, anunță administratorul.' : 'Eroare necunoscută')
export function rezultat(res) {
  if (!res) return 'necunoscut'
  if (!res.error) return 'ok'
  const st = Number(res.status)
  if (!Number.isInteger(st) || st < 400 || st >= 500 || st === 408 || st === 429) return 'necunoscut'
  if (res.error.message === 'PORTAL_CONFLICT') return 'conflict'
  return 'refuz'
}

// Cheia de idempotență a creării (L04 / L05): o cheie per fișă, păstrată în browser ÎNAINTE de primul apel și refolosită la orice
// reîncercare până când contul există (finalizat de edge sau văzut de server); un refuz al unei reîncercări NU o șterge. fn_portal_cont_pregateste e idempotentă pe cheie
// (aceeași rezervare), iar edge-ul reconciliază pe provisioning_id. Scrierea care nu se poate verifica = nu se trimite nimic.
export const CHEIE_CREARE = 'portal_cont_creare_chei_v1'
export function cheieCreare(stocare, employeeId, uuid = () => globalThis.crypto.randomUUID()) {
  let tot = {}
  try { tot = JSON.parse(stocare.getItem(CHEIE_CREARE) || '{}') || {} } catch { return null }
  const k = String(employeeId)
  if (typeof tot[k] === 'string' && /^[0-9a-f-]{36}$/i.test(tot[k])) return tot[k]
  const nou = uuid()
  try {
    stocare.setItem(CHEIE_CREARE, JSON.stringify({ ...tot, [k]: nou }))
    const inapoi = JSON.parse(stocare.getItem(CHEIE_CREARE) || '{}')
    return inapoi[k] === nou ? nou : null
  } catch { return null }
}
export function areCheieCreare(stocare, employeeId) {
  try { return typeof (JSON.parse(stocare.getItem(CHEIE_CREARE) || '{}') || {})[String(employeeId)] === 'string' } catch { return false }
}
export function stergeCheieCreare(stocare, employeeId) {
  try {
    const tot = JSON.parse(stocare.getItem(CHEIE_CREARE) || '{}') || {}
    if (!(String(employeeId) in tot)) return
    delete tot[String(employeeId)]
    stocare.setItem(CHEIE_CREARE, JSON.stringify(tot))
  } catch { /* ramane cheia: o reincercare o refoloseste, ceea ce e sigur */ }
}
// Rezultatul edge-ului de creare (supabase.functions.invoke): 'ok' | 'refuz' (4xx cert) | 'necunoscut' (rețea / 5xx / fără status).
export function rezultatEdge(res) {
  if (!res) return 'necunoscut'
  if (!res.error) return res.data?.ok === true && res.data?.stare === 'finalizat' ? 'ok' : 'necunoscut'
  const st = Number(res.error?.context?.status)
  return Number.isInteger(st) && st >= 400 && st < 500 && st !== 408 && st !== 429 ? 'refuz' : 'necunoscut'
}

// Codul de pe hârtie / QR: afișat O SINGURĂ DATĂ operatorului. QR-ul conține doar adresa de activare + codul (fără nume / telefon).
// F1d: codul stă în FRAGMENT (#cod=…), nu în query: fragmentul nu pleacă la server (jurnalele de acces) și nici în Referer; pagina îl preia
// și îl șterge din adresă înaintea telemetriei (main.jsx -> preiaCodDinAdresa). /portal?cod=… rămâne acceptat (compatibilitate).
export const adresaActivare = (origine, cod) => `${origine}/portal#cod=${encodeURIComponent(cod)}`
export function expiraText(iso, acum = new Date()) {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  const min = Math.round((t - acum.getTime()) / 60000)
  if (min <= 0) return 'expirat'
  if (min < 120) return `expiră în ${min} min`
  return `expiră în ${Math.round(min / 60 / 24 * 10) / 10} zile`
}
