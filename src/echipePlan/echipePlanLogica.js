// echipePlanLogica.js — logica PURĂ a filei „👥 Echipe” din Execuție (planificarea oamenilor, utilajelor și mașinilor pe echipe, pe o săptămână,
// cu modificări pe zi). Fără React și fără client Supabase: se testează direct (echipePlanLogica.test.js).
// DOAR planificare: nimic de aici nu scrie pontaj, alocări de utilaje (logistica_alocari) sau alocări de personal (executie_alocari_personal).
//
// Starea planului (imuabilă: fiecare operație întoarce un plan NOU; o operație refuzată întoarce EXACT obiectul primit):
//   { saptamana: 'AAAA-LL-ZZ' (lunea), zile: [7 zile], resurse: { cheie: resursa }, ordine: [chei],
//     echipe: [{ id, nume, sarcina: { tip, valoare } | null }], alocare: { cheie: [echipaId | null × 7] }, urmator: n }
//   cheie = 'o:<employee_id>' (om) | 'u:<active_id>' (utilaj) | 'm:<active_id>' (mașină); null = „Nealocați”.
//   Un om / utilaj are în fiecare zi EXACT o valoare (o echipă sau Nealocați): prin construcție nu se poate dubla în planul proiectului,
//   iar verificaInvariante() dovedește că nu se pierde (nu trimite spre o echipă inexistentă) și că fiecare coloană îl arată o singură dată.
import { stareAutorizatie } from '../ctc/ctcTabelSudori.js'
import { norm } from '../lib/diacritice.js'
import { TIPURI_MASINI } from '../lib/tipuriMasini.js'

// ── Zile (Europe/Bucharest, L17) ────────────────────────────────────────────────────────────────────────────────────────────────
// Ziua de azi în ora României (nu UTC, nu offsetul calculatorului); aritmetica pe zile se face pe șirul AAAA-LL-ZZ la prânz UTC, deci
// schimbarea orei (ultima duminică din martie / octombrie) nu mută ziua.
const FMT_RO = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' })
export const ziRoAzi = (acum = new Date()) => FMT_RO.format(acum)
const RE_ZI = /^\d{4}-\d{2}-\d{2}$/
export const eZi = z => typeof z === 'string' && RE_ZI.test(z) && !Number.isNaN(Date.parse(z + 'T12:00:00Z')) && new Date(z + 'T12:00:00Z').toISOString().slice(0, 10) === z
export function adaugaZile(zi, n) {
  if (!eZi(zi)) throw new Error('zi invalidă: ' + zi)
  const d = new Date(zi + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10)
}
// săptămâna începe LUNI
export function luniaSaptamanii(zi) {
  if (!eZi(zi)) throw new Error('zi invalidă: ' + zi)
  const zs = new Date(zi + 'T12:00:00Z').getUTCDay()   // 0 = duminică
  return adaugaZile(zi, zs === 0 ? -6 : 1 - zs)
}
export const zileSaptamana = luni => Array.from({ length: 7 }, (_, i) => adaugaZile(luni, i))
export const ZILE_SCURT = ['Lu', 'Ma', 'Mi', 'Jo', 'Vi', 'Sâ', 'Du']
export const fmtZi = z => (eZi(z) ? z.slice(8, 10) + '.' + z.slice(5, 7) : '—')
export const fmtZiAn = z => (eZi(z) ? z.slice(8, 10) + '.' + z.slice(5, 7) + '.' + z.slice(0, 4) : '—')

// ── Resurse ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// mașinile = aceleași categorii ca lista de navetă din TabSantiere (O SINGURĂ definiție, în lib/tipuriMasini.js, L19)
export { TIPURI_MASINI }
export const tipResursaDinCategorie = catTip => (TIPURI_MASINI.includes(catTip) ? 'masina' : 'utilaj')
export const cheieOm = id => 'o:' + Number(id)
export const cheieActiv = (id, tip) => (tip === 'masina' ? 'm:' : 'u:') + Number(id)
export const tipDinCheie = c => (String(c).startsWith('o:') ? 'om' : String(c).startsWith('m:') ? 'masina' : 'utilaj')
// sudor = meseria din alocarea pe proiect SAU funcția din fișa angajatului
export const eSudor = r => r?.tip === 'om' && (r.meserie === 'sudor' || /\bsudor/.test(norm(r.functie)))

