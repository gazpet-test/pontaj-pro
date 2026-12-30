// echipePlanLogica.js — logica PURĂ a filei „👥 Echipe” din Execuție (planificarea oamenilor, utilajelor și mașinilor pe echipe, pe o săptămână,
// cu modificări pe zi). Fără React și fără client Supabase: se testează direct (echipePlanLogica.test.js).
// DOAR planificare: nimic de aici nu scrie pontaj, alocări de utilaje (logistica_alocari) sau alocări de personal (executie_alocari_personal).
//
// Starea planului (imuabilă: fiecare operație întoarce un plan NOU; o operație refuzată întoarce EXACT obiectul primit):
//   { saptamana: 'AAAA-LL-ZZ' (lunea), zile: [7 zile], resurse: { cheie: resursa }, ordine: [chei],
//     echipe: [{ id, nume, sarcina: { tip, valoare } | null, completa: bool }], alocare: { cheie: [echipaId | null × 7] }, baza: { cheie: [echipaId | null × 7] },
//   completa = bifa „Echipă completă” pe săptămâna planului: orice schimbare a echipei (membri în orice zi, nume, sarcină, dizolvare) o scoate;
//   preluarea în săptămâna următoare pornește NEBIFAT.
//     urmator: n, preluatDin: 'AAAA-LL-ZZ' | null, sursaPreluare: 'plan' | 'pontaj' | 'sintetic' | null,
//     sarciniZi: { idEchipă: { zi: sarcina | null } } (sarcina fixată pe zilele trecute, CITITĂ din bază; operațiile nu o schimbă; ce arată ecranul
//     înainte de salvare = cuTrecutulFixat(baza, plan, azi); efectivă = sarcinaZi()), primaZi: { idEchipă: zi } }
//   cheie = 'o:<employee_id>' (om) | 'u:<active_id>' (utilaj) | 'm:<active_id>' (mașină); null = „Nealocați”.
//   alocare = ce se vede în ziua respectivă; baza = componenta care SE PREIA în zilele următoare. Ele diferă doar într-o excepție „doar ziua”
//   (decizia owner-ului 30.12.2026: excepția de o zi nu se preia în ziua următoare; se preia componenta de bază).
// Echipele rămân de pe o zi pe alta: o săptămână fără plan propriu pornește din componenta de bază a ULTIMEI zile planificate (preiaPlan),
// iar zilele trecute (ora României) nu se mai schimbă (opțiunea `azi` la mutări).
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

