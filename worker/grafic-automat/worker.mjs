// Workerul graficului automat (spec §8.2), o cerere preluată: intrări → verificări DETERMINISTE fără cost (cantități validate, data OI, documente cu text) →
// generatorul AI (generator.mjs) → motorul determinist din etapa 1 (src/graficMotor, NEMODIFICAT) + verificarea surselor duratelor față de intrări → rezultatul
// în BD (ofertare_grafic_w_rezultat, cu amprenta intrărilor citite: BD salvează doar dacă sursele n-au schimbat între timp, L03).
// Etapa 3 (verificarea Paw) NU e aici: o versiune care trece motorul lasă cererea în „verifica”.
// Ce scrie: DOAR prin RPC-urile cererii preluate (CAS pe tokenul preluării). Ce citește: DOAR intrările licitației cererii. Nu trimite nimic nimănui.
// Erorile (L05): RPC necunoscut → același apel idempotent reluat (cuReluare); preluare pierdută (PT409) → abandon, nimic scris peste altă preluare.
import { existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { calculeazaGrafic, VERSIUNE_MOTOR } from '../../src/graficMotor/index.js'
import { genereaza, EroareGenerator, VERSIUNE_PROMPT } from './generator.mjs'
import { EroareRpc, cuReluare } from './rpc.mjs'
import { PLAFON_CERERE_USD } from './cost.mjs'

const sha256 = t => createHash('sha256').update(String(t ?? ''), 'utf8').digest('hex')
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/
// o dată care nu există (2027-13-01, 2027-02-30) = false, nu excepție
export const dataValida = x => {
  if (typeof x !== 'string' || !RE_DATA.test(x)) return false
  const d = new Date(x + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === x
}
// cheile citite DIRECT de worker și tipul lor (aceeași regulă în BD: w_rezultat / ofertare_grafic_raspunde și în schema.mjs, L19)
// gramatica (runda 2 P2-4): familia „parametru.data_oi…” = EXACT parametru.data_oi; familia „parametru.echipe. / parametru.utilaje.” = EXACT un tip
// [a-z0-9_-]{1,60}; orice altă cheie din familie = incompatibilă (spusă), niciodată ignorată
export const RE_PARAMETRU_NUMAR = /^parametru\.(echipe|utilaje)\.([a-z0-9_-]{1,60})$/
export const eFamilieParametru = k => /^parametru\.data_oi/.test(k) || /^parametru\.(echipe|utilaje)\./.test(k)
const intregEchipe = v => Number.isInteger(v) && v >= 0 && v <= 1000

// Parametrii efectivi = grafic_parametri.parametri + răspunsurile omului la cheile „parametru.*” citite direct de motor (promptul le numește exact):
//   parametru.data_oi (dată), parametru.echipe.<tip> și parametru.utilaje.<tip> (întreg 0–1000). Răspunsul (mai nou) are prioritate.
//   Un răspuns la aceste chei care nu respectă contractul NU se ignoră tăcut: intră în `incompatibile` (L18), iar workerul închide cererea cu motivul.
export function parametriEfectivi(parametri, intrebari) {
  const p = parametri && typeof parametri === 'object' && !Array.isArray(parametri) ? structuredClone(parametri) : {}
  const incompatibile = []
  for (const q of intrebari || []) {
    if (q?.stare !== 'raspunsa' || typeof q.cheie !== 'string' || !eFamilieParametru(q.cheie)) continue
    const v = q.raspuns?.valoare, m = RE_PARAMETRU_NUMAR.exec(q.cheie)
    if (q.cheie === 'parametru.data_oi') {
      if (q.tip_raspuns === 'data' && dataValida(v)) p.data_oi = v
      else incompatibile.push(q.cheie)
    } else if (m && q.tip_raspuns === 'numar' && intregEchipe(v)) p[m[1]] = { ...(p[m[1]] && typeof p[m[1]] === 'object' ? p[m[1]] : {}), [m[2]]: v }
    else incompatibile.push(q.cheie)   // din familie, dar cheia / tipul / valoarea nu pot fi aplicate = spus, nu ignorat
  }
  Object.defineProperty(p, 'incompatibile', { value: incompatibile, enumerable: false })
  return p
}

// Întrebările fără AI (nimic nu se cheltuie când lipsesc datele de bază): cheile pe iterație acolo unde răspunsul e „am făcut” (nu o valoare)
export function intrebariDeterministe(intrari, p) {
  const it = intrari?.cerere?.iteratie, q = []
  if (!Array.isArray(intrari?.articole) || !intrari.articole.length)
    q.push({ cheie: `cantitati.validate.${it}`, ce_lipseste: 'Nu există cantități validate pentru această licitație.',
      de_ce: 'Graficul se face pe articolele de deviz validate (cel puțin o activitate pe articol, regula C3); fără ele nu se pornește generatorul. Validați cantitățile, apoi răspundeți și reluați.',
      tip_raspuns: 'text', unde_se_salveaza: 'cantitati', blocanta: true })
  if (!dataValida(p?.data_oi))
    q.push({ cheie: 'parametru.data_oi', ce_lipseste: 'Data presupusă a ordinului de începere (OI).', de_ce: 'Calendarul graficului (zile lucrătoare, sărbători) pornește de la ea.',
      tip_raspuns: 'data', unde_se_salveaza: 'parametru', blocanta: true })
  if (!Array.isArray(intrari?.documente) || !intrari.documente.some(d => Number(d?.lungime) > 0))
    q.push({ cheie: `documente.text.${it}`, ce_lipseste: 'Niciun document al licitației nu are text extras.',
      de_ce: 'Generatorul citește cerințele de prezentare și succesiunea din documente (fișa de date, caietul de sarcini, PCC). Încărcați / citiți documentele, apoi răspundeți și reluați.',
      tip_raspuns: 'text', unde_se_salveaza: 'cerinta', blocanta: true })
  return q
}

// Valoarea de la o cale „a.b.c” din parametri (null dacă lipsește)
const laCale = (o, cale) => cale.split('.').reduce((x, k) => (x && typeof x === 'object' && Object.hasOwn(x, k) ? x[k] : undefined), o) ?? null
const umNorm = u => String(u ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[\s.]/g, '')

// Sursele duratelor și ale motivelor de legătură, verificate față de INTRĂRI (L11 / L21: o etichetă de sursă nu dovedește existența ei):
//   norma:<cod> = normă VALIDATĂ din intrări; raspuns:<id> = întrebare RĂSPUNSĂ a acestei cereri; parametru:<cale> = valoare prezentă în parametrii efectivi;
//   document:<id>[#p<n>] = document AL licitației, cu text. Pentru normă se verifică și calculul: pe fiecare articol, activitățile lui cu aceeași normă
//   trebuie să acopere cantitatea (Σ durată × producția pe zi ≥ cantitate; o echipă pe activitate, ca motorul), când unitatea normei = unitatea articolului;
//   altfel avertisment „neverificabil”, spus explicit. PRESUPUS e regula motorului (nu se repetă aici).
export function verificaSurse({ iesire, intrari, p }) {
  const pr = [], err = (cod, mesaj, x = {}) => pr.push({ cod, gravitate: 'eroare', mesaj, ...x }), av = (cod, mesaj, x = {}) => pr.push({ cod, gravitate: 'avertisment', mesaj, ...x })
  const norme = new Map((intrari.norme || []).map(n => [String(n.cod), n]))
  const raspunse = new Set((intrari.intrebari || []).filter(q => q.stare === 'raspunsa').map(q => Number(q.id)))
  const documente = new Map((intrari.documente || []).map(d => [Number(d.id), d]))
  const articole = new Map((intrari.articole || []).map(a => [String(a.cod).trim().toUpperCase(), a]))
  const verificaReferinta = (sursa, unde, cod) => {
    const m = /^(norma|document|raspuns|parametru):\s*(\S.*)$/.exec(String(sursa ?? '').trim())
    if (!m) return null
    const [, fel, v] = m
    if (fel === 'norma' && !norme.has(v)) err('SURSA_NORMA_INEXISTENTA', `${unde}: norma ${v} nu e printre normele VALIDATE ale intrărilor`, { activitate: cod })
    if (fel === 'raspuns' && !(/^\d+$/.test(v) && raspunse.has(Number(v)))) err('SURSA_RASPUNS_INEXISTENT', `${unde}: răspunsul ${v} nu e o întrebare răspunsă a acestei cereri`, { activitate: cod })
    if (fel === 'parametru' && laCale(p, v) === null) err('SURSA_PARAMETRU_INEXISTENT', `${unde}: parametrul ${v} nu există în parametrii licitației`, { activitate: cod })
    if (fel === 'document') {
      const d = /^(\d+)(#p\d+)?$/.exec(v)
      if (!d || !(Number(documente.get(Number(d[1]))?.lungime) > 0)) err('SURSA_DOCUMENT_INEXISTENT', `${unde}: documentul ${v} nu e un document cu text al licitației`, { activitate: cod })
    }
    return { fel, v }
  }
  const peArticol = new Map()
  for (const a of iesire.activitati || []) {
    if (a.rezumat === true) continue
    const s = verificaReferinta(a.sursa_durata, `${a.cod} (sursa duratei)`, a.cod)
    const art = Array.isArray(a.articole_deviz) && a.articole_deviz.length === 1 ? String(a.articole_deviz[0]).trim().toUpperCase() : null
    if (s?.fel === 'norma' && art && norme.has(s.v)) {
      if (!peArticol.has(art)) peArticol.set(art, [])
      peArticol.get(art).push({ a, norma: norme.get(s.v) })
    }
  }
  for (const l of iesire.legaturi || []) {
    const m = /\b(document|raspuns)\s*:\s*(\S+)/.exec(String(l.motiv ?? ''))
    if (m) verificaReferinta(`${m[1]}:${m[2].replace(/[.,;)]+$/, '')}`, `legătura ${l.de} → ${l.la} (motivul)`, l.la)
  }
  for (const [cod, lista] of peArticol) {
    const art = articole.get(cod)
    const cant = Number(art?.cantitate)
    const coduriNorme = new Set(lista.map(x => x.norma.cod))
    if (!art || !Number.isFinite(cant) || cant <= 0 || coduriNorme.size !== 1 || lista.some(x => umNorm(x.norma.um) !== umNorm(art.um) || !(Number(x.norma.productie_zi) > 0))) {
      av('DURATA_NEVERIFICABILA', `${cod}: durata din normă nu se poate verifica automat (unitate diferită, mai multe norme sau cantitate necunoscută)`, { articol: cod })
      continue
    }
    // O ECHIPĂ pe activitate (runda 2 P1-1): exact cum numără motorul capacitatea zilnică (verificari.js: fiecare activitate = 1 echipă din tip_echipa);
    // mai multe echipe pe un articol = mai multe activități, fiecare cu echipa ei, iar motorul verifică zilnic că nu depășesc capacitatea confirmată
    const acoperit = lista.reduce((s, x) => s + x.a.durata_zile_lucratoare * Number(x.norma.productie_zi), 0)
    if (acoperit + 1e-9 < cant)
      err('DURATA_SUB_NORMA', `${cod}: activitățile acoperă ${acoperit} ${art.um} la norma ${[...coduriNorme][0]} (o echipă pe activitate), dar cantitatea validată e ${cant} ${art.um}`, { articol: cod, activitati: lista.map(x => x.a.cod) })
  }
  return pr
}

// Rezultatul motorului + verificarea surselor → forma cerută de w_rezultat (tip „calculat” / „structural”); motorul nu e modificat (C4)
export function rezultatMotor({ iesire, intrari, p, model, gen }) {
  const termen = p.termen ?? (iesire.termen ? { tip: iesire.termen.tip, valoare: iesire.termen.valoare, ...(iesire.termen.numara_ziua_start === undefined ? {} : { numara_ziua_start: iesire.termen.numara_ziua_start }) } : null)
  const sursaTermen = p.termen ? 'parametri' : (iesire.termen?.sursa ?? null)
  let rez
  try {
    rez = calculeazaGrafic({ activitati: iesire.activitati, legaturi: iesire.legaturi || [], data_start: p.data_oi, mod: intrari.cerere.mod, termen,
      articole_validate: intrari.articole.map(a => ({ cod: a.cod })),
      parametri: { calendar: p.calendar, echipe: p.echipe, capacitate_subcontractanti: p.capacitate_subcontractanti, utilaje: p.utilaje,
        executant_propriu: p.executant_propriu, subcontractanti: p.subcontractanti } })
  } catch (e) {
    rez = { calculat: false, trece_verificarile: false, poate_fi_go: false, probleme: [{ cod: 'INTRARE_INVALIDA', gravitate: 'eroare', mesaj: String(e?.message || e).slice(0, 500) }] }
  }
  const probleme = [...(rez.probleme || []), ...verificaSurse({ iesire, intrari, p })]
  const erori = probleme.filter(x => x.gravitate === 'eroare')
  const trece = rez.calculat === true && rez.trece_verificarile === true && erori.length === 0
  const folosite = new Set((iesire.activitati || []).map(a => /^norma:\s*(\S+)$/.exec(String(a.sursa_durata ?? '').trim())?.[1]).filter(Boolean))
  const versiune = {
    activitati: rez.calculat ? rez.pozitii : iesire.activitati,
    poarta: { trece_verificarile: trece, poate_fi_go: trece && rez.poate_fi_go === true, probleme, termen: rez.termen ?? null,
      drum_critic: rez.drum_critic ?? null, capacitate: rez.capacitate ?? null, paw: null },
    // snapshot-ul: valorile EFECTIV folosite, cu proveniența lor (nu doar id-uri care se pot schimba după)
    snapshot: { versiune_motor: VERSIUNE_MOTOR, versiune_prompt: VERSIUNE_PROMPT, model, mod: intrari.cerere.mod, amprenta_intrari: intrari.amprenta ?? null,
      data_start: p.data_oi ?? null, termen, sursa_termen: sursaTermen, parametri: p, legaturi: iesire.legaturi || [], note: iesire.note || [],
      documente: (intrari.documente || []).map(d => ({ id: d.id, nume: d.nume, revizie: d.revizie ?? null, sha256: d.sha256, lungime: d.lungime })),
      articole: intrari.articole.map(a => ({ id: a.id, cod: a.cod, cod_articol: a.cod_articol ?? null, denumire: a.denumire, um: a.um, cantitate: a.cantitate })),
      norme_folosite: (intrari.norme || []).filter(n => folosite.has(String(n.cod))),
      raspunsuri: (intrari.intrebari || []).filter(q => q.stare === 'raspunsa').map(q => ({ id: q.id, cheie: q.cheie, raspuns: q.raspuns })),
      cerinte_neconfirmate: (intrari.cerinte || []).filter(c => c.stare === 'de_analizat').map(c => c.id),
      cost_generare_usd: gen.cost_usd, apeluri_ai: gen.apeluri },
    durata_zile: rez.calculat && Number.isInteger(rez.durata_zile_lucratoare) ? rez.durata_zile_lucratoare : null,
    nota: `${trece ? 'Trece verificările motorului' : 'Respins de motor'}: ${iesire.activitati.length} poziții, ${erori.length} erori.`,
  }
  // respins fără nicio eroare numită (n-ar trebui să se întâmple: motorul dă mereu motivul) = tot respins, cu motivul spus explicit (L18: necunoscut ≠ trece)
  let lista = erori.length ? erori : [{ cod: 'NECALCULAT', mesaj: 'motorul nu a calculat graficul și nu a numit motivul' }]
  // BD primește cel mult 500 de probleme: peste, ultima spune câte lipsesc (L12: trunchierea e marcată; lista întreagă rămâne în poarta versiunii)
  if (lista.length > 500) lista = [...lista.slice(0, 499), { cod: 'LISTA_TRUNCHIATA', mesaj: `încă ${lista.length - 499} probleme (lista întreagă: poarta versiunii)` }]
  const baza = { amprenta_intrari: intrari.amprenta }
  return trece ? { tip: 'calculat', ...baza, versiune }
    : { tip: 'structural', ...baza, versiune, probleme: lista.map(x => ({ cod: x.cod, mesaj: String(x.mesaj || '').slice(0, 500), ...(x.activitate ? { activitate: x.activitate } : {}) })) }
}

// Plafonul cererii ținut de worker (decizia owner-ului 09.12.2026, varianta A — fără migrare): înaintea fiecărei rezervări, costul cererii din w_preia
// (consumat + rezervat, cumulat peste pauze) + ce a consumat / ține rezervat ACEASTĂ preluare + apelul următor ≤ min(plafon_usd din BD, PLAFON_CERERE_USD).
// Ca în BD (w_deconteaza): o rezervare decontată se înlocuiește cu costul REAL (poate fi mai mic sau, dacă estimarea a greșit, mai mare); „necunoscut” = toată
// rezervarea socotită cost (L22); o rezervare sau o decontare al cărei răspuns e necunoscut rămâne socotită la maxim (partea sigură).
// Limita declarată: un singur apel nu poate costa peste rezervarea lui decât dacă ipotezele estimării (tokeni ≤ octeți + 4000, tariful din cost.mjs) cad;
// plafonul DUR rămâne cel al cheii în consola Anthropic (16 $ / lună). Valori lipsă / nenumerice din w_preia = refuz (L18), nu 0.
export function limitaCerere(cerere, plafonProgram = PLAFON_CERERE_USD) {
  const num = x => (x === null || x === undefined || x === '' ? NaN : Number(x))
  const cost = num(cerere?.cost_usd), rezervat = num(cerere?.rezervat_usd), plafonBd = num(cerere?.plafon_usd)
  const valid = [cost, rezervat, plafonBd].every(x => Number.isFinite(x) && x >= 0) && plafonBd > 0
  const plafon = valid ? Math.min(plafonBd, plafonProgram) : 0
  const deschise = new Map()   // cheie → suma rezervată, cât nu e decontată sigur
  let consumat = 0
  const tinut = () => [...deschise.values()].reduce((s, x) => s + x, 0)
  return {
    plafon,
    verifica(suma) {
      if (!valid) throw new EroareGenerator('plafon_cerere', 'costul cererii nu e cunoscut din preluare (cost / rezervat / plafon lipsă); niciun apel plătit')
      const total = cost + rezervat + consumat + tinut() + suma
      if (total > plafon + 1e-9) throw new EroareGenerator('plafon_cerere',
        `plafonul de cost al cererii (${plafon} $) ar fi depășit: consumat ${(cost + consumat).toFixed(4)} $, rezervat ${(rezervat + tinut()).toFixed(4)} $, apelul următor până la ${suma.toFixed(4)} $`)
    },
    rezervat(cheie, suma) { deschise.set(cheie, (deschise.get(cheie) ?? 0) + suma) },
    decontat(cheie, rezultat, costReal) {
      if (!deschise.has(cheie)) return                        // rezervare refuzată (decontare 0 a unei reluări) sau necunoscută aici: nimic de mutat
      const suma = deschise.get(cheie); deschise.delete(cheie)
      const c = Number(costReal)
      consumat += rezultat === 'decontat' && costReal !== null && costReal !== undefined && Number.isFinite(c) && c >= 0 ? c : suma
    },
  }
}

// Oprirea de urgență observată ÎN TIMPUL rulării (review adversarial P1-4, 09.12.2026): fișierul OPRIT e verificat înaintea fiecărei preluări
// (main.mjs) și înaintea FIECĂREI rezervări (plata.rezerva de mai jos). Fără cale = fără verificare (rulare manuală). Un apel deja trimis la API
// nu se poate opri: el se termină și se decontează normal; apelul următor nu mai pleacă, iar cererea se închide cu „eroare” (oprire manuală),
// fără regenerare plătită la repornire.
export function semnalOprire(fisier, exista = existsSync) {
  if (!fisier) return () => false
  return () => { try { return exista(fisier) } catch { return true } }   // nu se poate verifica = oprit (L18)
}

// Codul de ieșire al unei cereri procesate (main.mjs, P2-8): 3 = oprită prin OPRIT, 1 = eșec (rezultat „eroare”, inclusiv când BD închisese deja
// cererea și salvarea a dat PT409), 0 = altfel (întrebări, versiune salvată, cerere oprită din ERP fără eșec).
export function codIesireCerere(r) {
  if (r?.motiv === 'oprit_manual') return 3
  if (r?.tip === 'eroare' || r?.stare === 'eroare') return 1
  return 0
}

// proceseazaCerere({ coada, cerere, model, apiKey, fetch, reluare, jurnal, oprit }) → { stare } (pentru jurnal); nu aruncă pentru erorile de business
export async function proceseazaCerere({ coada, cerere, model, apiKey, fetch: f, reluare = {}, jurnal = () => {}, genereazaFn = genereaza, oprit = () => false }) {
  const { id, preluare } = cerere
  const r = fn => cuReluare(fn, reluare)
  // Rezultatul: același conținut reluat pe eroare necunoscută (idempotent în BD pe tokenul preluării). Refuzuri certe: PT409 = preluarea pierdută (nimic scris);
  // 23505 = numărul versiunii luat între timp de ecranul vechi (o singură reîncercare, BD recalculează max + 1); 22023 / 23514 = forma refuzată de BD → cererea
  // se închide cu „eroare” (altfel preluarea ar expira și cererea s-ar relua = încă un apel plătit, în buclă).
  const incheie = async (rezultat, adancime = 0) => {
    // OPRIT înaintea salvării (review r1 P1-2): un rezultat care ar putea repune cererea în coadă (structural, surse schimbate) sau ar continua fluxul
    // NU se salvează; cererea se închide cu „eroare” (terminal), deci repornirea nu regenerează plătit. Fereastra rămasă (declarată): OPRIT apărut între
    // această verificare și COMMIT-ul RPC-ului de salvare — include așteptarea lock-urilor și reluările RPC, deci nu e garantat scurtă.
    if (rezultat.tip !== 'eroare' && oprit()) {
      jurnal(`cererea ${id}: OPRIT înaintea salvării; rezultatul „${rezultat.tip}” nu se salvează`)
      rezultat = { tip: 'eroare', motiv: 'oprit_manual', nota: `Oprire de urgență (fișierul OPRIT): rezultatul generat („${rezultat.tip}”) nu s-a salvat; cererea se închide fără reluare automată.` }
    }
    const motiv = rezultat.motiv
    if (motiv !== undefined) { rezultat = { ...rezultat }; delete rezultat.motiv }   // motivul e doar pentru jurnal / codul de ieșire, nu pentru BD
    try {
      const x = await r(() => coada.rezultat(id, preluare, rezultat))
      // sursele s-au schimbat între citire și salvare: BD n-a salvat nimic și a pus cererea înapoi în coadă (se reia cu datele noi)
      if (x?.ok === false) { jurnal(`cererea ${id}: ${rezultat.tip} nesalvat (${x.motiv}) → ${x.stare}`); return { stare: x.stare, tip: rezultat.tip, motiv: x.motiv } }
      jurnal(`cererea ${id}: ${rezultat.tip} → ${x?.stare}`); return { stare: x?.stare, tip: rezultat.tip, ...(motiv ? { motiv } : {}) }
    }
    catch (e) {
      if (!(e instanceof EroareRpc) || e.tip !== 'refuz') throw e
      // review r2: clasificarea rezultatului se PĂSTREAZĂ (ex. cost necunoscut: w_deconteaza a închis deja cererea cu eroare, deci salvarea dă PT409);
      // fără tip / motiv, main.mjs ar ieși cu 0 și lansatorul ar scrie „ok” pentru un eșec
      if (e.cod === 'PT409') { jurnal(`cererea ${id}: preluarea nu mai e valabilă (oprită / închisă în BD); nimic scris`); return { stare: 'preluare_pierduta', tip: rezultat.tip, ...(motiv ? { motiv } : {}) } }
      if (e.cod === '23505' && adancime === 0) return incheie(rezultat, 1)
      if ((e.cod === '22023' || e.cod === '23514') && rezultat.tip !== 'eroare' && adancime === 0)
        return incheie({ tip: 'eroare', nota: `BD a refuzat rezultatul „${rezultat.tip}” (${e.cod}): ${e.message}`.slice(0, 1000) }, 1)
      throw e
    }
  }
  try {
    const intrari = await r(() => coada.intrari(id, preluare))
    const p = parametriEfectivi(intrari.parametri, intrari.intrebari)
    // L18: un răspuns la o cheie citită direct, în afara contractului, nu se ignoră tăcut
    if (p.incompatibile.length) return await incheie({ tip: 'eroare', nota: `Răspunsuri care nu respectă contractul parametrilor (${p.incompatibile.join(', ')}); cererea se închide.`.slice(0, 1000) })
    // identitatea articolelor (ART-<id>, din BD) trebuie să fie unică: altfel C3 ar număra două articole ca unul
    const coduri = (intrari.articole || []).map(a => String(a.cod).trim().toUpperCase())
    if (new Set(coduri).size !== coduri.length) return await incheie({ tip: 'eroare', nota: 'Identitatea articolelor de deviz nu e unică în intrări; cererea se închide.' })
    const det = intrebariDeterministe(intrari, p)
    if (det.length) return await incheie({ tip: 'intrebari', origine: 'worker', amprenta_intrari: intrari.amprenta, intrebari: det })
    const shaAsteptat = new Map((intrari.documente || []).map(d => [Number(d.id), d.sha256]))
    const cache = new Map()
    const citesteDocument = async docId => {
      if (cache.has(docId)) return cache.get(docId)
      const d = await r(() => coada.document(id, preluare, docId))
      // L03: documentul citit acum e EXACT cel din intrări (sha256), altfel graficul s-ar face pe alt text decât cel înghețat în snapshot
      if (!d || d.sha256 !== shaAsteptat.get(docId) || sha256(d.text ?? '') !== d.sha256) throw new EroareGenerator('document_schimbat', `documentul ${docId} s-a schimbat în timpul generării`)
      cache.set(docId, d.text ?? '')
      return d.text ?? ''
    }
    const limita = limitaCerere(cerere)
    const plata = {
      // plafonul programului ÎNAINTEA rezervării din BD (limitaCerere)
      rezerva: async (cheie, suma, m) => {
        if (oprit()) throw new EroareGenerator('oprit_manual', 'oprire de urgență (fișierul OPRIT): niciun apel AI nou; cererea se închide')
        limita.verifica(suma)
        try { const rz = await r(() => coada.rezerva(id, preluare, cheie, suma, m)); if (rz?.ok) limita.rezervat(cheie, suma); return rz }
        catch (e) { limita.rezervat(cheie, suma); throw e }   // răspuns necunoscut: rezervarea poate exista în BD → socotită
      },
      // după decontarea confirmată, rezervarea e înlocuită cu costul real (sau cu ea însăși la „necunoscut”); decontarea eșuată o lasă socotită la maxim
      deconteaza: async (cheie, rez, cost, tin, tout) => {
        const x = await r(() => coada.deconteaza(id, cheie, rez, cost ?? null, tin ?? null, tout ?? null))
        limita.decontat(cheie, rez, cost)
        return x
      },
      semnal: () => r(() => coada.semnal(id, preluare, 'genereaza')),
      oprit,   // reverificat de generator după rezervarea confirmată, chiar înaintea HTTP
    }
    let gen
    try {
      gen = await genereazaFn({ intrari, parametriEfectivi: p, model, apiKey, fetch: f, plata, citesteDocument, jurnal: m => jurnal(`cererea ${id}: ${m}`) })
    } catch (e) {
      if (!(e instanceof EroareGenerator)) throw e
      // costul necunoscut / rezervarea refuzată: BD a închis deja cererea → rezultatul întoarce PT409 (tolerat); altfel cererea se închide cu eroare
      return await incheie({ tip: 'eroare', motiv: e.motiv, nota: `Generatorul nu a predat un rezultat valid (${e.motiv}): ${e.message}`.slice(0, 1000) })
    }
    if (gen.iesire.tip === 'intrebari') return await incheie({ tip: 'intrebari', origine: 'generator', amprenta_intrari: intrari.amprenta, intrebari: gen.iesire.intrebari })
    await r(() => coada.semnal(id, preluare, 'calculeaza'))
    return await incheie(rezultatMotor({ iesire: gen.iesire, intrari, p, model, gen }))
  } catch (e) {
    if (e instanceof EroareRpc && e.tip === 'refuz' && e.cod === 'PT409') { jurnal(`cererea ${id}: preluarea nu mai e valabilă; abandon`); return { stare: 'preluare_pierduta' } }
    throw e
  }
}