// ── Planul ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const NUME_MAX = 60, SARCINA_MAX = 200
export const TIPURI_SARCINA = Object.freeze(['tronson', 'activitate', 'text'])
const numeCurat = n => String(n ?? '').replace(/\s+/g, ' ').trim()
const cheieNume = n => norm(numeCurat(n))

// Construiește planul din date: resurse (cu `cheie`), echipe ({ id, nume, sarcina }), alocare parțială { cheie: [7] }.
// Ce lipsește sau trimite spre o echipă necunoscută ajunge în Nealocați (și se raportează în `corectii`, nu dispare tăcut, L12).
export function creeazaPlan({ saptamana, resurse = [], echipe = [], alocare = {} }) {
  if (!eZi(saptamana) || luniaSaptamanii(saptamana) !== saptamana) throw new Error('saptamana trebuie să fie o zi de luni (AAAA-LL-ZZ)')
  const zile = zileSaptamana(saptamana)
  const rs = {}, ordine = [], corectii = []
  for (const r of resurse) {
    if (!r?.cheie || rs[r.cheie]) throw new Error('resursă fără cheie sau dublată: ' + r?.cheie)
    rs[r.cheie] = Object.freeze({ ...r, tip: tipDinCheie(r.cheie) }); ordine.push(r.cheie)
  }
  const ech = [], vazute = new Set()
  for (const e of echipe) {
    const nume = numeCurat(e.nume)
    if (!e.id || ['null', 'nealocati'].includes(String(e.id)) || !nume || vazute.has(cheieNume(nume)) || ech.some(x => x.id === String(e.id))) throw new Error('echipă invalidă sau dublată: ' + e.id)
    vazute.add(cheieNume(nume)); ech.push(Object.freeze({ id: String(e.id), nume, sarcina: sarcinaCurata(e.sarcina) }))
  }
  const ids = new Set(ech.map(e => e.id))
  const al = {}
  for (const c of ordine) {
    const v = Array.isArray(alocare[c]) ? alocare[c] : []
    al[c] = Object.freeze(zile.map((z, i) => {
      const x = v[i] ?? null
      if (x !== null && !ids.has(String(x))) { corectii.push({ cheie: c, zi: z, echipa: x }); return null }
      return x === null ? null : String(x)
    }))
  }
  return { plan: Object.freeze({ saptamana, zile: Object.freeze(zile), resurse: Object.freeze(rs), ordine: Object.freeze(ordine), echipe: Object.freeze(ech), alocare: Object.freeze(al), urmator: 1 }), corectii }
}
function sarcinaCurata(s) {
  if (!s) return null
  const valoare = numeCurat(s.valoare)
  if (!valoare) return null
  return Object.freeze({ tip: TIPURI_SARCINA.includes(s.tip) ? s.tip : 'text', valoare: valoare.slice(0, SARCINA_MAX) })
}
const refuz = (plan, motiv) => ({ plan, ok: false, motiv })
const reusit = plan => ({ plan, ok: true, motiv: null })
const cuPlan = (plan, ce) => Object.freeze({ ...plan, ...ce })
export const echipaDupaId = (plan, id) => plan.echipe.find(e => e.id === id) || null
export const numeEchipa = (plan, id) => (id === null ? 'Nealocați' : echipaDupaId(plan, id)?.nume || '?')

// Zilele atinse de o mutare: toată săptămâna / doar ziua / de la ziua aleasă încolo
export const MODURI = Object.freeze({ saptamana: 'Toată săptămâna', zi: 'Doar ziua', de_la: 'De la ziua asta încolo' })
export function indiciZile(plan, mod, zi) {
  if (mod === 'saptamana') return [0, 1, 2, 3, 4, 5, 6]
  const i = plan.zile.indexOf(zi)
  if (i < 0) return null
  if (mod === 'zi') return [i]
  if (mod === 'de_la') return [0, 1, 2, 3, 4, 5, 6].filter(k => k >= i)
  return null
}

