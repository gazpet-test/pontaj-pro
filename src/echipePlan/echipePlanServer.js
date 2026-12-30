// echipePlanServer.js — legătura filei „👥 Echipe” cu baza de date (PR 3): citirea prin fn_executie_plan_citeste și salvarea prin
// fn_executie_plan_salveaza_lot (contractul: docs/executie/ECHIPE_BD.md). Fără React; clientul Supabase se dă ca parametru (testele: client fals).
//   • Funcția de citire LIPSĂ (migrarea 20270328a încă neaplicată) = ecranul merge ca înainte (doar simulare, „Salvează” oprit), fără mesaj.
//     Doar răspunsul „funcția nu există” al serverului (PGRST202) înseamnă „lipsă”; orice altă eroare = eroare VIZIBILĂ, nu ocolire tăcută (L18).
//   • Salvarea: cererea are cheile EXACTE din contract; `diferente` = ieșirea lui diferente() din echipePlanLogica.js; cheia (UUID cu litere mici)
//     e una pe intenție și o alege ecranul înainte de primul `await` (L04).
//   • Rezultatul: `ok` (dovedit de răspunsul serverului) | `refuz` (cod cunoscut sau orice 4xx = nimic scris, contractul §5) |
//     `necunoscut` (rețea, timp depășit, 5xx, răspuns de neînțeles): se retrimite IDENTIC, cu aceeași cheie, sau se recitește; niciodată orb (L05).
import { creeazaPlan, zileSaptamana, cheieOm, eZi, sarcinaZi, ziRoAzi, adaugaZile } from './echipePlanLogica.js'

export const RPC_CITESTE = 'fn_executie_plan_citeste'
export const RPC_SALVEAZA = 'fn_executie_plan_salveaza_lot'
export const MAX_MUTARI = 2100
export const TIMP_SALVARE_MS = 30000

// funcția nu există pe server (PostgREST: „Could not find the function … in the schema cache”)
export const functieLipsa = error => !!error && error.code === 'PGRST202'

