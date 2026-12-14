// ═══════════════════════════════════════════════════════════════════════════
// izoNdtConfirmaToate.js — Izometrie → Buletine NDT: „✔ Confirmă buletinele curate” (07.12.2026, doar ecran)
// O ciornă e „curată” dacă rândurile ei se restaurează EXACT ca la deschiderea detaliului (aceleași funcții de mai jos, folosite și de
// BuletinDetaliu / Confirmare — L19), au 0 erori de format (pregatesteRanduriConfirmare) și 0 avertismente (calculeazaVerificari, cu
// același context: pachetele tronsonului, sudurile eliminate active, arhiva buletinelor confirmate). Contextul necitit complet = nimic eligibil.
// Ce nu e curat rămâne pentru confirmarea manuală, din detaliu (cu bifa „am verificat pe PDF”), cu motivul pe categorii.
// Confirmarea în lot cheamă fn_sud_buletin_confirma pe rând (CAS pe versiune), după o recitire completă a stării fiecărui buletin.
// ═══════════════════════════════════════════════════════════════════════════

import {
  alegeCitiriSalvate, normalizeazaCitire, randuriDinCitire, semnaturaRanduri, pregatesteRanduriConfirmare, calculeazaVerificari,
  combinaSemnaleCitiri, mapeazaEroareRpc,
} from './izoBuletineNdtLogica.js'
import { citireLocalaDinServer, randuriPentruTabel, citireConfirmareDinLocala } from './izoNdtImportDosar.js'

// ── restaurarea citirii la deschiderea ciornei (aceleași funcții în detaliu și în lot) ─────────────
const formaNumar = v => String(v ?? '').replace(/\s+/g, '').toUpperCase()
/** Citirea locală (sau lipsa ei / eroarea ei) e a acestui buletin: aceeași metodă, dată și număr (fără spații, majuscule). */
export function citireLocalaAlBuletinului(c, buletin) {
  return !c || !!c.eroare || (c.antet.metoda === buletin.metoda && c.antet.data === buletin.data_buletin
    && formaNumar(c.antet.numar) === formaNumar(buletin.numar))
}

/**
 * De ce rândurile citirii locale NU se pun automat (null = se pot pune): există o citire AI pe server (în orice stare), citirile AI nu
 * s-au putut verifica, sau în browser e păstrată o cerere de citire AI a buletinului (Jakarinos r1 P1 la import).
 */
export function motivFaraPrecompletare({ eroareCitiriAi = null, nrCitiriAi = 0, pastrate = null } = {}) {
  return eroareCitiriAi ? `citirile AI ale buletinului nu s-au putut verifica (${eroareCitiriAi})`
    : nrCitiriAi ? 'buletinul are deja o citire AI (încărcată mai jos, dacă e gata)'
    : pastrate?.intrari?.length || pastrate?.eroare ? 'în acest browser e păstrată o cerere de citire AI a buletinului' : null
}

/**
 * Citirea locală a ciornei: cea păstrată la buletin (sud_buletine.citiri) sau, doar în detaliu, cea din memoria importului.
 * @returns {{citire:object|null, dinServer:boolean, eroare:string|null}}
 */
export function citireLocalaInitiala({ buletin, citiri = null, eroare = null, memorie = null }) {
  const mem = citireLocalaAlBuletinului(memorie, buletin) ? memorie : null
  if (eroare) return { citire: mem, dinServer: false, eroare: `Citirea locală păstrată la buletin nu s-a putut citi: ${eroare}` }
  const srv = citireLocalaDinServer(citiri)
  if (srv && !citireLocalaAlBuletinului(srv, buletin)) return { citire: mem, dinServer: false, eroare: 'Citirea locală păstrată la buletin e a altui buletin (metodă / număr / dată diferite): nu se folosește.' }
  return { citire: srv || mem, dinServer: !!srv && !srv.eroare, eroare: null }
}

/** Precompletarea la deschidere din citirea locală „local_sigur” (null = nu se precompletează). `semn` = semnătura, dacă citirea e pe server. */
export function precompletareLocala(citireLocala, { faraPrecompletare = null, peServer = false } = {}) {
  const loc = citireLocala && !citireLocala.eroare ? citireLocala : null
  if (!loc || loc.stare !== 'local_sigur' || faraPrecompletare) return null
  const randuri = randuriPentruTabel(loc.randuri)
  return { randuri, citire: citireConfirmareDinLocala(loc), semn: peServer ? semnaturaRanduri(randuri) : null }
}