// Mută una sau mai multe resurse în echipa `tinta` (null = Nealocați). Refuz (plan neschimbat): listă goală / dublată, resursă necunoscută,
// echipă inexistentă, mod / zi invalidă, nimic de schimbat.
export function muta(plan, chei, tinta, { mod = 'saptamana', zi = null } = {}) {
  if (!Array.isArray(chei) || !chei.length) return refuz(plan, 'nimic selectat')
  if (new Set(chei).size !== chei.length) return refuz(plan, 'selecție dublată')
  if (chei.some(c => !plan.resurse[c])) return refuz(plan, 'resursă necunoscută')
  if (tinta !== null && !echipaDupaId(plan, tinta)) return refuz(plan, 'echipa nu există')
  const idx = indiciZile(plan, mod, zi)
  if (!idx) return refuz(plan, 'mod sau zi invalidă')
  const nou = { ...plan.alocare }
  let schimbari = 0
  for (const c of chei) {
    const v = plan.alocare[c]
    if (idx.every(i => v[i] === tinta)) continue
    const w = [...v]; for (const i of idx) w[i] = tinta
    nou[c] = Object.freeze(w); schimbari++
  }
  if (!schimbari) return refuz(plan, 'deja acolo')
  return reusit(cuPlan(plan, { alocare: Object.freeze(nou) }))
}

function valideazaNume(plan, nume, exceptId = null) {
  const n = numeCurat(nume)
  if (!n) return [null, 'numele echipei e gol']
  if (n.length > NUME_MAX) return [null, `numele echipei are peste ${NUME_MAX} de caractere`]
  if (cheieNume(n) === cheieNume('Nealocați')) return [null, 'numele e rezervat']
  if (plan.echipe.some(e => e.id !== exceptId && cheieNume(e.nume) === cheieNume(n))) return [null, 'există deja o echipă cu acest nume']
  return [n, null]
}
export function echipaNoua(plan, nume, sarcina = null) {
  const [n, err] = valideazaNume(plan, nume)
  if (err) return refuz(plan, err)
  let k = plan.urmator, id = 'n' + k
  while (echipaDupaId(plan, id)) id = 'n' + (++k)
  const e = Object.freeze({ id, nume: n, sarcina: sarcinaCurata(sarcina) })
  return { ...reusit(cuPlan(plan, { echipe: Object.freeze([...plan.echipe, e]), urmator: k + 1 })), id }
}
export function redenumeste(plan, id, nume) {
  const e = echipaDupaId(plan, id)
  if (!e) return refuz(plan, 'echipa nu există')
  const [n, err] = valideazaNume(plan, nume, id)
  if (err) return refuz(plan, err)
  if (n === e.nume) return refuz(plan, 'același nume')
  return reusit(cuPlan(plan, { echipe: Object.freeze(plan.echipe.map(x => (x.id === id ? Object.freeze({ ...x, nume: n }) : x))) }))
}
export function seteazaSarcina(plan, id, sarcina) {
  const e = echipaDupaId(plan, id)
  if (!e) return refuz(plan, 'echipa nu există')
  if (sarcina && !TIPURI_SARCINA.includes(sarcina.tip)) return refuz(plan, 'tip de sarcină necunoscut')
  if (sarcina && numeCurat(sarcina.valoare).length > SARCINA_MAX) return refuz(plan, `sarcina are peste ${SARCINA_MAX} de caractere`)
  const s = sarcinaCurata(sarcina)
  if (JSON.stringify(s) === JSON.stringify(e.sarcina)) return refuz(plan, 'aceeași sarcină')
  return reusit(cuPlan(plan, { echipe: Object.freeze(plan.echipe.map(x => (x.id === id ? Object.freeze({ ...x, sarcina: s }) : x))) }))
}
// Dizolvare: echipa dispare, membrii ei (în toate zilele) merg în Nealocați
export function dizolva(plan, id) {
  if (!echipaDupaId(plan, id)) return refuz(plan, 'echipa nu există')
  const nou = {}
  for (const c of plan.ordine) {
    const v = plan.alocare[c]
    nou[c] = v.includes(id) ? Object.freeze(v.map(x => (x === id ? null : x))) : v
  }
  return reusit(cuPlan(plan, { echipe: Object.freeze(plan.echipe.filter(e => e.id !== id)), alocare: Object.freeze(nou) }))
}
// Copierea săptămânii trecute: echipele se potrivesc după NUME (cele lipsă se creează, cu sarcina lor); fiecare resursă prezentă în
// ambele planuri primește, zi cu zi (luni → luni …), echipa din săptămâna trecută. Resursele noi rămân cum sunt; cele care nu mai sunt
// în proiect nu apar. `planAnterior` trebuie să fie săptămâna imediat dinainte.
export function copiazaSaptamana(plan, planAnterior) {
  if (!planAnterior || planAnterior.saptamana !== adaugaZile(plan.saptamana, -7)) return refuz(plan, 'planul copiat nu e săptămâna trecută')
  let p = plan
  const harta = {}
  for (const e of planAnterior.echipe) {
    const exist = p.echipe.find(x => cheieNume(x.nume) === cheieNume(e.nume))
    if (exist) { harta[e.id] = exist.id; continue }
    const r = echipaNoua(p, e.nume, e.sarcina)
    if (!r.ok) return refuz(plan, 'echipa „' + e.nume + '” nu s-a putut crea: ' + r.motiv)
    p = r.plan; harta[e.id] = r.id
  }
  const nou = { ...p.alocare }
  let schimbari = 0
  for (const c of p.ordine) {
    const ant = planAnterior.alocare[c]
    if (!ant) continue
    const w = ant.map(x => (x === null ? null : harta[x] ?? null))
    if (w.some((x, i) => x !== p.alocare[c][i])) { nou[c] = Object.freeze(w); schimbari++ }
  }
  if (!schimbari && p === plan) return refuz(plan, 'nimic de copiat')
  return reusit(cuPlan(p, { alocare: Object.freeze(nou) }))
}

