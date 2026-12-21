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
// Contul („sub”) din token: DOAR ca să nu trimitem o cerere cu tokenul altui cont (calea ERP); semnătura o verifică serverul.
export function subJwt(token) {
  if (typeof token !== 'string') return null
  const parti = token.split('.')
  if (parti.length !== 3 || !parti[1]) return null
  try {
    const b64 = parti[1].replace(/-/g, '+').replace(/_/g, '/')
    const json = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)))
    return typeof json?.sub === 'string' && json.sub ? json.sub : null
  } catch { return null }
}

// ── Calea ERP (migrarea 20270307a) ───────────────────────────────────────────────────────────────────────────────────────────────
// Un cont ERP (rolul authenticated) folosește ACELEAȘI ecrane și ACEEAȘI listă de RPC-uri (RPC_ANGAJAT) ca un cont teren; serverul
// decide identitatea (profilul legat de fișă) la fiecare apel. Butonul „Portalul meu” apare DOAR dacă serverul spune „disponibil”:
// eroare / răspuns lipsă / orice altceva decât true = butonul NU apare (fail-closed, L18; accesul real îl decide oricum fiecare RPC).
export const RPC_DISPONIBIL = 'fn_portal_acces_disponibil'
export const arataPortalErp = res => !!res && !res.error && res.data === true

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
// O intrare pe (cont, formular) în localStorage (forma: mai jos, citesteRegistru). Scrisă și RECITITĂ înaintea apelului (eșec = nu se
// trimite); la reluare (alt tab, aplicația redeschisă) formularul pornește din intenția în zbor și o retrimite identic.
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
  // poza (20270307c): id-ul pozei confirmate de funcția edge poze-upload, DOAR dacă există (fără cheie = forma de dinainte, deci o observație
  // fără poză se compară identic cu cele vechi din registru); același id la retrimitere (serverul compară și calea pozei)
  if (formular === 'observatie') return { data: v.data, tip: v.tip, text: curataText(v.text), ...(RE_UUID.test(String(v.poza || '')) ? { poza: v.poza } : {}) }
  throw new Error('formular necunoscut')
}
export const acelasiContinut = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b)
// Registrul (o intrare JSON pe cont + formular): { in_zbor, finalizate }.
//   in_zbor     = intenția trimisă fără rezultat dovedit ({ cheie, continut, creat_la } sau null): blochează orice ALTĂ intenție a formularului;
//                 la redeschidere formularul pornește din ea și o retrimite identic;
//   finalizate  = ultimele MAX_FINALIZATE intenții cu rezultat dovedit sau la care omul a renunțat ({ cheie, continut, la }), SEPARAT de
//                 in_zbor: o retrimitere veche (alt tab) nu le poate șterge; o trimitere NOUĂ cu conținut identic cu una dintre ele cere
//                 confirmarea explicită a omului (altfel două taburi / două atingeri ar dubla o observație).
// Toate scrierile au loc sub lacătul formularului (trimiteIntentie / renuntaIntentie) și se recitesc (eșec = nu se trimite).
// Ordinea (Jakarinos r3 P1): fiecare intenție primește la CREARE, sub lacăt, un număr de ordine `nr` = ++seq (contor persistent în registru),
// pe care îl poartă cu ea (și în peEcran). Lista finalizate păstrează cele MAX_FINALIZATE cu nr cel mai MARE (cele mai noi după creare, nu
// după momentul lămuririi): retrimiterea unei intenții vechi, ieșite din listă, nu mai poate scoate o intenție mai nouă - se scoate singură.
// Generația (Jakarinos r4 P1): registrul are un id aleator `gen`, creat odată cu el (la prima scriere după ce lipsea); fiecare intenție
// poartă gen-ul registrului în care a fost creată. Numerele se compară DOAR în aceeași generație: o intenție recuperată din memorie dintr-o
// generație anterioară (registrul s-a pierdut între timp) se retrimite tot cu cheia ei, dar nu intră în lista generației curente și nu mută
// contorul - deci nu poate evacua finalizatele refăcute după pierdere.
// Recuperate (Jakarinos r5 P1): o intenție din altă generație, după rezultat dovedit / renunțare, intră într-o listă SEPARATĂ `recuperate`
// (ultimele MAX_RECUPERATE, în ordinea lămuririi, o dată pe cheie), consultată la identica_recenta împreună cu finalizate: X-ul recuperat
// cere în continuare confirmare, fără să atingă ordinea / contorul generației curente.
export const MAX_FINALIZATE = 20
export const MAX_RECUPERATE = 20
const nrValid = n => Number.isInteger(n) && n >= 1
const intrareValida = x => !!x && typeof x === 'object' && RE_UUID.test(x.cheie) && !!x.continut && typeof x.continut === 'object'
  && nrValid(x.nr) && RE_UUID.test(x.gen)