/** O citire AI salvată (rând sud_citiri „gata”) → citirea normalizată + rândurile tabelului; altă formă = { ok:false, mesaj }. */
export function randuriDinCitireSalvata(p) {
  const np = normalizeazaCitire({ citire: p.citire, model: p.model })
  if (!np.ok) return np
  return { ok: true, citire: np.citire, randuri: randuriDinCitire(np.citire) }
}

/** sud_suduri_eliminate (rândurile tronsonului) → cheile celor active; null = necitite (L18). */
export const cheiEliminateActive = eliminate => (Array.isArray(eliminate) ? eliminate.filter(e => e.activ).map(e => e.cheie) : null)

/**
 * Rândurile cu care s-ar deschide ciorna în detaliu, fără nicio acțiune a omului (fără memoria importului, fără browser):
 *  1. citirea locală „local_sigur” păstrată la buletin, dacă nu există citiri AI și nicio cerere AI păstrată în browser;
 *  2. altfel cea mai nouă citire AI principală „gata” (alegeCitiriSalvate), dacă NU are o a doua citire mai nouă (comparația cere omul).
 * Orice altă situație = { sursa:null, motiv } (ciorna rămâne pentru detaliu). Mai strict decât detaliul acolo unde detaliul cere omul
 * (cerere AI în browser, citire locală cu eroare, a doua citire) — niciodată alte rânduri decât detaliul.
 * @param {object} p
 * @param {object} p.buletin
 * @param {*} p.citiri          sud_buletine.citiri; `undefined` = rândul nu s-a citit
 * @param {Array|null} p.citiriAi  TOATE rândurile sud_citiri ale buletinului (orice stare); null = necitite
 * @param {{intrari:Array, eroare:string|null}|null} p.pastrate  cereriNdtPastrate(stocare, buletin.id)
 * @returns {{sursa:'locala'|'ai', randuri:Array, citire:object} | {sursa:null, motiv:string}}
 */
export function randuriInitialeCiorna({ buletin, citiri, citiriAi, pastrate }) {
  if (citiri === undefined || !Array.isArray(citiriAi)) return { sursa: null, motiv: 'necitit' }
  if (!pastrate || pastrate.eroare || pastrate.intrari?.length) return { sursa: null, motiv: 'cerere_browser' }
  const loc = citireLocalaInitiala({ buletin, citiri })
  if (loc.eroare || loc.citire?.eroare) return { sursa: null, motiv: 'citire_locala_eroare' }
  const fara = motivFaraPrecompletare({ nrCitiriAi: citiriAi.length, pastrate })
  const pre = precompletareLocala(loc.citire, { faraPrecompletare: fara, peServer: loc.dinServer })
  if (pre) return { sursa: 'locala', randuri: pre.randuri, citire: pre.citire }
  const { principal: p, alternativ: a } = alegeCitiriSalvate(citiriAi)
  if (!p) return { sursa: null, motiv: citiriAi.length ? 'citire_ai_neterminata' : loc.citire ? 'citire_locala_nesigura' : 'fara_citire' }
  if (a) return { sursa: null, motiv: 'doua_citiri' }
  const r = randuriDinCitireSalvata(p)
  if (!r.ok) return { sursa: null, motiv: 'citire_format' }
  return { sursa: 'ai', randuri: r.randuri, citire: r.citire }
}

// ── eligibilitatea ───────────────────────────────────────────────────────
/** Motivele pentru care o ciornă rămâne la confirmarea manuală (ordinea = ordinea afișării). */
export const MOTIVE_MANUALE = {
  context_incomplet: 'verificările nu s-au putut face (pachete / arhivă / suduri eliminate necitite)',
  necitit: 'citirea ciornei nu s-a putut citi',
  fara_citire: 'fără citire salvată (citește cu AI sau introdu rândurile)',
  citire_locala_nesigura: 'citire locală nesigură, fără citire AI',
  citire_ai_neterminata: 'citire AI în lucru sau eșuată',
  cerere_browser: 'o cerere de citire AI păstrată în acest browser (deschide buletinul)',
  citire_locala_eroare: 'citirea locală păstrată la buletin are o problemă',
  doua_citiri: 'două citiri AI de comparat',
  citire_format: 'citirea salvată are alt format',
  erori_format: 'rânduri cu erori de format',
  avertismente: 'avertismente de verificat pe PDF',
  versiune: 'versiunea buletinului nu e cunoscută',
}