// Textele pentru om (fără termeni tehnici), pe codul stabil din `error.hint` (ECHIPE_BD.md §5). `actiune` = ce face ecranul:
//   relogare | fara_drept | reincearca (aceeași cerere, aceeași cheie) | conflict (recitește, arată ce s-a schimbat, păstrează munca de pe ecran) |
//   reincarca (planul trebuie recitit) | corecteaza (omul schimbă ceva pe ecran) | program (eroare a aplicației; nimic de făcut de om)
const PROGRAM = 'Salvarea a fost refuzată din cauza unei erori a aplicației; nimic nu s-a salvat. Reîncarcă pagina; dacă se repetă, anunță administratorul.'
export const TEXTE_REFUZ = Object.freeze({
  PLAN_FARA_CONT: { actiune: 'relogare', text: 'Sesiunea ta a expirat: intră din nou în cont. Nimic nu s-a salvat.' },
  PLAN_FARA_DREPT: { actiune: 'fara_drept', text: 'Nu ai drept să modifici planul acestui proiect. Nimic nu s-a salvat.' },
  PLAN_CERERE_INVALIDA: { actiune: 'program', text: PROGRAM },
  PLAN_LUNI_INVALIDA: { actiune: 'program', text: PROGRAM },
  PLAN_IZOLARE: { actiune: 'program', text: PROGRAM },
  PLAN_RESURSE_INVALIDE: { actiune: 'program', text: PROGRAM },
  PLAN_PREA_MULTE_ECHIPE: { actiune: 'corecteaza', text: 'O săptămână poate avea cel mult 40 de echipe. Unește sau dizolvă câteva echipe, apoi salvează. Nimic nu s-a salvat.' },
  PLAN_ECHIPA_INVALIDA: { actiune: 'program', text: PROGRAM },
  PLAN_ECHIPA_DUBLA: { actiune: 'program', text: PROGRAM },
  PLAN_MUTARE_INVALIDA: { actiune: 'program', text: PROGRAM },
  PLAN_MUTARE_DUBLA: { actiune: 'program', text: PROGRAM },
  PLAN_EXCEPTIE_CONTRADICTORIE: { actiune: 'program', text: PROGRAM },
  PLAN_PREA_MULTE_MUTARI: { actiune: 'corecteaza', text: `Sunt prea multe schimbări pentru o singură salvare (cel mult ${MAX_MUTARI.toLocaleString('ro-RO')}). Anulează o parte, salvează, apoi reia restul. Nimic nu s-a salvat.` },
  PLAN_DIFERENTA_INVALIDA: { actiune: 'conflict', text: 'Planul salvat nu mai e cel de pe ecran (s-a schimbat între timp). Nimic nu s-a salvat.' },
  PLAN_NUME_DUBLU: { actiune: 'corecteaza', text: 'Două echipe ar avea același nume. Schimbă unul dintre nume, apoi salvează. Nimic nu s-a salvat.' },
  PLAN_DIZOLVARE_INCOMPLETA: { actiune: 'reincarca', text: 'O echipă dizolvată mai are oameni sau utilaje în plan (și în zilele trecute). Reîncarcă planul și verifică echipa. Nimic nu s-a salvat.' },
  PLAN_RESURSA_NECUNOSCUTA: { actiune: 'reincarca', text: 'Un om sau un utilaj din plan nu mai există. Reîncarcă planul. Nimic nu s-a salvat.' },
  PLAN_ZI_TRECUTA: { actiune: 'reincarca', text: 'O zi din schimbări a trecut între timp, iar zilele trecute nu se mai schimbă. Reîncarcă planul și refă schimbările de azi încolo. Nimic nu s-a salvat.' },
  PLAN_SAPTAMANA_TRECUTA: { actiune: 'reincarca', text: 'Săptămâna s-a încheiat: planul ei rămâne doar de citit. Nimic nu s-a salvat.' },
  PLAN_PREA_DEPARTE: { actiune: 'corecteaza', text: 'Planul se poate face cel mult cu un an înainte. Nimic nu s-a salvat.' },
  PLAN_VERSIUNE: { actiune: 'conflict', text: 'Altcineva a salvat planul acestei săptămâni între timp. Nimic nu s-a salvat; modificările tale sunt încă pe ecran.' },
  PLAN_CHEIE_ALT_CONTINUT: { actiune: 'reincarca', text: 'Salvarea nu s-a putut face (o salvare anterioară din această pagină nu se potrivește). Reîncarcă planul și refă modificările. Nimic nu s-a salvat.' },
  PLAN_OCUPAT: { actiune: 'reincearca', text: 'Planul se salvează chiar acum de altcineva. Încearcă din nou peste câteva secunde. Nimic nu s-a salvat.' },
  PLAN_JURNAL_IMUABIL: { actiune: 'program', text: PROGRAM },
})
// textul unui refuz la CITIRE (aceleași coduri; în rest: mesajul serverului, care e deja pentru om)
export function textEroareCitire(error) {
  if (error?.hint === 'PLAN_FARA_DREPT') return 'Nu ai drept să vezi planul echipelor pe acest proiect.'
  if (error?.hint === 'PLAN_FARA_CONT') return 'Sesiunea ta a expirat: intră din nou în cont.'
  const m = String(error?.message || '').replace(/\s+/g, ' ').trim()
  return m || 'planul echipelor nu s-a putut citi'
}

