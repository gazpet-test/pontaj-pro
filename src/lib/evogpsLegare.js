// Legarea EXACTĂ a trackerelor EvoGPS de utilaje (migrarea 20270306c, docs/logistica/EVOGPS_LEGARE.md).
// Regula o impune baza de date (trigger-ul trg_telemetrie_evogps_legare): utilajul unui rând EvoGPS = utilajul legăturii trackerului în ziua
// rândului, orice ar trimite importul; tracker nelegat = rândul nu se scrie, rămâne „de legat”. Funcțiile de aici o reproduc DOAR pentru
// previzualizarea importului și pentru ecran (paritate testată în scripts/pglite/test_logistica_evogps_legare_local.mjs, L19).

// Spațiile considerate „gol” sunt cele din clasa POSIX [:space:] a PostgreSQL (spațiu, tab, LF, VT, FF, CR), ca în BD.
const NEGOL = /[^ \t\n\v\f\r]/

/** Cheia trackerului = numele EXACT din fișier (fără nicio normalizare); null dacă lipsește / e gol. */
export function numeTracker(nume) {
  return typeof nume === 'string' && NEGOL.test(nume) ? nume : null
}

/** Zi 'AAAA-LL-ZZ' validă (comparabilă lexicografic). */
const eZi = z => typeof z === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(z)

/**
 * Legătura (neanulată) a trackerului `nume` în ziua `zi`, sau null. Capetele perioadei sunt incluse; valabil_pana_la null = deschisă.
 * `legaturi`: [{ id, tracker_nume, asset_id, valabil_de_la, valabil_pana_la, anulata_la }]. Două legături potrivite = invariantul BD încălcat
 * (EXCLUDE) → eroare, nu alegere.
 */
export function legaturaPentru(legaturi, nume, zi) {
  const n = numeTracker(nume)
  if (n == null || !eZi(zi)) return null
  const gasite = (legaturi || []).filter(l => l && l.anulata_la == null && l.tracker_nume === n
    && eZi(l.valabil_de_la) && l.valabil_de_la <= zi && (l.valabil_pana_la == null || zi <= l.valabil_pana_la))
  if (gasite.length > 1) throw new Error(`legături suprapuse pentru trackerul „${n}” în ${zi}`)
  return gasite[0] || null
}

// Conținutul zilei (ce compară BD prin amprentă: rândul fără activ / raw_data / id / created_*)
export const CAMPURI_ZI = ['data', 'ora_inceput', 'ora_sfarsit', 'timp_miscare_secunde', 'timp_stationare_secunde', 'timp_total_secunde', 'total_km_zi',
  'km_sfarsit_zi', 'viteza_maxima_kmh', 'consum_total_normat_l', 'ore_motor_secunde']
export const continutZi = d => JSON.stringify(CAMPURI_ZI.map(c => d[c] ?? null))

/**
 * Pregătirea importului pe regula legării. `vehicule` = ieșirea parserului ([{ evogps_name, days: [...] }]).
 * Întoarce:
 *   legate:   rânduri cu asset_id = utilajul legăturii zilei (se scriu în telemetrie);
 *   deLegat:  rânduri fără legătură în ziua lor (asset_id null: BD le păstrează „de legat”, nu le scrie pe niciun utilaj);
 *   dubluri:  rândurile ZILELOR cu mai multe conținute diferite pentru același nume în fișier (două trackere cu același nume): se trimit
 *             într-o SINGURĂ cerere, ca BD să le vadă în aceeași tranzacție și să marcheze ziua „nume_dublu”. Celelalte zile ale aceluiași
 *             nume se tratează normal (legate / de legat), exact ca în BD, care judecă pe zi (r4 P2);
 *   zileDuble: mulțimea cheilor `nume|zi` ale zilelor cu nume comun (pentru previzualizare);
 *   rezumat:  pe nume de tracker: zile, zile legate, zile de legat, zile cu nume comun, utilajele legăturilor.
 * Zilele identice repetate (același nume, aceeași zi, același conținut) se trimit o singură dată (altfel upsert-ul ar atinge rândul de două ori).
 */
