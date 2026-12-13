// alocariApi.js — panoul „Alocări utilaje” din Logistică (migrarea 20270227b): citiri directe pe tabele (cu keyset), scrieri DOAR prin RPC-urile fn_logistica_alocari_* (drept de Logistică verificat în BD, jurnal).
import { toate, toateIn, unice, ok, ziRo } from '../instruiriZilnice/instruiriApi.js'
import { detalii } from '../instruiriZilnice/utilajeMpApi.js'

export const MIGRARE_ALOCARI_LIPSA = /fn_logistica_alocari|logistica_alocari_jurnal|42883|PGRST202|Could not find the function/i
export const LIMITA_AFISARE = 600

// modul: 'active' = active la data X; 'expirate' = aprobate, nefinalizate, cu sfârșit înainte de data X; 'toate' = toate cele aprobate nefinalizate
export async function citesteAlocari(client, { data, mod = 'active', siteId = null, doarMp = false }) {
  const aloc = await toate(() => {
    let q = client.from('logistica_alocari').select('id,active_id,site_id,data_start,data_end,data_finalizare,observatii_aprobare,observatii_finalizare').eq('status', 'aprobata')
    if (siteId) q = q.eq('site_id', siteId)
    if (mod === 'active') q = q.lte('data_start', data).or(`data_end.is.null,data_end.gte.${data}`)
    if (mod === 'expirate') q = q.lt('data_end', data)
    return q
  })
  const finalizataLa = a => (a.data_finalizare ? ziRo(a.data_finalizare) : null)
  const dupaMod = aloc.filter(a => (mod === 'active' ? (!a.data_start || a.data_start <= data) && (!a.data_end || a.data_end >= data) && (!finalizataLa(a) || finalizataLa(a) > data) : mod === 'expirate' ? !!a.data_end && a.data_end < data && !a.data_finalizare : !a.data_finalizare))
  const jur = dupaMod.length ? await toateIn(l => client.from('logistica_alocari_jurnal').select('id,alocare_id,actiune,sursa,de_nume,la').in('alocare_id', l).in('actiune', ['aloca', 'muta']), dupaMod.map(a => a.id)) : []
  const dupaId = new Map(jur.map(j => [j.alocare_id, j]))
  const filtrate = dupaMod.filter(a => !doarMp || (dupaId.has(a.id) && dupaId.get(a.id).sursa === 'mp'))
  const total = filtrate.length
  const taiate = filtrate.slice(0, LIMITA_AFISARE)
  const det = await detalii(client, unice(taiate.map(a => a.active_id)))
  const siteIds = unice(taiate.map(a => a.site_id))
  const siteRows = siteIds.length ? await toateIn(l => client.from('sites').select('id,name').in('id', l), siteIds) : []
  const siteNume = Object.fromEntries(siteRows.map(s => [s.id, s.name]))
  const rows = taiate.map(a => ({
    id: a.id, active_id: a.active_id, site_id: a.site_id, site: siteNume[a.site_id] || `site ${a.site_id}`, eticheta: det.get(a.active_id)?.eticheta || `utilaj #${a.active_id}`, tip: det.get(a.active_id)?.tip || '',
    data_start: a.data_start, data_end: a.data_end, pusa: dupaId.get(a.id) || null,
  })).sort((x, y) => (x.site + x.eticheta).localeCompare(y.site + y.eticheta, 'ro'))
  return { rows, total }
}
export async function citesteSiteuri(client) { return (await toate(() => client.from('sites').select('id,name'))).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ro')) }
export async function citesteUtilajeFunctionale(client) {
  const acts = await toate(() => client.from('logistica_active').select('id,stare,vandut').eq('stare', 'Functional'))
  const bune = acts.filter(a => !a.vandut)
  const det = await detalii(client, bune.map(a => a.id))
  return bune.map(a => ({ id: a.id, eticheta: det.get(a.id)?.eticheta || `utilaj #${a.id}` })).sort((x, y) => x.eticheta.localeCompare(y.eticheta, 'ro'))
}
// dreptul de scriere în Logistică, ca în RPC-uri: owner SAU user_module_access logistica / logistica.active cu nivel admin / editor (doar pentru afișarea butoanelor; BD-ul decide)
export async function areDreptScriere(client) {
  const g = (await client.auth?.getUser?.()) || {}
  if (g.error) throw g.error   // eroarea de verificare NU e „fără drept”
  const user = g.data?.user
  if (!user) return false
  const [{ data: pr, error: e1 }, { data: acc, error: e2 }] = await Promise.all([
    client.from('profiles').select('is_owner').eq('id', user.id).maybeSingle(),
    client.from('user_module_access').select('module,access_level').eq('profile_id', user.id).in('module', ['logistica', 'logistica.active']),
  ])
  if (e1) throw e1
  if (e2) throw e2
  return !!pr?.is_owner || (acc || []).some(a => ['admin', 'editor'].includes(a.access_level))
}
export const prelungeste = async (client, ids, dataEnd) => ok(await client.rpc('fn_logistica_alocari_prelungeste', { p_alocari: ids, p_data_end: dataEnd }))
export const aloca = async (client, { activeId, siteId, dataStart, dataEnd, alocareVazuta }) => ok(await client.rpc('fn_logistica_alocari_aloca', { p_active: activeId, p_site: siteId, p_data_start: dataStart, p_data_end: dataEnd, p_alocare_vazuta: alocareVazuta ?? null }))
export const inchide = async (client, alocareId, data) => ok(await client.rpc('fn_logistica_alocari_inchide', { p_alocare: alocareId, p_data: data }))
export const anuleaza = async (client, alocareId, motiv) => ok(await client.rpc('fn_logistica_alocari_anuleaza', { p_alocare: alocareId, p_motiv: motiv }))
// alocarea curentă (aprobată, activă) a unui utilaj la data cerută, pe orice site: {id, site_id, site} sau null; RPC-ul refuză dacă între timp s-a schimbat („alocarea văzută”)
export async function alocareCurenta(client, activeId, data) {
  const aloc = (await toate(() => client.from('logistica_alocari').select('id,site_id,data_start,data_end,data_finalizare').eq('active_id', activeId).eq('status', 'aprobata').lte('data_start', data).or(`data_end.is.null,data_end.gte.${data}`)))
    .filter(a => (!a.data_start || a.data_start <= data) && (!a.data_end || a.data_end >= data) && (!a.data_finalizare || ziRo(a.data_finalizare) > data))
  if (!aloc.length) return null
  const s = (await toateIn(l => client.from('sites').select('id,name').in('id', l), [aloc[0].site_id]))[0]
  return { id: aloc[0].id, site_id: aloc[0].site_id, site: s?.name || `site ${aloc[0].site_id}`, multiple: aloc.length > 1 }
}