// ── Citirea ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// { disponibil: false } = funcția nu există (modul de azi); { disponibil: true, raspuns } = răspunsul validat; altfel EXCEPȚIE (eroare vizibilă).
export async function citestePlanServer(client, { proiectId, luni }) {
  const pid = Number(proiectId)
  if (!Number.isInteger(pid) || pid <= 0) throw new Error('proiect invalid')
  if (!eZi(luni)) throw new Error('săptămână invalidă')
  const { data, error } = await client.rpc(RPC_CITESTE, { p_proiect: pid, p_luni: luni, p_resurse: null })
  if (error) {
    if (functieLipsa(error)) return { disponibil: false }
    const e = new Error(textEroareCitire(error)); e.cod = error.hint || error.code || null
    throw e
  }
  valideazaRaspuns(data, { proiectId: pid, luni })
  return { disponibil: true, raspuns: data }
}
// forma răspunsului (citire și salvare): ok, poate_scrie boolean, stare a ACESTUI proiect / ACESTEI săptămâni; altfel excepție
const idBun = v => Number.isSafeInteger(v) && v > 0
export function valideazaRaspuns(r, { proiectId, luni }) {
  const rau = m => { throw new Error('răspuns neașteptat de la server (' + m + ')') }
  if (!r || typeof r !== 'object' || r.ok !== true) rau('ok')
  if (typeof r.poate_scrie !== 'boolean') rau('poate_scrie')
  if (!eZi(r.azi)) rau('azi')
  const s = r.stare
  if (!s || typeof s !== 'object') rau('stare')
  if (Number(s.proiect_id) !== Number(proiectId) || s.luni !== luni) rau('alt proiect sau altă săptămână')
  if (!Number.isSafeInteger(s.versiune) || s.versiune < 0) rau('versiune')
  if (s.versiune === 0 ? s.saptamana_id != null : !idBun(s.saptamana_id)) rau('saptamana_id')
  if (s.sursa !== null && !(s.sursa && eZi(s.sursa.zi) && idBun(s.sursa.versiune) && Object.keys(s.sursa).sort().join() === 'versiune,zi')) rau('sursa')
  if (s.versiune > 0 && s.sursa !== null) rau('sursa la săptămână salvată')
  if (s.preluat_din !== null && !eZi(s.preluat_din)) rau('preluat_din')
  if (!Array.isArray(s.echipe) || !Array.isArray(s.alocari)) rau('echipe / alocari')
  return r
}

// ── Ziua de azi = ziua SERVERULUI (`raspuns.azi`, ora României a serverului), nu ceasul calculatorului (L17) ──────────────────────────
// Serverul spune doar ziua, nu ora. Ecranul ține un decalaj (ms) față de ceasul local, CEL MAI MIC care face ca ceasul local să cadă în ziua
// serverului la momentul citirii: aceeași zi = 0 (rămân doar minutele de abatere, corectate la următoarea citire / refuz); calculatorul rămas în
// urmă = împins la începutul zilei serverului; calculatorul înainte = tras la sfârșitul ei. De acolo ziua curge cu ceasul local (miezul nopții
// trece singur), iar fiecare răspuns al serverului (citire, salvare, PLAN_ZI_TRECUTA cu `details.azi`) îl reface.
const inceputZi = z => {   // primul moment (ms) al zilei z în ora României (fusul e +2 sau +3; schimbarea orei nu e la miezul nopții)
  let t = Date.parse(z + 'T00:00:00Z') - 3 * 3600e3
  while (ziRoAzi(new Date(t)) !== z) t += 3600e3
  return t
}
export function decalajZiServer(aziServer, acumMs) {
  if (!eZi(aziServer) || !Number.isFinite(acumMs)) throw new Error('ziua serverului lipsește')
  const de = inceputZi(aziServer), pana = inceputZi(adaugaZile(aziServer, 1)) - 1
  return acumMs < de ? de - acumMs : acumMs > pana ? pana - acumMs : 0
}
export const ziCuDecalaj = (acum, decalajMs = 0) => ziRoAzi(new Date(acum.getTime() + decalajMs))

// Id-urile resurselor din planul serverului (ca lista ecranului să le cuprindă pe toate, inclusiv inactive / vândute)
export function resurseDinStare(stare) {
  const emp = new Set(), act = new Set()
  for (const a of stare?.alocari || []) { if (a.employee_id != null) emp.add(Number(a.employee_id)); else if (a.active_id != null) act.add(Number(a.active_id)) }
  return { employeeIds: [...emp].sort((x, y) => x - y), activeIds: [...act].sort((x, y) => x - y) }
}