export function pregatesteImport(vehicule, legaturi, { fisier = null, acum = null } = {}) {
  const peNume = new Map()
  for (const v of vehicule || []) {
    const n = numeTracker(v?.evogps_name)
    if (n == null) continue
    if (!peNume.has(n)) peNume.set(n, { nume: n, tabele: 0, zile: new Map() })
    const g = peNume.get(n)
    g.tabele++
    for (const d of v.days || []) {
      if (!eZi(d?.data)) continue
      const c = continutZi(d)
      if (!g.zile.has(d.data)) g.zile.set(d.data, new Map())
      if (!g.zile.get(d.data).has(c)) g.zile.get(d.data).set(c, d)
    }
  }
  const legate = [], deLegat = [], dubluri = [], rezumat = [], zileDuble = new Set()
  for (const g of peNume.values()) {
    const r = { nume: g.nume, tabele: g.tabele, zile: g.zile.size, zileLegate: 0, zileDeLegat: 0, zileNumeComun: 0, active: new Set() }
    for (const [zi, variante] of [...g.zile.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const l = legaturaPentru(legaturi, g.nume, zi)
      const dubla = variante.size > 1
      if (dubla) zileDuble.add(`${g.nume}|${zi}`)
      for (const d of variante.values()) {
        const rand = { ...d, asset_id: l ? l.asset_id : null, sursa: 'evogps',
          raw_data: { evogps_name: g.nume, file: fisier, imported_at: acum } }
        if (dubla) dubluri.push(rand)
        else if (l) legate.push(rand)
        else deLegat.push(rand)
      }
      if (dubla) r.zileNumeComun++
      else if (l) { r.zileLegate++; r.active.add(l.asset_id) } else r.zileDeLegat++
    }
    rezumat.push({ ...r, numeComun: r.zileNumeComun > 0, active: [...r.active] })
  }
  return { legate, deLegat, dubluri, zileDuble, rezumat }
}

/** Tabelul legăturilor lipsește = migrarea 20270306c nu e aplicată (ecranul merge ca înainte). Orice altă eroare NU e „lipsă” (L18). */
export function esteTabelLipsa(error) {
  if (!error) return false
  return error.code === '42P01' || error.code === 'PGRST205'
}

const MESAJE = {
  EVOGPS_FARA_DREPT: 'Doar owner-ul sau un administrator al Logisticii leagă trackerele.',
  EVOGPS_DATE_INVALIDE: 'Date incomplete sau greșite (tracker, utilaj, perioadă, dovadă de cel puțin 3 caractere).',
  EVOGPS_CHEIE_REFOLOSITA: 'Cererea a fost deja trimisă cu alte date. Reîncarcă lista.',
  EVOGPS_ACTIV_INEXISTENT: 'Utilajul ales nu mai există.',
  EVOGPS_NUME_COMUN: 'Numele e folosit de mai multe trackere în perioada aleasă. Redenumiți trackerele în EvoGPS sau alegeți o perioadă de după ultima zi cu nume comun.',
  EVOGPS_SUPRAPUNERE_TRACKER: 'Trackerul e deja legat în această perioadă. Închide întâi legătura veche.',
  EVOGPS_SUPRAPUNERE_ACTIV: 'Utilajul are deja alt tracker în această perioadă. Închide întâi legătura veche.',
  EVOGPS_LEGATURA_INEXISTENTA: 'Legătura nu mai există. Reîncarcă lista.',
  EVOGPS_LEGATURA_SCHIMBATA: 'Legătura s-a schimbat între timp. Reîncarcă lista.',
}

/**
 * Clasificarea răspunsului unui RPC de legare (L05 / L18): 'ok' | 'refuz' (4xx determinist, cu mesaj) | 'necunoscut' (rețea / 5xx / timeout:
 * rezultatul nu se știe → se recitește lista; legarea se retrimite cu ACEEAȘI cheie).
 */
export function clasificaRaspunsLegare(error, status) {
  if (!error) return { tip: 'ok' }
  const cod = Object.keys(MESAJE).find(k => String(error.message || '').includes(k))
  if (cod) return { tip: 'refuz', cod, text: MESAJE[cod] }
  if (error.code === '42501') return { tip: 'refuz', cod: '42501', text: MESAJE.EVOGPS_FARA_DREPT }
  const s = Number(status)
  if (Number.isFinite(s) && s >= 400 && s < 500) return { tip: 'refuz', cod: String(error.code || s), text: 'Cererea a fost refuzată: ' + (error.message || s) }
  return { tip: 'necunoscut', text: 'Nu se știe dacă s-a salvat (rețea / server). Lista se reîncarcă; la nevoie trimite din nou.' }
}
