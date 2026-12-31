// Dashboard pe lucrare — PROGRESUL din sudurile reale (31.12.2026), logica pură.
// Fișa tronsoanelor (executie_tronsoane.nr_suduri_plan / nr_suduri_exec / status) nu e completată la zi; sudurile reale stau în izo_suduri.
// Se numără pe server (count exact, fără citirea rândurilor) DOAR sudurile de linie + cuplare, în starea declarată + aprobată.
// Reguli (L18 — necunoscut ≠ 0):
//  - fără plan (nr_suduri_plan > 0) nu există procent; niciodată „0%” fals;
//  - un tronson cu suduri înregistrate nu apare „neînceput”: arată „N suduri înregistrate”;
//  - izo_suduri gol pe proiect → rămâne valoarea din fișă; nici acolo → „suduri neînregistrate” (zero poate veni și din drepturi:
//    citirea întoarce tăcut 0 rânduri — textul nu afirmă că nu s-a sudat nimic);
//  - lungimea finalizată vine din statusul fișei; niciun tronson „finalizat” dar există suduri → lungimea totală +
//    „finalizarea tronsoanelor nu e completată în fișă”, nu 0%.
export const TIPURI_SUDURA_NUMARATE = ['linie', 'cuplare']
export const STARI_SUDURA_NUMARATE = ['declarata', 'aprobata']
export const TRONSOANE_PE_TV = 4

const nr = v => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
const rot = (v, z = 2) => Math.round(v * 10 ** z) / 10 ** z
const ETICHETA_STATUS = { neinceput: 'neînceput', in_lucru: 'în lucru', finalizat: 'finalizat', suspendat: 'suspendat', blocat: 'blocat' }

/**
 * @param {Array} tronsoane rândurile din executie_tronsoane (ordonate)
 * @param {{ total: number, peTronson: Map<string, number> }} numarare numărarea din izo_suduri (total pe proiect + pe tronson)
 */
export function progresLucrare(tronsoane, numarare) {
  const t = Array.isArray(tronsoane) ? tronsoane : []
  const totalIzo = Number.isFinite(numarare?.total) ? numarare.total : 0
  const peTronson = numarare?.peTronson instanceof Map ? numarare.peTronson : new Map()
  const execFisa = t.reduce((s, r) => s + nr(r.nr_suduri_exec), 0)
  const sursa = totalIzo > 0 ? 'izo' : execFisa > 0 ? 'fisa' : 'nimic'
  const inregistrate = sursa === 'izo' ? totalIzo : sursa === 'fisa' ? execFisa : null
  const plan = t.reduce((s, r) => s + nr(r.nr_suduri_plan), 0)
  const peT = r => sursa === 'izo' ? (peTronson.get(String(r.id)) ?? 0) : sursa === 'fisa' ? nr(r.nr_suduri_exec) : 0
  const sumaPeTronsoane = sursa === 'izo' ? t.reduce((s, r) => s + peT(r), 0) : 0

  const kmTotal = t.reduce((s, r) => s + nr(r.lungime_planificata_km), 0)
  const kmFin = t.filter(r => r.status === 'finalizat').reduce((s, r) => s + nr(r.lungime_planificata_km), 0)
  // necunoscut ≠ 0: lungimea lipsă și statusul „finalizat” se verifică separat
  const faraLungime = t.filter(r => !(nr(r.lungime_planificata_km) > 0)).length
  const nrFinalizate = t.filter(r => r.status === 'finalizat').length
  const finFaraLungime = t.filter(r => r.status === 'finalizat' && !(nr(r.lungime_planificata_km) > 0)).length
  const finalizareNecompletata = nrFinalizate === 0 && (inregistrate || 0) > 0
  // procentul pe toată lucrarea are sens doar dacă planul acoperă TOATE sudurile numărate: plan pe fiecare tronson și nicio sudură fără tronson
  const faraTronson = sursa === 'izo' ? Math.max(0, totalIzo - sumaPeTronsoane) : 0
  const planComplet = t.length > 0 && faraTronson === 0 && t.every(r => nr(r.nr_suduri_plan) > 0)
  const lista = t.map(r => {
    const n = peT(r)
    const pl = nr(r.nr_suduri_plan)
    const status = r.status || 'neinceput'
    const statusText = ETICHETA_STATUS[status] || String(status).replace(/_/g, ' ')
    // „neînceput” + suduri înregistrate = contradicție cu fișa: se arată sudurile, nu „neînceput”
    const parti = []
    if (!(status === 'neinceput' && n > 0)) parti.push(statusText)
    if (n > 0) parti.push(`${n.toLocaleString('ro-RO')} ${n === 1 ? 'sudură înregistrată' : 'suduri înregistrate'}`)
    return { id: r.id, cod: r.cod || r.denumire || '—', status, text: parti.join(' · '), suduri: n, pct: pl > 0 && n > 0 ? Math.round(n / pl * 100) : null }
  })
  return {
    nr: t.length,
    km: {
      total: rot(kmTotal), finalizat: rot(kmFin),
      // niciun tronson „finalizat” în fișă = fișa necompletată sau lucrare la început: fără „0%” (nu se poate deosebi din date)
      pct: kmTotal > 0 && kmFin > 0 && faraLungime === 0 ? Math.round(kmFin / kmTotal * 100) : null,
      finalizareNecompletata, faraLungime, nrFinalizate, finFaraLungime,
    },
    suduri: {
      sursa, inregistrate, plan,
      pct: planComplet && inregistrate != null ? Math.round(inregistrate / plan * 100) : null,
      planPartial: plan > 0 && !planComplet,
      faraTronson,
    },
    tronsoane: lista,
  }
}

