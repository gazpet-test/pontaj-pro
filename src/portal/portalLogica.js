/* portalLogica.js — logica pură a portalului angajatului (F1b): fără React și fără clientul Supabase, ca să fie testată direct
   (src/portal/portalLogica.test.js). Contractul RPC-urilor = migrarea 20270305a (F1a): semnăturile de mai jos sunt verificate de test
   față de fișierul migrării.
   - Calendarul (zile ISO „AAAA-LL-ZZ”, fără new Date('AAAA-LL-ZZ') în fusul local; ziua de azi în Europe/Bucharest, L17).
   - Validările dinaintea trimiterii (aceleași reguli ca serverul; serverul rămâne cel care decide).
   - Clasificarea rezultatului unui apel (L05 / L18): ok / conflict / refuz cert / necunoscut.
   - Registrul intenției (cheia de idempotență, L04 / L05): o intrare pe cont și pe formular, scrisă și verificată ÎNAINTE de apel,
     ștearsă doar la un rezultat dovedit. */

// ── Contractul RPC (20270305a) ─────────────────────────────────────────────────────────────────────────────────────────────────
// Ecranele angajatului (rolul teren) cheamă DOAR aceste funcții (testul static o verifică).
export const RPC_ANGAJAT = ['fn_portal_concediu_sold', 'fn_portal_concediu_lista', 'fn_portal_concediu_depune', 'fn_portal_concediu_anuleaza',
  'fn_portal_observatie_depune', 'fn_portal_observatie_lista']
export const PAGINA = 100            // rânduri pe pagină (serverul acceptă 1..200)
export const MAX_PAGINI = 200        // plafon de siguranță: peste el = eroare vizibilă, nu listă tăiată (L23)

// ── Identitatea contului din JWT (doar ca să alegem ce ecran arătăm; drepturile le decide serverul) ───────────────────────────────
// Rolul Postgres din token (claim-ul „role”): „teren” = contul portalului (pus de hook-ul de token, F1c). Token invalid = null.
export function rolJwt(token) {
  if (typeof token !== 'string') return null
  const parti = token.split('.')
  if (parti.length !== 3 || !parti[1]) return null
  try {
    const b64 = parti[1].replace(/-/g, '+').replace(/_/g, '/')
    const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
    const json = JSON.parse(atob(pad))
    return typeof json?.role === 'string' ? json.role : null
  } catch { return null }
}
export const esteContTeren = session => rolJwt(session?.access_token) === 'teren'

