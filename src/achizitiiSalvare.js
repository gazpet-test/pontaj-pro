// Salvarea comenzii furnizor pe SERVER (migrarea 20270326a, RPC fn_cf_salveaza): ecranul nu mai scrie antetul și reperele în cereri
// separate (INSERT / DELETE / INSERT), ci trimite într-un singur apel TOT ce a hotărât omul — antetul, lista completă a reperelor (cu valorile
// CITITE pe fiecare, pentru CAS pe rând), legătura cu cererea internă — plus versiunea comenzii (updated_at citit la deschidere) și o cheie de
// intenție (L04 / L05: generată înaintea primului apel, refolosită IDENTIC la reîncercare după un răspuns pierdut).
// Serverul scrie totul într-o tranzacție sau nimic; pragul de 2.500 lei îl judecă o singură dată, pe totalul FINAL (nu pe reper).
// Aici stau doar funcțiile pure (încărcătura, citirea răspunsului, reconcilierea formularului după conflict) — testabile fără DOM.
import { uuidNou, MESAJ_NECUNOSCUT, planNou, ruleazaPlan, mesajEroareCF, codCF } from './achizitiiRetur.js'

export const RPC_SALVARE = 'fn_cf_salveaza'
// r4: 'emite_aprobare' = emiterea comenzii aprobate complet (din „în aprobare”), permisă și aprobatorului ei (dreptul lui = rândul lui aprobat)
export const MODURI_SALVARE = ['salveaza', 'linii', 'emite', 'emite_aprobare']

const sortate = (linii) => (linii || []).slice().sort((a, b) => (a.display_order || 0) - (b.display_order || 0) || (a.id || 0) - (b.id || 0))
const numarSauNull = (v) => (v === '' || v == null) ? null : Number(v)
const textSauNull = (v) => { const s = String(v ?? '').trim(); return s || null }

// valorile CITITE ale unui reper, exact cum au venit din bază (numericul vine text prin PostgREST; serverul compară pe tipul coloanei):
// serverul le pune față în față cu rândul de azi și răspunde „conflict” dacă altcineva l-a schimbat între timp (L01, pe rând, nu pe poziție)
export function cititLinie(l) {
  return {
    denumire: l?.denumire ?? null, um: l?.um ?? null, cantitate: l?.cantitate ?? null, pret_unitar: l?.pret_unitar ?? null,
    termen_livrare: l?.termen_livrare ?? null, observatii: l?.observatii ?? null, comanda_linie_id: l?.comanda_linie_id ?? null,
  }
}

// rândul formularului pentru un reper existent: păstrează identitatea (id), legătura cu cererea internă și valorile citite
export function linieFormularDinComanda(l, cheie) {
  return {
    _k: cheie, id: l.id, comanda_linie_id: l.comanda_linie_id ?? null, citit: cititLinie(l), desprinde: false,
    denumire: l.denumire || '', um: l.um || '', cantitate: l.cantitate ?? '', pret_unitar: l.pret_unitar ?? '',
    termen_livrare: l.termen_livrare || '', observatii: l.observatii || '',
  }
}

// reperele formularului (modul 'salveaza') → lista pentru server: cele păstrate cu id + citit (+ desprinde, dacă omul a confirmat ruperea
// legăturii), cele noi fără id, iar reperele comenzii care nu mai sunt în formular cu `sterge` (serverul cere TOATE reperele de azi: unul
// necunoscut ecranului = conflict). Legătura cu cererea internă nu se trimite pe reperele păstrate: serverul o păstrează implicit.
export function liniiFormularPentruServer(liniiForm, liniiComanda) {
  const trimise = (liniiForm || []).map((l, i) => {
    const r = {
      denumire: String(l.denumire || '').trim(), um: textSauNull(l.um), cantitate: Number(l.cantitate), pret_unitar: numarSauNull(l.pret_unitar),
      termen_livrare: l.termen_livrare || null, observatii: textSauNull(l.observatii), display_order: i,
    }
    if (l.id != null) { r.id = l.id; r.citit = l.citit || null; if (l.desprinde) r.desprinde = true }
    else if (l.comanda_linie_id != null) r.comanda_linie_id = l.comanda_linie_id
    return r
  })
  const idsTrimise = new Set(trimise.filter(r => r.id != null).map(r => r.id))
  const sterse = sortate(liniiComanda).filter(l => !idsTrimise.has(l.id)).map(l => ({ id: l.id, citit: cititLinie(l), sterge: true }))
  return [...trimise, ...sterse]
}