export function citesteRegistru(storage, uid, formular) {
  try {
    const raw = storage.getItem(cheieRegistru(uid, formular))
    if (!raw) return { in_zbor: null, finalizate: [], recuperate: [], seq: 0, gen: null }
    const o = JSON.parse(raw)
    if (!o || typeof o !== 'object' || !RE_UUID.test(o.gen) || !Array.isArray(o.finalizate) || (o.in_zbor !== null && !intrareValida(o.in_zbor))
        || !o.finalizate.every(intrareValida) || !Array.isArray(o.recuperate) || !o.recuperate.every(intrareValida)
        || o.recuperate.length > MAX_RECUPERATE || !Number.isInteger(o.seq) || o.seq < 0
        || o.finalizate.some(x => x.gen !== o.gen || x.nr > o.seq)
        || (o.in_zbor && o.in_zbor.gen === o.gen && o.in_zbor.nr > o.seq)) return { corupt: true }
    return { in_zbor: o.in_zbor, finalizate: o.finalizate, recuperate: o.recuperate, seq: o.seq, gen: o.gen }
  } catch { return { corupt: true } }
}
export function scrieRegistru(storage, uid, formular, reg) {
  try {
    if (!RE_UUID.test(reg.gen)) return false
    const val = JSON.stringify({ gen: reg.gen, in_zbor: reg.in_zbor || null, finalizate: reg.finalizate || [], recuperate: reg.recuperate || [], seq: reg.seq ?? 0 })
    storage.setItem(cheieRegistru(uid, formular), val)
    return storage.getItem(cheieRegistru(uid, formular)) === val
  } catch { return false }
}
// Lista finalizate după adăugarea unei intenții: doar intențiile generației curente, o singură dată pe cheie, ordonată după nr, cele mai noi
// MAX_FINALIZATE (o intenție mai veche decât toate cele 20 iese chiar ea, fără să scoată una mai nouă)
export function cuFinalizata(finalizate, intentie, gen, acum = new Date()) {
  if (intentie.gen !== gen || finalizate.some(x => x.cheie === intentie.cheie)) return finalizate
  return [...finalizate, { cheie: intentie.cheie, continut: intentie.continut, nr: intentie.nr, gen, la: acum.toISOString() }]
    .sort((a, b) => a.nr - b.nr).slice(-MAX_FINALIZATE)
}
// Lista recuperate după lămurirea unei intenții din ALTĂ generație: o dată pe cheie, ultimele MAX_RECUPERATE în ordinea lămuririi
export function cuRecuperata(recuperate, intentie, gen, acum = new Date()) {
  if (intentie.gen === gen || recuperate.some(x => x.cheie === intentie.cheie)) return recuperate
  return [...recuperate, { cheie: intentie.cheie, continut: intentie.continut, nr: intentie.nr, gen: intentie.gen, la: acum.toISOString() }].slice(-MAX_RECUPERATE)
}
// Închide intenția: o trece în finalizate (cuFinalizata; generația curentă) sau în recuperate (cuRecuperata; altă generație) și golește in_zbor DOAR dacă e chiar ea (un
// răspuns întârziat pentru K1 nu atinge K2 aflată în zbor). Întoarce true dacă scrierea s-a verificat.
// Jakarinos r7: e SINGURA salvare a evidenței (folosită la rezultat dovedit și la renunțare); registrul lipsă (pierdut între timp) se reface
// cu o generație nouă - intenția ajunge atunci în recuperate; registrul deteriorat sau o intenție fără formă = false. Apelantul VERIFICĂ
// rezultatul: false = intenția rămâne pe ecran (nu se elimină ultima ei copie).
export function finalizeazaIntentie(storage, uid, formular, intentie, acum = new Date(), genNoua = uuidNou) {
  const reg = citesteRegistru(storage, uid, formular)
  if (reg.corupt || !intrareValida(intentie)) return false
  const gen = reg.gen || genNoua()
  const inZbor = reg.in_zbor && reg.in_zbor.cheie === intentie.cheie ? null : reg.in_zbor
  const seq = intentie.gen === gen ? Math.max(reg.seq, intentie.nr) : reg.seq
  return scrieRegistru(storage, uid, formular, { gen, in_zbor: inZbor, finalizate: cuFinalizata(reg.finalizate, intentie, gen, acum),
    recuperate: cuRecuperata(reg.recuperate, intentie, gen, acum), seq })
}

