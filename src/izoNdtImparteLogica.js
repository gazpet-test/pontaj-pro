// ════════════════════════════════════════════════════════════════════════
// IZOMETRIE — „Buletine NDT” → încărcarea: PDF-ul cu mai multe buletine (împărțit de funcția edge izo-ndt-citeste,
// modul „imparte”) și garda „metodă ↔ număr” (cererea lui Răzvan, 02.12.2026: pe Lot 2 PM și PA-UT vin în același PDF,
// iar numerele s-au inversat la împărțirea de mână). Logică fără React și fără Supabase.
// Garda: metoda aleasă de om ≠ metoda citită din antet, sau numărul introdus ≠ numărul citit = BLOCAJ (deblocare doar de MP /
// owner, cu motiv); antet necitit = AVERTISMENT (se poate încărca după ce omul confirmă că a verificat singur pe PDF).
// Valorile citite din PDF sunt DATE: doar propun și verifică, nu înregistrează nimic singure.
// ════════════════════════════════════════════════════════════════════════

import { canonNumar } from './lib/ndtAntet.js'
import { dataIso, dataRo } from './lib/izoNdt.js'
import { METODE } from './izoBuletineNdtLogica.js'

export const FORMAT_GARDA = 'gazpet-ndt-garda-antet'
const RE_UUID_CALE = /^([1-9][0-9]{0,17})\/([1-9][0-9]{0,17})\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/
const RE_ISO = /^\d{4}-\d{2}-\d{2}$/
const INCREDERI = ['text', 'ai', 'scazuta', 'necitit']
const txt = v => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim()
const esteObiect = v => !!v && typeof v === 'object' && !Array.isArray(v)
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// Soarta cheii cererii după un răspuns (L05, review PR #1255 r1 P1). Cheia se șterge DOAR la rezultat cert „nimic consumat” pe ea:
//  * ERORI_CHEIE_NEFOLOSITA — dovedesc că pe cheie nu s-a plătit nimic, niciodată: refuzurile de după ce rezervarea a creat rândul ÎN ACEST apel
//    (plafon, numărare, PDF refuzat la numărare: cererea e închisă cu cost 0 cunoscut), cele care dovedesc că rândul nu există (altă cerere în
//    lucru pe sursă, limita pe sursă, migrarea lipsă, cheia legată de alt fișier);
//  * ERORI_INAINTEA_CERERII — înaintea rezervării: încercarea ASTA n-a consumat nimic, dar o încercare ANTERIOARĂ cu aceeași cheie poate fi
//    plătită (ex. arhiva picată la reluarea unei cereri gata) → cheia se șterge doar dacă n-a mai fost folosită (atinsa: false);
//  * orice altceva (rețea, 5xx, termen, în curs, rezultat nesalvat, eșec după apelul plătit) păstrează cheia: reluarea cu aceeași cheie nu
//    plătește a doua oară. O cerere nouă după „necunoscut” / „eșuat” se pornește doar explicit, de om (avertizat că se plătește din nou).
export const ERORI_CHEIE_NEFOLOSITA = new Set(['actualizare_in_curs', 'alta_impartire_in_curs', 'prea_multe_impartiri', 'cheie_alta_cerere',
  'plafon_indisponibil', 'plafon_neconfigurat', 'plafon_depasit', 'rezervare_indisponibila', 'numarare_indisponibila', 'pdf_neacceptat', 'pdf_prea_multi_tokeni'])
export const ERORI_INAINTEA_CERERII = new Set(['cerere_invalida', 'fara_drept', 'drept_indisponibil', 'stocare_indisponibila', 'fisier_inaccesibil',
  'pdf_invalid', 'pdf_restrictionat', 'pdf_prea_mare', 'prea_multe_pagini', 'amprenta_diferita', 'parti_invalide', 'cerere_respinsa'])

/** Cheia cererii după un răspuns mapat: null = se poate porni cu o cheie nouă (sigur nimic consumat pe ea); altfel aceeași cheie, „atinsă”. */
export function cheiaDupaRaspuns(cerere, r) {
  if (!cerere) return null
  if (r?.consum === 'niciodata') return null
  if (r?.consum === 'nu_acum' && cerere.atinsa !== true) return null
  return { ...cerere, atinsa: true }
}

/** Datele reluării salvării (răspunsul „rezultat_nesalvat”), verificate strict: aceeași cheie, rezultatul obiect cu pagini, cost valid. */
export function valideazaReluare(v, cheie) {
  if (!esteObiect(v) || Object.keys(v).sort().join(',') !== 'p_cheie,p_cost_cunoscut,p_cost_usd,p_eroare,p_rezultat') return null
  if (typeof v.p_cheie !== 'string' || !RE_UUID.test(v.p_cheie) || v.p_cheie !== cheie || v.p_eroare !== null) return null
  if (!esteObiect(v.p_rezultat) || v.p_rezultat.versiune !== 1 || !Array.isArray(v.p_rezultat.pagini) || !v.p_rezultat.pagini.length) return null
  if (typeof v.p_cost_usd !== 'number' || !Number.isFinite(v.p_cost_usd) || v.p_cost_usd < 0 || v.p_cost_usd > 1000 || typeof v.p_cost_cunoscut !== 'boolean') return null
  return { p_cheie: v.p_cheie, p_rezultat: v.p_rezultat, p_cost_usd: v.p_cost_usd, p_cost_cunoscut: v.p_cost_cunoscut, p_eroare: null }
}