/** Contextul verificărilor e citit complet: pachetele (Set), arhiva (listă), sudurile eliminate (listă), fără eroare. */
export const contextComplet = c => !!c && c.gata === true && !c.eroare && c.coduriPachete instanceof Set && Array.isArray(c.arhiva) && Array.isArray(c.eliminate)

/**
 * O ciornă → { eligibil:true, args } (argumentele lui fn_sud_buletin_confirma, cu versiunea citită) sau { eligibil:false, motiv }.
 * Verificările = calculeazaVerificari cu citirea și contextul ecranului individual (combinaSemnaleCitiri(citire, null) = citire).
 * @param {{coduriPachete:Set|null, arhiva:Array|null, eliminate:string[]|null, eroare:string|null, gata:boolean}} p.context
 */
export function evalueazaCiorna({ buletin, initiala, tronsonCod, context }) {
  if (!buletin || buletin.stare !== 'ciorna') return { eligibil: false, motiv: 'nu_e_ciorna' }
  if (!contextComplet(context)) return { eligibil: false, motiv: 'context_incomplet' }
  if (!Number.isSafeInteger(buletin.versiune)) return { eligibil: false, motiv: 'versiune' }
  if (!initiala?.sursa) return { eligibil: false, motiv: initiala?.motiv || 'fara_citire' }
  const pregatit = pregatesteRanduriConfirmare(initiala.randuri)
  if (!pregatit.ok) return { eligibil: false, motiv: 'erori_format', nr: pregatit.erori.length }
  const v = calculeazaVerificari({
    randuri: initiala.randuri, citire: combinaSemnaleCitiri(initiala.citire, null), buletin, tronsonCod,
    coduriPachete: context.coduriPachete, eliminate: context.eliminate, arhiva: context.arhiva,
  })
  if (v.rezumat.eroare > 0 || v.rezumat.atentie > 0) return { eligibil: false, motiv: 'avertismente', nr: v.rezumat.eroare + v.rezumat.atentie }
  return { eligibil: true, sursa: initiala.sursa, args: { p_id: buletin.id, p_versiune: buletin.versiune, p_randuri: pregatit.randuri } }
}

/**
 * Toate ciornele tronsonului → cele curate (în ordinea id-ului) + cele rămase pentru detaliu, pe motive.
 * @param {object} p
 * @param {Array} p.buletine              rândurile sud_buletine ale tronsonului
 * @param {string} p.tronsonCod
 * @param {object} p.context              { coduriPachete, arhiva, eliminate (chei active), eroare, gata }
 * @param {Map<number,*>|null} p.citiri   id → sud_buletine.citiri (cheie lipsă = rând necitit); null = necitite
 * @param {Map<number,Array>|null} p.citiriAi  id → rândurile sud_citiri (cheie lipsă = niciun rând); null = necitite
 * @param {(id:number) => object|null} p.pastrate  cererile păstrate în browser pentru buletin (cereriNdtPastrate)
 * @returns {{ciorne:number, eligibile:Array<{buletin, args, sursa}>, manuale:Object<string,Array>, contextComplet:boolean}}
 */
export function evalueazaCiorneTronson({ buletine, tronsonCod, context, citiri, citiriAi, pastrate }) {
  const ciorne = (Array.isArray(buletine) ? buletine : []).filter(b => b?.stare === 'ciorna').sort((a, b) => Number(a.id) - Number(b.id))
  const complet = contextComplet(context) && citiri instanceof Map && citiriAi instanceof Map
  const eligibile = [], manuale = {}
  for (const b of ciorne) {
    const e = !complet ? { eligibil: false, motiv: 'context_incomplet' } : evalueazaCiorna({
      buletin: b, tronsonCod, context,
      initiala: randuriInitialeCiorna({ buletin: b, citiri: citiri.has(b.id) ? citiri.get(b.id) : undefined, citiriAi: citiriAi.get(b.id) || [], pastrate: pastrate(b.id) }),
    })
    if (e.eligibil) eligibile.push({ buletin: b, args: e.args, sursa: e.sursa })
    else (manuale[e.motiv] ||= []).push(b)
  }
  return { ciorne: ciorne.length, eligibile, manuale, contextComplet: complet }
}

/**
 * Amprenta surselor din care s-a decis eligibilitatea buletinului `id` (Jakarinos r1 P1): pachetele, sudurile eliminate active, arhiva
 * ALTOR buletine confirmate, citirea locală și toate citirile AI ale buletinului. Versiunea buletinului nu se schimbă când se schimbă
 * aceste surse (ex. o citire AI nouă), deci lotul compară amprenta citită înaintea scrierii cu cea recitită după ea. Rândurile din arhivă
 * ale buletinului însuși se scot (după confirmare intră în arhivă). Surse necitite complet = null (nu se poate dovedi nimic).
 */