// Textele afișate (aceleași pe TV și în fila din Execuție): { valoare, detaliu, pct } — pct doar când e calculabil (bara de progres)
const fmt = (v, z = 0) => Number(v).toLocaleString('ro-RO', { maximumFractionDigits: z })
export function textSuduri(s) {
  if (!s || s.sursa === 'nimic') return { valoare: '—', detaliu: 'Suduri neînregistrate în ERP', pct: null }
  const din = s.sursa === 'fisa' ? ' (din fișa tronsoanelor)' : ''
  const faraT = s.faraTronson > 0 ? `; ${fmt(s.faraTronson)} fără tronson` : ''
  if (s.pct == null) return { valoare: fmt(s.inregistrate), detaliu: `suduri înregistrate${din}; planul de suduri nu e completat ${s.planPartial ? 'pentru toate sudurile' : 'în fișă'}${faraT}`, pct: null }
  return { valoare: `${s.pct}%`, detaliu: `${fmt(s.inregistrate)} din ${fmt(s.plan)} suduri${din}${faraT}`, pct: s.pct }
}
export function textLungime(km) {
  if (!km) return { valoare: '—', detaliu: '', pct: null }
  const lipsa = km.faraLungime > 0 ? `; ${fmt(km.faraLungime)} ${km.faraLungime === 1 ? 'tronson' : 'tronsoane'} fără lungime în fișă` : ''
  if (!(km.total > 0)) return { valoare: '—', detaliu: 'lungimea tronsoanelor nu e completată în fișă', pct: null }
  if (km.finalizareNecompletata) return { valoare: `${fmt(km.total, 2)} km`, detaliu: `lungime totală; finalizarea tronsoanelor nu e completată în fișă${lipsa}`, pct: null }
  // tronson finalizat fără lungime: cât s-a terminat e necunoscut (nu „0 km”), respectiv cel puțin suma celor cunoscute
  if (km.pct == null && km.nrFinalizate > 0 && !(km.finalizat > 0)) return { valoare: '—', detaliu: `lungimea finalizată nu se știe${lipsa}; în fișă sunt ${fmt(km.total, 2)} km`, pct: null }
  if (km.pct == null && km.nrFinalizate > 0) return { valoare: `${km.finFaraLungime > 0 ? 'cel puțin ' : ''}${fmt(km.finalizat, 2)} km`, detaliu: `finalizați, din ${fmt(km.total, 2)} km trecuți în fișă${lipsa}`, pct: null }
  if (km.pct == null) return { valoare: `${fmt(km.total, 2)} km`, detaliu: `lungime totală; niciun tronson trecut „finalizat” în fișă${lipsa}`, pct: null }
  return { valoare: `${km.pct}%`, detaliu: `${fmt(km.finalizat, 2)} din ${fmt(km.total, 2)} km finalizați`, pct: km.pct }
}

// Numărare pe server cu concurență limitată: `numara(id)` → Promise<number>; o eroare oprește tot (nu un subset prezentat ca total)
export async function cuConcurenta(elemente, limita, fn) {
  const out = new Array(elemente.length)
  let urm = 0, picat = false
  const lucrator = async () => {
    while (urm < elemente.length && !picat) {
      const i = urm++
      try { out[i] = await fn(elemente[i], i) } catch (e) { picat = true; throw e }   // după prima eroare nu mai pornește nicio cerere
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limita, elemente.length)) }, lucrator))
  return out
}