/**
 * Propunerile primite de la edge, verificate strict (L12 / L18): fiecare cale în arhiva ACELUIAȘI proiect și tronson ca sursa, amprentă
 * hex, pagini consecutive care acoperă împreună exact 1..N în ordine; metoda din lista ERP. Altă formă = null (nu se folosește parțial).
 */
export function valideazaPropuneri(data, sursaPath) {
  if (!esteObiect(data) || data.success !== true || !Array.isArray(data.propuneri) || !data.propuneri.length) return null
  const n = data.sursa?.pagini
  const ms = RE_UUID_CALE.exec(String(sursaPath || ''))
  if (!ms || !Number.isInteger(n) || n < 1 || data.sursa?.fisier_path !== sursaPath) return null
  let urm = 1
  const out = []
  for (const p of data.propuneri) {
    if (!esteObiect(p)) return null
    const m = RE_UUID_CALE.exec(String(p.fisier_path || ''))
    if (!m || m[1] !== ms[1] || m[2] !== ms[2] || typeof p.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(p.sha256)) return null
    if (!Array.isArray(p.pagini) || !p.pagini.length || !p.pagini.every((x, i) => x === urm + i)) return null
    urm += p.pagini.length
    if (p.metoda_citita !== null && !METODE.includes(p.metoda_citita)) return null
    if (p.numar_citit !== null && (typeof p.numar_citit !== 'string' || p.numar_citit.length > 60)) return null
    if (p.data_citita !== null && (typeof p.data_citita !== 'string' || !RE_ISO.test(p.data_citita))) return null
    if (!INCREDERI.includes(p.incredere) || !Array.isArray(p.motive) || !p.motive.every(x => typeof x === 'string')) return null
    if (typeof p.intreg !== 'boolean' || (p.intreg && (p.fisier_path !== sursaPath || data.propuneri.length !== 1))) return null
    out.push({ fisier_path: p.fisier_path, sha256: p.sha256, pagini: p.pagini.slice(), intreg: p.intreg, metoda_citita: p.metoda_citita,
      metoda_document: typeof p.metoda_document === 'string' ? p.metoda_document : null, numar_citit: p.numar_citit, data_citita: p.data_citita,
      incredere: p.incredere, motive: p.motive.slice() })
  }
  if (urm !== n + 1) return null
  return out
}

/**
 * Răspunsul `functions.invoke('izo-ndt-citeste', { mod: 'imparte' })` → { tip:'ok', propuneri, citire, cost } sau { tip, mesaj, cod, consum }.
 * tip ∈ ok | nepublicat | plafon | drept | in_curs | necunoscuta | esuata | nesalvat | invalid | necunoscut | eroare.
 * consum ∈ niciodata | nu_acum | posibil (vezi cheiaDupaRaspuns). `nesalvat` are `reluare` (datele salvării, pentru „Reia salvarea”).
 * `cheie` = cheia trimisă (reluarea trebuie să fie pe aceeași cheie).
 */
export function mapeazaRaspunsImparte({ data = null, error = null, status = null, corp = null } = {}, sursaPath, cheie = null) {
  const b = esteObiect(corp) ? corp : esteObiect(data) && data.success === false ? data : null
  const st = Number(status ?? error?.context?.status ?? 0)
  const cod = txt(b?.eroare ?? b?.cod ?? '')
  const msg = txt(b?.mesaj ?? '')
  const consum = ERORI_CHEIE_NEFOLOSITA.has(cod) || (cod === 'impartire_esuata' && b?.nimic_consumat === true) ? 'niciodata'
    : ERORI_INAINTEA_CERERII.has(cod) ? 'nu_acum' : 'posibil'
  const rez = (tip, mesaj, extra = {}) => ({ tip, mesaj, cod: cod || null, consum, ...extra })
  if (error || b) {
    if (cod === 'rezultat_nesalvat') {
      const reluare = valideazaReluare(b?.reluare, cheie)
      return reluare
        ? rez('nesalvat', msg || 'Antetele au fost citite, dar rezultatul nu s-a salvat. Reia salvarea: nu se plătește din nou.', { reluare })
        : rez('eroare', 'Rezultatul citirii nu s-a salvat, iar datele reluării nu au forma așteptată. Reîncearcă peste un minut cu aceeași cerere.')
    }
    if (cod === 'impartire_in_curs' || cod === 'alta_impartire_in_curs') return rez('in_curs', msg || 'O împărțire a acestui PDF e deja în lucru.')
    if (cod === 'impartire_necunoscuta') return rez('necunoscuta', msg || 'Împărțirea pornită anterior nu s-a încheiat (cost necunoscut).')
    if (cod === 'impartire_esuata') return rez('esuata', msg || 'Împărțirea pornită cu această cerere s-a încheiat cu eroare.')
    if (cod === 'fara_drept' || (!cod && (st === 401 || st === 403))) return rez('drept', msg || 'Împărțirea o pornesc doar managerul de proiect, responsabilul CTC sau owner-ul.')
    if (/plafon/.test(cod)) return rez('plafon', msg || 'Plafonul AI pentru buletinele NDT nu permite citirea antetelor acum.')
    // funcția nepublicată (404 fără corp JSON al nostru): ecranul lucrează ca până acum (ordinea livrării); nimic nu a putut consuma
    if (!cod && st === 404) return { tip: 'nepublicat', mesaj: 'Citirea antetului nu e încă publicată pe server.', cod: null, consum: 'niciodata' }
    if (cod) return rez('eroare', msg || `Eroare: ${cod}.`)
    return { tip: 'necunoscut', mesaj: 'Funcția de împărțire nu a răspuns (rețea sau eroare de server). Reîncearcă: aceeași cerere nu se plătește de două ori.', cod: null, consum: 'posibil' }
  }
  const propuneri = valideazaPropuneri(data, sursaPath)
  if (!propuneri) return { tip: 'invalid', mesaj: 'Răspunsul împărțirii nu are forma așteptată. Nu se folosește.', cod: null, consum: 'posibil' }
  const avertismente = Array.isArray(data.avertismente) ? data.avertismente.filter(x => typeof x === 'string') : []
  const cost = Number.isFinite(data.cost_usd) ? data.cost_usd : null
  return { tip: 'ok', propuneri, pagini: data.sursa.pagini, citire: ['text', 'ai', 'nimic'].includes(data.citire) ? data.citire : 'nimic', avertismente, cost,
    idempotent: data.idempotent === true, consum: 'posibil' }
}