// Planul ecranului din `stare` (salvată sau preluată de server). Echipele: id-ul serverului ca șir (așa se trimit înapoi în diferențe);
// alocările: `echipa_id` = ce se vede, `echipa_baza_id` = baza. Utilajul își ia tipul (u: / m:) din lista ecranului. Membrii în ordinea serverului.
// Numele și sarcinile trebuie să rămână EXACT ca în server (altfel diferențele n-ar mai porni din planul salvat): o abatere = excepție.
export function planDinServer({ stare, resurse }) {
  const saptamana = stare.luni
  const zile = zileSaptamana(saptamana)
  const rau = m => { throw new Error('răspuns neașteptat de la server (' + m + ')') }
  const chei = new Set(resurse.map(r => r.cheie))
  const cheiePeActiv = new Map(resurse.filter(r => !r.cheie.startsWith('o:')).map(r => [r.cheie.slice(2), r.cheie]))
  const idsEchipe = new Set()
  const sarcinaBuna = s => s === null || (!!s && typeof s.tip === 'string' && typeof s.valoare === 'string')
  // sarcinile fixate pe zile (`zile` = [{ data, sarcina }], §4.1) și prima zi a echipei: păstrate EXACT (sarcina efectivă a unei zile trecute)
  const sarciniZi = {}, primaZi = {}
  const echipe = stare.echipe.map(e => {
    if (!idBun(e?.id) || idsEchipe.has(String(e.id)) || typeof e.nume !== 'string' || typeof e.completa !== 'boolean') rau('echipă')
    if (!sarcinaBuna(e.sarcina)) rau('sarcină')
    if (!zile.includes(e.prima_zi)) rau('prima zi a echipei')
    if (!Array.isArray(e.zile)) rau('sarcinile zilelor')
    const f = {}
    for (const x of e.zile) {
      if (!x || typeof x !== 'object' || Object.keys(x).sort().join() !== 'data,sarcina' || !zile.includes(x.data) || Object.prototype.hasOwnProperty.call(f, x.data)
        || x.data < e.prima_zi || !sarcinaBuna(x.sarcina)) rau('sarcina unei zile')
      f[x.data] = x.sarcina
    }
    idsEchipe.add(String(e.id))
    if (e.zile.length) sarciniZi[String(e.id)] = f
    primaZi[String(e.id)] = e.prima_zi
    return { id: String(e.id), nume: e.nume, sarcina: e.sarcina, completa: e.completa }
  })
  const alocare = {}, baza = {}, ord = new Map(), corectii = [], vazut = new Set()
  const tinta = v => { if (v === null || v === undefined) return null; if (!idsEchipe.has(String(v))) rau('alocare spre o echipă necunoscută'); return String(v) }
  for (const a of stare.alocari) {
    const i = zile.indexOf(a?.data)
    const om = a?.employee_id != null
    if (i < 0 || (om ? !idBun(a.employee_id) || a.active_id != null : !idBun(a?.active_id)) || !Number.isSafeInteger(a.ordine)) rau('alocare')
    const c = om ? cheieOm(a.employee_id) : cheiePeActiv.get(String(a.active_id))
    const la = tinta(a.echipa_id), laBaza = tinta(a.echipa_baza_id)
    if (!c || !chei.has(c)) { corectii.push({ cheie: c || 'u:' + a.active_id, zi: a.data, echipa: laBaza, tip: 'resursa_lipsa' }); continue }
    if (vazut.has(c + '|' + i)) rau('resursă de două ori în aceeași zi')
    vazut.add(c + '|' + i)
    ;(alocare[c] ||= Array(7).fill(null))[i] = la
    ;(baza[c] ||= Array(7).fill(null))[i] = laBaza
    if (!ord.has(c) || a.ordine < ord.get(c)) ord.set(c, a.ordine)
  }
  // ordinea membrilor = ordinea serverului; ceilalți își păstrează locul din listă
  const membri = resurse.filter(r => ord.has(r.cheie)).sort((x, y) => ord.get(x.cheie) - ord.get(y.cheie) || (x.cheie < y.cheie ? -1 : 1))
  let k = 0
  const resurseOrd = resurse.map(r => (ord.has(r.cheie) ? membri[k++] : r))
  const r = creeazaPlan({ saptamana, resurse: resurseOrd, echipe, alocare, baza, preluatDin: stare.preluat_din ?? null,
    sursaPreluare: stare.versiune > 0 ? 'salvat' : stare.sursa ? 'plan' : null, sarciniZi, primaZi })
  r.plan.echipe.forEach((e, j) => { if (e.nume !== echipe[j].nume || JSON.stringify(e.sarcina) !== JSON.stringify(echipe[j].sarcina)) rau('numele sau sarcina unei echipe') })
  for (const [id, f] of Object.entries(sarciniZi)) for (const [z, s] of Object.entries(f)) if (JSON.stringify(r.plan.sarciniZi[id]?.[z]) !== JSON.stringify(s)) rau('sarcina unei zile')
  if (r.corectii.length) rau('alocare nevalidă')
  return { plan: r.plan, corectii }
}

