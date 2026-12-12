// instruiriApi.js — accesul la BD al ecranului „Instruiri zilnice” (E3). Contractul = cele 7 RPC-uri ale migrării 20270223a (NEAPLICATĂ la scrierea acestui fișier):
// fn_instruiri_zi_deschide / _prezenta_seteaza / _doc_seteaza / _rezerva_numere / _confirma_zi / _anuleaza_zi / _seteaza_contor.
// Clientul se dă ca parametru (testele folosesc un client fals). Erorile se aruncă (ecranul le arată; eroarea NU e „listă goală”).
import { ultimaZiLucratoare } from './instruiriPlan.js'

export const BUCKET_INSTRUIRI = 'instruiri-zilnice'   // bucket NOU (migrare + politici de Storage: PR separat, înainte de prima confirmare reală)
export const MIGRARE_LIPSA = /instruiri_|fn_instruiri|42P01|42883|PGRST20[0-9]|does not exist|Could not find the (table|function)/i

const ok = ({ data, error }) => { if (error) throw error; return data }
const unice = a => [...new Set(a.filter(x => x != null))]

const PAGINA = 1000
// citire completă prin pagini (range) până la pagina scurtă: plafonul serverului nu mai taie tacit lista. `f(de, pana)` întoarce interogarea deja filtrată și ordonată STABIL.
async function citesteTot(f, { opreste = null, maxPagini = 200 } = {}) {
  const toate = []
  for (let i = 0; i < maxPagini; i++) {
    const rows = ok(await f(i * PAGINA, (i + 1) * PAGINA - 1)) || []
    toate.push(...rows)
    if (rows.length < PAGINA || (opreste && opreste(toate))) return toate
  }
  throw new Error('Prea multe rânduri de citit (peste ' + maxPagini * PAGINA + ')')
}

export async function incarcaContext(client, proiectBrut, data) {
  const pid = Number(proiectBrut.id)
  // v_executie_dashboard nu poartă responsabilii (MP / șef de șantier): rândul proiectului se completează din tabel (RLS-ul decide ce se vede)
  const rand = ok(await client.from('executie_proiecte').select('id,nume,site_id,mp_employee_id,sef_santier_employee_id').eq('id', pid).maybeSingle())
  const proiect = { ...proiectBrut, ...(rand || {}) }
  const setari = ok(await client.from('instruiri_proiect_setari').select('*').eq('proiect_id', pid).maybeSingle())
  const zi = ok(await client.from('instruiri_zi').select('*').eq('proiect_id', pid).eq('data', data).maybeSingle())
  const anterior = ultimaZiLucratoare(data)
  const pontaj = zi_ => (proiect.site_id
    ? citesteTot((de, pana) => client.from('pontaj_records').select('employee_id').eq('site_id', proiect.site_id).eq('date', zi_).order('employee_id', { ascending: true }).range(de, pana))
    : Promise.resolve([]))
  const [prezentaSalvata, docs, pontajAzi, pontajAnt, tronsoane] = await Promise.all([
    citesteTot((de, pana) => client.from('instruiri_prezenta').select('employee_id,tronson_cod,echipa,prezent,confirmat_la').eq('proiect_id', pid).eq('data', data).order('employee_id', { ascending: true }).range(de, pana)),
    zi ? citesteTot((de, pana) => client.from('instruiri_zi_doc').select('id,tip,tronson_cod,echipa,numar,numar_text').eq('zi_id', zi.id).order('id', { ascending: true }).range(de, pana)) : Promise.resolve([]),
    pontaj(data), pontaj(anterior),
    citesteTot((de, pana) => client.from('executie_tronsoane').select('cod,ordine').eq('proiect_id', pid).order('ordine', { ascending: true }).order('id', { ascending: true }).range(de, pana)),
  ])
  const ids = unice([...pontajAzi, ...pontajAnt, ...prezentaSalvata].map(r => Number(r.employee_id)))
  // ultima prezență cunoscută a fiecărui om (zile anterioare), cele mai noi întâi; citirea se oprește când toți cei din listă au una
  const ultimaPrezenta = {}
  if (ids.length) {
    const istoric = await citesteTot((de, pana) => client.from('instruiri_prezenta').select('employee_id,tronson_cod,echipa,data').eq('proiect_id', pid).lt('data', data).in('employee_id', ids)
      .order('data', { ascending: false }).order('id', { ascending: false }).range(de, pana), { opreste: acc => unice(acc.map(r => r.employee_id)).length >= ids.length })
    for (const r of istoric) if (!ultimaPrezenta[r.employee_id]) ultimaPrezenta[r.employee_id] = { tronson_cod: r.tronson_cod || '', echipa: r.echipa || '' }
  }
  const roluriIds = unice([proiect.mp_employee_id, proiect.sef_santier_employee_id, setari?.supraveghetor_employee_id])
  const toti = unice([...ids, ...roluriIds])
  const [angRows, alocRows, utilaje] = await Promise.all([
    toti.length ? citesteTot((de, pana) => client.from('employees').select('id,name,functie').in('id', toti).order('id', { ascending: true }).range(de, pana)) : Promise.resolve([]),
    ids.length ? citesteTot((de, pana) => client.from('executie_alocari_personal').select('id,employee_id,meserie,data_start,data_end').eq('proiect_id', pid).in('employee_id', ids).order('id', { ascending: true }).range(de, pana)) : Promise.resolve([]),
    incarcaUtilaje(client, proiect, data),
  ])
  const angajati = Object.fromEntries(angRows.map(a => [a.id, { nume: a.name, functie: a.functie || '' }]))
  const meserii = {}
  for (const a of alocRows) {
    const activa = (!a.data_start || a.data_start <= data) && (!a.data_end || a.data_end >= data)
    if (activa && a.meserie) meserii[a.employee_id] = a.meserie
  }
  const nume = id => angajati[id]?.nume || ''
  return {
    proiect, setari, zi, docs, prezentaSalvata, pontatiAzi: pontajAzi, pontatiAnterior: pontajAnt, ultimaPrezenta,
    angajati, meserii, tronsoane: tronsoane.map(t => t.cod), utilaje,
    roluri: { mp: nume(proiect.mp_employee_id), sefSantier: nume(proiect.sef_santier_employee_id), supraveghetor: nume(setari?.supraveghetor_employee_id) },
  }
}

