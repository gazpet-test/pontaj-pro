// Workerul graficului automat (spec §8.2), o cerere preluată: intrări → verificări DETERMINISTE fără cost (cantități validate, data OI, documente cu text) →
// generatorul AI (generator.mjs) → motorul determinist din etapa 1 (src/graficMotor, NEMODIFICAT) → rezultatul în BD (ofertare_grafic_w_rezultat).
// Etapa 3 (verificarea Paw) NU e aici: o versiune care trece motorul lasă cererea în „verifica”.
// Ce scrie: DOAR prin RPC-urile cererii preluate (CAS pe tokenul preluării). Ce citește: DOAR intrările licitației cererii. Nu trimite nimic nimănui.
// Erorile (L05): RPC necunoscut → același apel idempotent reluat (cuReluare); preluare pierdută (PT409) → abandon, nimic scris peste altă preluare.
import { createHash } from 'node:crypto'
import { calculeazaGrafic, VERSIUNE_MOTOR } from '../../src/graficMotor/index.js'
import { genereaza, EroareGenerator, VERSIUNE_PROMPT } from './generator.mjs'
import { EroareRpc, cuReluare } from './rpc.mjs'

const sha256 = t => createHash('sha256').update(String(t ?? ''), 'utf8').digest('hex')
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/
const dataValida = x => typeof x === 'string' && RE_DATA.test(x) && new Date(x + 'T00:00:00Z').toISOString().slice(0, 10) === x