// ── Coloanele unei zile (ce arată ecranul) și invariantele ──────────────────────────────────────────────────────────────────────
// { null: [chei], [echipaId]: [chei] } în ordinea resurselor; o valoare spre o echipă inexistentă NU apare nicăieri (= pierdut)
export function coloaneZi(plan, i) {
  const col = { null: [] }
  for (const e of plan.echipe) col[e.id] = []
  for (const c of plan.ordine) {
    const x = plan.alocare[c]?.[i]
    if (x === null) col.null.push(c)
    else if (x !== undefined && col[x]) col[x].push(c)
  }
  return col
}
// Pentru fiecare zi: fiecare resursă apare EXACT o dată în coloanele ecranului. Întoarce numărul de pierduți / dublați (0 / 0 = în regulă).
export function verificaInvariante(plan) {
  let pierduti = 0, dublati = 0
  const toate = new Set(plan.ordine)
  if (toate.size !== plan.ordine.length || Object.keys(plan.alocare).length !== plan.ordine.length) dublati++
  for (let i = 0; i < 7; i++) {
    const n = new Map()
    for (const lista of Object.values(coloaneZi(plan, i))) for (const c of lista) n.set(c, (n.get(c) || 0) + 1)
    for (const c of toate) { const k = n.get(c) || 0; if (k === 0) pierduti++; else if (k > 1) dublati += k - 1 }
    for (const c of n.keys()) if (!toate.has(c)) dublati++
  }
  return { pierduti, dublati }
}

// ── Anulare / refacere ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Istoricul ține planurile întregi (imuabile, cu părțile neschimbate partajate): anularea readuce EXACT obiectul anterior.
export const istoricNou = plan => Object.freeze({ trecut: Object.freeze([]), prezent: plan, viitor: Object.freeze([]) })
export function aplica(ist, rez, { limita = Infinity } = {}) {
  if (!rez?.ok || rez.plan === ist.prezent) return ist
  const trecut = [...ist.trecut, ist.prezent]
  while (trecut.length > limita) trecut.shift()
  return Object.freeze({ trecut: Object.freeze(trecut), prezent: rez.plan, viitor: Object.freeze([]) })
}
export function anuleaza(ist) {
  if (!ist.trecut.length) return ist
  return Object.freeze({ trecut: Object.freeze(ist.trecut.slice(0, -1)), prezent: ist.trecut[ist.trecut.length - 1], viitor: Object.freeze([ist.prezent, ...ist.viitor]) })
}
export function reface(ist) {
  if (!ist.viitor.length) return ist
  return Object.freeze({ trecut: Object.freeze([...ist.trecut, ist.prezent]), prezent: ist.viitor[0], viitor: Object.freeze(ist.viitor.slice(1)) })
}

