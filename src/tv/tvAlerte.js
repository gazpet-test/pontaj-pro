// Dashboard pe lucrare (TV + fila din Execuție) — REGULA ALERTELOR (31.12.2026), funcție pură, fără React / Supabase.
// Problema: 48 de alerte pe o lucrare, 31 roșii, câte una pe tot ecranul după fiecare slide = nu se mai uita nimeni.
// Regula nouă:
//  - pe tot ecranul („urgente”) intră DOAR: ITP sau RCA expirat la utilajele care SUNT pe șantier și nu stau (nici în Logistică —
//    vândut / deep sleep / nefuncțional / în service —, nici trecute „nefuncțional” în raportul de lucru) și avertizările meteo ROȘII,
//    numai dacă vremea dă nivelul (câmpul `nivel`); fără nivel = nu e urgentă.
//  - urgentele sunt GRUPATE: un ecran pe tip („ITP expirat la 5 utilaje”, dedesubt numerele, cel mult 6 + „încă N”), cel mult 3 ecrane;
//    rotația le arată o singură dată după un ciclu complet de slide-uri (tvRotatie.pasUrmator).
//  - restul (revizii depășite, rovinietă, verificări, documente care expiră, telemetrie) rămâne pe slide-ul „Alerte”, grupat pe tip, cu număr.
// L19: expirarea documentelor vine din AceeAȘI definiție ca în Logistică / Administrator (alerteFlota din adminAlerte.js), aici doar se grupează.
import { norm } from '../lib/diacritice.js'
import { alerteFlota, zileRamase } from '../adminAlerte.js'
import { filtreazaAlerteActiveStationare } from '../lib/logisticaActivStationar.js'

export const MAX_ECRANE_URGENTE = 3
export const MAX_ELEMENTE_PE_ECRAN = 6

// Tipul documentului după NUME (logistica_tipuri_documente.nume), fără diacritice / majuscule / punctuație: „ITP”, „itp.”, „R.C.A.” → itp / rca
export function cheieTipUrgent(nume) {
  const n = norm(nume).replace(/[^a-z0-9]+/g, '')
  return n === 'itp' || n === 'rca' ? n : null
}
// Avertizare meteo roșie: DOAR dacă rândul din meteo_cache are nivelul scris (azi sursa nu-l dă → nicio avertizare meteo pe tot ecranul)
export function meteoRosie(a) {
  const n = norm(a?.nivel).trim()
  return n === 'rosu' || n === 'red'
}

export const numeScurtUtilaj = a => a ? (a.nr_inmatriculare || a.cod_intern || [a.marca, a.model].filter(Boolean).join(' ') || `Utilaj #${a.id}`) : 'Utilaj'

const ORD = { critical: 0, week: 1, attention: 2 }
const TITLU_LOGISTICA = {
  revizie: { critic: 'Revizie depășită', urgent: 'Revizie în mai puțin de o săptămână', aproape: 'Revizie în curând' },
  telemetrie_veche: 'Fără date GPS recente',
}
const PRIORITATE_LOG = { critic: 'critical', urgent: 'week', aproape: 'attention' }

/**
 * @param {object} p
 *  docs, active, tipuri — ca pentru alerteFlota (documentele utilajelor de pe șantier, activele lor, tipurile de documente)
 *  logistica — rândurile din v_logistica_alerte_globale (revizii / telemetrie)
 *  idsSantier — id-urile utilajelor de pe șantier (raport + alimentări azi)
 *  stauInRaport — id-urile trecute „nefuncțional” în ultimul raport de lucru (stau: nu intră pe tot ecranul)
 *  meteo — rândul din meteo_cache (sau null)
 *  azi — 'YYYY-MM-DD' (ziua României)
 * @returns {{ urgente: Array, grupuri: Array, nrUrgente: number, nrTotal: number }}
 */