// utilajele ALOCATE pe șantier LA DATA zilei (alocare aprobată, în perioadă, nefinalizată până la acea zi; neprecedat de vânzare) — fără condiție de alimentare;
// filtrele pe server, citire completă pe pagini; câte un rând pe utilaj, cu tipul categoriei. Documentele din trecut se judecă la data lor, nu la starea de azi.
export async function incarcaUtilaje(client, proiect, data) {
  if (!proiect.site_id) return []
  const aloc = await citesteTot((de, pana) => client.from('logistica_alocari').select('id,active_id,data_start,data_end,data_finalizare').eq('site_id', proiect.site_id).eq('status', 'aprobata')
    .lte('data_start', data).or(`data_end.is.null,data_end.gte.${data}`).order('id', { ascending: true }).range(de, pana))
  const activeIds = unice(aloc.filter(a => (!a.data_start || a.data_start <= data) && (!a.data_end || a.data_end >= data) && (!a.data_finalizare || String(a.data_finalizare).slice(0, 10) > data)).map(a => a.active_id))
  if (!activeIds.length) return []
  const acts = await citesteTot((de, pana) => client.from('logistica_active').select('id,categorie_id,vandut,data_vanzare').in('id', activeIds).order('id', { ascending: true }).range(de, pana))
  const prezente = acts.filter(a => !(a.vandut && (!a.data_vanzare || a.data_vanzare <= data)))
  const cats = unice(prezente.map(a => a.categorie_id))
  const catRows = cats.length ? await citesteTot((de, pana) => client.from('logistica_categorii').select('id,tip').in('id', cats).order('id', { ascending: true }).range(de, pana)) : []
  const tip = Object.fromEntries(catRows.map(c => [c.id, c.tip]))
  return prezente.filter(a => tip[a.categorie_id]).map(a => ({ tip: tip[a.categorie_id], buc: 1 }))
}

// configurarea proiectului: DOAR cele 4 câmpuri cu drept de scriere pe coloane (contoarele nu se scriu de aici); UPDATE sau INSERT după cum există rândul
// (un UPSERT ar trimite și proiect_id în SET, coloană fără drept de UPDATE). Rezultatul se verifică: 0 rânduri = nu s-a salvat (fără drept / filtrat de RLS), nu succes.
export async function salveazaSetari(client, proiectId, exista, v) {
  const c = { instruiri_active: !!v.instruiri_active, supraveghetor_employee_id: v.supraveghetor_employee_id || null, cod_transgaz: v.cod_transgaz?.trim() || null, isu_text: v.isu_text?.trim() || null }
  const r = exista
    ? ok(await client.from('instruiri_proiect_setari').update(c).eq('proiect_id', proiectId).select('proiect_id'))
    : ok(await client.from('instruiri_proiect_setari').insert({ proiect_id: proiectId, ...c }).select('proiect_id'))
  if (!r || !r.length) throw new Error('Setările nu s-au salvat (fără drept de scriere pe proiect sau rândul nu mai există). Reîncarcă și reia.')
  return r
}
export const listaAngajati = async client => citesteTot((de, pana) => client.from('employees').select('id,name').eq('active', true).order('name', { ascending: true }).order('id', { ascending: true }).range(de, pana))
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
  // cale NOUĂ la fiecare generare, fără suprascriere: PDF-ul confirmat al unui dosar nu poate fi înlocuit de o generare concurentă (calea bună e cea scrisă în dosar)
  const path = `${proiectId}/${data}/instruiri_${data}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.pdf`
  const { error } = await client.storage.from(BUCKET_INSTRUIRI).upload(path, blob, { upsert: false, contentType: 'application/pdf' })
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