// ── Diferența față de planul inițial (ce va trimite salvarea din pasul 2) ───────────────────────────────────────────────────────
export function diferente(initial, curent) {
  const ini = new Map(initial.echipe.map(e => [e.id, e])), cur = new Map(curent.echipe.map(e => [e.id, e]))
  const echipeNoi = curent.echipe.filter(e => !ini.has(e.id)).map(e => ({ id: e.id, nume: e.nume, sarcina: e.sarcina }))
  const echipeDizolvate = initial.echipe.filter(e => !cur.has(e.id)).map(e => ({ id: e.id, nume: e.nume }))
  const redenumite = [], sarcini = []
  for (const e of curent.echipe) {
    const a = ini.get(e.id)
    if (!a) continue
    if (a.nume !== e.nume) redenumite.push({ id: e.id, de: a.nume, la: e.nume })
    if (JSON.stringify(a.sarcina) !== JSON.stringify(e.sarcina)) sarcini.push({ id: e.id, de: a.sarcina, la: e.sarcina })
  }
  const mutari = []
  if (initial.saptamana === curent.saptamana) {
    for (const c of curent.ordine) {
      const a = initial.alocare[c], b = curent.alocare[c]
      if (!a) continue
      for (let i = 0; i < 7; i++) if (a[i] !== b[i]) mutari.push({ cheie: c, zi: curent.zile[i], de: a[i], la: b[i] })
    }
  }
  return { echipeNoi, echipeDizolvate, redenumite, sarcini, mutari, gol: !echipeNoi.length && !echipeDizolvate.length && !redenumite.length && !sarcini.length && !mutari.length }
}

// ── Avertismente ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Nu blochează mutarea. nivel: 'grav' (se confirmă la mutarea într-o echipă) | 'atentie' | 'neverificat' (datele nu s-au putut citi —
// NICIODATĂ „în regulă”, L18). Contextul (ctx) vine din citiri (echipePlanDate.js) sau din generatorul sintetic:
//   concedii    { stare: 'ok'|'neverificat'|'eroare', motiv, perOm: { cheie: [{ de, pana, status }] } }
//   autorizatii { stare, motiv, perOm: { cheie: [{ data_expirare, fara_expirare, inlocuita }] } }   (doar pentru sudori)
//   utilaje     { stare, motiv, per: { cheie: { stare, clasa, itp_ok, itp_exp, service_ok, vazutInStare: bool } } }
//   prezenta    { cheie: [bool × 7] }   (omul are alocare pe proiect / utilajul e alocat pe șantier în ziua respectivă)
//   externe     { cheie: [[texte] × 7] } (același om / utilaj pe ALT proiect / șantier în aceeași zi)
//   dubluriImport { cheie: [[nume echipe] × 7] } (în datele citite apare în două echipe în aceeași zi)
export const NIVELURI = Object.freeze(['grav', 'atentie', 'neverificat'])
const STARI_CONCEDIU_IGNORATE = new Set(['respinsa', 'anulata'])
const STARI_CONCEDIU_IN_CURS = new Set(['depusa', 'aprobata_mp'])
const STARI_SERVICE = new Set(['In service', 'In_service', 'Service', 'În service'])
const CLASE_CU_ITP = new Set(['auto', 'tractat'])
const av = (cod, nivel, text) => ({ cod, nivel, text })