/**
 * Eroarea RPC-ului fn_sud_impartire_salveaza la „Reia salvarea” → ce urmează. ok = salvată (sau deja salvată identic) → cererea se reia cu
 * aceeași cheie; refuz = DOAR codurile de reguli ale funcției care dovedesc că salvarea nu mai poate reuși: 55000 (cererea e deja încheiată
 * altfel), 22023 (cerere inexistentă / rezultat de altă formă). 42501 NU dovedește nimic (dreptul / sesiunea se verifică înaintea cheii, ca la
 * sud_citiri, PR #1222): salvarea restantă rămâne. Altceva (rețea / 5xx / funcția lipsă) = necunoscut: se poate relua din nou, fără plată (L05).
 */
export function mapeazaReluareSalvare({ data = null, error = null } = {}) {
  if (!error && (typeof data === 'number' || typeof data === 'string') && Number.isSafeInteger(Number(data)) && Number(data) > 0) return { tip: 'ok' }
  const c = String(error?.code || '')
  if (c === '55000' || c === '22023') return { tip: 'refuz', mesaj: 'Rezultatul nu mai poate fi salvat (refuzat de server). Pornește o împărțire nouă (se plătește din nou citirea antetelor).' }
  if (c === '42501') return { tip: 'necunoscut', mesaj: 'Serverul nu a primit salvarea: dreptul / sesiunea nu au putut fi dovedite acum. Rezultatul rămâne păstrat: reia salvarea după ce te reconectezi (nu se plătește).' }
  return { tip: 'necunoscut', mesaj: 'Salvarea nu a fost confirmată (rețea / server). Reia salvarea din nou: nu se plătește.' }
}

// ── salvarea restantă a împărțirii, păstrată în browser (review PR #1255 r2 P1) ──────────────
// După 503 „rezultat_nesalvat”, datele reluării (cheia, rezultatul plătit, costul) sunt SINGURA cale de a salva citirea fără o nouă plată.
// Ele trăiesc separat de rezultatul afișat (un răspuns ulterior, ex. „în curs”, nu le poate înlocui) și în localStorage, o intrare pe CHEIA
// cererii (nu o listă comună: două taburi nu-și suprascriu intrările), ca la sud_citiri (PR #1222). Intrarea se scrie la primirea
// răspunsului și iese DOAR la un rezultat dovedit al reluării (salvată / refuz cert 55000 / 22023) sau când omul renunță explicit.
export const PREFIX_RESTANTA_IMPARTIRE = 'izoNdtImpartire:'
const RE_SHA = /^[0-9a-f]{64}$/

function restantaValida(x) {
  return esteObiect(x) && x.v === 1 && typeof x.cheie === 'string' && RE_UUID.test(x.cheie)
    && Number.isSafeInteger(x.proiect_id) && x.proiect_id > 0 && Number.isSafeInteger(x.tronson_id) && x.tronson_id > 0
    && typeof x.sha === 'string' && RE_SHA.test(x.sha) && typeof x.path === 'string' && RE_UUID_CALE.test(x.path)
    && x.path.split('/')[0] === String(x.proiect_id) && x.path.split('/')[1] === String(x.tronson_id)
    && valideazaReluare(x.reluare, x.cheie) !== null && typeof x.creat_la === 'string'
}

/** Intrarea salvării restante (forma păstrată în browser); null dacă datele nu au forma așteptată. */
export function restantaImpartire({ cheie, proiectId, tronsonId, sha, path, reluare, creatLa = new Date().toISOString() }) {
  const x = { v: 1, cheie, proiect_id: proiectId, tronson_id: tronsonId, sha, path, reluare, creat_la: creatLa }
  return restantaValida(x) ? x : null
}

/** Scrie intrarea și o recitește; true doar dacă ce s-a citit e identic cu ce s-a scris (stocare lipsă / plină / refuzată = false). */
export function scrieRestantaImpartire(stocare, x) {
  if (!stocare || !restantaValida(x)) return false
  const k = PREFIX_RESTANTA_IMPARTIRE + x.cheie, v = JSON.stringify(x)
  try { stocare.setItem(k, v); return stocare.getItem(k) === v } catch { return false }
}

// Evenimentul din ACELAȘI tab după scrierea unei salvări restante (evenimentul „storage” al browserului vine doar din alte taburi): un panou
// redeschis cât răspunsul era în drum o preia imediat (review PR #1255 r3 P1).
export const EVENIMENT_RESTANTE = 'izoNdtImpartire:schimbat'
const CHEIE_PROBA = 'izoNdtImpartire.proba'     // fără „:” → nu e intrare de registru (restanteImpartire o sare)