// reperele EXISTENTE ale comenzii (modul 'linii': „Modifică repere”, termene, ștergere): toate, cu valorile citite; `schimbare(l)` întoarce
// ce se schimbă pe reper ({ cantitate, observatii, termen_livrare } parțial sau { sterge: true }) ori null (neschimbat).
// r6 (review r63, P1 supracomandare): modul 'linii' NU rupe legătura cu cererea internă — pe comanda emisă reducerea o păstrează (ca înainte),
// deci `desprinde` nu se trimite niciodată de aici (ruperea rămâne doar în formularul ciornei)
export function liniiExistentePentruServer(comanda, schimbare = () => null) {
  return sortate(comanda?.linii).map(l => {
    const s = schimbare(l) || {}
    if (s.sterge) return { id: l.id, citit: cititLinie(l), sterge: true }
    const r = {
      id: l.id, citit: cititLinie(l), denumire: l.denumire, um: l.um ?? null,
      cantitate: s.cantitate !== undefined ? s.cantitate : Number(l.cantitate),
      pret_unitar: numarSauNull(l.pret_unitar),
      termen_livrare: s.termen_livrare !== undefined ? (s.termen_livrare || null) : (l.termen_livrare || null),
      observatii: s.observatii !== undefined ? s.observatii : (l.observatii ?? null),
      display_order: l.display_order ?? 0,
    }
    return r
  })
}

// planul (un singur pas) pentru executaPlan: cheia de intenție se naște aici, înaintea primului apel, și rămâne în registrul local
// `descriere` = ce a cerut omul, în cuvintele ecranului (ex. „ștergerea reperului «Țeavă PE 110»”): se arată dacă intenția rămâne neconfirmată
export function planSalvare({ comandaId = null, versiune = null, antet = {}, linii = null, mod = 'salveaza', descriere = '', gen = uuidNou }) {
  if (!MODURI_SALVARE.includes(mod)) return { eroare: `Mod de salvare necunoscut: ${mod}.` }
  if (comandaId != null && versiune == null) return { eroare: 'Comanda nu are versiunea citită (updated_at) — reîncărcați pagina și reluați.' }
  return {
    pasi: [{ rpc: RPC_SALVARE, args: { p_cheie: gen(), p_comanda_id: comandaId, p_versiune: versiune, p_antet: antet, p_linii: linii, p_mod: mod } }],
    info: { mod, comanda_id: comandaId, descriere: String(descriere || '') },
  }
}

// ── r4 (review r63 pe #1541, P1 × 3): o cheie de reluare aparține unei SINGURE intenții ─────────────────────────────────────────────────
// Registrul local ține o intrare pe „loc” (salvarea unei comenzi, generarea din cererea X), dar intrarea poartă intenția COMPLETĂ: acțiunea
// (modul), comanda, reperele și conținutul (tot ce trimite, mai puțin cheia). Regula:
//  - aceeași intenție (același conținut) → se retrimite planul VECHI, cu aceeași cheie (L05: răspuns pierdut = necunoscut, nu se dublează);
//  - alt conținut (alt reper de șters, alt furnizor, alte valori) → NU se trimite nimic: intenția veche se arată omului („ai o salvare
//    neconfirmată: reia / renunță”); nicio intenție nu pleacă vreodată în numele alteia;
//  - „reia” retrimite exact planul arătat omului (dacă între timp altă filă l-a scos sau l-a înlocuit, nu se trimite nimic);
//  - „renunță” scoate doar planul arătat (nu pe al altei file); o intenție nouă care s-ar suprapune peste cea veche comisă primește oricum
//    „conflict” de la server (versiunea comenzii s-a mișcat).
//  - ștergerea după rezultat dovedit scoate doar planul trimis (dacă altă filă a scris între timp altul, acela rămâne).
// Planurile scrise de versiunea anterioară a ecranului (fără câmp de amprentă) se judecă la fel: amprenta se calculează din pași.
const canonic = v => Array.isArray(v) ? v.map(canonic)
  : (v && typeof v === 'object') ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonic(v[k])])) : v
export function amprentaIntentie(pasi) {
  if (!Array.isArray(pasi) || !pasi.length) return null
  return JSON.stringify(pasi.map(p => {
    const { p_cheie, ...rest } = (p && p.args) || {}   // eslint-disable-line no-unused-vars
    return [p?.rpc ?? null, canonic(JSON.parse(JSON.stringify(rest)))]   // ca după registru (JSON): undefined dispare, la fel în ambele
  }))
}
const acelasiPlan = (a, b) => !!a && !!b && JSON.stringify(a.pasi) === JSON.stringify(b.pasi)
const MOD_TEXT = { salveaza: 'salvarea formularului comenzii', linii: 'modificarea reperelor', emite: 'emiterea comenzii', emite_aprobare: 'emiterea comenzii aprobate' }
export function descriereIntentie(plan) {
  const a = plan?.pasi?.[0]?.args || {}
  const d = plan?.descriere || plan?.info?.descriere
  const baza = d || MOD_TEXT[a.p_mod] || 'o salvare a comenzii'
  const cand = plan?.creat_la ? new Date(plan.creat_la) : null
  return cand && !Number.isNaN(cand.getTime())
    ? `${baza} (pornită la ${cand.toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })})`
    : baza
}
export const mesajAltaIntentie = (vechi) => `Există o salvare NECONFIRMATĂ pentru aceeași comandă: ${descriereIntentie(vechi)}. Ce ați cerut acum NU s-a trimis — alegeți întâi: reluați salvarea neconfirmată sau renunțați la ea.`
export const MESAJ_REIA_DISPARUTA = 'Salvarea neconfirmată nu mai e în acest browser (a fost confirmată sau scoasă din altă filă) — nimic nu s-a trimis. Reîncărcați comanda și verificați-o.'