// ── Zile (ISO) și calendar ────────────────────────────────────────────────────────────────────────────────────────────────────────
const RE_ISO = /^(\d{4})-(\d{2})-(\d{2})$/
export function esteIsoValid(iso) {
  const m = typeof iso === 'string' ? RE_ISO.exec(iso) : null
  if (!m) return false
  const [a, l, z] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const d = new Date(Date.UTC(a, l - 1, z))
  return d.getUTCFullYear() === a && d.getUTCMonth() === l - 1 && d.getUTCDate() === z
}
const isoDinUtc = d => d.toISOString().slice(0, 10)
const utcDinIso = iso => { const [a, l, z] = iso.split('-').map(Number); return new Date(Date.UTC(a, l - 1, z)) }
// Ziua de azi în fusul Europe/Bucharest (nu UTC, nu fusul telefonului)
export function ziBucuresti(acum = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(acum).map(x => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}`
}
export function adaugaZile(iso, n) {
  const d = utcDinIso(iso)
  d.setUTCDate(d.getUTCDate() + n)
  return isoDinUtc(d)
}
export const ziSaptamana = iso => (utcDinIso(iso).getUTCDay() + 6) % 7   // 0 = luni … 6 = duminică
export const anDin = iso => Number(iso.slice(0, 4))
export function fmtZi(iso) {
  if (!esteIsoValid(iso)) return '—'
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
}
export const LUNI = ['Ianuarie', 'Februarie', 'Martie', 'Aprilie', 'Mai', 'Iunie', 'Iulie', 'August', 'Septembrie', 'Octombrie', 'Noiembrie', 'Decembrie']
// Grila unei luni (săptămâni de luni până duminică); luna 0..11. Zilele din afara lunii au inLuna = false.
export function grilaLuna(an, luna) {
  const prima = isoDinUtc(new Date(Date.UTC(an, luna, 1)))
  let zi = adaugaZile(prima, -ziSaptamana(prima))
  const sapt = []
  for (let s = 0; s < 6; s++) {
    const rand = []
    for (let k = 0; k < 7; k++) {
      const d = utcDinIso(zi)
      rand.push({ iso: zi, zi: d.getUTCDate(), inLuna: d.getUTCMonth() === luna && d.getUTCFullYear() === an, weekend: k >= 5 })
      zi = adaugaZile(zi, 1)
    }
    if (s >= 4 && !rand.some(z => z.inLuna)) break
    sapt.push(rand)
  }
  return sapt
}
export function lunaVecina(an, luna, pas) {
  const t = an * 12 + luna + pas
  return { an: Math.floor(t / 12), luna: ((t % 12) + 12) % 12 }
}
// Alegerea perioadei pe calendar: prima atingere = început; a doua = sfârșit (dacă e înainte de început, devine noul început);
// o atingere după o perioadă completă o ia de la capăt.
export function alegeZi(sel, iso) {
  if (!sel?.start || sel.sfarsit) return { start: iso, sfarsit: null }
  if (iso < sel.start) return { start: iso, sfarsit: null }
  return { start: sel.start, sfarsit: iso }
}
export function inPerioada(sel, iso) {
  if (!sel?.start) return false
  const sf = sel.sfarsit || sel.start
  return iso >= sel.start && iso <= sf
}
export const zileCalendaristice = (start, sfarsit) => Math.round((utcDinIso(sfarsit) - utcDinIso(start)) / 86400000) + 1

// Perioada unei cereri (aceleași reguli ca fn_portal_concediu_depune): ambele zile, ordinea, același an. Zilele lucrătoare le
// calculează serverul (fn_zile_lucratoare, cu sărbătorile legale) — ecranul nu le ghicește.
export function valideazaPerioada(start, sfarsit) {
  if (!esteIsoValid(start) || !esteIsoValid(sfarsit)) return 'PERIOADA_INCOMPLETA'
  if (sfarsit < start) return 'PORTAL_CONCEDIU_INTERVAL'
  if (anDin(start) !== anDin(sfarsit)) return 'PORTAL_CONCEDIU_PESTE_ANI'
  return null
}

// ── Observații ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export const TIPURI_OBS = [
  { cod: 'pontaj_gresit', label: 'Pontaj greșit' },
  { cod: 'zi_nepontata', label: 'Zi nepontată' },
  { cod: 'diurna_lipsa', label: 'Diurnă lipsă' },
  { cod: 'santier_gresit', label: 'Șantier greșit' },
  { cod: 'alta', label: 'Altă problemă' },
]
export const etichetaTip = cod => TIPURI_OBS.find(t => t.cod === cod)?.label || cod
export const OBS_MAX = 500
export const OBS_ZILE = 62          // data: azi și cele 61 de zile dinainte (fereastra serverului)
// Curățarea textului = regula serverului (CR/LF unificate, spații / TAB / LF de la capete scoase)
export function curataText(t) {
  if (typeof t !== 'string') return ''
  return t.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/^[ \t\n]+|[ \t\n]+$/g, '')
}
// Caractere de control în afară de LF și TAB (serverul le refuză)
const areControl = t => { for (const ch of t) { const c = ch.codePointAt(0); if ((c < 32 && c !== 10 && c !== 9) || (c >= 127 && c <= 159)) return true } return false }
export const lungimeText = t => [...curataText(t)].length
export function fereastraObservatie(azi) { return { min: adaugaZile(azi, -(OBS_ZILE - 1)), max: azi } }
export function valideazaObservatie({ data, tip, text }, azi) {
  if (!esteIsoValid(data)) return 'PORTAL_OBS_DATE_LIPSA'
  const f = fereastraObservatie(azi)
  if (data < f.min || data > f.max) return 'PORTAL_OBS_DATA'
  if (!TIPURI_OBS.some(t => t.cod === tip)) return 'PORTAL_OBS_TIP'
  const c = curataText(text)
  const n = [...c].length
  if (n < 1 || n > OBS_MAX || !/\S/.test(c) || areControl(c)) return 'PORTAL_OBS_TEXT'
  return null
}

// ── Stări și texte ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export const STARI_CONCEDIU = {
  depusa: { label: 'Depusă', culoare: 'yellow' },
  aprobata_mp: { label: 'Aprobată de manager — așteaptă HR', culoare: 'orange' },
  aprobata: { label: 'Aprobată', culoare: 'green' },
  respinsa: { label: 'Respinsă', culoare: 'red' },
  anulata: { label: 'Anulată', culoare: 'dim' },
}
export const STARI_OBS = {
  trimisa: { label: 'Trimisă', culoare: 'yellow' },
  preluata: { label: 'Preluată de HR', culoare: 'blue' },
  rezolvata: { label: 'Rezolvată', culoare: 'green' },
  respinsa: { label: 'Respinsă', culoare: 'red' },
}
// „Cui ajunge” cererea (destinatarul îl calculează serverul: fn_portal_concediu_destinatar)
export function cuiAjunge(rol, nume) {
  if (rol === 'manager_proiect') return nume ? `Managerul de proiect: ${nume}` : 'Managerul de proiect'
  if (rol === 'hr') return 'HR'
  return null
}

const TEXTE = {
  PERIOADA_INCOMPLETA: 'Alege ziua de început și ziua de sfârșit.',
  PORTAL_CONCEDIU_INTERVAL: 'Ziua de sfârșit e înaintea zilei de început.',
  PORTAL_CONCEDIU_PESTE_ANI: 'Perioada trece în alt an: fă două cereri, câte una pe fiecare an.',
  PORTAL_CONCEDIU_FARA_ZILE_LUCRATOARE: 'Perioada aleasă nu are nicio zi lucrătoare (doar weekend sau sărbători).',
  PORTAL_CONCEDIU_SUPRAPUNERE: 'Ai deja o cerere pe o parte din aceste zile.',
  PORTAL_CONCEDIU_DATE_LIPSA: 'Lipsesc datele cererii.',
  PORTAL_CHEIE_FOLOSITA: 'Cererea a fost deja trimisă cu alt conținut. Verifică istoricul.',
  PORTAL_CERERE_CONFLICT: 'Cererea s-a schimbat între timp (poate a fost deja aprobată sau respinsă). Am reîncărcat lista.',
  PORTAL_CERERE_NEGASITA: 'Cererea nu mai există. Am reîncărcat lista.',
  PORTAL_ACCESS_DENIED: 'Contul nu are acces acum. Închide aplicația și intră din nou; dacă se repetă, anunță HR.',
  PORTAL_SOLD_INDISPONIBIL: 'Soldul de concediu nu e disponibil. Întreabă la HR.',
  PORTAL_LIMITA: 'Cerere invalidă (pagina listei).',
  PORTAL_RUTA_INVALIDA: 'Cererea nu a putut fi trimisă acum. Încearcă din nou mai târziu.',
  PORTAL_OBS_DATE_LIPSA: 'Alege ziua la care se referă observația.',
  PORTAL_OBS_TIP: 'Alege tipul observației.',
  PORTAL_OBS_TEXT: `Scrie mesajul (cel mult ${OBS_MAX} de caractere, fără caractere speciale).`,
  PORTAL_OBS_DATA: `Ziua trebuie să fie din ultimele ${OBS_ZILE} de zile, cel târziu azi.`,
  PORTAL_OBS_LIMITA_ZI: 'Ai trimis deja 10 observații azi. Mai poți trimite mâine.',
  PORTAL_OBS_POZA_LIPSA: 'Poza nu a fost găsită.',
  RETEA: 'Nu știm dacă a ajuns (problemă de legătură).',
}
export function mesajPortal(e) {
  if (!e) return 'Eroare necunoscută'
  if (typeof e === 'string') return TEXTE[e] || e
  return TEXTE[e.message] || TEXTE[e.cod] || e.hint || e.message || 'Eroare necunoscută'
}

// ── Rezultatul unui apel (L05 / L18) ──────────────────────────────────────────────────────────────────────────────────────────────
// res = răspunsul supabase-js { data, error, status } (statusul HTTP e pe răspuns, nu pe eroare; „Failed to fetch” = status 0).
//   'ok'         = fără eroare;
//   'conflict'   = CAS pierdut / rândul nu mai e (409 / 404 cu codul nostru) -> lista se reîncarcă;
//   'refuz'      = serverul a refuzat SIGUR, fără să scrie (4xx cu cod de business din lista albă de mai jos);
//   'necunoscut' = orice altceva (rețea, timeout, 5xx, 401 / 403, 429 fără codul nostru, răspuns fără status): poate că s-a scris.
const CONFLICTE = new Set(['PORTAL_CERERE_CONFLICT', 'PORTAL_CERERE_NEGASITA', 'CONCEDIU_CONFLICT', 'CONCEDIU_NEGASITA',
  'PORTAL_OBS_CONFLICT', 'PORTAL_OBS_NEGASITA'])
export function clasificaRezultat(res) {
  if (!res) return 'necunoscut'
  if (!res.error) return 'ok'
  const st = Number(res.status)
  const cod = res.error?.message
  if (!Number.isInteger(st) || st < 400 || st >= 500 || st === 408) return 'necunoscut'
  if (CONFLICTE.has(cod) && (st === 409 || st === 404)) return 'conflict'
  // 401 / 403: identitatea sau dreptul s-au verificat înaintea cheii de idempotență -> nu dovedesc soarta unei încercări anterioare
  if (st === 401 || st === 403) return 'necunoscut'
  if (st === 429 && cod !== 'PORTAL_OBS_LIMITA_ZI') return 'necunoscut'
  if (typeof cod === 'string' && /^(PORTAL|CONCEDIU)_[A-Z_]+$/.test(cod)) return 'refuz'
  return 'necunoscut'
}

// Refuzurile care DOVEDESC că intenția din registru nu există (și nu va mai exista) pe server: verificări făcute după căutarea
// cheii (deci cheia nu era folosită) sau verificări pe conținutul trimis (același conținut ar fi fost refuzat și prima dată).
// PORTAL_CHEIE_FOLOSITA dovedește doar că perechea (cheie, conținut) nu poate fi înregistrată (cheia e deja a altui conținut / angajat),
// nu că nu există niciun rând sub cheie: intenția se închide (retrimiterea ar primi același refuz), iar ecranul trimite la istoric.
// Orice alt rezultat lasă intenția în registru („rezultat necunoscut”): se retrimite IDENTIC (aceeași cheie) până la un răspuns clar.
const INCHIDE_INTENTIA = {
  concediu: new Set(['PORTAL_CONCEDIU_INTERVAL', 'PORTAL_CONCEDIU_PESTE_ANI', 'PORTAL_CONCEDIU_FARA_ZILE_LUCRATOARE',
    'PORTAL_CONCEDIU_SUPRAPUNERE', 'PORTAL_CONCEDIU_DATE_LIPSA', 'PORTAL_CHEIE_FOLOSITA']),
  observatie: new Set(['PORTAL_OBS_DATE_LIPSA', 'PORTAL_OBS_TIP', 'PORTAL_OBS_TEXT', 'PORTAL_OBS_DATA', 'PORTAL_OBS_LIMITA_ZI',
    'PORTAL_OBS_POZA_LIPSA', 'PORTAL_CHEIE_FOLOSITA']),
}
// Ce face registrul după un apel de depunere: 'gata' (ok, intenția iese), 'refuz' (refuz dovedit, intenția iese),
// 'pastreaza' (rezultat necunoscut sau refuz care nu dovedește nimic: intenția rămâne, formularul rămâne blocat pe ea)
export function decizieIntentie(formular, res) {
  const c = clasificaRezultat(res)
  if (c === 'ok') return res.data && typeof res.data === 'object' && Number.isInteger(res.data.id) ? 'gata' : 'pastreaza'
  if (c === 'refuz' && INCHIDE_INTENTIA[formular]?.has(res.error?.message)) return 'refuz'
  return 'pastreaza'
}

// ── Registrul intenției (L04 / L05) ───────────────────────────────────────────────────────────────────────────────────────────────
// O intrare pe (cont, formular) în localStorage: { cheie, continut, creat_la }. Scrisă și RECITITĂ înaintea apelului (eșec = nu se trimite);
// la reluare (alt tab, aplicația redeschisă) formularul pornește din ea și o retrimite identic.
export function uuidNou(cr = globalThis.crypto) {
  if (cr && typeof cr.randomUUID === 'function') return cr.randomUUID()
  if (!cr || typeof cr.getRandomValues !== 'function') throw new Error('Generatorul aleator lipsește')
  const b = cr.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const cheieRegistru = (uid, formular) => `gazpet.portal.intentie.${uid}.${formular}`
// Conținutul canonic al unei intenții (același obiect se trimite și se compară): concediu = perioada; observație = data, tip, text curățat
export function continutIntentie(formular, v) {
  if (formular === 'concediu') return { start: v.start, sfarsit: v.sfarsit }
  if (formular === 'observatie') return { data: v.data, tip: v.tip, text: curataText(v.text) }
  throw new Error('formular necunoscut')
}
export const acelasiContinut = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b)
// Intrarea din registru: { cheie, continut, stare, creat_la }. stare 'in_zbor' = trimisă, fără rezultat dovedit (blochează orice altă
// intenție a formularului); 'finalizata' = ultima intenție cu rezultat dovedit (sau la care omul a renunțat): nu blochează, dar o
// trimitere NOUĂ cu exact același conținut cere confirmarea omului (altfel două taburi / două atingeri ar dubla o observație).
export function citesteIntentie(storage, uid, formular) {
  try {
    const raw = storage.getItem(cheieRegistru(uid, formular))
    if (!raw) return null
    const o = JSON.parse(raw)
    if (!o || !RE_UUID.test(o.cheie) || typeof o.continut !== 'object' || !o.continut || !['in_zbor', 'finalizata'].includes(o.stare ?? 'in_zbor')) return { corupt: true }
    return { cheie: o.cheie, continut: o.continut, stare: o.stare ?? 'in_zbor', creat_la: o.creat_la || null }
  } catch { return { corupt: true } }
}
// Scrie intrarea și o recitește: true doar dacă registrul conține exact ce am scris (altfel apelul NU pornește)
export function scrieIntentie(storage, uid, formular, intentie, stare = 'in_zbor') {
  try {
    const val = JSON.stringify({ cheie: intentie.cheie, continut: intentie.continut, stare, creat_la: intentie.creat_la || new Date().toISOString() })
    storage.setItem(cheieRegistru(uid, formular), val)
    return storage.getItem(cheieRegistru(uid, formular)) === val
  } catch { return false }
}
// Închide intenția DOAR dacă registrul o ține încă pe ea (aceeași cheie): un răspuns întârziat nu poate atinge altă intenție
export function finalizeazaIntentie(storage, uid, formular, cheie) {
  const reg = citesteIntentie(storage, uid, formular)
  if (!reg || reg.corupt || reg.cheie !== cheie) return false
  return scrieIntentie(storage, uid, formular, reg, 'finalizata')
}

const NUME_LACAT = (uid, formular) => `gazpet.portal.intentie.${uid}.${formular}`
const ASTEPTARE_LACAT_MS = 30000
// Rulează fn sub lacătul exclusiv al formularului (Web Locks, comun tuturor taburilor aceluiași browser). Fără Web Locks = refuz
// ('fara_lacat'): fără serializare, două taburi ar putea genera două chei pentru aceeași intenție. Așteptarea lacătului e limitată:
// alt tab care trimite de mult = 'ocupat' (nu se trimite nimic).
async function subLacat(locks, uid, formular, fn) {
  if (!locks || typeof locks.request !== 'function') return { stare: 'fara_lacat' }
  const opt = { mode: 'exclusive' }
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') opt.signal = AbortSignal.timeout(ASTEPTARE_LACAT_MS)
  try { return await locks.request(NUME_LACAT(uid, formular), opt, fn) }
  catch (e) { if (e?.name === 'AbortError' || e?.name === 'TimeoutError') return { stare: 'ocupat' }; throw e }
}

// Trimiterea unei intenții (concediu / observație), toată sub lacăt: citirea registrului, alegerea cheii, scrierea + recitirea registrului,
// apelul, decizia și închiderea condiționată. Rezultat { stare, intentie, res }:
//   'gata' / 'refuz'  = rezultat dovedit; intenția devine 'finalizata' (doar dacă registrul o mai ține);
//   'necunoscut'      = intenția rămâne 'in_zbor': formularul se blochează pe ea și o retrimite IDENTIC (aceeași cheie, același conținut);
//   'blocat'          = registrul ține altă intenție 'in_zbor' (sau e deteriorat): nu se trimite nimic;
//   'identica_recenta'= conținut identic cu ultima intenție finalizată și fără confirmarea omului (confirmIdentica): nu se trimite nimic;
//   'fara_registru'   = registrul nu a putut fi scris / verificat: nu se trimite nimic; 'fara_lacat' / 'ocupat' = la fel.
// peEcran = intenția pe care formularul o arată deja ca pornită: se retrimite CU EA (cheia + conținutul ei), chiar dacă registrul a fost
// lămurit între timp în alt tab (serverul întoarce rândul existent, „deja”); dacă registrul ține altă intenție în zbor = 'blocat'.
export async function trimiteIntentie({ storage, uid, formular, continut, peEcran = null, confirmIdentica = false, apel,
  locks = globalThis.navigator?.locks, cheieNoua = uuidNou }) {
  return subLacat(locks, uid, formular, async () => {
    const reg = citesteIntentie(storage, uid, formular)
    if (reg?.corupt) return { stare: 'blocat' }
    let intentie
    if (peEcran) {
      if (reg && reg.stare === 'in_zbor' && reg.cheie !== peEcran.cheie) return { stare: 'blocat', intentie: reg }
      intentie = { cheie: peEcran.cheie, continut: peEcran.continut, creat_la: peEcran.creat_la || null }
    } else if (reg && reg.stare === 'in_zbor') {
      if (!acelasiContinut(reg.continut, continut)) return { stare: 'blocat', intentie: reg }
      intentie = reg
    } else {
      if (reg && acelasiContinut(reg.continut, continut) && !confirmIdentica) return { stare: 'identica_recenta', intentie: reg }
      intentie = { cheie: cheieNoua(), continut, creat_la: new Date().toISOString() }
    }
    if (!scrieIntentie(storage, uid, formular, intentie, 'in_zbor')) return { stare: 'fara_registru', intentie }
    let res
    try { res = await apel(intentie) } catch (e) { res = { data: null, error: e || new Error('RETEA'), status: 0 } }
    const d = decizieIntentie(formular, res)
    if (d === 'gata' || d === 'refuz') finalizeazaIntentie(storage, uid, formular, intentie.cheie)
    return { stare: d === 'pastreaza' ? 'necunoscut' : d, intentie, res }
  })
}
// Renunțarea omului la o intenție cu rezultat necunoscut: sub lacăt, DOAR pe cheia ei (o intenție mai nouă rămâne neatinsă).
// O retrimitere ulterioară cu exact același conținut cere din nou confirmarea (intenția renunțată poate fi ajuns totuși).
export async function renuntaIntentie({ storage, uid, formular, cheie, locks = globalThis.navigator?.locks }) {
  return subLacat(locks, uid, formular, async () => {
    const reg = citesteIntentie(storage, uid, formular)
    if (reg?.corupt) { try { storage.removeItem(cheieRegistru(uid, formular)) } catch { /* rămâne deteriorat */ } return { stare: 'sters_corupt' } }
    return { stare: finalizeazaIntentie(storage, uid, formular, cheie) ? 'renuntata' : 'neschimbat' }
  })
}
// Textul pentru omul de pe teren după o trimitere fără rezultat dovedit (ce = „cererea” / „observația”)
export function mesajTrimitere(r, ce) {
  switch (r?.stare) {
    case 'necunoscut': {
      const cl = clasificaRezultat(r.res)
      return cl === 'refuz' || cl === 'conflict'
        ? `${mesajPortal(r.res.error)} Nu s-a lămurit: poți apăsa din nou „Retrimite” (aceeași ${ce}, nu se dublează).`
        : `Nu știm dacă ${ce} a ajuns (problemă de legătură sau de server). Apasă „Retrimite”: nu se dublează.`
    }
    case 'blocat': return `Ai deja o trimitere cu rezultat necunoscut (poate din altă fereastră). Retrimite-o sau renunță la ea întâi.`
    case 'fara_registru': return `Telefonul nu a putut salva ${ce} înainte de trimitere. Nu s-a trimis nimic.`
    case 'fara_lacat': return 'Browserul e prea vechi pentru trimiterea sigură (fără „Web Locks”). Actualizează Chrome / Safari. Nu s-a trimis nimic.'
    case 'ocupat': return `Se trimite deja ceva din altă fereastră a aplicației. Așteaptă, apoi verifică lista. Nu s-a trimis nimic.`
    default: return 'Eroare necunoscută'
  }
}
// Intenția de arătat la deschiderea formularului: doar una 'in_zbor' (sau un registru deteriorat)
export function intentieDeschisa(storage, uid, formular) {
  const reg = uid ? citesteIntentie(storage, uid, formular) : null
  return reg && (reg.corupt || reg.stare === 'in_zbor') ? reg : null
}

// ── Paginare keyset (L23) ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Citește pagini (id descrescător) până la pagina GOALĂ. adu(dupaId, limita) -> { data, error, status }. viu() = încărcarea e încă cea curentă.
// Eroare -> aruncă (nu listă parțială); peste MAX_PAGINI -> aruncă; încărcare abandonată -> null.
export async function toatePaginile(adu, viu = () => true, pas = PAGINA) {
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
      if (!Number.isInteger(r?.id) || (dupa != null && r.id >= dupa)) throw new Error('Ordinea listei de la server e neașteptată')
      tot.push(r)
      dupa = r.id
    }
  }
  throw new Error('Lista e prea lungă pentru afișare (plafon atins)')
}