/** Poate browserul păstra acum o salvare restantă? Scriere + recitire + ștergere a unei chei de probă; orice eroare = false. */
export function stocareScriibila(stocare) {
  if (!stocare) return false
  try {
    stocare.setItem(CHEIE_PROBA, '1')
    const ok = stocare.getItem(CHEIE_PROBA) === '1'
    stocare.removeItem(CHEIE_PROBA)
    return ok && stocare.getItem(CHEIE_PROBA) === null
  } catch { return false }
}

/** Scoate intrarea cheii; true dacă după ștergere nu mai există. */
export function stergeRestantaImpartire(stocare, cheie) {
  if (!stocare) return false
  try { stocare.removeItem(PREFIX_RESTANTA_IMPARTIRE + cheie); return stocare.getItem(PREFIX_RESTANTA_IMPARTIRE + cheie) === null } catch { return false }
}

/**
 * Salvările restante păstrate pentru PDF-ul ales (proiect + tronson + amprentă), cele mai noi întâi. Intrările cu altă formă nu dispar tăcut
 * (L12): `necunoscute` = cheile lor din stocare (r7 P1-2: blochează o cheie NOUĂ până la renunțarea explicită a omului); eroarea de citire a
 * stocării = { eroare } (L18: nu „nimic restant”).
 * @returns {{intrari: object[], invalide: number, necunoscute: string[], eroare: string|null}}
 */
export function restanteImpartire(stocare, { proiectId, tronsonId, sha }) {
  return citesteRegistru(stocare, PREFIX_RESTANTA_IMPARTIRE, restantaValida, { proiectId, tronsonId, sha })
}

// citirea comună a unui registru din browser (o intrare pe cheie, prefixul lui): o intrare care nu trece validarea formei curente (formă
// veche, JSON stricat, cheie ≠ nume) = „necunoscută” — nu se știe a cărui PDF e, nici dacă pe ea s-a plătit (r7 P1-2, L12 / L18)
function citesteRegistru(stocare, prefix, valida, { proiectId, tronsonId, sha }) {
  if (!stocare) return { intrari: [], invalide: 0, necunoscute: [], eroare: null }
  const intrari = [], necunoscute = []
  try {
    for (let i = 0; i < stocare.length; i++) {
      const k = stocare.key(i)
      if (typeof k !== 'string' || !k.startsWith(prefix)) continue
      let x = null
      try { x = JSON.parse(stocare.getItem(k)) } catch { x = null }
      if (!valida(x) || prefix + x.cheie !== k) { necunoscute.push(k); continue }
      if (x.proiect_id === proiectId && x.tronson_id === tronsonId && x.sha === sha) intrari.push(x)
    }
  } catch (e) { return { intrari: [], invalide: necunoscute.length, necunoscute, eroare: e?.message || String(e) } }
  intrari.sort((a, b) => (a.creat_la < b.creat_la ? 1 : a.creat_la > b.creat_la ? -1 : 0))
  return { intrari, invalide: necunoscute.length, necunoscute, eroare: null }
}

/** Scoate o intrare necunoscută a registrelor împărțirii (doar cu prefixele lor); true dacă după ștergere nu mai există. */
export function stergeIntrareNecunoscuta(stocare, k) {
  if (!stocare || typeof k !== 'string' || !(k.startsWith(PREFIX_RESTANTA_IMPARTIRE) || k.startsWith(PREFIX_CERERE_IMPARTIRE))) return false
  try { stocare.removeItem(k); return stocare.getItem(k) === null } catch { return false }
}

// ── cererea TRIMISĂ, păstrată în browser ÎNAINTEA trimiterii (review PR #1255 r4 P1, reconcilierea fără cost r6) ──────────────
// Cheia cererii de împărțire nu trăiește doar în memoria panoului: înaintea fiecărei trimiteri se scrie (și se recitește) intrarea
// „trimisa” = cheia + sursa (proiect, tronson, amprenta, calea urcată) + corpul cererii (ai, granițe) + momentul trimiterii. Nescrisă =
// cererea care poate costa NU pleacă fără confirmarea explicită a omului (r6 P1-1). O intrare pe cheie (nu listă comună), prefix propriu,
// separat de salvările restante (`izoNdtImpartire:`).
// r6 (principiul): ecranul NU mai repetă niciodată singur o cerere care poate costa. Starea cheii se află GRATUIT din sud_impartiri (SELECT
// prin RLS fn_sud_drept_buletine, 20270128a): gata → rezultatul se preia pe aceeași cheie (serverul răspunde `gata` fără plată); rezervat →
// „în lucru, așteaptă”; esuat → o împărțire nouă e permisă; rând absent → nimic automat, omul apasă explicit (aceeași cheie, cel mult o
// plată); citirea picată = necunoscut = blocaj pentru o cheie nouă (L05 / L18). Intrarea iese DOAR când buletinele rezultate s-au înregistrat,
// când omul renunță explicit, sau când serverul arată cert că pe cheie nu s-a consumat nimic (rând absent / eșuat după un răspuns cert).
export const PREFIX_CERERE_IMPARTIRE = 'izoNdtImpCerere:'
// Pragurile reconcilierii: funcția edge se oprește la ~150 s, iar rezervarea e primul ei apel cu efect → la 5 minute după ULTIMA trimitere
// (ceasul browserului, ambele momente) nicio cerere a cheii nu mai poate crea rândul; un rând `rezervat` mai nou de 10 minute (creat_la al
// serverului față de ceasul browserului, cu marjă pentru diferența de ceas; serverul zice „necunoscut” după 5) e tratat ca încă în lucru.
export const PRAG_IN_DRUM_MS = 5 * 60 * 1000
export const PRAG_IN_LUCRU_MS = 10 * 60 * 1000
// coloanele citite din sud_impartiri (verificate în 20270128a: CREATE TABLE public.sud_impartiri); rezultatul (jsonb mare) NU se citește:
// părțile le face funcția edge pe aceeași cheie, fără plată
export const COLOANE_IMPARTIRI = 'cheie_idempotenta, proiect_id, tronson_id, fisier_path, fisier_sha256, stare, eroare_cod, cost_cunoscut, creat_la, incheiat_la'
const STARI_RAND = ['rezervat', 'gata', 'esuat']
const momentValid = v => typeof v === 'string' && Number.isFinite(Date.parse(v))

