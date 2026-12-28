// Salvarea comenzii furnizor pe SERVER (migrarea 20270326a, RPC fn_cf_salveaza): ecranul nu mai scrie antetul și reperele în cereri
// separate (INSERT / DELETE / INSERT), ci trimite într-un singur apel TOT ce a hotărât omul — antetul, lista completă a reperelor (cu valorile
// CITITE pe fiecare, pentru CAS pe rând), legătura cu cererea internă — plus versiunea comenzii (updated_at citit la deschidere) și o cheie de
// intenție (L04 / L05: generată înaintea primului apel, refolosită IDENTIC la reîncercare după un răspuns pierdut).
// Serverul scrie totul într-o tranzacție sau nimic; pragul de 2.500 lei îl judecă o singură dată, pe totalul FINAL (nu pe reper).
// Aici stau doar funcțiile pure (încărcătura, citirea răspunsului, reconcilierea formularului după conflict) — testabile fără DOM.
import { uuidNou, MESAJ_NECUNOSCUT } from './achizitiiRetur.js'

export const RPC_SALVARE = 'fn_cf_salveaza'
export const MODURI_SALVARE = ['salveaza', 'linii', 'emite']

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
// ce se schimbă pe reper ({ cantitate, observatii, termen_livrare } parțial sau { sterge: true }) ori null (neschimbat)
export function liniiExistentePentruServer(comanda, schimbare = () => null) {
  return sortate(comanda?.linii).map(l => {
    const s = schimbare(l) || {}
    if (s.sterge) return { id: l.id, citit: cititLinie(l), sterge: true }
    return {
      id: l.id, citit: cititLinie(l), denumire: l.denumire, um: l.um ?? null,
      cantitate: s.cantitate !== undefined ? s.cantitate : Number(l.cantitate),
      pret_unitar: numarSauNull(l.pret_unitar),
      termen_livrare: s.termen_livrare !== undefined ? (s.termen_livrare || null) : (l.termen_livrare || null),
      observatii: s.observatii !== undefined ? s.observatii : (l.observatii ?? null),
      display_order: l.display_order ?? 0,
    }
  })
}

// planul (un singur pas) pentru executaPlan: cheia de intenție se naște aici, înaintea primului apel, și rămâne în registrul local
export function planSalvare({ comandaId = null, versiune = null, antet = {}, linii = null, mod = 'salveaza', gen = uuidNou }) {
  if (!MODURI_SALVARE.includes(mod)) return { eroare: `Mod de salvare necunoscut: ${mod}.` }
  if (comandaId != null && versiune == null) return { eroare: 'Comanda nu are versiunea citită (updated_at) — reîncărcați pagina și reluați.' }
  return {
    pasi: [{ rpc: RPC_SALVARE, args: { p_cheie: gen(), p_comanda_id: comandaId, p_versiune: versiune, p_antet: antet, p_linii: linii, p_mod: mod } }],
    info: { mod, comanda_id: comandaId },
  }
}

// mesajul „conflict” al serverului (ok:false, conflict:true): nimic scris, versiunea și reperele curente vin în răspuns
export const MESAJ_CONFLICT = 'Comanda a fost modificată între timp (de altcineva sau din alt tab) — nimic nu s-a salvat. Valorile scrise rămân în formular; verificați reperele marcate și antetul față de starea curentă, apoi salvați din nou.'

// rezultatul executaPlan → ce face ecranul: { stare: 'ok' | 'conflict' | 'refuz' | 'necunoscut' | 'gol', mesaj, rezultat, reluat }
export function rezultatSalvare(rez) {
  if (!rez || rez.stare === 'gol') return { stare: 'gol', mesaj: '' }
  if (rez.stare === 'necunoscut') return { stare: 'necunoscut', mesaj: rez.mesaj || MESAJ_NECUNOSCUT }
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
export function rezolvaConflictFormular({ liniiForm, antetCitit, rezultat, cheieNoua }) {
  const rc = reconciliazaFormularDupaConflict(liniiForm, rezultat?.linii, cheieNoua)
  const dif = diferenteAntet(antetCitit, rezultat?.antet)
  const antetSchimbat = dif === null || dif.length > 0
  const note = antetSchimbat
    ? [dif === null
        ? 'Nu s-a putut verifica antetul comenzii de acum. Închideți formularul și redeschideți comanda — nimic nu s-a salvat.'
        : `Antetul comenzii a fost schimbat între timp de altcineva: ${dif.join('; ')}. Nimic nu s-a salvat. Închideți formularul și redeschideți comanda, ca să lucrați pe antetul de acum — formularul acesta nu mai trimite antetul vechi peste schimbare.`,
      ...rc.note]
    : rc.note
  return { linii: rc.linii, note, antetSchimbat, versiune: antetSchimbat ? null : (rezultat?.versiune ?? null), liniiCitite: rezultat?.linii || [] }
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