// ── r6 (review r63 pe #1541 r5, P1 × 2): planul ține de contul LOGAT ────────────────────────────────────────────────────────────────
// (a) Confirmarea juridică: serverul o atribuie celui din sesiune. Un plan neconfirmat care poartă bifa confirmării (p_antet.confirmare_juridica)
//     e al contului care l-a scris (`utilizator` în plan, ca la PDF-ul emiterii): alt cont — sau un plan fără cont cunoscut — NU îl reia și nu
//     îl socotește „aceeași intenție”; confirmarea se cere din nou (renunță + bifează). Planurile fără confirmare rămân ca până acum.
// (b) `utilizatorCerut` (emiterea): contul cu care s-a făcut PDF-ul; dacă sesiunea citită chiar înaintea apelului e alta, nu se trimite nimic.
const contNormal = u => (u == null ? '' : String(u).trim())
export const planCuConfirmareJuridica = plan => Array.isArray(plan?.pasi) && plan.pasi.some(p => p?.args?.p_antet?.confirmare_juridica === true)
export const planAltCont = (plan, utilizator) => planCuConfirmareJuridica(plan) && (!contNormal(plan?.utilizator) || contNormal(plan?.utilizator) !== contNormal(utilizator))
export const MESAJ_ALT_CONT = 'Salvarea neconfirmată conține confirmarea juridică bifată de alt cont — nu se reia în numele contului logat acum. Renunțați la ea, bifați din nou confirmarea juridică și salvați. Nimic nu s-a trimis.'
export const MESAJ_SESIUNE_SCHIMBATA = 'Contul logat în acest browser s-a schimbat cât se pregătea documentul — comanda NU s-a emis și nimic nu s-a trimis. Reîncărcați pagina și emiteți din nou: documentul se reface pentru contul logat.'
const sesiuneAlta = (utilizator, utilizatorCerut) => utilizatorCerut !== undefined && (!contNormal(utilizatorCerut) || contNormal(utilizator) !== contNormal(utilizatorCerut))

async function trimite({ registru, rpcFn, id, plan, reluat }) {
  const rez = await ruleazaPlan(rpcFn, plan)
  // planul iese doar la rezultat dovedit și doar dacă e tot el în registru (altă filă poate fi scris între timp alt plan)
  if (rez.stare === 'refuz' || rez.stare === 'ok') { if (acelasiPlan(registru.citeste(id), plan)) registru.sterge(id) }
  const mesaj = rez.stare === 'ok' ? '' : rez.stare === 'necunoscut' ? MESAJ_NECUNOSCUT : mesajEroareCF(rez.error)
  return { ...rez, reluat, plan, mesaj }
}

