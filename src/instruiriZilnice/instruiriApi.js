// instruiriApi.js — accesul la BD al ecranului „Instruiri zilnice” (E3). Contractul = cele 7 RPC-uri ale migrării 20270223a (NEAPLICATĂ la scrierea acestui fișier):
// fn_instruiri_zi_deschide / _prezenta_seteaza / _doc_seteaza / _rezerva_numere / _confirma_zi / _anuleaza_zi / _seteaza_contor.
// Clientul se dă ca parametru (testele folosesc un client fals). Erorile se aruncă (ecranul le arată; eroarea NU e „listă goală”).
import { ultimaZiLucratoare } from './instruiriPlan.js'

export const BUCKET_INSTRUIRI = 'instruiri-zilnice'   // bucket NOU (migrare + politici de Storage: PR separat, înainte de prima confirmare reală)
export const MIGRARE_LIPSA = /instruiri_|fn_instruiri|42P01|42883|PGRST20[0-9]|does not exist|Could not find the (table|function)/i

const ok = ({ data, error }) => { if (error) throw error; return data }
const unice = a => [...new Set(a.filter(x => x != null))]

export async function incarcaContext(client, proiectBrut, data) {
  const pid = Number(proiectBrut.id)
  // v_executie_dashboard nu poartă responsabilii (MP / șef de șantier): rândul proiectului se completează din tabel (RLS-ul decide ce se vede)
  const rand = ok(await client.from('executie_proiecte').select('id,nume,site_id,mp_employee_id,sef_santier_employee_id').eq('id', pid).maybeSingle())
  const proiect = { ...proiectBrut, ...(rand || {}) }
  const setari = ok(await client.from('instruiri_proiect_setari').select('*').eq('proiect_id', pid).maybeSingle())
  const zi = ok(await client.from('instruiri_zi').select('*').eq('proiect_id', pid).eq('data', data).maybeSingle())
  const anterior = ultimaZiLucratoare(data)
  const [prezentaSalvata, docs, pontajAzi, pontajAnt, istoric, tronsoane] = await Promise.all([
    client.from('instruiri_prezenta').select('employee_id,tronson_cod,echipa,prezent,confirmat_la').eq('proiect_id', pid).eq('data', data).then(ok),
    zi ? client.from('instruiri_zi_doc').select('id,tip,tronson_cod,echipa,numar,numar_text').eq('zi_id', zi.id).then(ok) : Promise.resolve([]),
    proiect.site_id ? client.from('pontaj_records').select('employee_id').eq('site_id', proiect.site_id).eq('date', data).then(ok) : Promise.resolve([]),
    proiect.site_id ? client.from('pontaj_records').select('employee_id').eq('site_id', proiect.site_id).eq('date', anterior).then(ok) : Promise.resolve([]),
    client.from('instruiri_prezenta').select('employee_id,tronson_cod,echipa,data').eq('proiect_id', pid).lt('data', data).order('data', { ascending: false }).limit(1500).then(ok),
    client.from('executie_tronsoane').select('cod,ordine').eq('proiect_id', pid).order('ordine', { ascending: true }).then(ok),
  ])
  const ultimaPrezenta = {}
  for (const r of istoric || []) if (!ultimaPrezenta[r.employee_id]) ultimaPrezenta[r.employee_id] = { tronson_cod: r.tronson_cod || '', echipa: r.echipa || '' }
  const ids = unice([...(pontajAzi || []), ...(pontajAnt || []), ...(prezentaSalvata || [])].map(r => Number(r.employee_id)))
  const roluriIds = unice([proiect.mp_employee_id, proiect.sef_santier_employee_id, setari?.supraveghetor_employee_id])
  const toti = unice([...ids, ...roluriIds])
  const [angRows, alocRows, utilaje] = await Promise.all([
    toti.length ? client.from('employees').select('id,name,functie').in('id', toti).then(ok) : Promise.resolve([]),
    ids.length ? client.from('executie_alocari_personal').select('employee_id,meserie,data_start,data_end').eq('proiect_id', pid).in('employee_id', ids).then(ok) : Promise.resolve([]),
    incarcaUtilaje(client, proiect, data),
  ])
  const angajati = Object.fromEntries((angRows || []).map(a => [a.id, { nume: a.name, functie: a.functie || '' }]))
  const meserii = {}
  for (const a of alocRows || []) {
    const activa = (!a.data_start || a.data_start <= data) && (!a.data_end || a.data_end >= data)
    if (activa && a.meserie) meserii[a.employee_id] = a.meserie
  }
  const nume = id => angajati[id]?.nume || ''
  return {
    proiect, setari, zi, docs: docs || [], prezentaSalvata: prezentaSalvata || [], pontatiAzi: pontajAzi || [], pontatiAnterior: pontajAnt || [], ultimaPrezenta,
    angajati, meserii, tronsoane: (tronsoane || []).map(t => t.cod), utilaje,
    roluri: { mp: nume(proiect.mp_employee_id), sefSantier: nume(proiect.sef_santier_employee_id), supraveghetor: nume(setari?.supraveghetor_employee_id) },
  }
}