// granițele trimise: intervale [a, b] consecutive de la pagina 1 (forma lui parseazaParti), cel mult 40 (limita edge-ului)
function partiValide(p) {
  if (!Array.isArray(p) || p.length < 1 || p.length > 40) return false
  let urm = 1
  for (const x of p) {
    if (!Array.isArray(x) || x.length !== 2 || !Number.isSafeInteger(x[0]) || !Number.isSafeInteger(x[1]) || x[0] !== urm || x[1] < x[0] || x[1] > 999) return false
    urm = x[1] + 1
  }
  return true
}

function cerereTrimisaValida(x) {
  return esteObiect(x) && x.v === 2 && x.faza === 'trimisa' && typeof x.cheie === 'string' && RE_UUID.test(x.cheie)
    && Number.isSafeInteger(x.proiect_id) && x.proiect_id > 0 && Number.isSafeInteger(x.tronson_id) && x.tronson_id > 0
    && typeof x.sha === 'string' && RE_SHA.test(x.sha) && typeof x.path === 'string' && RE_UUID_CALE.test(x.path)
    && x.path.split('/')[0] === String(x.proiect_id) && x.path.split('/')[1] === String(x.tronson_id)
    && typeof x.ai === 'boolean' && (x.parti === null || partiValide(x.parti)) && momentValid(x.creat_la) && momentValid(x.trimis_la)
}

/**
 * Intrarea „cerere trimisă” (forma păstrată în browser); null dacă datele nu au forma așteptată. `creatLa` = prima trimitere a cheii,
 * `trimisLa` = trimiterea de acum (rescrisă înaintea fiecărei trimiteri; pragul „poate încă în drum” se socotește de la ea).
 */
export function cerereTrimisa({ cheie, proiectId, tronsonId, sha, path, ai, parti = null, creatLa, trimisLa = new Date().toISOString() }) {
  const x = { v: 2, faza: 'trimisa', cheie, proiect_id: proiectId, tronson_id: tronsonId, sha, path, ai, parti: parti ?? null,
    creat_la: creatLa ?? trimisLa, trimis_la: trimisLa }
  return cerereTrimisaValida(x) ? x : null
}

/** Scrie intrarea și o recitește; true doar dacă ce s-a citit e identic cu ce s-a scris (stocare lipsă / plină / refuzată = false). */
export function scrieCerereTrimisa(stocare, x) {
  if (!stocare || !cerereTrimisaValida(x)) return false
  const k = PREFIX_CERERE_IMPARTIRE + x.cheie, v = JSON.stringify(x)
  try { stocare.setItem(k, v); return stocare.getItem(k) === v } catch { return false }
}

/** Scoate intrarea cheii; true dacă după ștergere nu mai există. */
export function stergeCerereTrimisa(stocare, cheie) {
  if (!stocare) return false
  try { stocare.removeItem(PREFIX_CERERE_IMPARTIRE + cheie); return stocare.getItem(PREFIX_CERERE_IMPARTIRE + cheie) === null } catch { return false }
}

/**
 * Cererile trimise ale PDF-ului ales (proiect + tronson + amprentă), cele mai noi întâi; intrările stricate / cu altă formă (ex. `v:1`) =
 * `necunoscute` (L12, r7 P1-2: blochează o cheie nouă, nu se sar), eroarea de citire a stocării = { eroare } (L18: nu „nimic trimis”).
 * @returns {{intrari: object[], invalide: number, necunoscute: string[], eroare: string|null}}
 */
export function cereriTrimise(stocare, { proiectId, tronsonId, sha }) {
  return citesteRegistru(stocare, PREFIX_CERERE_IMPARTIRE, cerereTrimisaValida, { proiectId, tronsonId, sha })
}

/**
 * Ce se face cu intrarea „trimisa” după un răspuns (r6, L05). Rezultatul `ok` NU o mai scoate (r5 P1-2): intrarea iese abia la înregistrarea
 * buletinelor sau la renunțarea omului.
 *  * 'sterge'   — nicio trimitere pe cheie n-a cerut AI (`ai` false): pe cheie nu se poate plăti nimic (funcția edge rezervă doar cu AI);
 *  * 'verifica' — răspunsul dovedește că ACEASTĂ trimitere n-a consumat nimic (cheiaDupaRaspuns = null) → se citește rândul cheii din
 *                 sud_impartiri (gratuit) și decide dupaVerificare (absent / eșuat = iese; altfel rămâne);
 *  * 'pastreaza' — orice altceva: succes, rețea / 5xx / în curs / necunoscută / eșuată cu cost / nesalvat.
 * @param {{ai?: boolean, atinsa?: boolean}} cer  cererea din panou; `ai` = vreo trimitere pe cheie a cerut AI, `atinsa` = cheia mai fusese trimisă
 */