export function amprentaSurse({ context, citiri, citiriAi }, id) {
  if (!contextComplet(context) || !(citiri instanceof Map) || !(citiriAi instanceof Map) || !citiri.has(id)) return null
  const arhiva = context.arhiva.filter(x => x.buletin_id !== id).map(x => JSON.stringify(x)).sort()
  const ai = [...(citiriAi.get(id) || [])].sort((a, b) => Number(a.id) - Number(b.id)).map(r => [r.id, r.tip, r.stare, r.citire ?? null])
  return JSON.stringify({ pachete: [...context.coduriPachete].sort(), eliminate: [...context.eliminate].sort(), arhiva, citiri: citiri.get(id) ?? null, ai })
}

/** Aceleași argumente (buletin, versiune, rânduri) ca cele arătate în fereastra de confirmare. */
export const aceleasiArgumente = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b)

/**
 * Bucla confirmării în lot, fără React / Supabase (testabilă), fără paralelism. Pentru fiecare buletin, în ordine:
 *  valid() (ecranul e tot pe tronsonul de la pornire) → reevalueaza(id) = recitirea COMPLETĂ a stării și evalueazaCiorna pe ea →
 *  valid() → aceleași argumente ca cele arătate omului (altfel oprire: s-a schimbat ceva) → scrie(args) = fn_sud_buletin_confirma (CAS pe versiune).
 * Se oprește la prima problemă; ce s-a confirmat rămâne. Excepția sau răspunsul fără cod (rețea / 5xx) = rezultat NECUNOSCUT: nu se
 * retrimite (L05) — lista se recitește, iar o apăsare nouă pleacă de la starea recitită (versiunea veche e refuzată de server).
 * După fiecare scriere reușită: verificaDupa(id) = amprenta surselor recitită; diferită de cea dinaintea scrierii (sau necitibilă) = oprire
 * și buletinul semnalat pentru verificare în detaliu (Jakarinos r1 P1: CAS-ul pe versiune nu acoperă sursele; garanția pe server = RPC nou).
 * @returns {Promise<{reusite:number, oprit:null|'ecran'|'recitire'|'schimbat'|'eroare'|'sursa_schimbata'|'dupa', buletin?:object, tip?:string, mesaj?:string}>}
 */
export async function confirmaCiorneInLot({ lista, valid, reevalueaza, scrie, verificaDupa }) {
  let reusite = 0
  for (const x of Array.isArray(lista) ? lista : []) {
    if (!valid()) return { reusite, oprit: 'ecran' }
    let e
    try { e = await reevalueaza(x.buletin.id) } catch (err) {
      if (!valid()) return { reusite, oprit: 'ecran' }
      return { reusite, oprit: 'recitire', buletin: x.buletin, mesaj: err?.message || String(err) }
    }
    if (!valid()) return { reusite, oprit: 'ecran' }
    if (!e?.eligibil || !aceleasiArgumente(x.args, e.args)) return { reusite, oprit: 'schimbat', buletin: x.buletin, motiv: e?.motiv || null }
    if (typeof e.amprenta !== 'string') return { reusite, oprit: 'recitire', buletin: x.buletin, mesaj: 'sursele verificărilor nu s-au putut citi complet' }
    let r
    try { r = await scrie(x.args) } catch (err) { r = { data: null, error: { message: err?.message || String(err) }, status: 0 } }
    if (!r || typeof r !== 'object') r = { data: null, error: { message: 'răspuns gol' }, status: 0 }
    if (r.error) {
      const m = mapeazaEroareRpc(r.error, r.status)
      return { reusite, oprit: 'eroare', buletin: x.buletin, tip: m.tip, mesaj: m.mesaj }
    }
    reusite++
    if (!valid()) return { reusite, oprit: 'ecran' }
    let dupa
    try { dupa = await verificaDupa(x.buletin.id) } catch (err) {
      if (!valid()) return { reusite, oprit: 'ecran' }
      return { reusite, oprit: 'dupa', buletin: x.buletin, mesaj: err?.message || String(err) }
    }
    if (!valid()) return { reusite, oprit: 'ecran' }
    if (typeof e.amprenta !== 'string' || dupa !== e.amprenta) return { reusite, oprit: 'sursa_schimbata', buletin: x.buletin }
  }
  return { reusite, oprit: null }
}