// Construiește planul din date: resurse (cu `cheie`), echipe ({ id, nume, sarcina }), alocare parțială { cheie: [7] }, opțional baza { cheie: [7] }
// (lipsă = aceeași cu alocarea). Ce lipsește sau trimite spre o echipă necunoscută ajunge în Nealocați (și se raportează în `corectii`, nu dispare tăcut, L12).
// Câmpurile echipei în afara { id, nume, sarcina, completa } NU intră în plan; `completa` doar dacă e exact `true`.
// `sarciniZi` = { idEchipă: { 'AAAA-LL-ZZ': sarcina | null } }: sarcina FIXATĂ pe o zi trecută (serverul o fixează când sarcina se schimbă la
// mijlocul săptămânii, ECHIPE_BD.md §4.1 / §4.3); `primaZi` = { idEchipă: 'AAAA-LL-ZZ' } (înaintea ei echipa nu există). Ambele țin de plan, nu
// de diferență: diferente() nu le trimite (serverul le scrie singur), dar se păstrează prin toate operațiile (cuPlan).
export function creeazaPlan({ saptamana, resurse = [], echipe = [], alocare = {}, baza = null, preluatDin = null, sursaPreluare = null, sarciniZi = null, primaZi = null }) {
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
    vazute.add(cheieNume(nume)); ech.push(Object.freeze({ id: String(e.id), nume, sarcina: sarcinaCurata(e.sarcina), completa: e.completa === true }))
  }
  const ids = new Set(ech.map(e => e.id))
  const curata = (sursa, c, tip) => {
    const v = Array.isArray(sursa[c]) ? sursa[c] : []
    return Object.freeze(zile.map((z, i) => {
      const x = v[i] ?? null
      if (x !== null && !ids.has(String(x))) { corectii.push({ cheie: c, zi: z, echipa: x, ...(tip ? { tip } : {}) }); return null }
      return x === null ? null : String(x)
    }))
  }
  const al = {}, bz = {}
  for (const c of ordine) {
    al[c] = curata(alocare, c)
    if (!baza) { bz[c] = al[c]; continue }
    const b = curata(baza, c, 'baza')
    bz[c] = b.every((x, i) => x === al[c][i]) ? al[c] : b
  }
  if (preluatDin !== null && !eZi(preluatDin)) throw new Error('preluatDin invalid: ' + preluatDin)
  // id-urile echipelor noi („n<k>”) continuă după cele existente (o echipă preluată din altă săptămână își păstrează id-ul)
  const urmator = 1 + Math.max(0, ...ech.map(e => (/^n(\d+)$/.exec(e.id) ? Number(e.id.slice(1)) : 0)))
  // sarcinile fixate și prima zi: doar pentru echipele planului, doar pe zilele săptămânii (altceva = date greșite: excepție, nu ocolire tăcută)
  const sz = {}, pz = {}
  for (const e of ech) {
    const f = sarciniZi?.[e.id]
    if (f) {
      const o = {}
      for (const [z, s] of Object.entries(f)) { if (!zile.includes(z)) throw new Error('sarcină fixată în afara săptămânii: ' + e.id + ' ' + z); o[z] = sarcinaCurata(s) }
      if (Object.keys(o).length) sz[e.id] = Object.freeze(o)
    }
    const p = primaZi?.[e.id]
    if (p != null) { if (!zile.includes(p)) throw new Error('prima zi a echipei în afara săptămânii: ' + e.id + ' ' + p); pz[e.id] = p }
  }
  return { plan: Object.freeze({ saptamana, zile: Object.freeze(zile), resurse: Object.freeze(rs), ordine: Object.freeze(ordine), echipe: Object.freeze(ech),
    alocare: Object.freeze(al), baza: Object.freeze(bz), urmator, preluatDin, sursaPreluare, sarciniZi: Object.freeze(sz), primaZi: Object.freeze(pz) }), corectii }
}
// Sarcina EFECTIVĂ a echipei în ziua `i` (0–6): cea fixată pe ziua aceea, dacă există, altfel sarcina săptămânii (ECHIPE_BD.md §4.1).
// O singură definiție (L19): ecranul, exportul și ziua planificată o folosesc pe aceasta.
const areZi = (f, z) => !!f && Object.prototype.hasOwnProperty.call(f, z)
export function sarcinaZi(plan, id, i) {
  const e = echipaDupaId(plan, id)
  if (!e) return null
  const f = plan.sarciniZi?.[id]
  return areZi(f, plan.zile[i]) ? f[plan.zile[i]] : e.sarcina
}
// Ce arată ecranul pentru sarcina zilelor trecute = ce va scrie serverul la salvare (ECHIPE_BD.md §4.3, decizia 8 = A), calculat DOAR din planul
// CITIT din bază (`baza`) + ziua de azi a serverului, niciodată din stările intermediare ale ecranului (jak r2 P2: T3 în bază → T4 miercuri, nesalvat →
// T5 joi; serverul primește doar T3 → T5 și fixează miercurea la T3, nu la T4). Regula serverului, aceeași aici: pentru fiecare echipă a bazei a cărei
// sarcină diferă acum de cea din bază, zilele `< azi`, de la prima ei zi, fără sarcină fixată deja în bază, primesc sarcina DIN BAZĂ. Restul = sarcinile
// fixate ale bazei. Echipele noi ale ecranului (fără corespondent în bază) încep în ziua salvării: nimic de fixat. Pură și deterministă: aceeași
// (bază, plan, azi) = același rezultat, oricare ar fi drumul (anulare / refacere, trecerea zilei cu modificări nesalvate, redenumiri, echipe noi).
// Planul întors diferă de `plan` doar prin `sarciniZi` (alocările, echipele, bifa = aceleași obiecte); fără schimbare = EXACT `plan`.
export function cuTrecutulFixat(baza, plan, azi) {
  if (!plan || !baza || baza.saptamana !== plan.saptamana) return plan
  const sz = {}
  for (const [id, f] of Object.entries(baza.sarciniZi || {})) if (Object.keys(f).length) sz[id] = f
  if (azi) {
    for (const e of plan.echipe) {
      const b = echipaDupaId(baza, e.id)
      if (!b || JSON.stringify(b.sarcina) === JSON.stringify(e.sarcina)) continue
      const de = baza.primaZi?.[e.id] ?? baza.saptamana
      const f = { ...(baza.sarciniZi?.[e.id] || {}) }
      let n = 0
      for (const z of plan.zile) if (z < azi && z >= de && !areZi(f, z)) { f[z] = b.sarcina; n++ }
      if (n) sz[e.id] = Object.freeze(f)
    }
  }
  const ordonat = o => JSON.stringify(Object.keys(o).sort().map(id => [id, Object.keys(o[id]).sort().map(z => [z, o[id][z]])]))
  return ordonat(sz) === ordonat(plan.sarciniZi || {}) ? plan : cuPlan(plan, { sarciniZi: Object.freeze(sz) })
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
// echipele cu id-urile date pierd bifa „completă” (celelalte rămân EXACT aceleași obiecte)
const faraBifa = (echipe, ids) => (echipe.some(e => e.completa && ids.has(e.id)) ? Object.freeze(echipe.map(e => (e.completa && ids.has(e.id) ? Object.freeze({ ...e, completa: false }) : e))) : echipe)
export const echipaDupaId = (plan, id) => plan.echipe.find(e => e.id === id) || null
export const numeEchipa = (plan, id) => (id === null ? 'Nealocați' : echipaDupaId(plan, id)?.nume || '?')

// Zilele atinse de o mutare: de la ziua aleasă încolo (IMPLICIT, decizia owner-ului 30.12.2026) / doar ziua / toată săptămâna.
// `azi` (AAAA-LL-ZZ, ora României): zilele dinaintea lui nu se mai schimbă — se scot din mutare; dacă nu rămâne nicio zi = refuz.
export const MODURI = Object.freeze({ de_la: 'De la ziua asta încolo', zi: 'Doar ziua', saptamana: 'Toată săptămâna' })
export const MOD_IMPLICIT = 'de_la'
const TOATE = [0, 1, 2, 3, 4, 5, 6]
export function indiciZile(plan, mod, zi, azi = null) {
  let idx = null
  if (mod === 'saptamana') idx = TOATE
  else {
    const i = plan.zile.indexOf(zi)
    if (i < 0) return null
    if (mod === 'zi') idx = [i]
    else if (mod === 'de_la') idx = TOATE.filter(k => k >= i)
    else return null
  }
  return azi ? idx.filter(k => plan.zile[k] >= azi) : idx
}
// zilele care se mai pot schimba (azi și după); null = toate
export const zileEditabile = (plan, azi) => TOATE.filter(k => !azi || plan.zile[k] >= azi)
export const ziTrecuta = (plan, i, azi) => !!azi && plan.zile[i] < azi

// Mută una sau mai multe resurse în echipa `tinta` (null = Nealocați). „de la” / „săptămâna” schimbă și componenta de bază (se preia mai departe);
// „doar ziua” schimbă doar ce se vede în ziua aceea (excepție: ziua următoare și săptămâna următoare preiau baza).
// Refuz (plan neschimbat): listă goală / dublată, resursă necunoscută, echipă inexistentă, mod / zi invalidă, doar zile trecute, nimic de schimbat.
export function muta(plan, chei, tinta, { mod = MOD_IMPLICIT, zi = null, azi = null } = {}) {
  if (!Array.isArray(chei) || !chei.length) return refuz(plan, 'nimic selectat')
  if (new Set(chei).size !== chei.length) return refuz(plan, 'selecție dublată')
  if (chei.some(c => !plan.resurse[c])) return refuz(plan, 'resursă necunoscută')
  if (tinta !== null && !echipaDupaId(plan, tinta)) return refuz(plan, 'echipa nu există')
  const idx = indiciZile(plan, mod, zi, azi)
  if (!idx) return refuz(plan, 'mod sau zi invalidă')
  if (!idx.length) return refuz(plan, 'zilele trecute nu se mai schimbă')
  const nouA = { ...plan.alocare }, nouB = { ...plan.baza }
  let schimbari = 0
  const atinse = new Set()   // echipele din care pleacă / în care intră cineva într-o zi (pierd bifa „completă”)
  for (const c of chei) {
    const v = plan.alocare[c], b = plan.baza[c]
    for (const i of idx) if (v[i] !== tinta) { if (v[i] !== null) atinse.add(v[i]); if (tinta !== null) atinse.add(tinta) }
    if (mod === 'zi') {
      if (idx.every(i => v[i] === tinta)) continue
      const w = [...v]; for (const i of idx) w[i] = tinta
      nouA[c] = Object.freeze(w)
    } else {
      if (idx.every(i => v[i] === tinta && b[i] === tinta)) continue
      const w = [...v], x = [...b]; for (const i of idx) { w[i] = tinta; x[i] = tinta }
      nouA[c] = Object.freeze(w)
      nouB[c] = x.every((y, i) => y === w[i]) ? nouA[c] : Object.freeze(x)
    }
    schimbari++
  }
  if (!schimbari) return refuz(plan, 'deja acolo')
  return reusit(cuPlan(plan, { alocare: Object.freeze(nouA), baza: Object.freeze(nouB), echipe: faraBifa(plan.echipe, atinse) }))
}
// excepție „doar ziua” = ce se vede diferă de baza care se preia
export const eExceptie = (plan, c, i) => plan.alocare[c][i] !== plan.baza[c][i]

function valideazaNume(plan, nume, exceptId = null) {
  const n = numeCurat(nume)
  if (!n) return [null, 'numele echipei e gol']
  if (n.length > NUME_MAX) return [null, `numele echipei are peste ${NUME_MAX} de caractere`]
  if (cheieNume(n) === cheieNume('Nealocați')) return [null, 'numele e rezervat']
  if (plan.echipe.some(e => e.id !== exceptId && cheieNume(e.nume) === cheieNume(n))) return [null, 'există deja o echipă cu acest nume']
  return [n, null]
}
// Numele, sarcina și echipele noi țin de toată săptămâna: o săptămână trecută în întregime (față de `azi`, ora României) nu se mai schimbă.
const saptamanaTrecuta = (plan, azi) => !!azi && plan.zile[6] < azi
const MOTIV_SAPT_TRECUTA = 'săptămâna a trecut: nu se mai schimbă'
export function echipaNoua(plan, nume, sarcina = null, { azi = null } = {}) {
  if (saptamanaTrecuta(plan, azi)) return refuz(plan, MOTIV_SAPT_TRECUTA)
  const [n, err] = valideazaNume(plan, nume)
  if (err) return refuz(plan, err)
  let k = plan.urmator, id = 'n' + k
  while (echipaDupaId(plan, id)) id = 'n' + (++k)
  const e = Object.freeze({ id, nume: n, sarcina: sarcinaCurata(sarcina), completa: false })
  return { ...reusit(cuPlan(plan, { echipe: Object.freeze([...plan.echipe, e]), urmator: k + 1 })), id }
}
export function redenumeste(plan, id, nume, { azi = null } = {}) {
  const e = echipaDupaId(plan, id)
  if (!e) return refuz(plan, 'echipa nu există')
  if (saptamanaTrecuta(plan, azi)) return refuz(plan, MOTIV_SAPT_TRECUTA)
  const [n, err] = valideazaNume(plan, nume, id)
  if (err) return refuz(plan, err)
  if (n === e.nume) return refuz(plan, 'același nume')
  return reusit(cuPlan(plan, { echipe: Object.freeze(plan.echipe.map(x => (x.id === id ? Object.freeze({ ...x, nume: n, completa: false }) : x))) }))
}
export function seteazaSarcina(plan, id, sarcina, { azi = null } = {}) {
  const e = echipaDupaId(plan, id)
  if (!e) return refuz(plan, 'echipa nu există')
  if (saptamanaTrecuta(plan, azi)) return refuz(plan, MOTIV_SAPT_TRECUTA)
  if (sarcina && !TIPURI_SARCINA.includes(sarcina.tip)) return refuz(plan, 'tip de sarcină necunoscut')
  if (sarcina && numeCurat(sarcina.valoare).length > SARCINA_MAX) return refuz(plan, `sarcina are peste ${SARCINA_MAX} de caractere`)
  const s = sarcinaCurata(sarcina)
  if (JSON.stringify(s) === JSON.stringify(e.sarcina)) return refuz(plan, 'aceeași sarcină')
  // doar sarcina săptămânii; ce rămâne pe zilele trecute se calculează din baza citită (cuTrecutulFixat), nu din pașii ecranului
  return reusit(cuPlan(plan, { echipe: Object.freeze(plan.echipe.map(x => (x.id === id ? Object.freeze({ ...x, sarcina: s, completa: false }) : x))) }))
}
// Bifa „Echipă completă” (pe săptămâna planului). Se pune / se scoate explicit; refuz dacă echipa nu există, are deja valoarea
// sau săptămâna a trecut în întregime față de `azi` (ora României). Zilele trecute dintr-o săptămână în curs nu o blochează: bifa ține de săptămână.
// Confirmarea avertismentelor grave o cere ecranul (avertismenteEchipa), înainte de apel.
export function marcheazaCompleta(plan, id, completa = true, { azi = null } = {}) {
  const e = echipaDupaId(plan, id)
  if (!e) return refuz(plan, 'echipa nu există')
  if (saptamanaTrecuta(plan, azi)) return refuz(plan, MOTIV_SAPT_TRECUTA)
  if (e.completa === (completa === true)) return refuz(plan, completa ? 'echipa e deja marcată completă' : 'echipa nu e marcată completă')
  return reusit(cuPlan(plan, { echipe: Object.freeze(plan.echipe.map(x => (x.id === id ? Object.freeze({ ...x, completa: completa === true }) : x))) }))
}
// numărătorul „7 din 12 echipe complete”
export const echipeComplete = plan => ({ complete: plan.echipe.filter(e => e.completa).length, total: plan.echipe.length })
// echipele care aveau bifa în `inainte` și n-o mai au în `dupa` (dar există încă): pentru mesajul „nu mai e marcată completă”
export const bifePierdute = (inainte, dupa) => {
  const d = new Map(dupa.echipe.map(e => [e.id, e]))
  return inainte.echipe.filter(e => e.completa && d.has(e.id) && !d.get(e.id).completa).map(e => d.get(e.id))
}
// Editorul echipei (nume + sarcină împreună): ambele câmpuri se validează ÎNAINTE; o singură operație (un pas în istoric) sau niciuna.
// Tipul și lungimea sarcinii se verifică ÎNAINTEA comparației cu sarcina veche: sarcinaCurata taie la 200 de caractere, iar o sarcină de 201
// ar arăta „la fel” cu cea veche de 200 și s-ar pierde tăcut (cu redenumirea aplicată singură).
// Bifa „completă” se scoate o singură dată (un pas de anulare o pune la loc).
export function editeazaEchipa(plan, id, { nume, sarcina = null }, { azi = null } = {}) {
  const e = echipaDupaId(plan, id)
  if (!e) return refuz(plan, 'echipa nu există')
  if (sarcina && !TIPURI_SARCINA.includes(sarcina.tip)) return refuz(plan, 'tip de sarcină necunoscut')
  if (sarcina && numeCurat(sarcina.valoare).length > SARCINA_MAX) return refuz(plan, `sarcina are peste ${SARCINA_MAX} de caractere`)
  let p = plan
  if (numeCurat(nume) !== e.nume) { const r = redenumeste(p, id, nume, { azi }); if (!r.ok) return refuz(plan, r.motiv); p = r.plan }
  if (JSON.stringify(sarcinaCurata(sarcina)) !== JSON.stringify(e.sarcina)) { const r = seteazaSarcina(p, id, sarcina, { azi }); if (!r.ok) return refuz(plan, r.motiv); p = r.plan }
  return p === plan ? refuz(plan, 'nimic de schimbat') : reusit(p)
}
// Dizolvare: membrii echipei merg în Nealocați în zilele care se mai pot schimba (azi și după). Echipa dispare din plan doar dacă nu mai are pe nimeni
// în nicio zi; dacă are oameni în zilele trecute, rămâne (goală de azi încolo), ca trecutul să nu se schimbe.
export function dizolva(plan, id, { azi = null } = {}) {
  if (!echipaDupaId(plan, id)) return refuz(plan, 'echipa nu există')
  const idx = zileEditabile(plan, azi)
  if (!idx.length) return refuz(plan, 'zilele trecute nu se mai schimbă')
  const nouA = {}, nouB = {}
  let ramane = false
  for (const c of plan.ordine) {
    const v = plan.alocare[c], b = plan.baza[c]
    const w = v.map((x, i) => (x === id && idx.includes(i) ? null : x)), y = b.map((x, i) => (x === id && idx.includes(i) ? null : x))
    nouA[c] = w.every((x, i) => x === v[i]) ? v : Object.freeze(w)
    nouB[c] = y.every((x, i) => x === b[i]) ? b : y.every((x, i) => x === nouA[c][i]) ? nouA[c] : Object.freeze(y)
    if (nouA[c].includes(id) || nouB[c].includes(id)) ramane = true
  }
  const echipe = ramane ? faraBifa(plan.echipe, new Set([id])) : Object.freeze(plan.echipe.filter(e => e.id !== id))
  if (ramane && plan.ordine.every(c => nouA[c] === plan.alocare[c] && nouB[c] === plan.baza[c])) return refuz(plan, 'echipa nu are pe nimeni de azi încolo')
  return { ...reusit(cuPlan(plan, { echipe, alocare: Object.freeze(nouA), baza: Object.freeze(nouB) })), ramane }
}

// ── Preluarea de pe o zi pe alta (decizia owner-ului 30.12.2026) ───────────────────────────────────────────────────────────────
// Ziua planificată, în forma care se va salva în pasul 2: echipele + componenta de bază (se preia) + excepțiile „doar ziua” (NU se preiau).
export function ziPlanificata(plan, i) {
  const baza = {}, exceptii = {}
  for (const c of plan.ordine) {
    const b = plan.baza[c][i], a = plan.alocare[c][i]
    if (b !== null) baza[c] = b
    if (a !== b) exceptii[c] = a
  }
  // `ordine` = ordinea membrilor (explicită: în BD rândurile nu au ordine implicită). Sarcina = cea EFECTIVĂ a zilei (sarcinaZi). Pentru preluarea
  // în săptămâna următoare (ziua 6, duminica) ea e sarcina săptămânii, ca în contract (§4.2: sarcinile fixate nu se preiau): o zi se fixează doar
  // când a trecut, iar o săptămână a cărei duminică a trecut nu se mai schimbă.
  return Object.freeze({ zi: plan.zile[i], echipe: plan.echipe.map(e => ({ id: e.id, nume: e.nume, sarcina: sarcinaZi(plan, e.id, i) })), baza, exceptii, ordine: Object.keys(baza) })
}
// Săptămâna fără plan propriu pornește din ULTIMA zi planificată (orice distanță: weekend, sărbători, săptămâni fără plan):
// aceleași echipe (id, nume, sarcină, ordine) și aceiași membri, în toate cele 7 zile, din componenta de BAZĂ. Excepțiile și bifa „completă” nu se preiau.
// Resursele care nu mai sunt în lista săptămânii se raportează în `corectii` (nu dispar tăcut); cele noi pornesc din Nealocați.
export function preiaPlan({ sursa, saptamana, resurse, sursaPreluare = 'plan' }) {
  if (!sursa || !eZi(sursa.zi)) throw new Error('ziua din care se preia lipsește')
  if (sursa.zi >= saptamana) throw new Error('se preia doar dintr-o zi anterioară săptămânii')
  const chei = new Set(resurse.map(r => r.cheie))
  const alocare = {}, lipsa = []
  for (const [c, e] of Object.entries(sursa.baza || {})) {
    if (!chei.has(c)) { lipsa.push({ cheie: c, zi: sursa.zi, echipa: e, tip: 'resursa_lipsa' }); continue }
    alocare[c] = Array(7).fill(e)
  }
  const echipe = (sursa.echipe || []).map(e => ({ id: e.id, nume: e.nume, sarcina: e.sarcina ?? null }))
  // ordinea membrilor din echipe vine din ziua preluată (nu din lista nouă de resurse); ceilalți își păstrează locul din listă
  const ord = Array.isArray(sursa.ordine) ? sursa.ordine : Object.keys(sursa.baza || {})
  const poz = new Map(ord.map((c, k) => [c, k]))
  const eMembru = r => poz.has(r.cheie) && alocare[r.cheie] !== undefined
  const membri = resurse.filter(eMembru).sort((a, b) => poz.get(a.cheie) - poz.get(b.cheie))
  let k = 0
  const resurseOrd = resurse.map(r => (eMembru(r) ? membri[k++] : r))
  const r = creeazaPlan({ saptamana, resurse: resurseOrd, echipe, alocare, preluatDin: sursa.zi, sursaPreluare })
  return { plan: r.plan, corectii: [...lipsa, ...r.corectii] }
}
// Dintre săptămânile planificate ({ luni: plan }), ziua din care pornește săptămâna `luni`: duminica ultimei săptămâni planificate dinaintea ei
// (null = niciuna). Săptămânile de după nu contează: preluarea merge doar înainte, iar trecutul nu se schimbă.
export function ultimaZiPlanificata(planificate, luni) {
  let best = null
  // o intrare a cărei cheie nu e săptămâna planului (date stricate) nu se folosește: altfel s-ar prelua dintr-o zi greșită
  for (const [l, p] of Object.entries(planificate || {})) if (p?.saptamana === l && l < luni && (!best || l > best)) best = l
  return best ? ziPlanificata(planificate[best], 6) : null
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
  // componenta de bază (ce se preia mai departe) trebuie să trimită și ea doar spre echipe existente sau Nealocați
  const ids = new Set(plan.echipe.map(e => e.id))
  for (const c of plan.ordine) {
    const b = plan.baza?.[c]
    if (!Array.isArray(b) || b.length !== 7) { pierduti++; continue }
    for (const x of b) if (x !== null && !ids.has(x)) pierduti++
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
// Trecerea de la planul `a` la planul `b` (un pas de anulare / refacere) ar schimba o zi dinaintea lui `azi`? (ce se vede SAU baza; iar dacă toată
// săptămâna a trecut, și echipele: nume, sarcini, echipe noi / dizolvate). Fila poate sta deschisă peste miezul nopții: un pas făcut ieri pe ziua
// de ieri nu se mai anulează azi.
export function schimbaTrecutul(a, b, azi) {
  if (!azi || a === b) return false
  const trecute = TOATE.filter(i => a.zile[i] < azi)
  if (!trecute.length) return false
  for (const c of new Set([...a.ordine, ...b.ordine])) {
    for (const i of trecute) if (a.alocare[c]?.[i] !== b.alocare[c]?.[i] || a.baza[c]?.[i] !== b.baza[c]?.[i]) return true
  }
  if (trecute.length === 7) {
    const amprenta = p => JSON.stringify(p.echipe.map(e => [e.id, e.nume, e.sarcina, e.completa === true]))   // și bifa „completă” (ține de săptămână)
    if (amprenta(a) !== amprenta(b)) return true
  }
  return false
}
// Schimbări NESALVATE rămase pe zile care între timp au trecut (fila stă deschisă peste miezul nopții): serverul refuză toată salvarea
// (PLAN_ZI_TRECUTA), deci ecranul le arată ÎNAINTE de salvare și omul alege (renunță la ele / exportă / reîncarcă). Nimic nu dispare pe tăcute.
// = mutările din diferente(baza, plan) cu zi < azi (exact ce ar refuza serverul).
export const mutariPeZileTrecute = (baza, plan, azi) => (!azi || !baza || !plan ? [] : diferente(baza, plan).mutari.filter(m => m.zi < azi))
// Renunțarea EXPLICITĂ la ele (un pas în istoric, cu mesaj): zilele `< azi` revin la planul citit (ce se vede ȘI baza), restul rămâne cum e.
// O echipă a bazei scoasă de pe ecran (dizolvată) care avea oameni pe acele zile revine (goală de azi încolo, ca după o dizolvare cu trecut), cu
// numele și sarcina din bază; dacă numele ei e luat între timp de altă echipă = refuz (omul redenumește). `restaurate` = numele echipelor readuse.
export function scoateTrecutul(baza, plan, azi) {
  if (!baza || !azi || baza.saptamana !== plan.saptamana) return refuz(plan, 'nimic de scos')
  const trec = TOATE.filter(i => plan.zile[i] < azi)
  const nouA = { ...plan.alocare }, nouB = { ...plan.baza }
  const lipsa = new Set()
  let n = 0
  for (const c of plan.ordine) {
    const a0 = baza.alocare[c], b0 = baza.baza[c], v = plan.alocare[c], b = plan.baza[c]
    if (!a0 || trec.every(i => v[i] === a0[i] && b[i] === b0[i])) continue
    const w = [...v], x = [...b]
    for (const i of trec) { w[i] = a0[i]; x[i] = b0[i] }
    for (const y of [...w, ...x]) if (y !== null && !echipaDupaId(plan, y)) lipsa.add(y)
    nouA[c] = Object.freeze(w); nouB[c] = x.every((y, i) => y === w[i]) ? nouA[c] : Object.freeze(x)
    n++
  }
  if (!n) return refuz(plan, 'nicio schimbare pe zilele trecute')
  let echipe = plan.echipe
  const restaurate = []
  for (const id of lipsa) {
    const e = echipaDupaId(baza, id)
    if (!e) return refuz(plan, 'o zi trecută trimite spre o echipă necunoscută: reîncarcă planul')
    const [, err] = valideazaNume({ echipe }, e.nume)
    if (err) return refuz(plan, `echipa „${e.nume}” avea oameni în zilele trecute, dar numele ei e luat acum de altă echipă: redenumește-o, apoi reîncearcă`)
    echipe = Object.freeze([...echipe, Object.freeze({ id: e.id, nume: e.nume, sarcina: e.sarcina, completa: false })])
    restaurate.push(e.nume)
  }
  return { ...reusit(cuPlan(plan, { echipe, alocare: Object.freeze(nouA), baza: Object.freeze(nouB) })), n, restaurate }
}

// ── Diferența față de planul inițial (ce va trimite salvarea din pasul 2) ───────────────────────────────────────────────────────
// Fiecare mutare pe zi poartă AMBELE valori, explicit: `de` / `la` = ce se vede în ziua aceea, `deBaza` / `laBaza` = componenta care se preia
// mai departe. Doar ce se vede NU ajunge: „doar ziua → C” și „de la ziua asta → B, apoi doar ziua → C” arată la fel, dar preiau A, respectiv B.
// `exceptie` = (la ≠ laBaza), redundant, ca verificare (aplicaDiferente refuză un payload în care nu se potrivește).
// Echipele SCHIMBATE într-o diferență (contractul bifei, decizia owner-ului 30.12.2026, runda 3): redenumite, cu sarcina schimbată sau cu un membru
// care intră / iese într-o zi (ce se VEDE: mutare cu de ≠ la; `de` = echipa din care pleacă, `la` = cea în care intră). O mutare doar pe componenta
// de bază (de = la) nu schimbă echipa din săptămâna asta (în ecran nu scoate bifa). Aceeași regulă în client (diferente) și pe server (aplicaDiferente).
export function echipeSchimbate(dif) {
  const s = new Set()
  for (const r of dif.redenumite || []) s.add(r.id)
  for (const x of dif.sarcini || []) s.add(x.id)
  for (const m of dif.mutari || []) if (m.de !== m.la) { if (m.de !== null) s.add(m.de); if (m.la !== null) s.add(m.la) }
  return s
}
// Bifa „completă” în diferență (contractul pentru salvarea din pasul 2):
//   • echipă SCHIMBATĂ în aceeași diferență (echipeSchimbate) și fără intrare în `complete` = serverul îi scoate bifa (orice ar fi avut);
//   • omul a rebifat-o după schimbare = intrare EXPLICITĂ { id, de: true, la: true } (sau { de: false, la: true } dacă nu era bifată la pornire);
//   • echipă neschimbată: intrare doar dacă bifa s-a schimbat (de ≠ la); echipa nouă pornește nebifată (de: false).
// `de` = bifa din planul de pornire, mereu. O intrare cu de = la e permisă DOAR ca { true, true } pe o echipă schimbată.
export function diferente(initial, curent) {
  const ini = new Map(initial.echipe.map(e => [e.id, e])), cur = new Map(curent.echipe.map(e => [e.id, e]))
  const echipeNoi = curent.echipe.filter(e => !ini.has(e.id)).map(e => ({ id: e.id, nume: e.nume, sarcina: e.sarcina }))
  const echipeDizolvate = initial.echipe.filter(e => !cur.has(e.id)).map(e => ({ id: e.id, nume: e.nume }))
  const redenumite = [], sarcini = [], complete = []
  for (const e of curent.echipe) {
    const a = ini.get(e.id)
    if (a && a.nume !== e.nume) redenumite.push({ id: e.id, de: a.nume, la: e.nume })
    if (a && JSON.stringify(a.sarcina) !== JSON.stringify(e.sarcina)) sarcini.push({ id: e.id, de: a.sarcina, la: e.sarcina })
  }
  // mutările pe zi: se schimbă ce se vede SAU componenta de bază; `exceptie` = noua valoare e o excepție „doar ziua” (nu se preia)
  const mutari = []
  if (initial.saptamana === curent.saptamana) {
    for (const c of curent.ordine) {
      const a = initial.alocare[c], b = curent.alocare[c], ab = initial.baza?.[c] || a, bb = curent.baza?.[c] || b
      if (!a) continue
      for (let i = 0; i < 7; i++) if (a[i] !== b[i] || ab[i] !== bb[i]) mutari.push({ cheie: c, zi: curent.zile[i], de: a[i], la: b[i], deBaza: ab[i], laBaza: bb[i], exceptie: b[i] !== bb[i] })
    }
  }
  // bifa: intrare doar unde starea finală diferă de ce ar face serverul fără ea (schimbată → nebifată; altfel → cum era)
  const schimbate = echipeSchimbate({ redenumite, sarcini, mutari })
  for (const e of curent.echipe) {
    const a = ini.get(e.id)
    const de = a?.completa === true, la = e.completa === true
    const faraIntrare = a && schimbate.has(e.id) ? false : de
    if (la !== faraIntrare) complete.push({ id: e.id, de, la })
  }
  return { echipeNoi, echipeDizolvate, redenumite, sarcini, complete, mutari,
    gol: !echipeNoi.length && !echipeDizolvate.length && !redenumite.length && !sarcini.length && !complete.length && !mutari.length }
}
// Aplică o diferență peste planul inițial = ce va face RPC-ul din pasul 2 (aici: dovada că payload-ul ajunge ca să refacă EXACT ce se vede și baza).
// Refuz (excepție, nimic aplicat pe jumătate): mutare care nu pornește din planul inițial (de / deBaza), `exceptie` contradictoriu, echipă necunoscută,
// zi / resursă necunoscută, echipă dizolvată / redenumită care nu există, echipă nouă cu id deja folosit, echipă dizolvată care mai are pe cineva
// după mutările din payload (mutări lipsă: nu se golește nimic pe tăcute); bifă „completă” care nu pornește din planul inițial (`de`), cu valori
// ne-booleene, dublată, pe o echipă care nu există după diferență sau cu de = la în afara singurului caz permis ({ true, true } pe o echipă schimbată).
// Bifa (contractul de la `diferente`): echipa SCHIMBATĂ în diferență pierde bifa, dacă intrarea explicită din `complete` nu spune altfel.
export function aplicaDiferente(initial, dif) {
  const dizolvate = new Set()
  for (const e of dif.echipeDizolvate || []) { if (!echipaDupaId(initial, e.id)) throw new Error('echipă dizolvată necunoscută: ' + e.id); dizolvate.add(e.id) }
  const nume = new Map((dif.redenumite || []).map(r => [r.id, r])), sarc = new Map((dif.sarcini || []).map(s => [s.id, s]))
  for (const [id, r] of nume) { const e = echipaDupaId(initial, id); if (!e || dizolvate.has(id) || e.nume !== r.de) throw new Error('redenumire care nu pornește din planul inițial: ' + id) }
  for (const [id, s] of sarc) { const e = echipaDupaId(initial, id); if (!e || dizolvate.has(id) || JSON.stringify(e.sarcina) !== JSON.stringify(s.de)) throw new Error('sarcină care nu pornește din planul inițial: ' + id) }
  const schimbate = echipeSchimbate(dif)
  const bife = new Map()
  for (const b of dif.complete || []) {
    if (typeof b.de !== 'boolean' || typeof b.la !== 'boolean' || bife.has(b.id)) throw new Error('bifă „completă” invalidă sau dublată: ' + b.id)
    // de = la: doar rebifarea după schimbare ({ true, true } pe o echipă schimbată); altfel intrarea nu spune nimic = payload greșit
    if (b.de === b.la && !(b.de === true && schimbate.has(b.id))) throw new Error('bifă „completă” invalidă (de = la pe o echipă neschimbată): ' + b.id)
    bife.set(b.id, b)
  }
  const echipe = initial.echipe.filter(e => !dizolvate.has(e.id)).map(e => ({ id: e.id, nume: nume.get(e.id)?.la ?? e.nume, sarcina: sarc.has(e.id) ? sarc.get(e.id).la : e.sarcina, completa: e.completa === true, initial: e.completa === true }))
  for (const e of dif.echipeNoi || []) { if (echipaDupaId(initial, e.id)) throw new Error('echipă nouă cu id existent: ' + e.id); echipe.push({ id: e.id, nume: e.nume, sarcina: e.sarcina, completa: false, initial: false }) }
  // regula serverului: echipa schimbată pierde bifa (fără să se uite la ce a trimis clientul despre ea)
  for (const e of echipe) if (schimbate.has(e.id)) e.completa = false
  // apoi intrările explicite: `de` = starea din planul inițial (echipa nouă pornește nebifată), `la` = starea de salvat
  for (const [id, b] of bife) {
    const e = echipe.find(x => x.id === id)
    if (!e || e.initial !== b.de) throw new Error('bifă „completă” care nu pornește din planul inițial: ' + id)
    e.completa = b.la
  }
  for (const e of echipe) delete e.initial
  const ids = new Set(echipe.map(e => e.id))
  const al = {}, bz = {}
  for (const c of initial.ordine) { al[c] = [...initial.alocare[c]]; bz[c] = [...initial.baza[c]] }
  for (const m of dif.mutari || []) {
    const i = initial.zile.indexOf(m.zi)
    if (i < 0 || !al[m.cheie]) throw new Error('mutare pe o zi / resursă necunoscută: ' + m.cheie + ' ' + m.zi)
    if (initial.alocare[m.cheie][i] !== m.de || initial.baza[m.cheie][i] !== m.deBaza) throw new Error('mutare care nu pornește din planul inițial: ' + m.cheie + ' ' + m.zi)
    for (const x of [m.la, m.laBaza]) if (x !== null && !ids.has(x)) throw new Error('mutare spre o echipă necunoscută: ' + x)
    if (m.exceptie !== (m.la !== m.laBaza)) throw new Error('exceptie contradictorie: ' + m.cheie + ' ' + m.zi)
    al[m.cheie][i] = m.la; bz[m.cheie][i] = m.laBaza
  }
  for (const c of initial.ordine) for (const v of [al[c], bz[c]]) for (const x of v) if (x !== null && !ids.has(x)) throw new Error('echipă dizolvată care mai are resurse (mutări lipsă): ' + x + ' ' + c)
  return creeazaPlan({ saptamana: initial.saptamana, resurse: initial.ordine.map(c => initial.resurse[c]), echipe, alocare: al, baza: bz,
    preluatDin: initial.preluatDin, sursaPreluare: initial.sursaPreluare }).plan
}

// ── Avertismente ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Nu blochează mutarea. nivel: 'grav' (se confirmă la mutarea într-o echipă) | 'atentie' | 'neverificat' (datele nu s-au putut citi —
// NICIODATĂ „în regulă”, L18). Contextul (ctx) vine din citiri (echipePlanDate.js) sau din generatorul sintetic:
//   concedii    { stare: 'ok'|'neverificat'|'eroare', motiv, perOm: { cheie: [{ de, pana, status }] } }
//   autorizatii { stare, motiv, perOm: { cheie: [{ data_expirare, fara_expirare, inlocuita }] } }   (doar pentru sudori)
//   utilaje     { stare, motiv, per: { cheie: { stare, clasa, itp_ok, itp_exp, service_ok, vazutInStare: bool } } }
//   prezenta    { cheie: [bool × 7] }   (omul are alocare pe proiect / utilajul e alocat pe șantier în ziua respectivă)
//   externe     { cheie: [[texte] × 7] } (același om / utilaj pe ALT proiect / șantier în aceeași zi)
//   externeStare { stare, motiv, peTip: { om: { stare, motiv }, utilaj: { stare, motiv } } }   (lipsă = neverificat)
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
  // citirea dublurilor eșuată / lipsă = „neverificat” pe cartonaș (L18), pe tipul afectat (oameni sau utilaje / mașini)
  const es = ctx.externeStare?.peTip?.[r.tip === 'om' ? 'om' : 'utilaj'] ?? ctx.externeStare
  if (!es || es.stare !== 'ok') out.push(av('extern_neverificat', 'neverificat', 'Dublurile pe alte proiecte nu s-au putut verifica' + (es?.motiv ? ': ' + es.motiv : '')))
  const dub = ctx.dubluriImport?.[r.cheie]?.[i]
  if (dub?.length) out.push(av('dublura_import', 'grav', 'În alocările existente apare în două echipe în aceeași zi: ' + dub.join(', ')))
  // fără alocare OFICIALĂ = doar notă discretă (în detaliile cartonașului), nu avertisment: alocările oficiale sunt aproape goale azi (owner, 30.12.2026)
  const prez = ctx.prezenta?.[r.cheie]
  if (prez && prez[i] === false) out.push(av('in_afara_alocarii', 'nota', r.tip === 'om' ? 'Fără alocare oficială pe proiect' : 'Fără alocare oficială pe șantier'))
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
      if (!NIVELURI.includes(a.nivel)) continue   // notele discrete nu se numără
      total[a.nivel]++
      const pe = (peEchipa[e] ||= { grav: 0, atentie: 0, neverificat: 0 }); pe[a.nivel]++
    }
  }
  return { total, peEchipa }
}
// avertismentele GRAVE care trebuie confirmate înainte de o mutare într-o echipă (în Nealocați nu se confirmă nimic)
export function graveDeConfirmat(plan, harta, chei, tinta, { mod = MOD_IMPLICIT, zi = null, azi = null } = {}) {
  if (tinta === null) return []
  const idx = indiciZile(plan, mod, zi, azi) || []
  const out = []
  for (const c of chei) for (const i of idx) for (const a of harta[c]?.[i] || []) if (a.nivel === 'grav') out.push({ cheie: c, zi: plan.zile[i], text: a.text })
  return out
}
// Avertismentele unei echipe pentru bifa „Echipă completă”: ale membrilor ei, în zilele în care sunt în echipă și care se mai pot schimba
// (azi și după; `azi` null = toate). { grav, atentie, neverificat }: [{ cheie, zi, text }] — notele discrete nu intră.
export function avertismenteEchipa(plan, harta, id, { azi = null } = {}) {
  const out = { grav: [], atentie: [], neverificat: [] }
  const idx = zileEditabile(plan, azi)
  for (const c of plan.ordine) for (const i of idx) {
    if (plan.alocare[c][i] !== id) continue
    for (const a of harta?.[c]?.[i] || []) if (out[a.nivel]) out[a.nivel].push({ cheie: c, zi: plan.zile[i], text: a.text })
  }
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
  // planul sintetic e „preluat” din vinerea dinainte (ca o săptămână fără plan propriu)
  const { plan } = creeazaPlan({ saptamana: luni, resurse, echipe: ech, alocare, preluatDin: adaugaZile(luni, -3), sursaPreluare: 'sintetic' })
  // pontajul șantierului (site 1) în cele 12 zile dinainte + luni și marți: prezenții (norma goală) în ordinea înregistrării, câteva absențe (CO),
  // duminicile fără pontaj; alimentările: ~15% din utilaje / mașini pe zi pe șantier, câteva pe alt șantier sau fără șantier, remorcile niciodată
  const pontaj = [], alimentari = []
  let idP = 0, idA = 0
  const oameniK = resurse.filter(r => r.cheie.startsWith('o:')), activeK = resurse.filter(r => !r.cheie.startsWith('o:'))
  const faraAlimentare = new Set(activeK.filter((r, k) => k % 10 === 9).map(r => Number(r.cheie.slice(2))))
  for (let d = -12; d <= 1; d++) {
    const zi = adaugaZile(luni, d)
    if (new Date(zi + 'T12:00:00Z').getUTCDay() === 0) continue
    for (const [k, r] of oameniK.entries()) {
      const x = rnd()
      if (x < 0.82) pontaj.push({ id: ++idP, employee_id: Number(r.cheie.slice(2)), site_id: 1, date: zi, norma: null, created_at: `${zi}T05:${String(k % 60).padStart(2, '0')}:00Z` })
      else if (x < 0.86) pontaj.push({ id: ++idP, employee_id: Number(r.cheie.slice(2)), site_id: 1, date: zi, norma: 'CO', created_at: `${zi}T06:00:00Z` })
    }
    for (const r of activeK) {
      const id = Number(r.cheie.slice(2))
      if (faraAlimentare.has(id)) continue
      const x = rnd()
      if (x < 0.15) alimentari.push({ id: ++idA, active_id: id, site_id: 1, data_alimentare: zi })
      else if (x < 0.17) alimentari.push({ id: ++idA, active_id: id, site_id: 2, data_alimentare: zi })
      else if (x < 0.175) alimentari.push({ id: ++idA, active_id: id, site_id: null, data_alimentare: zi })
    }
  }
  const active = activeK.map(r => ({ id: Number(r.cheie.slice(2)), faraAlimentare: faraAlimentare.has(Number(r.cheie.slice(2))) }))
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
  return { plan, ctx, pontaj, alimentari, active, siteId: 1 }
}