// Săptămâna fără niciun plan în server pornește (ca înainte) din pontaj; în server echipele ei sunt NOI: id-urile ecranului devin n1, n2…
// (forma cerută de server pentru echipele noi), iar zilele trecute rămân goale (în server nu e nimic planificat pe ele și nu se mai pot schimba).
export function propunereNoua(plan, azi) {
  const harta = new Map(plan.echipe.map((e, j) => [e.id, 'n' + (j + 1)]))
  const tr = v => (v === null ? null : harta.get(v) ?? null)
  const alocare = {}, baza = {}
  for (const c of plan.ordine) {
    alocare[c] = plan.zile.map((z, i) => (azi && z < azi ? null : tr(plan.alocare[c][i])))
    baza[c] = plan.zile.map((z, i) => (azi && z < azi ? null : tr(plan.baza[c][i])))
  }
  return creeazaPlan({ saptamana: plan.saptamana, resurse: plan.ordine.map(c => plan.resurse[c]), echipe: plan.echipe.map(e => ({ ...e, id: harta.get(e.id), completa: false })),
    alocare, baza, preluatDin: plan.preluatDin, sursaPreluare: plan.sursaPreluare }).plan
}
// planul gol (ce are serverul pentru o săptămână fără plan și fără sursă): aceleași resurse, nicio echipă
export const planGol = plan => creeazaPlan({ saptamana: plan.saptamana, resurse: plan.ordine.map(c => plan.resurse[c]) }).plan

