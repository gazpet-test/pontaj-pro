// contabExpertHandler.mjs — logica funcțiilor edge contab-expert-propune / -reia / -fisier (docs/FINANCIAR/IMPORT_EXPERT_SPEC.md §3, §7.1, §8), testabilă în Node
// fără rețea: toate efectele (auth, drepturi, storage, RPC-uri, parser) vin prin `deps`. Fișierul XLSX e CONȚINUT EXTERN (CLAUDE.md pct. 10): e date, nu
// instrucțiuni; nu se interpretează, se parsează strict (wmeAnalizaDescriptiva.mjs) și ajunge în BD DOAR ca sursă + manifest, prin internele de staging.
// Fișa a–e (spec §8): (a) extern = XLSX-ul (și, la -reia, obiectul deja urcat); (b) scrie: storage (obiect nou, fără overwrite) + staging (intern_creeaza /
// adauga_sursa / sigileaza / invalideaza / tentativa) — niciodată activare; (c) service_role DOAR pentru storage și pentru internele `intern_*` (EXECUTE
// exclusiv service_role; ele REVERIFICĂ dreptul actorului în BD), după poarta omului; (d) pornește: utilizator cu JWT valid ȘI capabilitatea
// financiar.contab_propune citită din BD (owner sau user_module_access pe cheia exactă, admin / editor) — verify_jwt nu ajunge; (e) confirmarea umană =
// activarea, în ecran, de un om cu contab_activeaza (alt RPC, altă capabilitate).
// Ordinea (spec §3): validare JWT + capabilitate → octeți → sha256 → inspecția arhivei → upload → intern_creeaza (import 'procesare') → ABIA APOI parsarea →
// loturi → sigilare. Orice eroare DUPĂ creare → intern_invalideaza (durabil); înainte de creare → 4xx, nimic în BD (obiectul urcat se șterge: refuz determinist).
// L05: rezultatul necunoscut (5xx / rețea) al unui RPC NU se tratează ca eșec: se raportează `necunoscut`, importul rămâne în 'procesare' (job-ul de timeout îl
// invalidează după 1 h) și clientul poate relua cu aceeași cerere_id (idempotent).
// Parserul se alege prin registrul de profiluri (rapoarte/registru.mjs, WINMENTOR_IMPORT.md §1, F1): semnătura exactă a formei fișierului → profil; zero / mai
// multe profiluri → import invalid durabil cu DOAR amprenta + numărători (fără text de antet, fără rânduri de date). Arhiva, limitele și loturile rămân comune.
// Confidențialitatea refuzurilor (Jakarinos #1425 r1 P1): tot ce ajunge în intern_invalideaza (p_motiv, p_raport → invalid_motiv, raport_validare, audit) și în
// răspunsul HTTP e construit DOAR din coduri fixe, numărători, poziții (rând / celulă) și semnături — niciodată text din celule, mesaje de excepție ale
// cititorului XLSX sau mesaje de eroare ale BD (pot repeta valori din fișier). Sursa unică a textelor fixe: raportInvalidSigur / motivArhivaSigur din parser.
import { PARSER_VERSIUNE, LIMITE, inspecteazaZip, loturi, raportInvalidSigur, motivArhivaSigur } from './wmeAnalizaDescriptiva.mjs'
import { detecteaza, verificaTipSubiect, raportDetectie, MOTIVE } from './rapoarte/registru.mjs'

export const CAPABILITATE_PROPUNE = 'financiar.contab_propune'
export const IDENTITATE_PROPUNE = 'edge:contab-expert-propune', IDENTITATE_REIA = 'edge:contab-expert-reia'
export const BUCKET = 'contabilitate'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const LUNA = /^[0-9]{4}-(0[1-9]|1[0-2])-01$/, ZI = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/
const TIP = /^[a-z][a-z0-9_]{2,60}$/
const out = (status, cod, extra = {}) => ({ status, body: { ok: status < 400, cod, ...extra } })
const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('')
// codurile venite din BD intră în raport DOAR dacă au forma unui cod (CONSTANTA_MARE / SQLSTATE), altfel null
const codBd = c => (typeof c === 'string' && /^[A-Z][A-Z0-9_]{1,40}$/.test(c) ? c : null)
const sqlstate = c => (typeof c === 'string' && /^[0-9A-Z]{5}$/.test(c) ? c : null)