export function decizieCerereTrimisa(cer, r) {
  if (!cer) return 'pastreaza'
  if (cer.ai !== true) return 'sterge'
  if (cheiaDupaRaspuns(cer, r) === null) return 'verifica'
  return 'pastreaza'
}

/**
 * După 'verifica': iese intrarea? Rândul `esuat` = cererea încheiată (o reluare pe cheie răspunde „eșuată”, fără plată) → da. Rândul absent →
 * da DOAR la prima trimitere a cheii (răspunsul ei a sosit, deci nicio altă trimitere a cheii nu mai e în drum); o cheie trimisă și înainte
 * poate avea o trimitere încă în drum care să rezerve mai târziu → rămâne (iese la „împărțire nouă”, după PRAG_IN_DRUM_MS). Citirea picată
 * (`stare` null) / rezervat / gata = rămâne (L18).
 */
export function dupaVerificare(stare, { primaTrimitere = false } = {}) {
  if (stare === 'esuat') return 'sterge'
  if (stare === 'absent' && primaTrimitere === true) return 'sterge'
  return 'pastreaza'
}

/**
 * Rândurile citite din sud_impartiri pentru cheile intrărilor → { eroare } sau { stari: Map(cheie → { stare: rezervat|gata|esuat|absent,
 * rand }) }. Eroarea de citire (rețea, RLS, tabel lipsă) = necunoscut (L05 / L18), NU „absent”. Un rând care nu e al cererii (altă cale /
 * amprentă / proiect / tronson), cu altă stare decât cele trei, fără creat_la sau dublat = eroare, nu se folosește parțial (L12).
 */
export function stariImpartiri({ data = null, error = null } = {}, intrari = []) {
  if (error) return { eroare: txt(error.message || error.code || 'eroare la citire') || 'eroare la citire', stari: null }
  if (!Array.isArray(data)) return { eroare: 'răspunsul serverului nu are forma așteptată', stari: null }
  const dupaCheie = new Map(intrari.map(x => [String(x.cheie).toLowerCase(), x]))
  const randuri = new Map()
  for (const r of data) {
    const k = esteObiect(r) && typeof r.cheie_idempotenta === 'string' ? r.cheie_idempotenta.toLowerCase() : null
    const x = k ? dupaCheie.get(k) : null
    if (!x || randuri.has(k)) return { eroare: 'serverul a întors un rând neașteptat', stari: null }
    if (Number(r.proiect_id) !== x.proiect_id || Number(r.tronson_id) !== x.tronson_id || r.fisier_path !== x.path || r.fisier_sha256 !== x.sha) {
      return { eroare: 'cererea de pe server e legată de alt fișier (cheie folosită pentru altă cerere)', stari: null }
    }
    if (!STARI_RAND.includes(r.stare) || !momentValid(r.creat_la)) return { eroare: 'rândul serverului nu are forma așteptată', stari: null }
    randuri.set(k, r)
  }
  const stari = new Map()
  for (const [k, x] of dupaCheie) { const r = randuri.get(k) || null; stari.set(x.cheie, { stare: r ? r.stare : 'absent', rand: r }) }
  return { eroare: null, stari }
}

const proaspat = (moment, acum, prag) => { const t = Date.parse(moment); return !Number.isFinite(t) || acum - t < prag }

/**
 * Starea de reconciliere a PDF-ului ales, din intrările lui (cele mai noi întâi) și stările citite → { tip, intrare }:
 *  in_lucru (vreun rând rezervat proaspăt: nicio cerere, se așteaptă) > gata (rezultatul se preia pe cheie, fără plată) > necunoscuta
 *  (rezervat vechi: costul ei e necunoscut) > absent (nimic automat: omul apasă explicit, aceeași cheie) > esuat (o împărțire nouă e permisă).
 *  Intrările fără AI și fără rând nu contează (pe ele nu se plătește nimic). null = nimic de reconciliat.
 */
export function decizieReconciliere(intrari, stari, { acum = Date.now() } = {}) {
  const cu = intrari.map(x => ({ x, s: stari.get(x.cheie) })).filter(o => o.s && !(o.s.stare === 'absent' && o.x.ai !== true))
  const prima = f => cu.find(f)
  let o = prima(({ s }) => s.stare === 'rezervat' && proaspat(s.rand.creat_la, acum, PRAG_IN_LUCRU_MS))
  if (o) return { tip: 'in_lucru', intrare: o.x, rand: o.s.rand }
  if ((o = prima(({ s }) => s.stare === 'gata'))) return { tip: 'gata', intrare: o.x, rand: o.s.rand }
  if ((o = prima(({ s }) => s.stare === 'rezervat'))) return { tip: 'necunoscuta', intrare: o.x, rand: o.s.rand }
  if ((o = prima(({ s }) => s.stare === 'absent'))) return { tip: 'absent', intrare: o.x, rand: null }
  if ((o = prima(({ s }) => s.stare === 'esuat'))) return { tip: 'esuat', intrare: o.x, rand: o.s.rand }
  return null
}

/**
 * „Pornește o împărțire nouă” (r6 P1-3): poate ieși intrarea cheii vechi?
 *  'sterge'               — rândul eșuat; sau absent CERT: fără AI pe cheie, ori ultima trimitere e mai veche de PRAG_IN_DRUM_MS și nicio
 *                           trimitere a cheii nu e în drum în acest tab;
 *  'confirma_gata'        — rezultat plătit, buletinele neînregistrate: iese doar dacă omul renunță explicit (o împărțire nouă plătește din nou);
 *  'confirma_necunoscuta' — rezervat vechi (funcția edge s-a oprit fără să închidă cererea, costul necunoscut): doar renunțarea explicită;
 *  'in_lucru'             — rezervat proaspăt: nu (se așteaptă);
 *  'poate_in_drum'        — absent, dar o trimitere a cheii poate încă rezerva: nu (se reverifică peste câteva minute).
 */