// intenția de ACUM: construită întâi, comparată cu ce e neconfirmat pe același loc
export async function executaIntentie({ registru, rpcFn, id, construieste, utilizator, utilizatorCerut }) {
  if (sesiuneAlta(utilizator, utilizatorCerut)) return { stare: 'alt_cont', mesaj: MESAJ_SESIUNE_SCHIMBATA }
  const vechi = registru.citeste(id)
  if (vechi?.corupt) {
    registru.sterge(id)
    return { stare: 'refuz', mesaj: 'Cererea salvată local e deteriorată și a fost scoasă — reîncărcați pagina și verificați ce s-a înregistrat.' }
  }
  const c = construieste()
  if (!c) return { stare: 'gol' }
  if (c.eroare) return { stare: 'refuz', faza: 'validare', mesaj: c.eroare }
  if (!Array.isArray(c.pasi) || !c.pasi.length) return { stare: 'gol' }
  if (vechi) {
    // r6: planul cu confirmarea juridică a altui cont nu e „aceeași intenție”, chiar cu același conținut (omul alege: reia = refuzat / renunță)
    if (planAltCont(vechi, utilizator) || amprentaIntentie(vechi.pasi) !== amprentaIntentie(c.pasi)) return { stare: 'alta_intentie', planVechi: vechi, mesaj: mesajAltaIntentie(vechi) }
    return trimite({ registru, rpcFn, id, plan: vechi, reluat: true })   // aceeași intenție: planul vechi, cu cheia lui
  }
  const plan = planNou(c.pasi, { ...(c.info || {}), ...(contNormal(utilizator) ? { utilizator: contNormal(utilizator) } : {}) })
  if (!registru.scrie(id, plan)) {
    return { stare: 'refuz', mesaj: 'Browserul nu permite salvarea locală a cererii (necesară pentru reîncercare sigură) — nu s-a trimis nimic.' }
  }
  return trimite({ registru, rpcFn, id, plan, reluat: false })
}
// „reia”: exact planul arătat omului; altul sau niciunul în registru = nimic trimis
export async function reiaIntentie({ registru, rpcFn, id, plan, utilizator, utilizatorCerut }) {
  if (sesiuneAlta(utilizator, utilizatorCerut)) return { stare: 'alt_cont', mesaj: MESAJ_SESIUNE_SCHIMBATA }
  const vechi = registru.citeste(id)
  if (!vechi) return { stare: 'disparuta', mesaj: MESAJ_REIA_DISPARUTA }
  if (vechi.corupt) { registru.sterge(id); return { stare: 'refuz', mesaj: 'Cererea salvată local e deteriorată și a fost scoasă — reîncărcați pagina și verificați ce s-a înregistrat.' } }
  if (!acelasiPlan(vechi, plan)) return { stare: 'alta_intentie', planVechi: vechi, mesaj: mesajAltaIntentie(vechi) }
  // r6: confirmarea juridică din plan e a altui cont (sau a unui cont necunoscut) = nu se reia; planul rămâne (contul lui îl poate relua)
  if (planAltCont(vechi, utilizator)) return { stare: 'alt_cont', planVechi: vechi, mesaj: MESAJ_ALT_CONT }
  return trimite({ registru, rpcFn, id, plan: vechi, reluat: true })
}
// „renunță”: scoate doar planul arătat omului; întoarce true dacă l-a scos
export function renuntaIntentie({ registru, id, plan }) {
  const vechi = registru.citeste(id)
  if (!vechi || vechi.corupt || !acelasiPlan(vechi, plan)) return false
  registru.sterge(id)
  return true
}
// alegerea omului pentru o intenție veche (din cardul comenzii / din cererea internă), cu două întrebări (confirma = window.confirm):
// OK la prima = reia; altfel OK la a doua = renunță; altfel nimic. Intenția cerută ACUM nu se trimite în niciun caz (se cere din nou).
// r6 (jak r1, P1): `utilizator` poate fi o funcție (citirea sesiunii); se cheamă DUPĂ dialog — cât stă deschis, sesiunea se poate schimba
// (altă filă), iar planul cu confirmarea lui A nu trebuie să plece cu sesiunea lui B
export async function alegeIntentieVeche({ registru, rpcFn, id, planVechi, confirma, utilizator }) {
  const d = descriereIntentie(planVechi)
  if (confirma(`Există o salvare NECONFIRMATĂ: ${d}.\nCe ați cerut acum NU s-a trimis.\n\nOK = reiau salvarea neconfirmată (se retrimite exact ea, fără dublare)\nAnulează = aleg dacă renunț la ea`)) {
    const cont = typeof utilizator === 'function' ? await utilizator() : utilizator
    return { actiune: 'reia', rez: await reiaIntentie({ registru, rpcFn, id, plan: planVechi, utilizator: cont }) }
  }
  if (confirma(`Renunțați la salvarea neconfirmată (${d})?\nNu se mai trimite niciodată; dacă s-a înregistrat totuși, o vedeți după reîncărcare.`)) {
    return { actiune: 'renunta', scoasa: renuntaIntentie({ registru, id, plan: planVechi }) }
  }
  return { actiune: 'nimic' }
}