/** UUID (forma v4) DERIVAT determinist dintr-un sha256 (Uint8Array / ArrayBuffer): aceeași intrare → același id. Folosit și de contabExpertMail (cheiMesaj). */
export function uuidDinSha(sha) {
  const h = hex(sha)
  if (h.length < 32) throw new Error('sha prea scurt')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16], 16) & 0x3) | 0x8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`
}
/**
 * Uuid-ul obiectului din storage, LEGAT de tipul din subiect (Jakarinos #1425 r1 P1, fără SQL nou): calea intră deja în cerere_payload_hash-ul verificat de
 * intern_creeaza (luna, varianta, perioada, CALEA, sha256, nume, gmail_message_id), deci aceeași cerere_id cu alt tip (sau fără tip) dă altă cale → alt hash →
 * CONFLICT_CERERE, nu o decizie nouă pe un import rămas în 'procesare'. Fără tip: baza neschimbată (calea de până acum, încărcarea manuală); cu tip: uuid
 * derivat din (bază, tip) cu prefix propriu (separare de domeniu față de cheiMesaj). Câmpul ales = calea: singurul din hash fără formă impusă de om
 * (numele fișierului se afișează, gmail_message_id e NULL la manual) și deja deterministă pe calea de mail.
 */
export async function uuidObiect(baza, tipSubiect, sha256) {
  if (tipSubiect === null || tipSubiect === undefined) return baza
  return uuidDinSha(await sha256(new TextEncoder().encode(`contab-expert:obiect-tip:v1:${baza}:${tipSubiect}`)))
}

/** Identitatea + capabilitatea (d): JWT → utilizator; owner sau intrare EXPLICITĂ în user_module_access pe cheia exactă (admin / editor). Fail closed. */
export async function poartaPropune(jwt, deps) {
  if (!jwt) return { ok: false, raspuns: out(401, 'neautentificat') }
  const u = await deps.getUser()
  if (u?.error) return { ok: false, raspuns: Number.isInteger(u.error.status) && u.error.status >= 400 && u.error.status < 500 ? out(401, 'neautentificat') : out(503, 'autentificare_neconfirmata') }
  const uid = u?.data?.user?.id
  if (!uid || !UUID.test(uid)) return { ok: false, raspuns: out(401, 'neautentificat') }
  const [prof, acc] = await Promise.all([deps.profil(uid), deps.acces(uid, CAPABILITATE_PROPUNE)])
  if (prof?.error || acc?.error) return { ok: false, raspuns: out(503, 'autorizare_neconfirmata') }
  const owner = prof?.data?.is_owner === true
  const are = (acc?.data || []).some(r => r.module === CAPABILITATE_PROPUNE && ['admin', 'editor'].includes(r.access_level))
  if (!owner && !are) return { ok: false, raspuns: out(403, 'fara_drept_propune') }
  return { ok: true, uid }
}

/** Codul SQLSTATE / HTTP al unui răspuns RPC: 4xx determinist = eșec cert; altceva = necunoscut (L05). */
export function felEroareRpc(r) {
  if (!r?.error) return null
  const e = r.error
  const status = Number(e.status ?? e.statusCode)
  if (Number.isInteger(status) && status >= 400 && status < 500) return 'cert'
  if (typeof e.code === 'string' && /^(2[2-3]|42|P0|CT)/.test(e.code)) return 'cert'
  return 'necunoscut'
}

/**
 * intern_invalideaza + verificarea rezultatului (Jakarinos #1425 r1 P2): invalid DURABIL doar la `data.ok === true`. Eroare RPC → cert (500) / necunoscut (503);
 * `{ ok: false }` (refuz de business: STARE_INVALIDA, CERERE_INVALIDA …) → 500 invalidare_neconfirmata cu codul BD, NU „INVALID”. Întoarce null la confirmare.
 */
async function invalideazaConfirmat(deps, { importId, motiv, raport, identitate, actor }) {
  const r = await deps.rpcServer('contab_expert_intern_invalideaza', { p_import_id: importId, p_motiv: motiv, p_raport: raport ?? null, p_identitate_tehnica: identitate, p_actor: actor })
  if (r?.error) return out(felEroareRpc(r) === 'cert' ? 500 : 503, 'invalidare_neconfirmata', { import_id: importId, motiv })
  if (r?.data?.ok !== true) return out(500, 'invalidare_neconfirmata', { import_id: importId, motiv, cod_bd: codBd(r?.data?.cod) })
  return null
}

/**
 * Parsează octeții și împinge liniile în staging pentru un import deja creat (comun lui propune și reia).
 * Întoarce { status, body }. Orice refuz al parserului sau al unui lot → intern_invalideaza confirmat (data.ok === true), răspuns 422 cu `cod: 'INVALID'`.
 */
export async function proceseazaImport({ importId, actor, bytes, sha256, identitate, tipSubiect = null }, deps) {
  // `motiv` și `raport` vin DOAR din texte fixe / coduri / numărători (vezi antetul fișierului); problemele din răspuns = cele din raport
  const invalideaza = async (motiv, raport) => {
    const neconf = await invalideazaConfirmat(deps, { importId, motiv, raport, identitate, actor })
    if (neconf) return neconf
    return out(422, 'INVALID', { import_id: importId, motiv, probleme: raport?.probleme ?? [motiv] })
  }
  let wb
  // mesajul excepției cititorului XLSX NU intră (poate cita conținut din arhivă)
  try { wb = deps.citesteWorkbook(bytes) } catch { return invalideaza('fisier corupt sau necitibil', { cod: 'FISIER_NECITIBIL', probleme: ['fisier corupt sau necitibil'] }) }
  let profil
  try { profil = await detecteaza(wb) } catch { return invalideaza(MOTIVE.DETECTIE_ESUATA, { cod: 'DETECTIE_ESUATA' }) }
  if (profil.eroare) return invalideaza(MOTIVE[profil.eroare] || MOTIVE.FORMAT_NECUNOSCUT, raportDetectie(profil))
  // tipul din subiectul mailului (dacă există) trebuie să COINCIDĂ cu tipul detectat; omul nu alege tipul
  if (verificaTipSubiect(profil, tipSubiect) === 'nepotrivit') {
    return invalideaza(MOTIVE.NEPOTRIVIT, { cod: 'NEPOTRIVIT', cod_parser: profil.cod_parser, tip_detectat: profil.tip_subiect, tip_subiect: tipSubiect })
  }
  const p = profil.parseaza(wb, { sha256 })
  if (!p.ok) {
    // DOAR raportul sigur (tip fix + poziție + numărători); p.motiv / p.detalii pot conține text din celule și nu ies din funcție
    const s = raportInvalidSigur(p)
    return invalideaza(s.motiv, { cod: 'PARSER_REFUZ', tip: s.tip, ...s.detalii, probleme: [s.motiv] })
  }
  let inserate = 0, existente = 0
  for (const lot of loturi(p.linii)) {
    const r = await deps.rpcServer('contab_expert_intern_adauga_sursa', { p_import_id: importId, p_actor: actor, p_batch: lot })
    if (r?.error) {
      if (felEroareRpc(r) !== 'cert') return out(503, 'necunoscut', { import_id: importId, pas: 'adauga_sursa' })
      // mesajul erorii BD poate repeta o valoare din lot (ex. „invalid input syntax … "<valoare>"”) → doar SQLSTATE-ul
      const c = sqlstate(r.error.code)
      return invalideaza('lot refuzat de BD' + (c ? ` (${c})` : ''), { cod: 'LOT_REFUZAT', cod_bd: c, probleme: ['lot refuzat de BD' + (c ? ` (${c})` : '')] })
    }
    const d = r.data
    if (!d?.ok) {
      if (d?.cod === 'DREPT_LIPSA' || d?.cod === 'FLUX_INACTIV') return out(d.cod === 'FLUX_INACTIV' ? 409 : 403, d.cod, { import_id: importId })
      // mesajul BD nu intră; doar codul și, dacă există, numărul rândului fizic din coada lui („… la randul N”)
      const c = codBd(d?.cod), rm = /la randul ([0-9]{1,7})$/.exec(typeof d?.mesaj === 'string' ? d.mesaj : ''), rand = rm ? Number(rm[1]) : null
      const m = 'lot refuzat' + (c ? ` (${c})` : '') + (rand !== null ? ` la ${rand}` : '')
      return invalideaza(m, { cod: 'LOT_REFUZAT', cod_bd: c, ...(rand !== null ? { rand } : {}), probleme: [m] })
    }
    inserate += d.inserate || 0; existente += d.existente || 0
  }
  const s = await deps.rpcServer('contab_expert_intern_sigileaza', { p_import_id: importId, p_actor: actor, p_manifest: p.manifest })
  if (s?.error) return felEroareRpc(s) === 'cert' ? out(500, 'sigilare_esuata', { import_id: importId }) : out(503, 'necunoscut', { import_id: importId, pas: 'sigileaza' })
  const d = s.data
  if (!d?.ok) {
    if (d?.cod === 'INVALID') return out(422, 'INVALID', { import_id: importId, probleme: d.probleme ?? [], mesaj: d.mesaj })
    return out(d?.cod === 'FLUX_INACTIV' ? 409 : d?.cod === 'DREPT_LIPSA' ? 403 : 500, d?.cod || 'sigilare_esuata', { import_id: importId, mesaj: d?.mesaj })
  }
  return out(200, 'propus', { import_id: importId, stare: d.stare, snapshot_hash: d.snapshot_hash, nr_linii: d.nr_linii, blocante: d.blocante ?? [], avertismente: [...(p.avertismente || []), ...(d.avertismente || [])],
    deja_sigilat: d.deja_sigilat === true, inserate, existente })
}

/**
 * contab-expert-propune: upload + staging. `cerere` = { luna, varianta, perioada_pana, cerere_id, fisier_nume, bytes (Uint8Array), gmail_message_id? }.
 */
export async function propune({ jwt, cerere }, deps) {
  const poarta = await poartaPropune(jwt, deps)
  if (!poarta.ok) return poarta.raspuns
  return propuneCaActor({ actor: poarta.uid, cerere, identitate: IDENTITATE_PROPUNE }, deps)
}

/** Obiectul din storage e „exists” (409 / Duplicate): la calea DETERMINISTĂ a unui mesaj de mail e aceeași arhivă deja urcată de o rulare anterioară. */
const esteDejaUrcat = e => Number(e?.statusCode ?? e?.status) === 409 || /already exists|duplicate/i.test(String(e?.message || e?.error || ''))

/**
 * Nucleul lui propune, pentru un ACTOR deja stabilit de apelant (poarta omului în `propune`; contul de automatizare citit din BD în contab-expert-mail).
 * `cerere.obiect_uuid` (opțional) = calea DETERMINISTĂ a obiectului (derivată din mesajul de mail): atunci un obiect deja existent la aceeași cale e acceptat
 * (aceeași arhivă, rulare anterioară întreruptă) și obiectul NU se șterge la refuz / existent (poate fi referit de importul creat atunci).
 */
export async function propuneCaActor({ actor, cerere, identitate = IDENTITATE_PROPUNE }, deps) {
  if (!UUID.test(String(actor || ''))) return out(500, 'actor_invalid')
  if (!cerere || typeof cerere !== 'object') return out(400, 'cerere_invalida')
  const { luna, varianta, perioada_pana, cerere_id, fisier_nume, bytes, gmail_message_id = null, obiect_uuid = null, tip_subiect = null } = cerere
  if (!LUNA.test(String(luna || ''))) return out(400, 'cerere_invalida', { camp: 'luna' })
  if (!['intermediar', 'final'].includes(varianta)) return out(400, 'cerere_invalida', { camp: 'varianta' })
  if (varianta === 'intermediar' && !ZI.test(String(perioada_pana || ''))) return out(400, 'cerere_invalida', { camp: 'perioada_pana' })
  if (!UUID.test(String(cerere_id || ''))) return out(400, 'cerere_invalida', { camp: 'cerere_id' })
  if (typeof fisier_nume !== 'string' || !fisier_nume.trim() || fisier_nume.length > 300 || !/\.xlsx$/i.test(fisier_nume)) return out(400, 'cerere_invalida', { camp: 'fisier_nume' })
  if (gmail_message_id !== null && !/^[A-Za-z0-9_-]{1,64}$/.test(String(gmail_message_id))) return out(400, 'cerere_invalida', { camp: 'gmail_message_id' })
  if (obiect_uuid !== null && !UUID.test(String(obiect_uuid))) return out(400, 'cerere_invalida', { camp: 'obiect_uuid' })
  // tipul de raport din subiectul mailului (pus de contabExpertMail, nu de om): cod scurt; se compară cu tipul detectat DUPĂ creare (nepotrivit = invalid durabil)
  if (tip_subiect !== null && !TIP.test(String(tip_subiect))) return out(400, 'cerere_invalida', { camp: 'tip_subiect' })
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return out(400, 'cerere_invalida', { camp: 'fisier' })
  if (bytes.length > LIMITE.fisier_comprimat) return out(413, 'fisier_prea_mare', { limita: LIMITE.fisier_comprimat })
  const z = await inspecteazaZip(bytes)
  if (!z.ok) return out(422, 'fisier_respins', { motiv: motivArhivaSigur(z) })   // înaintea creării: nimic în BD; text fix (fără nume de intrări din arhivă)
  const sha256 = hex(await deps.sha256(bytes))
  const determinist = obiect_uuid !== null
  // calea poartă tipul din subiect (uuidObiect): aceeași cerere_id cu alt tip / fără tip = alt cerere_payload_hash în intern_creeaza = CONFLICT_CERERE
  const obiect = `GAZPET/${luna.slice(0, 7)}/${await uuidObiect(determinist ? obiect_uuid : deps.uuid(), tip_subiect, deps.sha256)}.xlsx`
  const up = await deps.urca(BUCKET, obiect, bytes)
  if (up?.error && !(determinist && esteDejaUrcat(up.error))) return out(502, 'upload_esuat')
  const sterge = async () => { if (!determinist) await deps.sterge(BUCKET, obiect) }
  const c = await deps.rpcServer('contab_expert_intern_creeaza', { p_actor: actor, p_cerere_id: cerere_id, p_luna: luna, p_varianta: varianta, p_perioada_pana: varianta === 'final' ? null : perioada_pana,
    p_storage_path: obiect, p_sha256_fisier: sha256, p_fisier_nume: fisier_nume.trim(), p_gmail_message_id: gmail_message_id })
  if (c?.error) {
    // L05: creare cu rezultat necunoscut → obiectul rămâne (poate fi referit de un import creat), clientul reia cu aceeași cerere_id
    if (felEroareRpc(c) !== 'cert') return out(503, 'necunoscut', { pas: 'creeaza' })
    await sterge(); return out(500, 'creare_esuata')
  }
  const d = c.data
  if (!d?.ok) {
    await sterge()   // refuz determinist: obiectul urcat (la cale aleatoare) nu e referit de nimic
    const st = { FLUX_INACTIV: 409, DREPT_LIPSA: 403, CERERE_INVALIDA: 400, CONFLICT_CERERE: 409, FISIER_DUPLICAT: 409 }[d?.cod] || 500
    return out(st, d?.cod || 'creare_esuata', { mesaj: d?.mesaj })
  }
  if (d.existent === true) {
    await sterge()   // aceeași cerere, deja creată: fișierul ei e deja în storage (același sha)
    if (d.stare !== 'procesare') return out(200, 'existent', { import_id: d.import_id, stare: d.stare })
  }
  return proceseazaImport({ importId: d.import_id, actor, bytes, sha256, identitate, tipSubiect: tip_subiect }, deps)
}

/** contab-expert-reia: tentativă nouă din fișierul unui import propus / activ; `cerere` = { sursa_id, cerere_id }. Fișierul se citește din storage. */
export async function reia({ jwt, cerere }, deps) {
  const poarta = await poartaPropune(jwt, deps)
  if (!poarta.ok) return poarta.raspuns
  const actor = poarta.uid
  if (!cerere || typeof cerere !== 'object') return out(400, 'cerere_invalida')
  const { sursa_id, cerere_id } = cerere
  if (!Number.isInteger(sursa_id) || sursa_id < 1) return out(400, 'cerere_invalida', { camp: 'sursa_id' })
  if (!UUID.test(String(cerere_id || ''))) return out(400, 'cerere_invalida', { camp: 'cerere_id' })
  const t = await deps.rpcServer('contab_expert_intern_tentativa', { p_actor: actor, p_sursa_id: sursa_id, p_cerere_id: cerere_id })
  if (t?.error) return felEroareRpc(t) === 'cert' ? out(500, 'tentativa_esuata') : out(503, 'necunoscut', { pas: 'tentativa' })
  const d = t.data
  if (!d?.ok) return out({ FLUX_INACTIV: 409, DREPT_LIPSA: 403, CERERE_INVALIDA: 400, CONFLICT_CERERE: 409, STARE_INVALIDA: 409 }[d?.cod] || 500, d?.cod || 'tentativa_esuata', { mesaj: d?.mesaj })
  if (d.existent === true && d.stare !== 'procesare') return out(200, 'existent', { import_id: d.import_id, stare: d.stare })
  if (!/^GAZPET\/[0-9]{4}-[0-9]{2}\/[0-9a-f-]{36}\.xlsx$/.test(String(d.storage_path || ''))) return out(500, 'cale_invalida', { import_id: d.import_id })
  const f = await deps.descarca(BUCKET, d.storage_path)
  if (f?.error || !(f?.data instanceof Uint8Array)) {
    // invalidarea confirmată doar la data.ok === true (P2); altfel 503 (importul poate fi încă în procesare)
    const neconf = await invalideazaConfirmat(deps, { importId: d.import_id, motiv: 'fisierul sursa nu s-a putut citi din storage', raport: null, identitate: IDENTITATE_REIA, actor })
    return out(neconf ? 503 : 502, 'fisier_necitibil', { import_id: d.import_id, invalidat: !neconf })
  }
  const sha256 = hex(await deps.sha256(f.data))
  if (sha256 !== d.sha256_fisier) {
    const neconf = await invalideazaConfirmat(deps, { importId: d.import_id, motiv: 'fisierul din storage nu mai are sha256-ul importului sursa', raport: null, identitate: IDENTITATE_REIA, actor })
    if (neconf) return neconf
    return out(422, 'INVALID', { import_id: d.import_id, motiv: 'sha256 diferit' })
  }
  return proceseazaImport({ importId: d.import_id, actor, bytes: f.data, sha256, identitate: IDENTITATE_REIA }, deps)
}

/** contab-expert-fisier: URL semnat (60 s) pentru fișierul brut, DOAR după dreptul verificat în BD ca utilizatorul (contab_expert_fisier_drept). */
export async function fisier({ jwt, cerere }, deps) {
  if (!jwt) return out(401, 'neautentificat')
  const id = cerere?.import_id
  if (!Number.isInteger(id) || id < 1) return out(400, 'cerere_invalida', { camp: 'import_id' })
  const r = await deps.rpcUtilizator('contab_expert_fisier_drept', { p_import_id: id })
  if (r?.error) return felEroareRpc(r) === 'cert' ? out(r.error.code === '42501' ? 403 : 400, 'refuz') : out(503, 'necunoscut')
  const d = r.data
  if (!d?.ok) return out({ FLUX_INACTIV: 409, DREPT_LIPSA: 403, STARE_INVALIDA: 404 }[d?.cod] || 500, d?.cod || 'refuz')
  if (!/^GAZPET\/[0-9]{4}-[0-9]{2}\/[0-9a-f-]{36}\.xlsx$/.test(String(d.storage_path || ''))) return out(422, 'cale_invalida')
  const s = await deps.semneaza(BUCKET, d.storage_path, 60)
  if (s?.error || !s?.data?.signedUrl) return out(502, 'semnare_esuata')
  return out(200, 'ok', { url: s.data.signedUrl, expira_in_sec: 60, fisier_nume: d.fisier_nume })
}
export { PARSER_VERSIUNE }