export function stergereLaImpartireNoua(intrare, stare, { acum = Date.now(), inDrum = false } = {}) {
  const s = stare?.stare
  if (s === 'esuat') return 'sterge'
  if (s === 'gata') return 'confirma_gata'
  if (s === 'rezervat') return proaspat(stare.rand?.creat_la, acum, PRAG_IN_LUCRU_MS) ? 'in_lucru' : 'confirma_necunoscuta'
  if (s === 'absent' && !inDrum && (intrare?.ai !== true || !proaspat(intrare?.trimis_la, acum, PRAG_IN_DRUM_MS))) return 'sterge'
  return 'poate_in_drum'
}

// O SINGURĂ listă (L19): copia lui MOTIVE_BLOCANTE din supabase/functions/izo-ndt-citeste/antet.ts; paritatea e în cazuri_antet.json.
// Paginile aceluiași buletin se contrazic → garda BLOCHEAZĂ (deblocare doar MP / owner, cu motiv), oricât ar părea de citit restul.
export const MOTIVE_BLOCANTE = ['numar_raport_diferit_de_anexa', 'numar_raport_ambiguu', 'numar_contradictoriu', 'metoda_contradictorie']

const ETICHETA_MOTIV = {
  metoda_contradictorie: 'paginile spun metode diferite',
  metoda_necitita: 'metoda nu s-a putut citi',
  numar_contradictoriu: 'paginile au numere diferite',
  numar_necitit: 'numărul nu s-a putut citi',
  data_contradictorie: 'paginile au date diferite',
  data_necitita: 'data nu s-a putut citi',
  numar_raport_diferit_de_anexa: 'numărul de pe raport diferă de cel de pe anexă',
  numar_raport_ambiguu: 'pagina de raport are mai multe numere diferite',
  numar_raport_necitit: 'numărul de pe pagina de raport nu s-a putut citi (neverificat față de anexă)',
  pagini_anexa_incomplete: 'paginile anexei nu sunt complete (page a/b)',
  impartire_manuala: 'granițe date de mână',
}
/** Motivele unei propuneri → text pentru om. */
export function descrieMotiveImparte(motive) {
  return (motive || []).map(m => {
    if (ETICHETA_MOTIV[m]) return ETICHETA_MOTIV[m]
    const f = /^pagini_fara_text:(.+)$/.exec(m)
    return f ? `pagini fără text: ${f[1]}` : m
  })
}

/**
 * Garda la încărcare: valorile omului față de antetul citit al PDF-ului (sau al părții).
 * @returns {{nivel:'ok'|'avertisment'|'blocaj', mesaje:string[]}}
 *  blocaj = metoda SAU numărul diferă de ce s-a citit (L11: compară doar valorile citite, pe forma canonică a numărului);
 *  avertisment = antet necitit / citit doar parțial / data diferită; ok = totul citit și egal.
 */
export function gardaAntet({ metoda, numar, data } = {}, propunere = null) {
  const mesaje = []
  // PDF-ul se contrazice singur (ex. raportul PM 331 + anexa 332): BLOCAJ cu motivul explicit, înaintea oricărei comparații cu ce a scris omul
  const contrad = (propunere?.motive || []).filter(m => MOTIVE_BLOCANTE.includes(m))
  if (propunere && (propunere.incredere === 'scazuta' || contrad.length)) {
    const motive = contrad.length ? descrieMotiveImparte(contrad).join('; ') : 'paginile se contrazic'
    return { nivel: 'blocaj', mesaje: [`PDF-ul se contrazice: ${motive} (antet: ${propunere.metoda_citita || '?'} ${txt(propunere.numar_citit) || '?'}). Verifică pe PDF care e corect.`] }
  }
  if (!propunere || propunere.incredere === 'necitit' || (!propunere.metoda_citita && !canonNumar(propunere.numar_citit))) {
    return { nivel: 'avertisment', mesaje: ['Antetul PDF-ului nu s-a putut citi: verifică singur pe PDF metoda și numărul înainte de încărcare.'] }
  }
  const metCit = propunere.metoda_citita, nrCit = canonNumar(propunere.numar_citit)
  const met = txt(metoda) || null, nr = canonNumar(txt(numar))
  const difMet = !!(metCit && met && met !== metCit)
  const difNr = !!(nrCit && nr && nr !== nrCit)
  if (difMet || difNr) {
    mesaje.push(`În antet e ${metCit || '?'} ${txt(propunere.numar_citit) || '?'}, ai scris ${met || '?'} ${txt(numar) || '?'}.`)
    return { nivel: 'blocaj', mesaje }
  }
  if (!metCit) mesaje.push('Metoda nu s-a putut citi din antet: verifică-o pe PDF.')
  if (!nrCit) mesaje.push('Numărul nu s-a putut citi din antet: verifică-l pe PDF.')
  if ((propunere.motive || []).includes('numar_raport_necitit')) mesaje.push('Numărul de pe pagina de raport nu s-a putut citi: verifică pe PDF că raportul și anexa au același număr.')
  const d = typeof data === 'string' ? dataIso(data) : null
  if (propunere.data_citita && typeof d === 'string' && d !== propunere.data_citita) mesaje.push(`În antet data e ${dataRo(propunere.data_citita)}, ai scris ${dataRo(d)}: verifică.`)
  if (propunere.incredere === 'ai' && !mesaje.length) return { nivel: 'ok', mesaje: ['Antet citit cu AI (un singur cititor): verifică pe previzualizare.'] }
  return { nivel: mesaje.length ? 'avertisment' : 'ok', mesaje }
}