// comanda furnizor generată din cererea internă (CereriInterneProiect): antetul + reperele selectate, legate de liniile cererii
// (snapshot denumire / cantitate / UM / specificații) → argumentele planSalvare. Intenția poartă furnizorul și reperele: două comenzi din
// aceeași cerere (furnizori diferiți) sunt intenții DIFERITE (r4).
export function comandaDinCerere({ cerere, lineIds, furnizorId, numeFurnizor = '', faraFormular, termen, livrareTip, moneda, curs = null, azi }) {
  const antet = {
    livrare_tip: livrareTip || 'sediu',
    moneda,
    curs_ron: curs,
    proiect_id: cerere.proiect_id,
    furnizor_id: furnizorId,
    fara_formular: !!faraFormular,
    data_emitere: faraFormular ? azi : null,
    data_livrare_estimata: termen || null,
  }
  const cerLinii = (cerere.linii || []).filter(l => (lineIds || []).includes(l.id))
  const linii = cerLinii.map((l, i) => ({
    comanda_linie_id: l.id,
    denumire: l.denumire,
    cantitate: Number(l.cantitate) || 1,
    um: l.um || null,
    observatii: l.observatii || null, // TKT-2026-0282: specificațiile din cerere trec în comanda furnizor
    display_order: i,
  }))
  const fel = faraFormular ? 'comanda telefonică (emisă direct)' : 'comanda draft'
  return { antet, linii, mod: 'salveaza',
    descriere: `${fel} către ${numeFurnizor || `furnizorul #${furnizorId}`} din cererea ${cerere.numar_comanda || `CR-${cerere.id}`} (${linii.length} ${linii.length === 1 ? 'reper' : 'repere'}: ${cerLinii.map(l => l.denumire).join(', ')})` }
}

// mesajul „conflict” al serverului (ok:false, conflict:true): nimic scris, versiunea și reperele curente vin în răspuns
export const MESAJ_CONFLICT = 'Comanda a fost modificată între timp (de altcineva sau din alt tab) — nimic nu s-a salvat. Valorile scrise rămân în formular; verificați reperele marcate și antetul față de starea curentă, apoi salvați din nou.'

// ── r7 (review r63 pe #1541 r6, P1 × 2): formularul ține de STAREA în care a fost deschis ─────────────────────────────────────────────
// Formularul (deschis doar pe ciornă) trimite starea citită la deschidere (`status_citit`); dacă între timp comanda a fost emisă (și poate
// recepționată), serverul refuză MEREU salvarea (CF_EMISA_INTRE_TIMP), și după reconcilierea unui conflict. Ecranul închide atunci formularul
// (nu-l lasă să salveze din nou): o desprindere sau un preț schimbat pe ciorna veche nu mai ajung pe comanda emisă.
export const COD_EMISA_INTRE_TIMP = 'CF_EMISA_INTRE_TIMP'
export const MESAJ_EMISA_INTRE_TIMP = 'Comanda nu mai e ciornă (a fost emisă sau trimisă în aprobare între timp) — nimic nu s-a salvat, iar formularul s-a închis. Reîncărcați comanda; modificările pe comanda emisă se fac din cardul ei (repere, termene, datele comenzii).'
// antetul formularului pentru o comandă EXISTENTĂ poartă starea citită la deschidere; la creare nu (serverul o refuză acolo)
export const cuStareCitita = (antet, comandaCitita) => (comandaCitita?.id != null ? { ...antet, status_citit: comandaCitita.status ?? null } : antet)

// rezultatul executaPlan → ce face ecranul: { stare: 'ok' | 'conflict' | 'emisa_intre_timp' | 'refuz' | 'necunoscut' | 'gol', mesaj, rezultat, reluat }
export function rezultatSalvare(rez) {
  if (!rez || rez.stare === 'gol') return { stare: 'gol', mesaj: '' }
  if (rez.stare === 'necunoscut') return { stare: 'necunoscut', mesaj: rez.mesaj || MESAJ_NECUNOSCUT }
  // r4: intenție veche neconfirmată pe același loc (nimic trimis) / „reia” fără plan în registru (nimic trimis)
  if (rez.stare === 'alta_intentie') return { stare: 'alta_intentie', planVechi: rez.planVechi, mesaj: rez.mesaj || mesajAltaIntentie(rez.planVechi) }
  if (rez.stare === 'disparuta') return { stare: 'disparuta', mesaj: rez.mesaj || MESAJ_REIA_DISPARUTA }
  // r6: plan cu confirmarea juridică a altui cont / sesiunea schimbată înaintea emiterii (nimic trimis)
  if (rez.stare === 'alt_cont') return { stare: 'alt_cont', planVechi: rez.planVechi, mesaj: rez.mesaj || MESAJ_ALT_CONT }
  if (rez.stare === 'refuz' && codCF(rez.error) === COD_EMISA_INTRE_TIMP) return { stare: 'emisa_intre_timp', mesaj: MESAJ_EMISA_INTRE_TIMP }
  if (rez.stare !== 'ok') return { stare: 'refuz', mesaj: rez.mesaj || 'Salvarea a fost refuzată.' }
  const r = rez.rezultate?.[0]
  if (!r || typeof r !== 'object' || Array.isArray(r)) {
    return { stare: 'necunoscut', mesaj: 'Serverul nu a întors rezultatul salvării — reîncărcați pagina și verificați comanda înainte de a relua.' }
  }
  if (r.conflict) return { stare: 'conflict', rezultat: r, mesaj: MESAJ_CONFLICT }
  if (r.ok !== true) return { stare: 'refuz', rezultat: r, mesaj: 'Serverul nu a confirmat salvarea — reîncărcați pagina și verificați comanda.' }
  return { stare: 'ok', rezultat: r, reluat: !!(rez.reluat || r.reluat), mesaj: '' }
}

// după „conflict”: formularul păstrează ce a scris omul, pe identitatea reperelor (id), și arată diferența față de starea curentă:
//  - reper șters de altcineva → iese din formular, cu notă;
//  - reper schimbat de altcineva → rămâne cu valorile omului, valorile citite se înlocuiesc cu cele de azi (CAS nou), cu notă;
//  - reper adăugat de altcineva → intră în formular cu valorile lui (omul îl vede și hotărăște), cu notă.
// Retrimiterea pleacă apoi ca intenție NOUĂ (cheie nouă, versiune nouă), nu ca reluare.
export function reconciliazaFormularDupaConflict(liniiForm, liniiServer, cheieNoua = () => Math.random().toString(36).slice(2, 10)) {
  const azi = new Map(sortate(liniiServer).map(l => [l.id, l]))
  const note = []
  const egal = (a, b) => JSON.stringify(cititLinie(a)) === JSON.stringify(cititLinie(b))
  const pastrate = []
  for (const l of liniiForm || []) {
    if (l.id == null) { pastrate.push(l); continue }
    const s = azi.get(l.id)
    if (!s) { note.push(`Reperul „${l.denumire || l.citit?.denumire || l.id}” a fost șters între timp și a ieșit din formular.`); continue }
    if (!egal(l.citit || {}, s)) {
      note.push(`Reperul „${s.denumire}” a fost schimbat între timp (acum: ${s.cantitate ?? '—'} ${s.um || ''} × ${s.pret_unitar ?? '—'}); valorile scrise de dvs. au rămas în formular.`)
    }
    pastrate.push({ ...l, comanda_linie_id: s.comanda_linie_id ?? null, citit: cititLinie(s) })
  }
  const vazute = new Set((liniiForm || []).filter(l => l.id != null).map(l => l.id))
  for (const s of azi.values()) {
    if (vazute.has(s.id)) continue
    note.push(`Reperul „${s.denumire}” a fost adăugat între timp și a intrat în formular.`)
    pastrate.push(linieFormularDinComanda(s, cheieNoua()))
  }
  return { linii: pastrate, note }
}

// ── r2 (review jak r1, P1): ANTETUL la conflict ──────────────────────────────────────────────────────────────────────────────────────
// Formularul trimite antetul întreg (câmpurile de mai jos). Dacă altcineva a schimbat între timp unul dintre ele, a retrimite formularul cu
// versiunea nouă ar șterge în tăcere schimbarea colegului. De aceea: antetul curent (venit în răspunsul de conflict) se compară cu cel CITIT
// la deschidere; orice diferență = formularul nu mai salvează (nu adoptă versiunea nouă) până nu e redeschis pe antetul curent.
// r3 (jak r2, P2): valorile se compară ca TEXT canonic, fără Number() (un bigint peste 2^53 sau un numeric cu multe cifre s-ar rotunji și
// două valori diferite ar părea egale). Ce nu se poate reprezenta sigur (număr JS nesigur, text nenumeric) = NECUNOSCUT → antetul „nu se știe”.
const NECUNOSCUT = Symbol('necunoscut')
const idSauNull = v => {
  if (v === '' || v == null) return null
  if (typeof v === 'number') return Number.isSafeInteger(v) && v >= 0 ? String(v) : NECUNOSCUT
  const s = String(v).trim()
  if (s === '') return null
  return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : NECUNOSCUT
}
// Cursul: domeniul coloanei (CHECK 20270325a: 0 < curs < 1000, cel mult 4 zecimale) = cel mult 7 cifre semnificative. În domeniu, numărul
// JS citit din JSON e exact valoarea din bază (două valori distincte diferă cu ≥ 0,0001, iar String() dă forma scurtă exactă). r4 (jak r3, P2):
// ce iese din domeniu — inclusiv o valoare cu mai multe zecimale, care la parsarea JSON s-ar fi putut rotunji — = NECUNOSCUT, nu „egal”.
const nrSauNull = v => {
  if (v === '' || v == null) return null
  let s
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return NECUNOSCUT
    s = String(v)
  } else {
    s = String(v).trim()
    if (s === '') return null
  }
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s)
  if (!m) return NECUNOSCUT
  const intreg = m[1].replace(/^0+(?=\d)/, ''), zecimale = (m[2] || '').replace(/0+$/, '')
  if (intreg.length > 3 || zecimale.length > 4 || (intreg === '0' && zecimale === '')) return NECUNOSCUT
  return zecimale ? `${intreg}.${zecimale}` : intreg
}
export const CAMPURI_ANTET_FORMULAR = [
  ['proiect_id', 'Proiectul', idSauNull, false],
  ['furnizor_id', 'Furnizorul', idSauNull, false],
  ['persoana_contact', 'Persoana de contact', textSauNull, true],
  ['telefon_contact', 'Telefonul de contact', textSauNull, true],
  ['livrare_tip', 'Livrarea', v => textSauNull(v) || 'santier', true],
  ['livrare_site_id', 'Șantierul de livrare', idSauNull, false],
  ['moneda', 'Moneda', textSauNull, true],
  ['curs_ron', 'Cursul', nrSauNull, true],
  ['confirmare_juridica', 'Confirmarea juridică', v => !!v, false],
  ['este_servicii', 'Felul comenzii (servicii)', v => !!v, false],
  ['observatii', 'Observațiile', textSauNull, true],
]
// câmpurile antetului formularului schimbate între `citit` (rândul de la deschidere) și `acum` (antetul din răspunsul de conflict)
export function diferenteAntet(citit, acum) {
  if (!acum || typeof acum !== 'object' || Array.isArray(acum)) return null   // necunoscut ≠ neschimbat
  const dif = []
  for (const [k, eticheta, norm, arata] of CAMPURI_ANTET_FORMULAR) {
    const a = norm(citit?.[k]), b = norm(acum[k])
    if (a === NECUNOSCUT || b === NECUNOSCUT) return null   // nu se poate compara sigur ≠ neschimbat
    if (a !== b) dif.push(arata ? `${eticheta} (acum: ${b === null ? '—' : b})` : eticheta)
  }
  return dif
}