// N mutări aleatoare (sămânță fixă) cu invariantele verificate după FIECARE mutare, apoi anulare până la început.
// Raport: mutări aplicate, refuzate, pierduți, dublați (cumulat pe toate verificările), zile trecute schimbate (trebuie 0), avertismente grave, timp,
// anulare completă, plus preluarea în săptămâna următoare verificată la final (din baza duminicii, fără excepții).
export function ruleazaMutariAleatoare(plan, harta, { n = 1000, samanta = 7, ceas = () => Date.now(), azi = null } = {}) {
  const rnd = prng(samanta), rndB = prng(samanta * 31 + 17)
  const t0 = ceas()
  let ist = istoricNou(plan)
  let mutari = 0, refuzate = 0, refuzuriCuSchimbare = 0, pierduti = 0, dublati = 0, grave = 0, trecutSchimbat = 0, bife = 0, editari = 0
  let diferenteVerificate = 0, diferenteGresite = 0, rebifari = 0
  const chei = plan.ordine
  const trecut = TOATE.filter(i => ziTrecuta(plan, i, azi))
  // payload-ul salvării (diferența față de planul de pornire) reface exact ce se vede ȘI baza, plus echipele (nume, sarcină, bifa „completă”);
  // verificat pe parcurs (cel mult ~2000 de verificări), nu doar la final; `rebifari` = intrări care bifează o echipă SCHIMBATĂ (bifată după schimbare)
  const pasDif = Math.max(1, Math.ceil(n / 2000))
  const ech = p => JSON.stringify(p.echipe.map(e => [e.id, e.nume, e.sarcina, e.completa === true]))
  const difCorecta = p => {
    try {
      const d = diferente(plan, p), sch = echipeSchimbate(d)
      rebifari += d.complete.filter(b => b.la && sch.has(b.id)).length
      const q = aplicaDiferente(plan, d)
      return ech(q) === ech(p) && p.ordine.every(c => TOATE.every(i => q.alocare[c][i] === p.alocare[c][i] && q.baza[c][i] === p.baza[c][i]))
    } catch { return false }
  }
  for (let k = 0; k < n; k++) {
    const p = ist.prezent
    const cate = 1 + Math.floor(rnd() * 5)
    const sel = [...new Set(Array.from({ length: cate }, () => alege(rnd, chei)))]
    const x = rnd()
    const tinta = x < 0.15 ? null : x < 0.18 ? 'inexistenta' : alege(rnd, p.echipe.length ? p.echipe : [{ id: null }]).id
    const mod = alege(rnd, ['de_la', 'de_la', 'zi', 'saptamana'])
    const zi = alege(rnd, p.zile)
    grave += graveDeConfirmat(p, harta, sel, tinta === 'inexistenta' ? null : tinta, { mod, zi, azi }).length
    const r = muta(p, sel, tinta, { mod, zi, azi })
    if (r.ok) mutari++; else { refuzate++; if (r.plan !== p) refuzuriCuSchimbare++ }   // un refuz care schimbă planul = defect
    ist = aplica(ist, r)
    const inv = verificaInvariante(ist.prezent)
    pierduti += inv.pierduti; dublati += inv.dublati
    for (const c of sel) for (const i of trecut) if (ist.prezent.alocare[c][i] !== plan.alocare[c][i] || ist.prezent.baza[c][i] !== plan.baza[c][i]) trecutSchimbat++
    // bifa „Echipă completă” și editorul echipei, din alt șir aleator (mutările rămân aceleași pentru aceeași sămânță): intră în istoric și în diferență
    const y = rndB()
    if (y < 0.12 && ist.prezent.echipe.length) {
      const e = alege(rndB, ist.prezent.echipe)
      const rb = marcheazaCompleta(ist.prezent, e.id, rndB() < 0.75, { azi })
      if (rb.ok) bife++
      ist = aplica(ist, rb)
    } else if (y < 0.14 && ist.prezent.echipe.length) {
      const e = alege(rndB, ist.prezent.echipe)
      // numele: o dată din două redenumire (cu revenire la numele de bază), ca redenumirea + rebifarea să treacă prin diferență
      const baza = e.nume.replace(/ \(r\)$/, '')
      const re = editeazaEchipa(ist.prezent, e.id, { nume: rndB() < 0.5 ? e.nume : (baza === e.nume ? baza + ' (r)' : baza), sarcina: { tip: 'text', valoare: 'Sarcina ' + k } }, { azi })
      if (re.ok) editari++
      ist = aplica(ist, re)
    }
    if (k % pasDif === pasDif - 1) { diferenteVerificate++; if (!difCorecta(ist.prezent)) diferenteGresite++ }
  }
  // preluarea: săptămâna următoare pornește din BAZA duminicii (excepțiile nu trec)
  const fin = ist.prezent
  const urm = preiaPlan({ sursa: ziPlanificata(fin, 6), saptamana: adaugaZile(fin.saptamana, 7), resurse: fin.ordine.map(c => fin.resurse[c]) }).plan
  const preluareCorecta = fin.ordine.every(c => urm.alocare[c].every(x => x === fin.baza[c][6]))
  diferenteVerificate++; if (!difCorecta(fin)) diferenteGresite++
  const diferentaCorecta = diferenteGresite === 0
  while (ist.trecut.length) ist = anuleaza(ist)
  return { mutari, refuzate, refuzuriCuSchimbare, pierduti, dublati, trecutSchimbat, preluareCorecta, diferentaCorecta, diferenteVerificate, diferenteGresite, rebifari,
    bife, editari, avertismenteGrave: grave, timpMs: Math.max(0, ceas() - t0), anulareCompleta: ist.prezent === plan }
}
