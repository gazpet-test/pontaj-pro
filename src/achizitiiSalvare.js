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