// după „conflict”, tot ce face formularul (fără DOM, testabil):
//  - reperele: reconciliate pe identitate (reconciliazaFormularDupaConflict);
//  - reperele CITITE (baza pentru „sterge”) = cele de acum de pe server: un reper șters de altcineva nu se mai trimite ca „sterge” (altfel
//    serverul ar răspunde iar „conflict”, la nesfârșit);
//  - antetul: dacă e altul decât cel citit (sau nu se știe), versiunea NU se adoptă și formularul se blochează până la redeschidere;
//    altfel versiunea nouă se adoptă și retrimiterea pleacă drept intenție nouă.
//  - r7: starea comenzii din răspuns e alta decât cea citită la deschidere (ciorna a fost emisă între timp) → formularul se închide
//    (`stareSchimbata`), fără nicio reconciliere: serverul ar refuza oricum retrimiterea (CF_EMISA_INTRE_TIMP).
export function rezolvaConflictFormular({ liniiForm, antetCitit, rezultat, cheieNoua }) {
  if (antetCitit?.status != null && rezultat?.status !== antetCitit.status) {
    return { linii: liniiForm || [], note: [MESAJ_EMISA_INTRE_TIMP], antetSchimbat: true, stareSchimbata: true, versiune: null, liniiCitite: rezultat?.linii || [] }
  }
  const rc = reconciliazaFormularDupaConflict(liniiForm, rezultat?.linii, cheieNoua)
  const dif = diferenteAntet(antetCitit, rezultat?.antet)
  const antetSchimbat = dif === null || dif.length > 0
  const note = antetSchimbat
    ? [dif === null
        ? 'Nu s-a putut verifica antetul comenzii de acum. Închideți formularul și redeschideți comanda — nimic nu s-a salvat.'
        : `Antetul comenzii a fost schimbat între timp de altcineva: ${dif.join('; ')}. Nimic nu s-a salvat. Închideți formularul și redeschideți comanda, ca să lucrați pe antetul de acum — formularul acesta nu mai trimite antetul vechi peste schimbare.`,
      ...rc.note]
    : rc.note
  return { linii: rc.linii, note, antetSchimbat, stareSchimbata: false, versiune: antetSchimbat ? null : (rezultat?.versiune ?? null), liniiCitite: rezultat?.linii || [] }
}