// ── Salvarea ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Cererea, cu cheile EXACTE din contract (o cheie în plus sau lipsă = refuz de formă). `sursa` = `stare.sursa` exact cum a venit la citire.
export function cerereSalvare({ proiectId, luni, versiune, sursa, diferente, cheie }) {
  return { proiect_id: Number(proiectId), luni, versiune, cheie, sursa: sursa ?? null, diferente }
}
// cheie nouă de intenție: UUID v4 cu litere mici
export function cheieNoua(cr = globalThis.crypto) {
  if (cr?.randomUUID) return cr.randomUUID().toLowerCase()
  const b = new Uint8Array(16); cr.getRandomValues(b)
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// Clasificarea unui răspuns de salvare (L05: doar un refuz al serverului e sigur „nimic scris”; restul = necunoscut)
export function clasificaRaspuns({ data, error, status } = {}, { proiectId, luni }) {
  if (error) {
    const t = TEXTE_REFUZ[error.hint]
    if (t) return { rez: 'refuz', cod: error.hint, actiune: t.actiune, text: t.text, detalii: detaliiJson(error.details) }
    // un 4xx fără cod cunoscut (cerere respinsă înainte de funcție) = tot nimic scris
    if (Number.isInteger(status) && status >= 400 && status < 500) return { rez: 'refuz', cod: error.code || 'HTTP_' + status, actiune: 'program', text: PROGRAM, detalii: null }
    return { rez: 'necunoscut', text: NECUNOSCUT }
  }
  try {
    valideazaRaspuns(data, { proiectId, luni })
    if (!idBun(data.versiune) || data.stare.versiune < data.versiune && data.deja !== true || typeof data.deja !== 'boolean') throw new Error('versiune')
  } catch { return { rez: 'necunoscut', text: NECUNOSCUT } }
  return { rez: 'ok', raspuns: data }
}
export const NECUNOSCUT = 'Nu știm dacă salvarea a ajuns (legătura s-a întrerupt sau serverul n-a răspuns la timp). Reîncearcă: aceeași salvare nu se face de două ori.'
const detaliiJson = d => { if (d == null || typeof d === 'object') return d ?? null; try { return JSON.parse(d) } catch { return null } }

// Trimite cererea; nu aruncă niciodată: { rez: 'ok' | 'refuz' | 'necunoscut', … }. Timpul depășit = necunoscut (cererea poate ajunge totuși:
// retrimiterea cu aceeași cheie întoarce atunci rezultatul ei, cu `deja: true`).
// `dupaNecunoscut` = retrimiterea (aceeași cheie, același conținut) a unei cereri al cărei prim rezultat nu se știe. Prima cerere poate fi încă
// pe drum sau în lucru pe server și poate comite DUPĂ răspunsul retrimiterii; un refuz al retrimiterii dovedește soarta primei cereri doar dacă
// și ea, oricând ar ajunge, ar fi refuzată. Clasificarea, cod cu cod (L05, L20):
//   • `dovedeste`: PLAN_VERSIUNE. Serverul caută cheia ÎNAINTEA versiunii (§6, pasul 1 → 3): o primă cerere comisă ar fi dat `deja: true`;
//     versiunea a crescut fără cheia noastră, iar prima cerere poartă aceeași versiune veche → refuzată oricând ar ajunge. Ecranul recitește
//     și arată ce s-a schimbat (fluxul de conflict).
//   • `nu_dovedeste` (rezultatul rămâne NECUNOSCUT, planul blocat, aceeași cerere și cheie; „Încearcă din nou” + „Reîncarcă planul”):
//     PLAN_OCUPAT (poate chiar prima cerere ține lacătul), PLAN_FARA_CONT / PLAN_FARA_DREPT / 401 / 403 / 42501 (contul și dreptul se verifică
//     ÎNAINTEA cheii), PLAN_CHEIE_ALT_CONTINUT (imposibil la o retrimitere identică: ceva nu se potrivește), orice alt refuz al serverului și
//     orice 4xx fără cod cunoscut (nu ne bazăm pe ordinea internă a verificărilor ca să tragem concluzii despre altă cerere).
export const DUPA_NECUNOSCUT = Object.freeze(Object.fromEntries(Object.keys(TEXTE_REFUZ).map(c => [c, c === 'PLAN_VERSIUNE' ? 'dovedeste' : 'nu_dovedeste'])))
export const NECUNOSCUT_FARA_DREPT = 'Nu se poate afla încă dacă salvarea de mai devreme a ajuns: contul nu mai are drept sau sesiunea a expirat. Reîncarcă planul ca să vezi ce e salvat acum.'
export const NECUNOSCUT_OCUPAT = 'Nu se știe încă dacă salvarea de mai devreme a ajuns: planul e ocupat chiar acum (poate chiar de salvarea ta, care se mai face). Încearcă din nou peste câteva secunde (aceeași salvare nu se face de două ori) sau reîncarcă planul.'
export const NECUNOSCUT_REFUZ = 'Nu se știe încă dacă salvarea de mai devreme a ajuns: reîncercarea a fost oprită de server. Încearcă din nou (aceeași salvare nu se face de două ori) sau reîncarcă planul ca să vezi ce e salvat acum.'
const textDupaNecunoscut = (r, raspuns) => (r.cod === 'PLAN_FARA_CONT' || r.cod === 'PLAN_FARA_DREPT' || raspuns?.status === 401 || raspuns?.status === 403 || raspuns?.error?.code === '42501'
  ? NECUNOSCUT_FARA_DREPT : r.cod === 'PLAN_OCUPAT' ? NECUNOSCUT_OCUPAT : NECUNOSCUT_REFUZ)
export async function salveazaPlanServer(client, cerere, { timpMs = TIMP_SALVARE_MS, dupaNecunoscut = false } = {}) {
  if (!RE_UUID.test(cerere?.cheie || '')) throw new Error('cheia salvării lipsește')
  let t = null
  try {
    const raspuns = await Promise.race([
      Promise.resolve(client.rpc(RPC_SALVEAZA, { p_cerere: cerere })),
      new Promise(r => { t = setTimeout(() => r({ timp: true }), timpMs) }),
    ])
    if (raspuns?.timp) return { rez: 'necunoscut', text: NECUNOSCUT }
    const r = clasificaRaspuns(raspuns, { proiectId: cerere.proiect_id, luni: cerere.luni })
    // după un rezultat necunoscut, doar un refuz care DOVEDEȘTE soarta primei cereri iese din „necunoscut” (lista albă de mai sus)
    if (dupaNecunoscut && r.rez === 'refuz' && DUPA_NECUNOSCUT[r.cod] !== 'dovedeste') return { rez: 'necunoscut', text: textDupaNecunoscut(r, raspuns), cod: r.cod }
    return r
  } catch {
    return { rez: 'necunoscut', text: NECUNOSCUT }
  } finally { clearTimeout(t) }
}

// Același plan? (după salvare id-urile echipelor noi se schimbă: comparăm după NUMELE echipelor, unice în săptămână)
export function aceeasiPlanificare(a, b) {
  const nume = (p, id) => (id === null ? null : p.echipe.find(e => e.id === id)?.nume ?? '?')
  // și sarcina EFECTIVĂ a fiecărei zile (cea fixată pe zilele trecute face parte din plan)
  const ech = p => JSON.stringify([...p.echipe].map(e => [e.nume, e.sarcina, e.completa === true, p.zile.map((z, i) => sarcinaZi(p, e.id, i))])
    .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)))
  if (ech(a) !== ech(b)) return false
  const chei = new Set([...a.ordine, ...b.ordine])
  for (const c of chei) for (let i = 0; i < 7; i++) {
    if (nume(a, a.alocare[c]?.[i] ?? null) !== nume(b, b.alocare[c]?.[i] ?? null)) return false
    if (nume(a, a.baza[c]?.[i] ?? null) !== nume(b, b.baza[c]?.[i] ?? null)) return false
  }
  return true
}
// După un conflict (altcineva a salvat între timp): recitește planul, spune cine / când a salvat (cât se poate citi) și dacă planul salvat e
// deja identic cu cel de pe ecran. Nu scrie nimic. Orice citire eșuată = mai puține detalii, nu eroare (conflictul rămâne oricum).
export async function lamuresteConflict(client, { proiectId, luni, resurse, curent }) {
  const out = { versiune: null, la: null, cine: null, identic: false, poateScrie: null }
  try {
    const r = await citestePlanServer(client, { proiectId, luni })
    if (!r.disponibil) return out
    const s = r.raspuns.stare
    Object.assign(out, { versiune: s.versiune, la: s.modificat_la, poateScrie: r.raspuns.poate_scrie })
    if (s.versiune > 0 || s.sursa !== null) {
      try { out.identic = aceeasiPlanificare(planDinServer({ stare: s, resurse }).plan, curent) } catch { /* fără comparație */ }
    }
    if (s.saptamana_id) {
      const a = await client.from('executie_plan_saptamani').select('id,modificat_de,modificat_la').eq('id', s.saptamana_id).maybeSingle()
      if (!a.error && a.data?.modificat_de) {
        const p = await client.from('profiles').select('id,name').eq('id', a.data.modificat_de).maybeSingle()
        if (!p.error && typeof p.data?.name === 'string' && p.data.name.trim()) out.cine = p.data.name.replace(/\s+/g, ' ').trim()
      }
    }
  } catch { /* detaliile lipsesc; conflictul rămâne */ }
  return out
}
// rezumatul pentru om al unei diferențe (ce a schimbat altcineva / ce ai tu nesalvat)
export function rezumatDiferenta(d) {
  if (!d || d.gol) return 'nicio schimbare'
  const p = []
  if (d.echipeNoi.length) p.push(`${d.echipeNoi.length} ${d.echipeNoi.length === 1 ? 'echipă nouă' : 'echipe noi'}`)
  if (d.echipeDizolvate.length) p.push(`${d.echipeDizolvate.length} ${d.echipeDizolvate.length === 1 ? 'echipă dizolvată' : 'echipe dizolvate'}`)
  if (d.redenumite.length) p.push(`${d.redenumite.length} ${d.redenumite.length === 1 ? 'redenumire' : 'redenumiri'}`)
  if (d.sarcini.length) p.push(`${d.sarcini.length} ${d.sarcini.length === 1 ? 'sarcină schimbată' : 'sarcini schimbate'}`)
  if (d.complete.length) p.push(`${d.complete.length} ${d.complete.length === 1 ? 'bifă „completă”' : 'bife „completă”'}`)
  if (d.mutari.length) { const n = new Set(d.mutari.map(m => m.cheie)).size; p.push(`${n} ${n === 1 ? 'om / utilaj mutat' : 'oameni / utilaje mutate'}`) }
  return p.join(', ')
}
