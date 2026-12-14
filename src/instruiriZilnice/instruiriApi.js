// instruiriApi.js — accesul la BD al ecranului „Instruiri zilnice” (E3). Contractul = cele 7 RPC-uri ale migrării 20270223a (NEAPLICATĂ la scrierea acestui fișier):
// fn_instruiri_zi_deschide / _prezenta_seteaza / _doc_seteaza / _rezerva_numere / _confirma_zi / _anuleaza_zi / _seteaza_contor.
// Clientul se dă ca parametru (testele folosesc un client fals). Erorile se aruncă (ecranul le arată; eroarea NU e „listă goală”).
import { ultimaZiLucratoare } from './instruiriPlan.js'
import { imagineSigura } from '../lib/instruiriZilnice/instruiriDocs.js'

// Bucketul EXISTENT al Execuției (politici permisive pentru authenticated + politicile RESTRICTIVE pe proiect din 20261209a: proiectul vine din PRIMUL segment al căii,
// forma „<proiect>/…” din inventar). Nicio migrare de Storage: conturile restrânse văd / scriu doar căile propriului proiect.
export const BUCKET_INSTRUIRI = 'executie-contracte'
export const caleInstruiri = (proiectId, data) => `${Number(proiectId)}/instruiri/${data}`
export const MIGRARE_LIPSA = /instruiri_|fn_instruiri|42P01|42883|PGRST20[0-9]|does not exist|Could not find the (table|function)/i

export const ok = ({ data, error }) => { if (error) throw error; return data }
// ziua (YYYY-MM-DD) a unui timestamp, în ora României — aceeași conversie ca în BD ((ts AT TIME ZONE 'Europe/Bucharest')::date), nu primele 10 caractere ale șirului UTC
const FMT_RO = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' })
export const ziRo = ts => FMT_RO.format(new Date(ts))
export const unice = a => [...new Set(a.filter(x => x != null))]

// Citire completă pe KEYSET (id crescător, `.gt('id', ultimul)`), până la pagina GOALĂ: nu depinde de plafonul serverului, iar inserările / ștergerile dintre pagini
// nu deplasează rândurile. FIECARE rând trebuie să aibă id numeric, strict crescător (în pagină și între pagini) — altfel EROARE, nu listă trunchiată.
// `qb()` întoarce interogarea cu filtrele; selecția trebuie să includă id.
const PAGINA = 500
const MAX_PAGINI = 400
export async function toate(qb) {
  const tot = []
  let ultim = 0
  for (let i = 0; i < MAX_PAGINI; i++) {
    const rows = ok(await qb().gt('id', ultim).order('id', { ascending: true }).limit(PAGINA))
    if (!Array.isArray(rows)) throw new Error('Citire întreruptă: răspuns de formă necunoscută (nu se arată o listă parțială)')
    if (!rows.length) return tot   // singura încheiere acceptată: un TABLOU gol
    for (const r of rows) {
      if (typeof r?.id !== 'number' || !Number.isFinite(r.id) || !(r.id > ultim)) throw new Error('Citire întreruptă: rând fără id sau neordonat (nu se arată o listă trunchiată)')
      ultim = r.id
    }
    tot.push(...rows)
  }
  throw new Error('Prea multe rânduri de citit (peste ' + MAX_PAGINI * PAGINA + ')')
}
// `.in(coloana, valori)` pe bucăți (adresa cererii nu crește cu lista)
export async function toateIn(qb, valori, bucata = 100) {
  const rez = []
  for (let i = 0; i < valori.length; i += bucata) rez.push(...await toate(() => qb(valori.slice(i, i + bucata))))
  return rez
}
const FEREASTRA_ISTORIC_ZILE = 120   // ultima prezență cunoscută se caută în ultimele 120 de zile (mai vechi = nu se moștenește tronsonul)
const zileInapoi = (data, n) => { const d = new Date(data + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10) }

