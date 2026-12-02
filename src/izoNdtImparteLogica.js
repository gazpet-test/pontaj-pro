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
const INCREDERI = ['text', 'ai', 'necitit']
const txt = v => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim()
const esteObiect = v => !!v && typeof v === 'object' && !Array.isArray(v)

// Erorile edge-ului la care NIMIC nu s-a consumat sigur (înaintea apelului plătit, sau refuz determinist): o încercare nouă poate porni cu o
// cheie nouă. Orice altceva (termen, rețea, 5xx fără corp, „în curs”) păstrează cheia (L05): reluarea cu aceeași cheie nu plătește a doua oară.
export const ERORI_FARA_CONSUM = new Set(['cerere_invalida', 'fara_drept', 'drept_indisponibil', 'stocare_indisponibila', 'fisier_inaccesibil',
  'pdf_invalid', 'pdf_prea_mare', 'prea_multe_pagini', 'amprenta_diferita', 'parti_invalide', 'ai_neconfigurat', 'plafon_indisponibil',
  'plafon_neconfigurat', 'plafon_depasit', 'numarare_indisponibila', 'pdf_neacceptat', 'pdf_prea_multi_tokeni', 'cheie_alta_cerere', 'rezultat_invalid'])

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
 * Răspunsul `functions.invoke('izo-ndt-citeste', { mod: 'imparte' })` → { tip:'ok', propuneri, citire, cost } sau { tip, mesaj, cod, cheieNoua }.
 * tip ∈ ok | nepublicat | plafon | drept | in_curs | invalid | necunoscut | eroare. `cheieNoua` = sigur nimic consumat → încercarea următoare
 * poate avea cheie nouă; altfel (L05) se păstrează cheia.
 */
export function mapeazaRaspunsImparte({ data = null, error = null, status = null, corp = null } = {}, sursaPath) {
  const b = esteObiect(corp) ? corp : esteObiect(data) && data.success === false ? data : null
  const st = Number(status ?? error?.context?.status ?? 0)
  const cod = txt(b?.eroare ?? b?.cod ?? '')
  const msg = txt(b?.mesaj ?? '')
  const rez = (tip, mesaj, extra = {}) => ({ tip, mesaj, cod: cod || null, cheieNoua: ERORI_FARA_CONSUM.has(cod), ...extra })
  if (error || b) {
    if (cod === 'impartire_in_curs') return rez('in_curs', msg || 'O împărțire cu această cerere a pornit deja.')
    if (cod === 'fara_drept' || (!cod && (st === 401 || st === 403))) return rez('drept', msg || 'Împărțirea o pornesc doar managerul de proiect, responsabilul CTC sau owner-ul.')
    if (/plafon/.test(cod)) return rez('plafon', msg || 'Plafonul AI pentru buletinele NDT nu permite citirea antetelor acum.')
    // funcția nepublicată (404 fără corp JSON al nostru): ecranul lucrează ca până acum (ordinea livrării)
    if (!cod && st === 404) return { tip: 'nepublicat', mesaj: 'Citirea antetului nu e încă publicată pe server.', cod: null, cheieNoua: true }
    if (cod) return rez('eroare', msg || `Eroare: ${cod}.`)
    return { tip: 'necunoscut', mesaj: 'Funcția de împărțire nu a răspuns (rețea sau eroare de server). Reîncearcă: aceeași cerere nu se plătește de două ori.', cod: null, cheieNoua: false }
  }
  const propuneri = valideazaPropuneri(data, sursaPath)
  if (!propuneri) return { tip: 'invalid', mesaj: 'Răspunsul împărțirii nu are forma așteptată. Nu se folosește.', cod: null, cheieNoua: false }
  const avertismente = Array.isArray(data.avertismente) ? data.avertismente.filter(x => typeof x === 'string') : []
  const cost = Number.isFinite(data.cost_usd) ? data.cost_usd : null
  return { tip: 'ok', propuneri, pagini: data.sursa.pagini, citire: ['text', 'ai', 'nimic'].includes(data.citire) ? data.citire : 'nimic', avertismente, cost, idempotent: data.idempotent === true }
}

const ETICHETA_MOTIV = {
  metoda_contradictorie: 'paginile spun metode diferite',
  metoda_necitita: 'metoda nu s-a putut citi',
  numar_contradictoriu: 'paginile au numere diferite',
  numar_necitit: 'numărul nu s-a putut citi',
  data_contradictorie: 'paginile au date diferite',
  data_necitita: 'data nu s-a putut citi',
  numar_raport_diferit_de_anexa: 'numărul de pe raport diferă de cel de pe anexă',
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
    if (!poateDebloca) return { ok: false, eroare: 'Metoda / numărul nu corespund antetului. Corectează-le; doar managerul de proiect sau owner-ul pot încărca oricum, cu motiv.' }
    if (!deblocat) return { ok: false, eroare: 'Metoda / numărul nu corespund antetului. Corectează-le sau bifează „încarc oricum” și scrie motivul.' }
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