// ── r2 (review jak r1, P1): PDF-ul la reluarea emiterii ──────────────────────────────────────────────────────────────────────────────
// O emitere rămasă fără răspuns se retrimite IDENTIC; PDF-ul ei a fost încărcat ÎNAINTE de primul apel (planul intră în registru abia după
// încărcare). La reluare documentul NU se regenerează și NU se rescrie (poate fi deja cel emis): se folosește calea din planul vechi.
export function pdfEmitere(planVechi, caleNoua) {
  if (!planVechi) return { cale: caleNoua(), reluare: false }
  const cale = planVechi?.pasi?.[0]?.args?.p_antet?.pdf_comanda_path
  if (typeof cale !== 'string' || !cale) return { eroare: 'Emiterea rămasă fără răspuns nu are PDF-ul înregistrat — reîncărcați pagina și verificați comanda înainte de a relua.' }
  return { cale, reluare: true }
}

// ── r5 (review r63 pe #1541 r4, P1): PDF-ul emiterii poartă semnătura celui LOGAT ───────────────────────────────────────────────────
// Planul emiterii stă în registru pe cheia (comanda, utilizator) — ID_PLAN.emitere(comandaId, uid): un alt cont care intră în același
// browser nu vede planul (și PDF-ul) altcuiva, ci emite cu documentul lui, refăcut. Utilizatorul = sesiunea din browser (cea cu care serverul
// scrie emisa_de = auth.uid()), care trebuie să fie și contul paginii (al cărui nume / semnătură intră în PDF); altfel nu se emite.
export function utilizatorEmitere(uidSesiune, uidPagina) {
  const s = uidSesiune == null ? '' : String(uidSesiune).trim(), p = uidPagina == null ? '' : String(uidPagina).trim()
  if (!s) return { eroare: 'Sesiunea a expirat sau nu se știe cine e logat — reîncărcați pagina înainte de emitere.' }
  if (s !== p) return { eroare: 'Contul logat în acest browser nu mai e cel din pagină (s-a schimbat utilizatorul) — reîncărcați pagina înainte de emitere; nimic nu s-a trimis.' }
  return { uid: s }
}