export async function incarcaContext(client, proiectBrut, data) {
  const pid = Number(proiectBrut.id)
  // v_executie_dashboard nu poartă responsabilii (MP / șef de șantier): rândul proiectului se completează din tabel (RLS-ul decide ce se vede)
  const rand = ok(await client.from('executie_proiecte').select('id,nume,site_id,mp_employee_id,sef_santier_employee_id').eq('id', pid).maybeSingle())
  const proiect = { ...proiectBrut, ...(rand || {}) }
  const setari = ok(await client.from('instruiri_proiect_setari').select('*').eq('proiect_id', pid).maybeSingle())
  const zi = ok(await client.from('instruiri_zi').select('*').eq('proiect_id', pid).eq('data', data).maybeSingle())
  const anterior = ultimaZiLucratoare(data)
  // `norma` = codul de absență din pontaj (CO, LL, CFP, IP, BO…: rândul are doar `norma`, fără check_in / check_out); rândul de prezență la lucru are norma NULL
  const pontaj = zi_ => (proiect.site_id ? toate(() => client.from('pontaj_records').select('id,employee_id,norma').eq('site_id', proiect.site_id).eq('date', zi_)) : Promise.resolve([]))
  const [prezentaSalvata, docs, pontajAzi, pontajAnt, tronsoaneRows] = await Promise.all([
    toate(() => client.from('instruiri_prezenta').select('id,employee_id,tronson_cod,echipa,prezent,confirmat_la').eq('proiect_id', pid).eq('data', data)),
    zi ? toate(() => client.from('instruiri_zi_doc').select('id,tip,tronson_cod,echipa,numar,numar_text').eq('zi_id', zi.id)) : Promise.resolve([]),
    pontaj(data), pontaj(anterior),
    toate(() => client.from('executie_tronsoane').select('id,cod,ordine').eq('proiect_id', pid)),
  ])
  // doar PREZENȚII la lucru intră în lista de personal: cine are cod de absență în pontaj (CO, LL, CFP, IP, BO…) NU apare; absenții zilei se întorc separat (se scot și din „ultima zi lucrătoare”)
  const absent = r => !!String(r?.norma ?? '').trim()
  const absentiAzi = unice(pontajAzi.filter(absent).map(r => Number(r.employee_id)))
  const pontajAziPrezent = pontajAzi.filter(r => !absent(r)), pontajAntPrezent = pontajAnt.filter(r => !absent(r))
  const tronsoane = [...tronsoaneRows].sort((a, b) => (a.ordine ?? 1e9) - (b.ordine ?? 1e9) || a.id - b.id)
  const ids = unice([...pontajAziPrezent, ...pontajAntPrezent, ...prezentaSalvata].map(r => Number(r.employee_id)))
  // ultima prezență cunoscută a fiecărui om (zilele anterioare, în fereastra de 120 de zile): se citesc toate rândurile ferestrei (keyset) și se păstrează cel mai nou per om
  const ultimaPrezenta = {}
  if (ids.length) {
    const istoric = await toateIn(lista => client.from('instruiri_prezenta').select('id,employee_id,tronson_cod,echipa,data').eq('proiect_id', pid).lt('data', data).gte('data', zileInapoi(data, FEREASTRA_ISTORIC_ZILE)).in('employee_id', lista), ids)
    istoric.sort((x, y) => (y.data > x.data ? 1 : y.data < x.data ? -1 : y.id - x.id))
    for (const r of istoric) if (!ultimaPrezenta[r.employee_id]) ultimaPrezenta[r.employee_id] = { tronson_cod: r.tronson_cod || '', echipa: r.echipa || '' }
  }
  const roluriIds = unice([proiect.mp_employee_id, proiect.sef_santier_employee_id, setari?.supraveghetor_employee_id, setari?.ajutor_permis_employee_id])
  const externIds = unice([setari?.supraveghetor_extern_id, setari?.ajutor_permis_extern_id])
  const toti = unice([...ids, ...roluriIds])
  const [externRows, angRows, alocRows, utilaje] = await Promise.all([
    externIds.length ? toateIn(lista => client.from('hr_personal_extern').select('id,nume').in('id', lista), externIds) : Promise.resolve([]),
    toti.length ? toateIn(lista => client.from('employees').select('id,name,functie').in('id', lista), toti) : Promise.resolve([]),
    ids.length ? toateIn(lista => client.from('executie_alocari_personal').select('id,employee_id,meserie,data_start,data_end').eq('proiect_id', pid).in('employee_id', lista), ids) : Promise.resolve([]),
    incarcaUtilaje(client, proiect, data),
  ])
  const angajati = Object.fromEntries(angRows.map(a => [a.id, { nume: a.name, functie: a.functie || '' }]))
  const meserii = {}
  for (const a of alocRows) {
    const activa = (!a.data_start || a.data_start <= data) && (!a.data_end || a.data_end >= data)
    if (activa && a.meserie) meserii[a.employee_id] = a.meserie
  }
  const nume = id => angajati[id]?.nume || ''
  const externi = Object.fromEntries(externRows.map(e => [e.id, e.nume]))
  return {
    proiect, setari, zi, docs, prezentaSalvata, pontatiAzi: pontajAziPrezent, pontatiAnterior: pontajAntPrezent, absentiAzi, ultimaPrezenta,
    angajati, meserii, tronsoane: tronsoane.map(t => t.cod), utilaje,
    roluri: { mp: nume(proiect.mp_employee_id), sefSantier: nume(proiect.sef_santier_employee_id), supraveghetor: nume(setari?.supraveghetor_employee_id) || externi[setari?.supraveghetor_extern_id] || '', ajutor: nume(setari?.ajutor_permis_employee_id) || externi[setari?.ajutor_permis_extern_id] || '' },
  }
}