export function avertismenteResursa(r, i, zi, ctx = {}) {
  const out = []
  const ext = ctx.externe?.[r.cheie]?.[i]
  if (ext?.length) out.push(av('dublura_extern', 'grav', 'Planificat și în altă parte în aceeași zi: ' + ext.join(', ')))
  const dub = ctx.dubluriImport?.[r.cheie]?.[i]
  if (dub?.length) out.push(av('dublura_import', 'grav', 'În alocările existente apare în două echipe în aceeași zi: ' + dub.join(', ')))
  const prez = ctx.prezenta?.[r.cheie]
  if (prez && prez[i] === false) out.push(av('in_afara_alocarii', 'atentie', r.tip === 'om' ? 'Nu are alocare pe proiect în ziua asta' : 'Nu e alocat pe șantier în ziua asta'))
  if (r.tip === 'om') {
    const co = ctx.concedii
    if (!co || co.stare !== 'ok') out.push(av('concediu_neverificat', 'neverificat', 'Concediile nu s-au putut verifica' + (co?.motiv ? ': ' + co.motiv : '')))
    else {
      for (const c of co.perOm?.[r.cheie] || []) {
        if (!(c.de <= zi && zi <= c.pana)) continue
        if (c.status === 'aprobata') out.push(av('concediu', 'grav', `În concediu aprobat (${fmtZi(c.de)}–${fmtZi(c.pana)})`))
        else if (STARI_CONCEDIU_IN_CURS.has(c.status)) out.push(av('concediu_cerere', 'atentie', `Cerere de concediu în curs (${fmtZi(c.de)}–${fmtZi(c.pana)})`))
        else if (!STARI_CONCEDIU_IGNORATE.has(c.status)) out.push(av('concediu_stare', 'neverificat', 'Cerere de concediu cu stare necunoscută'))
      }
    }
    if (eSudor(r)) {
      const au = ctx.autorizatii
      if (!au || au.stare !== 'ok') out.push(av('autorizatie_neverificata', 'neverificat', 'Autorizația de sudor nu s-a putut verifica' + (au?.motiv ? ': ' + au.motiv : '')))
      else {
        const stari = (au.perOm?.[r.cheie] || []).map(a => ({ st: stareAutorizatie(a, zi), exp: a.data_expirare }))
        if (stari.some(s => s.st === 'valabila')) { /* în regulă */ }
        else if (stari.some(s => s.st === 'necunoscuta')) out.push(av('autorizatie_fara_data', 'neverificat', 'Autorizație de sudor fără dată de expirare'))
        else if (stari.some(s => s.st === 'expirata')) {
          const exp = stari.filter(s => s.st === 'expirata').map(s => String(s.exp).slice(0, 10)).sort().pop()
          out.push(av('autorizatie_expirata', 'grav', 'Autorizația de sudor a expirat (' + fmtZiAn(exp) + ')'))
        } else out.push(av('autorizatie_lipsa', 'grav', 'Sudor fără autorizație valabilă în HR'))
      }
    }
  } else {
    const ut = ctx.utilaje
    const u = ut?.per?.[r.cheie]
    if (!ut || ut.stare !== 'ok' || !u) out.push(av('utilaj_neverificat', 'neverificat', 'Starea / ITP-ul nu s-au putut verifica' + (ut?.motiv ? ': ' + ut.motiv : '')))
    else {
      if (u.stare === 'Nefunctional') out.push(av('utilaj_nefunctional', 'grav', 'Nefuncțional'))
      else if (STARI_SERVICE.has(u.stare)) out.push(av('utilaj_service', 'grav', 'În service'))
      else if (u.stare !== 'Functional') out.push(av('utilaj_stare', 'neverificat', 'Stare necunoscută' + (u.stare ? ' (' + u.stare + ')' : '')))
      if (!u.vazutInStare) out.push(av('itp_neverificat', 'neverificat', 'ITP / revizia nu s-au putut verifica'))
      else {
        if (u.service_ok === false) out.push(av('revizie', 'atentie', 'Revizie scadentă'))
        if (CLASE_CU_ITP.has(u.clasa)) {
          if (u.itp_ok !== true || !u.itp_exp) out.push(av('itp_lipsa', 'grav', 'Fără ITP valabil'))
          else if (String(u.itp_exp).slice(0, 10) < zi) out.push(av('itp_expirat', 'grav', 'ITP expirat la ' + fmtZiAn(String(u.itp_exp).slice(0, 10))))
        }
      }
    }
  }
  return out
}
// harta completă { cheie: [[avertismente] × 7] }: nu depinde de echipe (se calculează o dată la încărcare, nu la fiecare mutare)
export function calculeazaAvertismente(plan, ctx) {
  const h = {}
  for (const c of plan.ordine) h[c] = plan.zile.map((z, i) => avertismenteResursa(plan.resurse[c], i, z, ctx))
  return h
}
// rezumatul zilei: doar resursele DIN ECHIPE (cine stă în Nealocați nu lucrează); pe nivel și pe echipă
export function rezumatAvertismente(plan, harta, i) {
  const total = { grav: 0, atentie: 0, neverificat: 0 }, peEchipa = {}
  for (const c of plan.ordine) {
    const e = plan.alocare[c][i]
    if (e === null) continue
    for (const a of harta[c]?.[i] || []) {
      total[a.nivel]++
      const pe = (peEchipa[e] ||= { grav: 0, atentie: 0, neverificat: 0 }); pe[a.nivel]++
    }
  }
  return { total, peEchipa }
}
// avertismentele GRAVE care trebuie confirmate înainte de o mutare într-o echipă (în Nealocați nu se confirmă nimic)
export function graveDeConfirmat(plan, harta, chei, tinta, { mod = 'saptamana', zi = null } = {}) {
  if (tinta === null) return []
  const idx = indiciZile(plan, mod, zi) || []
  const out = []
  for (const c of chei) for (const i of idx) for (const a of harta[c]?.[i] || []) if (a.nivel === 'grav') out.push({ cheie: c, zi: plan.zile[i], text: a.text })
  return out
}
// numărătorile unei coloane: oameni, sudori, utilaje, mașini
export function numaratori(plan, chei) {
  const n = { oameni: 0, sudori: 0, utilaje: 0, masini: 0 }
  for (const c of chei) {
    const r = plan.resurse[c]
    if (r.tip === 'om') { n.oameni++; if (eSudor(r)) n.sudori++ } else if (r.tip === 'masina') n.masini++; else n.utilaje++
  }
  return n
}
// filtrul ecranului: tip (oameni / utilaje / mașini) + text (nume, funcție, etichetă), fără diacritice
export function potrivesteFiltru(r, { tipuri = { om: true, utilaj: true, masina: true }, text = '' } = {}) {
  if (!tipuri[r.tip]) return false
  const q = norm(text).trim()
  if (!q) return true
  return [r.eticheta, r.functie, r.meserie, r.detaliu].some(v => norm(v).includes(q))
}