// Parametrii efectivi = grafic_parametri.parametri + răspunsurile omului la cheile „parametru.*” citite direct de motor (promptul le numește exact):
//   parametru.data_oi (dată), parametru.echipe.<tip> și parametru.utilaje.<tip> (număr întreg ≥ 0). Răspunsul (mai nou) are prioritate.
export function parametriEfectivi(parametri, intrebari) {
  const p = parametri && typeof parametri === 'object' && !Array.isArray(parametri) ? structuredClone(parametri) : {}
  for (const q of intrebari || []) {
    if (q?.stare !== 'raspunsa' || typeof q.cheie !== 'string' || !q.cheie.startsWith('parametru.')) continue
    const v = q.raspuns?.valoare, parti = q.cheie.split('.').slice(1)
    if (parti.length === 1 && parti[0] === 'data_oi' && q.tip_raspuns === 'data' && dataValida(v)) p.data_oi = v
    else if (parti.length === 2 && (parti[0] === 'echipe' || parti[0] === 'utilaje') && q.tip_raspuns === 'numar' && Number.isInteger(v) && v >= 0)
      p[parti[0]] = { ...(p[parti[0]] && typeof p[parti[0]] === 'object' ? p[parti[0]] : {}), [parti[1]]: v }
  }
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

// Rezultatul motorului → forma cerută de w_rezultat (tip „calculat” / „structural”); motorul nu e modificat (C4)
export function rezultatMotor({ iesire, intrari, p, model, gen }) {
  const termen = p.termen ?? (iesire.termen ? { tip: iesire.termen.tip, valoare: iesire.termen.valoare, ...(iesire.termen.numara_ziua_start === undefined ? {} : { numara_ziua_start: iesire.termen.numara_ziua_start }) } : null)
  let rez
  try {
    rez = calculeazaGrafic({ activitati: iesire.activitati, legaturi: iesire.legaturi || [], data_start: p.data_oi, mod: intrari.cerere.mod, termen,
      articole_validate: intrari.articole.map(a => ({ cod: a.cod })),
      parametri: { calendar: p.calendar, echipe: p.echipe, capacitate_subcontractanti: p.capacitate_subcontractanti, utilaje: p.utilaje,
        executant_propriu: p.executant_propriu, subcontractanti: p.subcontractanti } })
  } catch (e) {
    rez = { calculat: false, trece_verificarile: false, poate_fi_go: false, probleme: [{ cod: 'INTRARE_INVALIDA', gravitate: 'eroare', mesaj: String(e?.message || e).slice(0, 500) }] }
  }
  const erori = (rez.probleme || []).filter(x => x.gravitate === 'eroare')
  const trece = rez.calculat === true && rez.trece_verificarile === true && erori.length === 0
  const versiune = {
    activitati: rez.calculat ? rez.pozitii : iesire.activitati,
    poarta: { trece_verificarile: trece, poate_fi_go: rez.poate_fi_go === true, probleme: rez.probleme || [], termen: rez.termen ?? null,
      drum_critic: rez.drum_critic ?? null, capacitate: rez.capacitate ?? null, paw: null },
    snapshot: { versiune_motor: VERSIUNE_MOTOR, versiune_prompt: VERSIUNE_PROMPT, model, mod: intrari.cerere.mod, data_start: p.data_oi ?? null, termen,
      parametri: p, legaturi: iesire.legaturi || [], note: iesire.note || [],
      documente: (intrari.documente || []).map(d => ({ id: d.id, sha256: d.sha256 })), articole: intrari.articole.map(a => a.cod),
      raspunsuri: (intrari.intrebari || []).filter(q => q.stare === 'raspunsa').map(q => q.id),
      cerinte_neconfirmate: (intrari.cerinte || []).filter(c => c.stare === 'de_analizat').map(c => c.id),
      cost_generare_usd: gen.cost_usd, apeluri_ai: gen.apeluri },
    durata_zile: rez.calculat && Number.isInteger(rez.durata_zile_lucratoare) ? rez.durata_zile_lucratoare : null,
    nota: `${trece ? 'Trece verificările motorului' : 'Respins de motor'}: ${iesire.activitati.length} poziții, ${erori.length} erori.`,
  }
  // respins fără nicio eroare numită (n-ar trebui să se întâmple: motorul dă mereu motivul) = tot respins, cu motivul spus explicit (L18: necunoscut ≠ trece)
  let lista = erori.length ? erori : [{ cod: 'NECALCULAT', mesaj: 'motorul nu a calculat graficul și nu a numit motivul' }]
  // BD primește cel mult 500 de probleme: peste, ultima spune câte lipsesc (L12: trunchierea e marcată; lista întreagă rămâne în poarta versiunii)
  if (lista.length > 500) lista = [...lista.slice(0, 499), { cod: 'LISTA_TRUNCHIATA', mesaj: `încă ${lista.length - 499} probleme (lista întreagă: poarta versiunii)` }]
  return trece ? { tip: 'calculat', versiune }
    : { tip: 'structural', versiune, probleme: lista.map(x => ({ cod: x.cod, mesaj: String(x.mesaj || '').slice(0, 500), ...(x.activitate ? { activitate: x.activitate } : {}) })) }
}

// proceseazaCerere({ coada, cerere, model, apiKey, fetch, reluare, jurnal }) → { stare } (pentru jurnal); nu aruncă pentru erorile de business
export async function proceseazaCerere({ coada, cerere, model, apiKey, fetch: f, reluare = {}, jurnal = () => {}, genereazaFn = genereaza }) {
  const { id, preluare } = cerere
  const r = fn => cuReluare(fn, reluare)
  // Rezultatul: același conținut reluat pe eroare necunoscută (idempotent în BD pe tokenul preluării). Refuzuri certe: PT409 = preluarea pierdută (nimic scris);
  // 23505 = numărul versiunii luat între timp de ecranul vechi (o singură reîncercare, BD recalculează max + 1); 22023 / 23514 = forma refuzată de BD → cererea
  // se închide cu „eroare” (altfel preluarea ar expira și cererea s-ar relua = încă un apel plătit, în buclă).
  const incheie = async (rezultat, adancime = 0) => {
    try { const x = await r(() => coada.rezultat(id, preluare, rezultat)); jurnal(`cererea ${id}: ${rezultat.tip} → ${x?.stare}`); return { stare: x?.stare, tip: rezultat.tip } }
    catch (e) {
      if (!(e instanceof EroareRpc) || e.tip !== 'refuz') throw e
      if (e.cod === 'PT409') { jurnal(`cererea ${id}: preluarea nu mai e valabilă (oprită / închisă în BD); nimic scris`); return { stare: 'preluare_pierduta' } }
      if (e.cod === '23505' && adancime === 0) return incheie(rezultat, 1)
      if ((e.cod === '22023' || e.cod === '23514') && rezultat.tip !== 'eroare' && adancime === 0)
        return incheie({ tip: 'eroare', nota: `BD a refuzat rezultatul „${rezultat.tip}” (${e.cod}): ${e.message}`.slice(0, 1000) }, 1)
      throw e
    }
  }
  try {
    const intrari = await r(() => coada.intrari(id, preluare))
    const p = parametriEfectivi(intrari.parametri, intrari.intrebari)
    const det = intrebariDeterministe(intrari, p)
    if (det.length) return await incheie({ tip: 'intrebari', origine: 'worker', intrebari: det })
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
    const plata = {
      rezerva: (cheie, suma, m) => r(() => coada.rezerva(id, preluare, cheie, suma, m)),
      deconteaza: (cheie, rez, cost, tin, tout) => r(() => coada.deconteaza(id, cheie, rez, cost ?? null, tin ?? null, tout ?? null)),
      semnal: () => r(() => coada.semnal(id, preluare, 'genereaza')),
    }
    let gen
    try {
      gen = await genereazaFn({ intrari, parametriEfectivi: p, model, apiKey, fetch: f, plata, citesteDocument })
    } catch (e) {
      if (!(e instanceof EroareGenerator)) throw e
      // costul necunoscut / rezervarea refuzată: BD a închis deja cererea → rezultatul întoarce PT409 (tolerat); altfel cererea se închide cu eroare
      return await incheie({ tip: 'eroare', nota: `Generatorul nu a predat un rezultat valid (${e.motiv}): ${e.message}`.slice(0, 1000) })
    }
    if (gen.iesire.tip === 'intrebari') return await incheie({ tip: 'intrebari', origine: 'generator', intrebari: gen.iesire.intrebari })
    await r(() => coada.semnal(id, preluare, 'calculeaza'))
    return await incheie(rezultatMotor({ iesire: gen.iesire, intrari, p, model, gen }))
  } catch (e) {
    if (e instanceof EroareRpc && e.tip === 'refuz' && e.cod === 'PT409') { jurnal(`cererea ${id}: preluarea nu mai e valabilă; abandon`); return { stare: 'preluare_pierduta' } }
    throw e
  }
}