// utilajele ALOCATE pe șantier LA DATA zilei (alocare aprobată, în perioadă, nefinalizată PÂNĂ la acea zi; neprecedat de vânzare) — fără condiție de alimentare;
// filtrele pe server, citire completă keyset; câte un rând pe utilaj, cu tipul categoriei. Documentele din trecut se judecă la data lor, nu la starea de azi.
export async function incarcaUtilaje(client, proiect, data) {
  if (!proiect.site_id) return []
  const aloc = await toate(() => client.from('logistica_alocari').select('id,active_id,data_start,data_end,data_finalizare').eq('site_id', proiect.site_id).eq('status', 'aprobata')
    .lte('data_start', data).or(`data_end.is.null,data_end.gte.${data}`))
  const activeIds = unice(aloc.filter(a => (!a.data_start || a.data_start <= data) && (!a.data_end || a.data_end >= data) && (!a.data_finalizare || ziRo(a.data_finalizare) > data)).map(a => a.active_id))
  if (!activeIds.length) return []
  const acts = await toateIn(lista => client.from('logistica_active').select('id,categorie_id,vandut,data_vanzare').in('id', lista), activeIds)
  const prezente = acts.filter(a => !(a.vandut && (!a.data_vanzare || a.data_vanzare <= data)))
  const cats = unice(prezente.map(a => a.categorie_id))
  const catRows = cats.length ? await toateIn(lista => client.from('logistica_categorii').select('id,tip').in('id', lista), cats) : []
  const tip = Object.fromEntries(catRows.map(c => [c.id, c.tip]))
  return prezente.filter(a => tip[a.categorie_id]).map(a => ({ tip: tip[a.categorie_id], buc: 1 }))
}