// utilajele ALOCATE pe șantier la data zilei (alocare aprobată, în perioadă, nefinalizată) — fără condiție de alimentare; câte un rând pe utilaj, cu tipul categoriei
export async function incarcaUtilaje(client, proiect, data) {
  if (!proiect.site_id) return []
  const aloc = ok(await client.from('logistica_alocari').select('active_id,data_start,data_end,data_finalizare').eq('site_id', proiect.site_id).eq('status', 'aprobata').limit(2000))
  const active = unice((aloc || []).filter(a => (!a.data_start || a.data_start <= data) && (!a.data_end || a.data_end >= data) && !a.data_finalizare).map(a => a.active_id))
  if (!active.length) return []
  const acts = ok(await client.from('logistica_active').select('id,categorie_id,vandut').in('id', active))
  const cats = unice((acts || []).filter(a => !a.vandut).map(a => a.categorie_id))
  const catRows = cats.length ? ok(await client.from('logistica_categorii').select('id,tip').in('id', cats)) : []
  const tip = Object.fromEntries((catRows || []).map(c => [c.id, c.tip]))
  return (acts || []).filter(a => !a.vandut && tip[a.categorie_id]).map(a => ({ tip: tip[a.categorie_id], buc: 1 }))
}

// configurarea proiectului: DOAR cele 4 câmpuri cu drept de scriere pe coloane (contoarele nu se scriu de aici); UPDATE sau INSERT după cum există rândul
// (un UPSERT ar trimite și proiect_id în SET, coloană fără drept de UPDATE)
export async function salveazaSetari(client, proiectId, exista, v) {
  const c = { instruiri_active: !!v.instruiri_active, supraveghetor_employee_id: v.supraveghetor_employee_id || null, cod_transgaz: v.cod_transgaz?.trim() || null, isu_text: v.isu_text?.trim() || null }
  return exista ? ok(await client.from('instruiri_proiect_setari').update(c).eq('proiect_id', proiectId)) : ok(await client.from('instruiri_proiect_setari').insert({ proiect_id: proiectId, ...c }))
}
export const listaAngajati = async client => ok(await client.from('employees').select('id,name').eq('active', true).order('name', { ascending: true }))
export const seteazaContor = async (client, proiectId, tip, valoare) => ok(await client.rpc('fn_instruiri_seteaza_contor', { p_proiect: proiectId, p_tip: tip, p_valoare: valoare }))
export const deschideZi = async (client, proiectId, data) => ok(await client.rpc('fn_instruiri_zi_deschide', { p_proiect: proiectId, p_data: data }))
export const salveazaPrezenta = async (client, ziId, randuri, confirma) => ok(await client.rpc('fn_instruiri_prezenta_seteaza', {
  p_zi: ziId, p_confirma: !!confirma,
  p_randuri: randuri.map(r => ({ employee_id: r.employee_id, tronson_cod: r.tronson_cod || null, echipa: r.echipa || null, prezent: !!r.prezent })),
}))
export const seteazaDocumente = async (client, ziId, docuri) => ok(await client.rpc('fn_instruiri_doc_seteaza', { p_zi: ziId, p_docuri: docuri }))
export const rezervaNumere = async (client, ziId) => ok(await client.rpc('fn_instruiri_rezerva_numere', { p_zi: ziId }))
export const confirmaZi = async (client, ziId, pdfPath) => ok(await client.rpc('fn_instruiri_confirma_zi', { p_zi: ziId, p_pdf_path: pdfPath }))
export const anuleazaZi = async (client, ziId) => ok(await client.rpc('fn_instruiri_anuleaza_zi', { p_zi: ziId }))

export async function incarcaPdf(client, proiectId, data, blob) {
  const path = `${proiectId}/${data}/instruiri_${data}.pdf`
  const { error } = await client.storage.from(BUCKET_INSTRUIRI).upload(path, blob, { upsert: true, contentType: 'application/pdf' })
  if (error) throw error
  return path
}
export async function urlPdf(client, path) {
  const { data, error } = await client.storage.from(BUCKET_INSTRUIRI).createSignedUrl(path, 300)
  if (error) throw error
  return data.signedUrl
}
export async function incarcaScan(client, proiectId, ziId, data, fisier, userId) {
  const path = `${proiectId}/${data}/scan_${Date.now()}_${fisier.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`
  const up = await client.storage.from(BUCKET_INSTRUIRI).upload(path, fisier, { upsert: false, contentType: fisier.type || undefined })
  if (up.error) throw up.error
  ok(await client.from('instruiri_scanuri').insert({ zi_id: ziId, proiect_id: proiectId, fisier_path: path, fisier_nume: fisier.name, fisier_mime: fisier.type || null, fisier_size_bytes: fisier.size, uploadat_de: userId }))
  return path
}