/**
 * Poate pleca înregistrarea? blocaj → doar cu deblocarea MP / owner (bifă + motiv ≥ 3 caractere); avertisment → cu bifa „am verificat pe PDF”.
 * @returns {{ok:boolean, eroare:string|null}}
 */
export function poateInregistra(garda, { poateDebloca = false, deblocat = false, motiv = '', verificat = false } = {}) {
  if (!garda) return { ok: false, eroare: 'Antetul nu e verificat încă.' }
  if (garda.nivel === 'blocaj') {
    if (!poateDebloca) return { ok: false, eroare: 'Metoda / numărul nu corespund antetului (sau PDF-ul se contrazice). Corectează-le; doar managerul de proiect sau owner-ul pot încărca oricum, cu motiv.' }
    if (!deblocat) return { ok: false, eroare: 'Metoda / numărul nu corespund antetului (sau PDF-ul se contrazice). Corectează-le sau bifează „încarc oricum” și scrie motivul.' }
    const m = txt(motiv)
    if (m.length < 3) return { ok: false, eroare: 'Motivul deblocării e obligatoriu (cel puțin 3 caractere).' }
    if (m.length > 500) return { ok: false, eroare: 'Motivul deblocării are peste 500 de caractere.' }
    return { ok: true, eroare: null }
  }
  if (garda.nivel === 'avertisment' && !verificat) return { ok: false, eroare: 'Bifează „am verificat pe PDF” ca să încarci.' }
  return { ok: true, eroare: null }
}

/**
 * Parametrul p_citiri al lui fn_sud_buletin_incarca: urma gărzii (ce s-a citit, ce a scris omul, deblocarea) — fără migrare; formatul
 * propriu nu e confundat cu citirea locală a importului (citireLocalaDinServer îl ignoră). null = garda n-a rulat (funcția nepublicată).
 */
export function citiriGarda({ propunere, garda, valori, deblocare = null, verificat = false, sursa = null, citire = null }) {
  if (!garda) return null
  return {
    format: FORMAT_GARDA, versiune: 1,
    antet_citit: propunere ? { metoda: propunere.metoda_citita, numar: propunere.numar_citit, data: propunere.data_citita, incredere: propunere.incredere,
      sursa_citirii: citire, pagini: propunere.pagini, motive: propunere.motive } : null,
    introdus: { metoda: valori?.metoda ?? null, numar: valori?.numar ?? null, data: valori?.data ?? null },
    garda: { nivel: garda.nivel, mesaje: garda.mesaje, verificat_pe_pdf: garda.nivel === 'avertisment' ? verificat === true : null,
      deblocata: garda.nivel === 'blocaj', motiv_deblocare: garda.nivel === 'blocaj' ? txt(deblocare?.motiv) : null },
    impartire: propunere && !propunere.intreg && sursa ? { sursa_sha256: sursa.sha256, sursa_nume: sursa.nume ?? null, pagini: propunere.pagini } : null,
  }
}

/** „1-3, 4-6” (sau „1-3; 4 - 6”, „7” = o pagină) → [[1,3],[4,6]] care acoperă exact 1..n în ordine; altfel { eroare }. */
export function parseazaParti(text, n) {
  const bucati = txt(text).split(/[,;]/).map(s => s.trim()).filter(Boolean)
  if (!bucati.length) return { eroare: 'Scrie paginile fiecărui buletin, de exemplu „1-3, 4-6”.' }
  const parti = []
  for (const b of bucati) {
    const m = /^(\d{1,3})(?:\s*-\s*(\d{1,3}))?$/.exec(b)
    if (!m) return { eroare: `„${b}” nu e un interval de pagini (de exemplu 1-3).` }
    parti.push([Number(m[1]), Number(m[2] ?? m[1])])
  }
  let urm = 1
  for (const [a, b] of parti) {
    if (a !== urm || b < a) return { eroare: `Intervalele trebuie să fie consecutive, de la pagina 1 (la „${a}-${b}” mă așteptam să înceapă cu ${urm}).` }
    urm = b + 1
  }
  if (Number.isInteger(n) && urm !== n + 1) return { eroare: `Intervalele trebuie să acopere toate cele ${n} pagini (acum se opresc la ${urm - 1}).` }
  return { parti }
}

/** Valorile precompletate ale unei propuneri (omul le confirmă / corectează). */
export function valoriDinPropunere(p) {
  return { metoda: p?.metoda_citita || '', numar: txt(p?.numar_citit), data: p?.data_citita ? dataRo(p.data_citita) : '', firma: '', forteazaMotiv: '' }
}

/** Numele fișierului unei părți (≤ 300 caractere, limita fn_sud_buletin_incarca). */
export function numeParte(numeSursa, pagini) {
  const interval = pagini.length > 1 ? `${pagini[0]}-${pagini[pagini.length - 1]}` : `${pagini[0]}`
  const baza = txt(numeSursa).replace(/\.pdf$/i, '') || 'buletin'
  const nume = `${baza} - pag ${interval}.pdf`
  return nume.length <= 300 ? nume : `buletin - pag ${interval}.pdf`
}