// configurarea proiectului: DOAR cele 4 câmpuri cu drept de scriere pe coloane (contoarele nu se scriu de aici); UPDATE sau INSERT după cum există rândul
// (un UPSERT ar trimite și proiect_id în SET, coloană fără drept de UPDATE). Rezultatul se verifică: 0 rânduri = nu s-a salvat (fără drept / filtrat de RLS), nu succes.
export async function salveazaSetari(client, proiectId, exista, v) {
  const c = { instruiri_active: !!v.instruiri_active, supraveghetor_employee_id: v.supraveghetor_employee_id || null, cod_transgaz: v.cod_transgaz?.trim() || null, isu_text: v.isu_text?.trim() || null }
  // „ajutat de” pe permis (coloana vine cu 20270224a): se trimite DOAR când are valoare sau ecranul a citit-o (rândul o conține) — înainte de migrare nu se scrie o coloană inexistentă
  if ('ajutor_permis_employee_id' in v) c.ajutor_permis_employee_id = v.ajutor_permis_employee_id || null
  // persoana EXTERNĂ (coloanele vin cu 20270225a): angajat SAU extern pe rol, niciodată amândouă (CHECK în BD); se trimit doar când ecranul a citit coloanele
  // folderul NAS al proiectului (coloana vine cu 20270226a): NULL = nu se copiază pe NAS; formatul îl validează și BD-ul (CHECK)
  if ('folder_nas' in v) c.folder_nas = v.folder_nas?.trim() || null
  if ('supraveghetor_extern_id' in v) c.supraveghetor_extern_id = v.supraveghetor_extern_id || null
  if ('ajutor_permis_extern_id' in v) c.ajutor_permis_extern_id = v.ajutor_permis_extern_id || null
  const r = exista
    ? ok(await client.from('instruiri_proiect_setari').update(c).eq('proiect_id', proiectId).select('proiect_id'))
    : ok(await client.from('instruiri_proiect_setari').insert({ proiect_id: proiectId, ...c }).select('proiect_id'))
  if (!r || !r.length) throw new Error('Setările nu s-au salvat (fără drept de scriere pe proiect sau rândul nu mai există). Reîncarcă și reia.')
  return r
}
// ce coloane de configurare există în BD (independent de existența rândului de setări al proiectului): { ajutor, extern } — o interogare minimă pe coloană; eroarea „coloană inexistentă” = fals,
// ORICE altă eroare (rețea, drepturi) se aruncă (nu se confundă cu „migrarea lipsește”)
export async function coloaneSetari(client) {
  const are = async col => {
    const { error } = await client.from('instruiri_proiect_setari').select(col).limit(1)
    if (!error) return true
    if (/42703|does not exist|Could not find the .* column|column .* of/i.test(`${error.code || ''} ${error.message || ''}`)) return false
    throw error
  }
  return { ajutor: await are('ajutor_permis_employee_id'), extern: await are('supraveghetor_extern_id,ajutor_permis_extern_id'), nas: await are('folder_nas') }
}
// personalul EXTERN activ (hr_personal_extern, citire pentru orice utilizator autentificat), sortat pe firmă apoi nume
// + persoanele ALESE deja (idsAlese), chiar dacă au devenit inactive: altfel selecția ar dispărea din select și un id invizibil ar putea fi retrimis la salvare
export async function listaExterni(client, idsAlese = []) {
  const active = (await toate(() => client.from('hr_personal_extern').select('id,nume,functie,firma,activ').eq('activ', true))).map(x => ({ ...x, activ: true }))
  const lipsa = unice(idsAlese.map(Number)).filter(id => !active.some(x => x.id === id))
  const extra = lipsa.length ? (await toateIn(lista => client.from('hr_personal_extern').select('id,nume,functie,firma,activ').in('id', lista), lipsa)).map(x => ({ ...x, activ: !!x.activ })) : []
  return [...active, ...extra].sort((a, b) => String(a.firma || '').localeCompare(String(b.firma || ''), 'ro') || String(a.nume).localeCompare(String(b.nume), 'ro'))
}
const normFirma = s => String(s || '').trim().replace(/\s+/g, ' ').toUpperCase()
export const normalizeazaFirma = normFirma
// firmele (normalizate) cu contract ACTIV pe șantierul dat (contracte_terti.santiere_ids conține site-ul): pentru comutatorul „doar firme cu contract pe șantier”
export async function firmeCuContractPeSantier(client, siteId) {
  const rows = await toate(() => client.from('contracte_terti').select('id,partener_text,status,santiere_ids').eq('status', 'activ'))
  return new Set(rows.filter(r => r.partener_text && Array.isArray(r.santiere_ids) && r.santiere_ids.map(Number).includes(Number(siteId))).map(r => normFirma(r.partener_text)))
}
export const listaAngajati = async client => (await toate(() => client.from('employees').select('id,name').eq('active', true))).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ro'))
export const seteazaContor = async (client, proiectId, tip, valoare) => ok(await client.rpc('fn_instruiri_seteaza_contor', { p_proiect: proiectId, p_tip: tip, p_valoare: valoare }))
export const deschideZi = async (client, proiectId, data) => ok(await client.rpc('fn_instruiri_zi_deschide', { p_proiect: proiectId, p_data: data }))
export const salveazaPrezenta = async (client, ziId, randuri, confirma) => ok(await client.rpc('fn_instruiri_prezenta_seteaza', {
  p_zi: ziId, p_confirma: !!confirma,
  p_randuri: randuri.map(r => ({ employee_id: r.employee_id, tronson_cod: r.tronson_cod || null, echipa: r.echipa || null, prezent: !!r.prezent })),
}))
export const seteazaDocumente = async (client, ziId, docuri) => ok(await client.rpc('fn_instruiri_doc_seteaza', { p_zi: ziId, p_docuri: docuri }))
export const rezervaNumere = async (client, ziId) => ok(await client.rpc('fn_instruiri_rezerva_numere', { p_zi: ziId }))
// amprenta = sha256 al prezenței (20270225a), verificată atomic în BD. Pe o bază fără 20270225a funcția cu 3 argumente nu există: mesaj propriu (NU „migrarea 20270223a lipsește”), nimic confirmat
export async function confirmaZi(client, ziId, pdfPath, amprenta) {
  const r = await client.rpc('fn_instruiri_confirma_zi', { p_zi: ziId, p_pdf_path: pdfPath, p_amprenta: amprenta })
  if (r.error && /42883|PGRST202|Could not find the function/i.test(`${r.error.code || ''} ${r.error.message || ''}`)) throw new Error('Confirmarea cere migrarea 20270225a (amprenta prezenței), încă neaplicată în baza de date. Nu s-a confirmat nimic: cere aplicarea migrării.')
  return ok(r)
}
export const anuleazaZi = async (client, ziId) => ok(await client.rpc('fn_instruiri_anuleaza_zi', { p_zi: ziId }))