// ── Generator determinist (simulare + teste) ───────────────────────────────────────────────────────────────────────────────────
// PRNG cu sămânță fixă (mulberry32): aceeași sămânță = aceleași date și aceleași mutări
export function prng(samanta) {
  let a = (Number(samanta) >>> 0) || 1
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
const alege = (rnd, a) => a[Math.floor(rnd() * a.length)]
const MESERII_SINT = ['sudor', 'sudor', 'muncitor_izolator', 'muncitor_izolator', 'muncitor_izolator', 'deservent_utilaje', 'lacatus_mecanic', 'sofer', 'tesa_paza']
const UTILAJE_SINT = ['Excavator', 'Buldoexcavator', 'Lansator de țeavă', 'Generator', 'Compresor', 'Mașină de sudură', 'Încărcător frontal']
const MASINI_SINT = ['Autoutilitară', 'Autoturism', 'Camion']

// Date SINTETICE (nume generice, fără persoane / numere reale): oameni, utilaje, mașini, echipe, cu avertismente presărate determinist.
export function genereazaSintetic({ oameni = 150, utilaje = 80, masini = 20, echipe = 12, samanta = 1, saptamana } = {}) {
  const rnd = prng(samanta)
  const luni = saptamana || luniaSaptamanii(ziRoAzi())
  const zile = zileSaptamana(luni)
  const resurse = []
  for (let k = 1; k <= oameni; k++) {
    const meserie = alege(rnd, MESERII_SINT)
    resurse.push({ cheie: cheieOm(k), eticheta: 'Om ' + String(k).padStart(3, '0'), functie: meserie.replace('_', ' '), meserie })
  }
  for (let k = 1; k <= utilaje; k++) resurse.push({ cheie: cheieActiv(k, 'utilaj'), eticheta: 'Utilaj ' + String(k).padStart(3, '0'), detaliu: alege(rnd, UTILAJE_SINT) })
  for (let k = 1; k <= masini; k++) resurse.push({ cheie: cheieActiv(utilaje + k, 'masina'), eticheta: 'Mașină ' + String(k).padStart(3, '0'), detaliu: alege(rnd, MASINI_SINT) })
  const ech = Array.from({ length: echipe }, (_, k) => ({ id: 'e' + (k + 1), nume: 'Echipa ' + (k + 1), sarcina: k % 3 === 0 ? { tip: 'tronson', valoare: 'T' + (k + 1) } : null }))
  const alocare = {}
  for (const r of resurse) { const e = rnd() < 0.85 ? alege(rnd, ech).id : null; alocare[r.cheie] = zile.map(() => e) }
  const { plan } = creeazaPlan({ saptamana: luni, resurse, echipe: ech, alocare })
  // săptămâna trecută: aceleași resurse, altă împărțire (pentru „copiază săptămâna trecută”)
  const alocAnt = {}
  for (const r of resurse) { const e = rnd() < 0.8 ? alege(rnd, ech).id : null; alocAnt[r.cheie] = zile.map(() => e) }
  const { plan: planAnterior } = creeazaPlan({ saptamana: adaugaZile(luni, -7), resurse, echipe: ech, alocare: alocAnt })
  const ctx = { concedii: { stare: 'ok', perOm: {} }, autorizatii: { stare: 'ok', perOm: {} }, utilaje: { stare: 'ok', per: {}, motivItp: null },
    prezenta: {}, externe: {}, externeStare: { stare: 'ok' }, dubluriImport: {} }
  for (const r of resurse) {
    if (r.cheie.startsWith('o:')) {
      if (rnd() < 0.05) { const d = Math.floor(rnd() * 5); ctx.concedii.perOm[r.cheie] = [{ de: zile[d], pana: zile[Math.min(6, d + 2)], status: rnd() < 0.7 ? 'aprobata' : 'depusa' }] }
      if (r.meserie === 'sudor') {
        const x = rnd()
        ctx.autorizatii.perOm[r.cheie] = x < 0.08 ? [] : x < 0.14 ? [{ data_expirare: zile[2], fara_expirare: false, inlocuita: false }] : [{ data_expirare: adaugaZile(luni, 400), fara_expirare: false, inlocuita: false }]
      }
      if (rnd() < 0.02) ctx.externe[r.cheie] = zile.map((z, i) => (i === 3 ? ['alt proiect (sintetic)'] : []))
    } else {
      const masina = r.cheie.startsWith('m:'), x = rnd()
      ctx.utilaje.per[r.cheie] = { stare: x < 0.05 ? 'Nefunctional' : x < 0.09 ? 'In service' : 'Functional', clasa: masina ? 'auto' : 'utilaj', service_ok: rnd() > 0.05, vazutInStare: true,
        itp_ok: masina ? rnd() > 0.1 : null, itp_exp: masina ? (rnd() < 0.15 ? zile[4] : adaugaZile(luni, 200)) : null }
    }
  }
  return { plan, planAnterior, ctx }
}

// N mutări aleatoare (sămânță fixă) cu invariantele verificate după FIECARE mutare, apoi anulare până la început.
// Raport: mutări aplicate, refuzate, pierduți, dublați (cumulat pe toate verificările), avertismente grave întâlnite, timp, anulare completă.
export function ruleazaMutariAleatoare(plan, harta, { n = 1000, samanta = 7, ceas = () => Date.now() } = {}) {
  const rnd = prng(samanta)
  const t0 = ceas()
  let ist = istoricNou(plan)
  let mutari = 0, refuzate = 0, refuzuriCuSchimbare = 0, pierduti = 0, dublati = 0, grave = 0
  const chei = plan.ordine
  for (let k = 0; k < n; k++) {
    const p = ist.prezent
    const cate = 1 + Math.floor(rnd() * 5)
    const sel = [...new Set(Array.from({ length: cate }, () => alege(rnd, chei)))]
    const x = rnd()
    const tinta = x < 0.15 ? null : x < 0.18 ? 'inexistenta' : alege(rnd, p.echipe.length ? p.echipe : [{ id: null }]).id
    const mod = alege(rnd, ['saptamana', 'zi', 'de_la'])
    const zi = alege(rnd, p.zile)
    grave += graveDeConfirmat(p, harta, sel, tinta === 'inexistenta' ? null : tinta, { mod, zi }).length
    const r = muta(p, sel, tinta, { mod, zi })
    if (r.ok) mutari++; else { refuzate++; if (r.plan !== p) refuzuriCuSchimbare++ }   // un refuz care schimbă planul = defect
    ist = aplica(ist, r)
    const inv = verificaInvariante(ist.prezent)
    pierduti += inv.pierduti; dublati += inv.dublati
  }
  while (ist.trecut.length) ist = anuleaza(ist)
  return { mutari, refuzate, refuzuriCuSchimbare, pierduti, dublati, avertismenteGrave: grave, timpMs: Math.max(0, ceas() - t0), anulareCompleta: ist.prezent === plan }
}