const NUME_LACAT = (uid, formular) => `gazpet.portal.intentie.${uid}.${formular}`
export const ASTEPTARE_LACAT_MS = 30000
// Rulează fn sub lacătul exclusiv al formularului (Web Locks, comun tuturor taburilor aceluiași browser). Fără Web Locks / AbortController =
// 'fara_lacat' (nu se trimite: fără serializare, două taburi ar putea genera două chei). Așteptarea e LIMITATĂ prin AbortController +
// temporizator (nu AbortSignal.timeout, care poate lipsi): o cerere de lacăt încă neacordată e anulată -> 'ocupat', iar fn nu mai rulează.
async function subLacat(locks, uid, formular, fn, asteptareMs = ASTEPTARE_LACAT_MS) {
  if (!locks || typeof locks.request !== 'function' || typeof AbortController !== 'function') return { stare: 'fara_lacat' }
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), asteptareMs)
  try {
    return await locks.request(NUME_LACAT(uid, formular), { mode: 'exclusive', signal: ac.signal }, async () => { clearTimeout(t); return fn() })
  } catch (e) {
    if (ac.signal.aborted && (e?.name === 'AbortError' || e === ac.signal.reason)) return { stare: 'ocupat' }
    throw e
  } finally { clearTimeout(t) }
}

// Trimiterea unei intenții (concediu / observație), toată sub lacăt: citirea registrului, alegerea cheii, scrierea + recitirea registrului,
// apelul, decizia și închiderea condiționată. Rezultat { stare, intentie, res }:
//   'gata' / 'refuz'  = rezultat dovedit; intenția trece la finalizate (in_zbor golit doar dacă e chiar ea);
//   'necunoscut'      = intenția rămâne in_zbor: formularul se blochează pe ea și o retrimite IDENTIC (aceeași cheie, același conținut);
//   'gata_nesalvat' / 'refuz_nesalvat' = rezultat dovedit, dar evidența locală nu s-a putut salva: intenția rămâne pe ecran (ca la necunoscut);
//   'blocat'          = registrul ține ALTĂ intenție in_zbor (sau e deteriorat): nu se trimite nimic;
//   'identica_recenta'= intenție NOUĂ cu conținut identic cu una finalizată, fără confirmIdentica === true: nu se trimite nimic;
//   'fara_registru'   = registrul nu a putut fi scris / verificat: nu se trimite nimic; 'fara_lacat' / 'ocupat' = la fel.
// peEcran = intenția pe care formularul o arată deja ca pornită: se retrimite CU EA (cheia + conținutul ei), oricum ar arăta registrul
// (lămurită în alt tab = serverul întoarce rândul existent, „deja”); finalizatele nu se ating. Altă intenție in_zbor = 'blocat'.
// confirmIdentica trebuie să fie EXACT true (un eveniment de clic sau alt obiect nu e o confirmare).
// Depozitul paginii (Jakarinos r8 P1): intenția pe care un formular o păstrează pe ecran (necunoscut / gata_nesalvat / refuz_nesalvat) e ținută
// și aici, pe (localStorage, cont, formular), cât trăiește pagina: „Înapoi” demontează formularul, dar la redeschidere intenția revine
// (intentieDeschisa o preferă registrului). Iese doar la un rezultat dovedit și SALVAT (gata / refuz / renuntata), pe cheia ei.
// Pentru un rezultat dovedit dar nesalvat se reține și rezultatul: „Retrimite” reîncearcă DOAR salvarea locală, fără al doilea apel la server
// (un refuz de azi - limita zilei, suprapunerea - poate deveni acceptare mâine, Jakarinos r8 P2).
const DEPOZIT = new WeakMap()
const cheieDepozit = (uid, formular) => `${uid}|${formular}`
const depozit = storage => { let m = DEPOZIT.get(storage); if (!m) { m = new Map(); DEPOZIT.set(storage, m) } return m }
export function intentiePastrata(storage, uid, formular) { return (storage && uid && depozit(storage).get(cheieDepozit(uid, formular))) || null }
// Reține în depozit intenția pe care ecranul o arată (recuperată la deschidere, retrimisă, la renunțare), înainte de operație: dacă
// operația eșuează și formularul e demontat, intenția nu se pierde (Jakarinos r9 P1). Rezultatul dovedit se păstrează pe aceeași cheie.
export function retinePeEcran(storage, uid, formular, intentie) {
  if (!storage || !uid || !intrareValida(intentie)) return
  const m = depozit(storage), k = cheieDepozit(uid, formular), v = m.get(k)
  if (v?.intentie?.cheie === intentie.cheie) return
  m.set(k, { intentie, dovedit: null })
}
function tinePeEcran(storage, uid, formular, r, arePeEcran = false) {
  if (!storage || !uid) return
  const m = depozit(storage), k = cheieDepozit(uid, formular)
  if (ramaneIntentia(r)) m.set(k, { intentie: r.intentie, dovedit: r.stare.endsWith('_nesalvat') ? { stare: r.stare.replace('_nesalvat', ''), res: r.res } : null })
  else if (['gata', 'refuz', 'renuntata'].includes(r?.stare) && m.get(k)?.intentie?.cheie === r.intentie?.cheie) m.delete(k)
  // 'blocat' de o intenție nelămurită (a altui tab): un formular FĂRĂ intenție pe ecran o adoptă, deci și pagina o reține (Jakarinos r11 P1);
  // dacă ecranul ține deja altă intenție (retrimitere), aceea rămâne - nu se înlocuiește ultima ei copie (r12 P1)
  else if (r?.stare === 'blocat' && !arePeEcran && intrareValida(r.intentie)) retinePeEcran(storage, uid, formular, r.intentie)
}