// prezența ZILEI așa cum e în BD (pentru verificarea de dinaintea confirmării dosarului): [{ employee_id, prezent, tronson_cod, echipa, confirmata }]
export async function prezentaZiBd(client, proiectId, data) {
  const rows = await toate(() => client.from('instruiri_prezenta').select('id,employee_id,tronson_cod,echipa,prezent,confirmat_la').eq('proiect_id', Number(proiectId)).eq('data', data))
  return rows.map(r => ({ employee_id: r.employee_id, prezent: !!r.prezent, tronson_cod: r.tronson_cod || '', echipa: r.echipa || '', confirmata: !!r.confirmat_la }))
}

// „Trimite acum” (E4): funcția edge instruiri-trimite în modul manual; dreptul, starea și confirmarea de după 09:00 le decide BD-ul. Eroarea păstrează mesajul serverului (nu „non-2xx”)
export async function trimiteAcum(client, ziId, confirmaTarziu) {
  if (!client?.functions?.invoke) throw new Error('Serviciul de trimitere nu este disponibil în acest client.')
  const { data, error } = await client.functions.invoke('instruiri-trimite', { body: { zi_id: Number(ziId), confirma_tarziu: confirmaTarziu === true } })
  if (error) {
    let corp = null
    try { corp = await error.context?.json?.() } catch { /* corp ilizibil */ }
    throw Object.assign(new Error(corp?.mesaj || error.message || 'Trimiterea a eșuat.'), { cereConfirmare: corp?.cere_confirmare === true, stareTrimitere: corp?.stare || null })
  }
  if (!data || data.ok !== true) throw new Error(data?.mesaj || 'Răspuns neașteptat de la serviciul de trimitere.')
  return data
}

