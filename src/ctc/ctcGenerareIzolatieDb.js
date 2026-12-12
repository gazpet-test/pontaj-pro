// ════════════════════════════════════════════════════════════════
// ctcGenerareIzolatieDb.js — citirea pentru „PV verificare izolație”: pachetele de lansare ale tronsonului + țevile lor (DOAR CITIRE, aceleași tabele și
// drepturi ca banda tronsonului din Izometrie: executie_pachete_lansare / executie_tevi). Dreptul de generare și atașarea ciornei sunt cele comune
// (dreptGenerare / ataseazaCiorna din ctcGenerareSuduraDb.js). Fără RPC nou, fără schemă.
//   * L23: ambele liste paginate keyset pe id până la pagina goală; id-urile pachetelor în .in() pe bucăți;
//   * o eroare de citire oprește generarea (nu se face PV din date parțiale).
// ════════════════════════════════════════════════════════════════
import { paginareKeyset } from '../hrDeciziiUtil.js'
import { bucatiChei } from './ctcRegistru.js'
import { ordoneazaRanduri } from './ctcGenerareIzolatie.js'

const BUCATA = 100

/**
 * Fotografia țevilor tronsonului, citită O DATĂ (PDF-ul se face din exact ce s-a arătat în rezumat).
 * @returns {Promise<{citit_la:number, tronson:object, pachete:Array, randuri:Array}>} randuri = țevile ordonate (pachet după km, apoi poziția în pachet)
 */
export async function citesteTeviTronson(sb, { carte, tronson, acum = Date.now() }) {
  if (!carte?.id || carte.proiect_id == null) throw new Error('Cartea nu are proiect în Execuție: țevile nu se pot citi.')
  if (!tronson?.id) throw new Error('Alege tronsonul din Execuție.')
  if (tronson.proiect_id != null && tronson.proiect_id !== carte.proiect_id) throw new Error('Tronsonul ales nu e al proiectului cărții.')
  const pachete = await paginareKeyset((ultim, n) => {
    let q = sb.from('executie_pachete_lansare').select('id, proiect_id, tronson_id, cod_document_full, km_start_m, status')
      .eq('proiect_id', carte.proiect_id).eq('tronson_id', tronson.id).order('id', { ascending: true }).limit(n)
    if (ultim != null) q = q.gt('id', ultim)
    return q
  })
  for (const p of pachete) if (p.tronson_id !== tronson.id || p.proiect_id !== carte.proiect_id) throw new Error(`pachetul ${p.id} nu e pe tronsonul ales`)
  const tevi = []
  for (const buc of bucatiChei(pachete.map(p => p.id), BUCATA)) {
    tevi.push(...await paginareKeyset((ultim, n) => {
      let q = sb.from('executie_tevi').select('id, pachet_id, poz_in_pachet, tip_rand, dimensiune, lungime_m, poz_km_m, poz_km_manual_m, sudura_cod')
        .in('pachet_id', buc).order('id', { ascending: true }).limit(n)
      if (ultim != null) q = q.gt('id', ultim)
      return q
    }))
  }
  const ids = new Set(pachete.map(p => p.id))
  for (const t of tevi) if (!ids.has(t.pachet_id)) throw new Error(`rândul ${t.id} nu e într-un pachet al tronsonului`)
  return { citit_la: acum, tronson, pachete, randuri: ordoneazaRanduri(pachete, tevi) }
}
