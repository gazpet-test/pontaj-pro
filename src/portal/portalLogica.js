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
export function citesteIntentie(storage, uid, formular) {
  try {
    const raw = storage.getItem(cheieRegistru(uid, formular))
    if (!raw) return null
    const o = JSON.parse(raw)
    if (!o || !RE_UUID.test(o.cheie) || typeof o.continut !== 'object' || !o.continut) return { corupt: true }
    return { cheie: o.cheie, continut: o.continut, creat_la: o.creat_la || null }
  } catch { return { corupt: true } }
}
// Scrie intenția și o recitește: true doar dacă registrul conține exact ce am scris (altfel apelul NU pornește)
export function scrieIntentie(storage, uid, formular, intentie) {
  try {
    const val = JSON.stringify({ cheie: intentie.cheie, continut: intentie.continut, creat_la: intentie.creat_la || new Date().toISOString() })
    storage.setItem(cheieRegistru(uid, formular), val)
    return storage.getItem(cheieRegistru(uid, formular)) === val
  } catch { return false }
}
export function stergeIntentie(storage, uid, formular) {
  try { storage.removeItem(cheieRegistru(uid, formular)); return true } catch { return false }
}
// Intenția de folosit pentru o trimitere: cea din registru, dacă are ACELAȘI conținut (retrimitere identică); altfel una nouă.
// Dacă registrul ține ALT conținut (o trimitere anterioară cu rezultat necunoscut), nu se trimite nimic nou: 'blocat'.
export function intentiePentru(existenta, continut, cheieNoua) {
  if (existenta?.corupt) return { stare: 'blocat' }
  if (existenta) return acelasiContinut(existenta.continut, continut) ? { stare: 'retrimite', intentie: existenta } : { stare: 'blocat', intentie: existenta }
  return { stare: 'noua', intentie: { cheie: cheieNoua(), continut } }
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