export async function trimiteIntentie({ storage, uid, formular, continut, peEcran = null, confirmIdentica = false, apel,
  locks = globalThis.navigator?.locks, cheieNoua = uuidNou, genNoua = uuidNou, asteptareMs = ASTEPTARE_LACAT_MS }) {
  return subLacat(locks, uid, formular, async () => {
    if (peEcran) retinePeEcran(storage, uid, formular, peEcran)
    const r = await trimiteSubLacat({ storage, uid, formular, continut, peEcran, confirmIdentica, apel, cheieNoua, genNoua })
    tinePeEcran(storage, uid, formular, r, !!peEcran)
    return r
  }, asteptareMs)
}
async function trimiteSubLacat({ storage, uid, formular, continut, peEcran, confirmIdentica, apel, cheieNoua, genNoua }) {
  {
    // rezultat deja dovedit de server, nesalvat local: se reîncearcă DOAR salvarea (niciun apel la server)
    const p = intentiePastrata(storage, uid, formular)
    // fără intenția de pe ecran, o cerere NOUĂ nu pornește cât pagina ține încă o intenție nelămurită a formularului
    if (!peEcran && p) return { stare: 'blocat', intentie: p.intentie }
    if (peEcran && p?.dovedit && p.intentie.cheie === peEcran.cheie) {
      const salvat = finalizeazaIntentie(storage, uid, formular, p.intentie, new Date(), genNoua)
      return { stare: salvat ? p.dovedit.stare : p.dovedit.stare + '_nesalvat', intentie: p.intentie, res: p.dovedit.res, doarSalvare: true }
    }
    const reg = citesteRegistru(storage, uid, formular)
    if (reg.corupt) return { stare: 'blocat' }
    const gen = reg.gen || genNoua()                 // registrul lipsă = generație nouă
    let intentie
    if (peEcran) {
      if (!nrValid(peEcran.nr) || !RE_UUID.test(peEcran.cheie) || !RE_UUID.test(peEcran.gen)) return { stare: 'blocat' }
      if (reg.in_zbor && reg.in_zbor.cheie !== peEcran.cheie) return { stare: 'blocat', intentie: reg.in_zbor }
      intentie = { cheie: peEcran.cheie, continut: peEcran.continut, nr: peEcran.nr, gen: peEcran.gen, creat_la: peEcran.creat_la || null }
    } else if (reg.in_zbor) {
      if (!acelasiContinut(reg.in_zbor.continut, continut)) return { stare: 'blocat', intentie: reg.in_zbor }
      intentie = reg.in_zbor
    } else {
      const identica = [...reg.finalizate, ...reg.recuperate].find(x => acelasiContinut(x.continut, continut))
      if (identica && confirmIdentica !== true) return { stare: 'identica_recenta', intentie: identica }
      intentie = { cheie: cheieNoua(), continut, nr: reg.seq + 1, gen, creat_la: new Date().toISOString() }
    }
    // contorul generației curente nu coboară; o intenție din altă generație (registru pierdut între timp) nu îl atinge
    const seq = intentie.gen === gen ? Math.max(reg.seq, intentie.nr) : reg.seq
    if (!scrieRegistru(storage, uid, formular, { gen, in_zbor: intentie, finalizate: reg.finalizate, recuperate: reg.recuperate, seq })) return { stare: 'fara_registru', intentie }
    let res
    try { res = await apel(intentie) } catch (e) { res = { data: null, error: e || new Error('RETEA'), status: 0 } }
    const d = decizieIntentie(formular, res)
    // rezultat dovedit, dar evidența locală nesalvată (registru pierdut / plin / deteriorat între timp): intenția rămâne pe ecran, blocată pe
    // aceeași cheie ('gata_nesalvat' / 'refuz_nesalvat'); retrimiterea primește același răspuns de la server și reîncearcă salvarea
    if ((d === 'gata' || d === 'refuz') && !finalizeazaIntentie(storage, uid, formular, intentie, new Date(), genNoua)) {
      return { stare: d + '_nesalvat', intentie, res }
    }
    return { stare: d === 'pastreaza' ? 'necunoscut' : d, intentie, res }
  }
}
// Renunțarea omului la o intenție cu rezultat necunoscut (Jakarinos r3 P2, r6 P1): sub lacăt, cu intenția COMPLETĂ de pe ecran (cheie,
// conținut, nr, gen). Evidența ei se salvează ÎNTOTDEAUNA (poate a ajuns totuși): generația curentă -> finalizate, altă generație (registru
// pierdut între timp) -> recuperate; in_zbor se golește DOAR dacă e chiar ea (o intenție mai nouă rămâne neatinsă); ordinea / contorul
// generației curente nu se ating de o intenție veche. O trimitere ulterioară cu exact același conținut cere din nou confirmarea.
// Rezultat: 'renuntata' (evidența scrisă și verificată), 'sters_corupt' (registrul deteriorat șters și verificat; sau ecranul arăta doar un
// registru deteriorat, iar registrul e acum sănătos), 'fara_registru' (scrierea / ștergerea nu s-a putut verifica), 'invalida' (intenția de
// pe ecran nu are forma cerută), 'fara_lacat' / 'ocupat'. Doar 'renuntata' / 'sters_corupt' deblochează formularul.
export async function renuntaIntentie({ storage, uid, formular, intentie, locks = globalThis.navigator?.locks, genNoua = uuidNou,
  asteptareMs = ASTEPTARE_LACAT_MS, acum = new Date() }) {
  retinePeEcran(storage, uid, formular, intentie)
  return subLacat(locks, uid, formular, async () => {
    const reg = citesteRegistru(storage, uid, formular)
    // registrul deteriorat: se șterge și se VERIFICĂ lipsa lui (Jakarinos r4 P2); altfel = fara_registru (formularul rămâne blocat, cu mesaj)
    if (reg.corupt) {
      try { storage.removeItem(cheieRegistru(uid, formular)); if (storage.getItem(cheieRegistru(uid, formular)) !== null) return { stare: 'fara_registru' } }
      catch { return { stare: 'fara_registru' } }
      // registrul deteriorat a fost șters: dacă ecranul ține o intenție validă, evidența ei se salvează ACUM în registrul refăcut (r7 P1)
      if (!intrareValida(intentie)) return { stare: 'sters_corupt' }
    } else {
      if (intentie?.corupt) return { stare: 'sters_corupt' }
      if (!intrareValida(intentie)) return { stare: 'invalida' }
    }
    const r = { stare: finalizeazaIntentie(storage, uid, formular, intentie, acum, genNoua) ? 'renuntata' : 'fara_registru', intentie }
    tinePeEcran(storage, uid, formular, r)
    return r
  }, asteptareMs)
}
// Renunțarea: ce face ecranul. Doar 'renuntata' / 'sters_corupt' (evidența salvată și verificată) deblochează formularul; orice altceva
// (fara_registru, invalida, fara_lacat, ocupat) = intenția RĂMÂNE pe ecran, cu mesaj (Jakarinos r3 P2, r6 P1)
export const renuntareReusita = r => ['renuntata', 'sters_corupt'].includes(r?.stare)
export function mesajRenuntare(r, ce) {
  if (r?.stare === 'fara_registru') return `Renunțarea nu s-a putut salva pe telefon. ${ce[0].toUpperCase() + ce.slice(1)} rămâne pornită (poate a ajuns deja): verifică lista sau încearcă din nou.`
  if (r?.stare === 'fara_lacat') return 'Browserul e prea vechi pentru această operație (fără „Web Locks”). Actualizează Chrome / Safari.'
  if (r?.stare === 'ocupat') return 'Altă fereastră a aplicației trimite chiar acum. Așteaptă, apoi încearcă din nou.'
  if (r?.stare === 'invalida') return 'Datele locale ale acestei trimiteri nu mai sunt complete. Închide formularul, verifică lista, apoi încearcă din nou.'
  return 'Renunțarea nu a reușit. Încearcă din nou.'
}
// Rezultatele după care formularul PĂSTREAZĂ intenția pe ecran (blocat pe aceeași cheie, butoanele Retrimite / Renunț)
export const ramaneIntentia = r => ['necunoscut', 'gata_nesalvat', 'refuz_nesalvat'].includes(r?.stare) && !!r?.intentie
// Textul pentru omul de pe teren după o trimitere fără rezultat dovedit (ce = „cererea” / „observația”)
export function mesajTrimitere(r, ce) {
  switch (r?.stare) {
    case 'necunoscut': {
      const cl = clasificaRezultat(r.res)
      return cl === 'refuz' || cl === 'conflict'
        ? `${mesajPortal(r.res.error)} Nu s-a lămurit: poți apăsa din nou „Retrimite” (aceeași ${ce}, nu se dublează).`
        : `Nu știm dacă ${ce} a ajuns (problemă de legătură sau de server). Apasă „Retrimite”: nu se dublează.`
    }
    case 'gata_nesalvat': return `${ce[0].toUpperCase() + ce.slice(1)} a ajuns, dar telefonul nu a putut salva evidența locală. Apasă „Retrimite” ca să se salveze (nu se mai trimite nimic), sau verifică lista.`
    case 'refuz_nesalvat': return `${mesajPortal(r.res?.error)} Telefonul nu a putut salva evidența locală: apasă „Retrimite” ca să se salveze (nu se mai trimite nimic) sau „Renunț”.`
    case 'blocat': return `Ai deja o trimitere cu rezultat necunoscut (poate din altă fereastră). Retrimite-o sau renunță la ea întâi.`
    case 'fara_registru': return `Telefonul nu a putut salva ${ce} înainte de trimitere. Nu s-a trimis nimic.`
    case 'fara_lacat': return 'Browserul e prea vechi pentru trimiterea sigură (fără „Web Locks”). Actualizează Chrome / Safari. Nu s-a trimis nimic.'
    case 'ocupat': return `Se trimite deja ceva din altă fereastră a aplicației. Așteaptă, apoi verifică lista. Nu s-a trimis nimic.`
    default: return 'Eroare necunoscută'
  }
}
// Intenția de arătat la deschiderea formularului: cea in_zbor ({ cheie, continut, creat_la }), { corupt: true } sau null
export function intentieDeschisa(storage, uid, formular) {
  if (!uid) return null
  // întâi intenția păstrată de pagină (formularul demontat prin „Înapoi”), apoi registrul
  const p = intentiePastrata(storage, uid, formular)
  if (p) return p.intentie
  const reg = citesteRegistru(storage, uid, formular)
  if (reg.corupt) return { corupt: true }
  // intenția recuperată din registru intră în depozit chiar acum (o pierdere ulterioară a registrului nu o mai poate șterge, r9 P1)
  if (reg.in_zbor) retinePeEcran(storage, uid, formular, reg.in_zbor)
  return reg.in_zbor || null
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