// ── r3 (review jak r2, P1): documentul TREBUIE să existe înainte de retrimiterea emiterii ──────────────────────────────────────────────
// Calea din planul vechi poate rămâne fără document (obiectul șters între timp); retrimiterea orbească ar emite comanda legată de un PDF lipsă.
// pdfInListare: răspunsul listării dosarului comenzii (storage.list) → true (există) / false (sigur lipsește) / null (nu se știe: eroare).
export function pdfInListare(raspuns, cale) {
  if (!raspuns || raspuns.error || !Array.isArray(raspuns.data) || typeof cale !== 'string') return null
  const nume = cale.slice(cale.lastIndexOf('/') + 1)
  return raspuns.data.some(o => o && o.name === nume)
}
// eroarea de încărcare „există deja” (încărcare fără suprascriere peste un obiect existent)
export function eDuplicatStorage(err) {
  if (!err) return false
  const cod = String(err.statusCode ?? err.status ?? '')
  return cod === '409' || /already exists|duplicate/i.test(String(err.message || err.error || ''))
}
// ce face reluarea emiterii, după verificarea documentului:
//  - documentul există → retrimitere identică;
//  - nu se știe (listare eșuată / comanda necitită) → NIMIC trimis, eroare (planul rămâne pentru o reîncercare);
//  - lipsește, iar comanda are deja exact calea planului (emiterea s-a comis, documentul a dispărut după) → retrimitere (serverul întoarce
//    rezultatul jurnalizat, nimic nou scris);
//  - lipsește, comanda e neemisă și la versiunea planului → documentul se REFACE pe ACEEAȘI cale (fără suprascriere), apoi retrimitere
//    identică (aceeași cheie, aceeași cale); ecranul trebuie să arate aceeași versiune, altfel PDF-ul ar ieși din alte date;
//  - lipsește și comanda s-a schimbat → retrimitere: serverul răspunde „conflict” pe versiunea veche, nimic scris (și nicio legătură spre PDF).
export function decizieReluareEmitere({ planVechi, exista, acum, versiuneEcran }) {
  const args = planVechi?.pasi?.[0]?.args
  const cale = args?.p_antet?.pdf_comanda_path
  if (typeof cale !== 'string' || !cale) return { eroare: 'Emiterea rămasă fără răspuns nu are PDF-ul înregistrat — reîncărcați pagina și verificați comanda înainte de a relua.' }
  if (exista === true) return { actiune: 'retrimite' }
  if (exista !== false) return { eroare: 'Nu s-a putut verifica PDF-ul emiterii rămase fără răspuns — nimic nu s-a trimis. Reîncercați.' }
  if (!acum || typeof acum !== 'object') return { eroare: 'Nu s-a putut reciti comanda — nimic nu s-a trimis. Reîncercați.' }
  if (acum.pdf_comanda_path === cale) return { actiune: 'retrimite' }
  const laVersiune = args.p_versiune != null && Date.parse(acum.updated_at) === Date.parse(args.p_versiune)
  if (['draft', 'in_aprobare'].includes(acum.status) && laVersiune) {
    if (versiuneEcran == null || Date.parse(versiuneEcran) !== Date.parse(args.p_versiune)) {
      return { eroare: 'PDF-ul emiterii rămase fără răspuns lipsește, iar comanda din ecran nu e cea a emiterii — reîncărcați pagina și reluați emiterea.' }
    }
    return { actiune: 'refa', dataEmitere: args.p_antet.data_emitere ?? null }
  }
  return { actiune: 'retrimite' }
}