// ── semnături electronice (E3b / S3): funcțiile edge din #1400 + RPC-urile din #1399 (migrarea 20270224a)
// semnăturile persoanelor PREZENTE din dosar: { [employee_id]: { activa: data-URL | null, asteptare: { id, imagine } | null } }. Orice răspuns neașteptat = EROARE (nu „fără semnături”).
export async function semnaturiZi(client, ziId) {
  if (!client?.functions?.invoke) throw new Error('Serviciul de semnături nu este disponibil în acest client.')
  const { data, error } = await client.functions.invoke('instruiri-semnaturi-zi', { body: { zi_id: Number(ziId) } })
  if (error) throw error
  if (!data || data.ok !== true || !data.semnaturi || typeof data.semnaturi !== 'object' || Array.isArray(data.semnaturi)) throw new Error(data?.mesaj || 'Răspuns neașteptat de la serviciul de semnături.')
  // fiecare intrare trebuie să respecte contractul (activa: șir | null, asteptare: null | { id numeric, imagine șir }); altfel EROARE, nu „fără semnătură”
  for (const [id, s] of Object.entries(data.semnaturi)) {
    const bun = /^[0-9]+$/.test(id) && s && typeof s === 'object' && !Array.isArray(s)
      && (s.activa === null || !!imagineSigura(s.activa))   // un șir care nu e imagine (gol / invalid) = eroare, nu „semnătură activă” omisă tacit din PDF
      && (s.asteptare === null || (s.asteptare && typeof s.asteptare === 'object' && Number.isInteger(s.asteptare.id) && !!imagineSigura(s.asteptare.imagine)))
    if (!bun) throw new Error('Răspuns incomplet de la serviciul de semnături (intrarea ' + id + ').')
  }
  return data.semnaturi
}
// invitația (tokenul se întoarce O SINGURĂ DATĂ); canal: 'telefon' (link trimis de MP) | 'tableta' (omul semnează pe tableta MP-ului)
export async function creeazaInvitatie(client, employeeId, canal) {
  const r = ok(await client.rpc('fn_instruiri_invitatie_creeaza', { p_employee_id: Number(employeeId), p_canal: canal }))
  if (!r || typeof r.token !== 'string' || !/^[0-9a-f]{64}$/.test(r.token)) throw new Error('Răspuns neașteptat la crearea invitației.')
  return { token: r.token, expira_la: r.expira_la || null }
}
// tokenul stă în FRAGMENT (#t=…): nu ajunge în jurnalele serverului, iar pagina îl scoate din adresă după citire
export const linkSemnatura = (bazaUrl, token) => `${String(bazaUrl || '').replace(/\/+$/, '')}/functions/v1/instruiri-semnatura-primeste#t=${token}`
export const confirmaSemnatura = async (client, asteptareId) => ok(await client.rpc('fn_instruiri_semnatura_confirma', { p_asteptare_id: Number(asteptareId) }))
export const respingeSemnatura = async (client, asteptareId) => ok(await client.rpc('fn_instruiri_semnatura_respinge', { p_asteptare_id: Number(asteptareId) }))

export async function incarcaPdf(client, proiectId, data, blob) {
  // cale NOUĂ la fiecare generare, fără suprascriere: PDF-ul confirmat al unui dosar nu poate fi înlocuit de o generare concurentă (calea bună e cea scrisă în dosar)
  const path = `${caleInstruiri(proiectId, data)}/instruiri_${data}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.pdf`
  const { error } = await client.storage.from(BUCKET_INSTRUIRI).upload(path, blob, { upsert: false, contentType: 'application/pdf' })
  if (error) throw error
  return path
}
export async function urlPdf(client, path) {
  const { data, error } = await client.storage.from(BUCKET_INSTRUIRI).createSignedUrl(path, 300)
  if (error) throw error
  return data.signedUrl
}
// numele fișierului în cale: doar [a-zA-Z0-9._-], fără „..” (predicatul de Storage al conturilor restrânse respinge orice cale cu „..”) și fără puncte la început
export const numeSigur = n => String(n || 'fisier').replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.{2,}/g, '.').replace(/^\.+/, '') || 'fisier'
export async function incarcaScan(client, proiectId, ziId, data, fisier, userId) {
  const path = `${caleInstruiri(proiectId, data)}/scan_${Date.now()}_${numeSigur(fisier.name)}`
  const up = await client.storage.from(BUCKET_INSTRUIRI).upload(path, fisier, { upsert: false, contentType: fisier.type || undefined })
  if (up.error) throw up.error
  ok(await client.from('instruiri_scanuri').insert({ zi_id: ziId, proiect_id: proiectId, fisier_path: path, fisier_nume: fisier.name, fisier_mime: fisier.type || null, fisier_size_bytes: fisier.size, uploadat_de: userId }))
  return path
}