export function calculeazaAlerte({ docs = [], active = [], tipuri = [], logistica = [], idsSantier = [], stauInRaport = [], meteo = null, azi } = {}) {
  const peSantier = new Set([...idsSantier].map(String))
  const stau = new Set([...stauInRaport].map(String))
  const activPeId = new Map((active || []).map(a => [String(a.id), a]))
  const docPeId = new Map((docs || []).map(d => [String(d.id), d]))
  const tipPeId = new Map((tipuri || []).map(t => [String(t.id), t.nume]))
  const elemente = []   // { grup, titluGrup, prioritate, urgent, eticheta, ordineUrgent }

  // 1) documentele (ITP / RCA / rovinietă / verificări …): aceeași selecție ca în Logistică, apoi grupare pe tip + stare
  for (const al of alerteFlota(docs || [], (active || []).filter(a => peSantier.has(String(a.id))), tipuri || [], azi)) {
    const doc = docPeId.get(String(al.id).replace(/^flota:/, ''))
    if (!doc) continue
    const idActiv = String(doc.active_id ?? doc.entitate_id)
    const a = activPeId.get(idActiv)
    const tip = tipPeId.get(String(doc.tip_id)) || 'Document'
    const cheie = cheieTipUrgent(tip)
    const cheieGrup = cheie || norm(tip)   // cheia canonică: „ITP” și „I.T.P.” = un singur grup (altfel ocupau două din cele 3 ecrane)
    const zile = zileRamase(doc.data_expirare ? String(doc.data_expirare).slice(0, 10) : null, azi)
    const eticheta = numeScurtUtilaj(a)
    if (al.priority === 'critical') {
      const urgent = cheie != null && !stau.has(idActiv)
      elemente.push({
        grup: `doc:${cheieGrup}:expirat${urgent ? '' : cheie ? ':sta' : ''}`,
        titluGrup: urgent ? `${cheie.toUpperCase()} expirat` : `${tip}: expirat${cheie ? ' (utilaj trecut defect în raport)' : ''}`,
        prioritate: 'critical', urgent, eticheta, ordineUrgent: cheie === 'itp' ? 0 : 1,
      })
    } else if (al.priority === 'missing') {
      elemente.push({ grup: `doc:${cheieGrup}:fara_data`, titluGrup: `${tip}: fără dată de expirare`, prioritate: 'attention', urgent: false, eticheta })
    } else {
      const sapt = al.priority === 'week'
      elemente.push({ grup: `doc:${cheieGrup}:${sapt ? 'saptamana' : 'luna'}`, titluGrup: sapt ? `${tip}: expiră în cel mult 7 zile` : `${tip}: expiră în cel mult 30 de zile`,
        prioritate: sapt ? 'week' : 'attention', urgent: false, eticheta, zile })
    }
  }

  // 2) revizii / telemetrie din Logistică: doar utilajele de pe șantier, fără cele care stau (aceeași regulă ca în Logistică)
  const logSantier = filtreazaAlerteActiveStationare((logistica || []).filter(r => peSantier.has(String(r.asset_id))), active || [])
  for (const r of logSantier) {
    const a = activPeId.get(String(r.asset_id))
    const revizie = /^revizie/.test(String(r.tip || ''))
    const titlu = revizie ? (TITLU_LOGISTICA.revizie[r.nivel] || 'Revizie') : (TITLU_LOGISTICA[r.tip] || String(r.tip || 'Alertă').replace(/_/g, ' '))
    elemente.push({ grup: `log:${revizie ? 'revizie' : r.tip}:${r.nivel}`, titluGrup: titlu, prioritate: PRIORITATE_LOG[r.nivel] || 'attention', urgent: false,
      eticheta: a ? numeScurtUtilaj(a) : (r.nr_inmatriculare || 'Utilaj') })
  }

  // 3) vremea: roșie doar cu nivel scris; restul pe slide
  for (const m of (Array.isArray(meteo?.alerte) ? meteo.alerte : [])) {
    const rosie = meteoRosie(m)
    elemente.push({ grup: rosie ? 'meteo:rosu' : 'meteo', titluGrup: rosie ? 'Avertizare meteo roșie' : 'Avertizare meteo', prioritate: rosie ? 'critical' : 'week',
      urgent: rosie, eticheta: String(m?.titlu || 'avertizare'), ordineUrgent: 2 })
  }

  // grupare
  const peGrup = new Map()
  for (const e of elemente) {
    const g = peGrup.get(e.grup) || { cheie: e.grup, titlu: e.titluGrup, prioritate: e.prioritate, urgent: e.urgent, ordineUrgent: e.ordineUrgent ?? 9, elemente: [] }
    g.elemente.push(e.eticheta)
    peGrup.set(e.grup, g)
  }
  const grupuri = [...peGrup.values()].map(g => ({ ...g, nr: g.elemente.length, elemente: [...g.elemente].sort((x, y) => x.localeCompare(y)) }))
    .sort((a, b) => (ORD[a.prioritate] ?? 3) - (ORD[b.prioritate] ?? 3) || Number(b.urgent) - Number(a.urgent) || b.nr - a.nr || a.titlu.localeCompare(b.titlu))

  const urgente = grupuri.filter(g => g.urgent).sort((a, b) => a.ordineUrgent - b.ordineUrgent).slice(0, MAX_ECRANE_URGENTE).map(g => ({
    id: g.cheie,
    titlu: g.cheie.startsWith('meteo') ? (g.nr === 1 ? 'Avertizare meteo roșie' : `${g.nr} avertizări meteo roșii`) : `${g.titlu} la ${g.nr} ${g.nr === 1 ? 'utilaj' : 'utilaje'}`,
    elemente: g.elemente.slice(0, MAX_ELEMENTE_PE_ECRAN),
    rest: Math.max(0, g.nr - MAX_ELEMENTE_PE_ECRAN),
    nr: g.nr,
    prioritate: 'critical',
  }))
  return {
    urgente,
    grupuri,
    nrUrgente: grupuri.filter(g => g.urgent).reduce((s, g) => s + g.nr, 0),
    nrTotal: elemente.length,
  }
}
