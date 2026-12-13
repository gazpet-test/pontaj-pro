// utilajeMpApi.js — alocarea / mutarea / eliberarea utilajelor de către MP, din fila „🦺 Instruiri zilnice” (migrarea 20270227a). Citirile merg direct pe tabele (ca incarcaUtilaje);
// scrierile DOAR prin RPC-urile fn_instruiri_utilaj_aloca / _elibereaza (drept pe proiectul destinație, lock pe utilaj, „alocarea văzută” pentru concurență).
import { toate, toateIn, unice, ok } from './instruiriApi.js'

export const MIGRARE_UTILAJE_LIPSA = /fn_instruiri_utilaj|logistica_alocari_jurnal|42883|PGRST202|Could not find the function/i
export const activa = (a, data) => (!a.data_start || a.data_start <= data) && (!a.data_end || a.data_end >= data) && (!a.data_finalizare || String(a.data_finalizare).slice(0, 10) > data)
const eticheta = a => [a.nr_inmatriculare, a.nr_inventar && `inv. ${a.nr_inventar}`, [a.marca, a.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || `utilaj #${a.id}`

async function detalii(client, activeIds) {
  if (!activeIds.length) return new Map()
  const acts = await toateIn(l => client.from('logistica_active').select('id,nr_inmatriculare,nr_inventar,marca,model,categorie_id,stare,vandut,data_vanzare').in('id', l), activeIds)
  const cats = unice(acts.map(a => a.categorie_id))
  const catRows = cats.length ? await toateIn(l => client.from('logistica_categorii').select('id,tip').in('id', l), cats) : []
  const tip = Object.fromEntries(catRows.map(c => [c.id, c.tip]))
  return new Map(acts.map(a => [a.id, { ...a, eticheta: eticheta(a), tip: tip[a.categorie_id] || '' }]))
}

// utilajele alocate pe șantierul proiectului la data zilei (cu marcajul „pusă de MP” din jurnal)
export async function utilajeAlocate(client, proiect, data) {
  if (!proiect.site_id) return []
  const aloc = (await toate(() => client.from('logistica_alocari').select('id,active_id,data_start,data_end,data_finalizare,observatii_aprobare').eq('site_id', proiect.site_id).eq('status', 'aprobata')
    .lte('data_start', data).or(`data_end.is.null,data_end.gte.${data}`))).filter(a => activa(a, data))
  const det = await detalii(client, unice(aloc.map(a => a.active_id)))
  const jur = aloc.length ? await toateIn(l => client.from('logistica_alocari_jurnal').select('id,alocare_id,actiune,de_nume,la').in('alocare_id', l).in('actiune', ['aloca', 'muta']), aloc.map(a => a.id)) : []
  const dupaAlocare = new Map(jur.map(j => [j.alocare_id, j]))
  return aloc.filter(a => det.has(a.active_id)).map(a => ({ alocare_id: a.id, active_id: a.active_id, eticheta: det.get(a.active_id).eticheta, tip: det.get(a.active_id).tip, data_end: a.data_end, pusa_de_mp: dupaAlocare.get(a.id) || null }))
    .sort((x, y) => x.eticheta.localeCompare(y.eticheta, 'ro'))
}

// utilajele care se pot aloca (stare „Functional”, nevândute la data): cu alocarea lor curentă (pe orice șantier), ca MP-ul să vadă de unde îl mută
export async function utilajeDisponibile(client, proiect, data) {
  const acts = await toate(() => client.from('logistica_active').select('id,nr_inmatriculare,nr_inventar,marca,model,categorie_id,stare,vandut,data_vanzare').eq('stare', 'Functional'))
  const bune = acts.filter(a => !a.vandut)   // marcat vândut = nu se alocă (regula RPC-ului, fără excepții)
  const det = await detalii(client, bune.map(a => a.id))
  const aloc = bune.length ? (await toateIn(l => client.from('logistica_alocari').select('id,active_id,site_id,data_start,data_end,data_finalizare').eq('status', 'aprobata').lte('data_start', data).or(`data_end.is.null,data_end.gte.${data}`).in('active_id', l), bune.map(a => a.id))).filter(a => activa(a, data)) : []
  const siteIds = unice(aloc.map(a => a.site_id))
  const siteRows = siteIds.length ? await toateIn(l => client.from('sites').select('id,name').in('id', l), siteIds) : []
  const siteNume = Object.fromEntries(siteRows.map(s => [s.id, s.name]))
  const curent = new Map(); for (const a of aloc) if (!curent.has(a.active_id) || a.id < curent.get(a.active_id).id) curent.set(a.active_id, a)
  return bune.filter(a => det.has(a.id)).map(a => {
    const c = curent.get(a.id)
    return { active_id: a.id, eticheta: det.get(a.id).eticheta, tip: det.get(a.id).tip, alocare_curenta_id: c ? c.id : null, site_curent_id: c ? c.site_id : null, site_curent_nume: c ? (siteNume[c.site_id] || `site ${c.site_id}`) : null }
  }).sort((x, y) => x.eticheta.localeCompare(y.eticheta, 'ro'))
}

// „ultimul câștigă”: fiecare citire ia un număr; doar cea mai recentă (neinvalidată) își aplică rezultatul — răspunsurile întoarse în ordine inversă sau după schimbarea ecranului se ignoră
export function ultimulCastiga() {
  let n = 0
  return { nou: () => ++n, curent: g => g === n, invalideaza: () => { n++ } }
}

export const alocaUtilaj = async (client, { proiectId, activeId, dataStart, dataEnd, alocareVazuta }) =>
  ok(await client.rpc('fn_instruiri_utilaj_aloca', { p_proiect: proiectId, p_active: activeId, p_data_start: dataStart, p_data_end: dataEnd, p_alocare_vazuta: alocareVazuta ?? null }))
export const elibereazaUtilaj = async (client, { proiectId, activeId, data, alocareVazuta }) =>
  ok(await client.rpc('fn_instruiri_utilaj_elibereaza', { p_proiect: proiectId, p_active: activeId, p_data: data, p_alocare_vazuta: alocareVazuta }))
