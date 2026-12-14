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
import { PARSER_VERSIUNE, LIMITE, inspecteazaZip, loturi } from './wmeAnalizaDescriptiva.mjs'
import { detecteaza, verificaTipSubiect, raportDetectie, MOTIVE } from './rapoarte/registru.mjs'

export const CAPABILITATE_PROPUNE = 'financiar.contab_propune'
export const IDENTITATE_PROPUNE = 'edge:contab-expert-propune', IDENTITATE_REIA = 'edge:contab-expert-reia'
export const BUCKET = 'contabilitate'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const LUNA = /^[0-9]{4}-(0[1-9]|1[0-2])-01$/, ZI = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/
const out = (status, cod, extra = {}) => ({ status, body: { ok: status < 400, cod, ...extra } })
const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('')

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
 * Parsează octeții și împinge liniile în staging pentru un import deja creat (comun lui propune și reia).
 * Întoarce { status, body }. Orice refuz al parserului sau al unui lot → intern_invalideaza (comis), răspuns 422 cu `cod: 'INVALID'`.
 */
export async function proceseazaImport({ importId, actor, bytes, sha256, identitate, tipSubiect = null }, deps) {
  const invalideaza = async (motiv, raport) => {
    const r = await deps.rpcServer('contab_expert_intern_invalideaza', { p_import_id: importId, p_motiv: motiv, p_raport: raport ?? null, p_identitate_tehnica: identitate, p_actor: actor })
    if (r?.error) return out(felEroareRpc(r) === 'cert' ? 500 : 503, 'invalidare_neconfirmata', { import_id: importId, motiv })
    return out(422, 'INVALID', { import_id: importId, motiv, probleme: raport?.probleme ?? [motiv] })
  }
  let wb
  try { wb = deps.citesteWorkbook(bytes) } catch (e) { return invalideaza('fisier corupt sau necitibil: ' + String(e?.message || e).slice(0, 200), { probleme: ['fisier corupt sau necitibil'] }) }
  let profil
  try { profil = await detecteaza(wb) } catch { return invalideaza(MOTIVE.DETECTIE_ESUATA, { cod: 'DETECTIE_ESUATA' }) }
  if (profil.eroare) return invalideaza(MOTIVE[profil.eroare] || MOTIVE.FORMAT_NECUNOSCUT, raportDetectie(profil))
  // tipul din subiectul mailului (dacă există) trebuie să COINCIDĂ cu tipul detectat; omul nu alege tipul
  if (verificaTipSubiect(profil, tipSubiect) === 'nepotrivit') {
    return invalideaza(MOTIVE.NEPOTRIVIT, { cod: 'NEPOTRIVIT', cod_parser: profil.cod_parser, tip_detectat: profil.tip_subiect, tip_subiect: tipSubiect })
  }
  const p = profil.parseaza(wb, { sha256 })
  if (!p.ok) return invalideaza(p.motiv, { probleme: [p.motiv], detalii: p.detalii ?? {} })
  let inserate = 0, existente = 0
  for (const lot of loturi(p.linii)) {
    const r = await deps.rpcServer('contab_expert_intern_adauga_sursa', { p_import_id: importId, p_actor: actor, p_batch: lot })
    if (r?.error) return felEroareRpc(r) === 'cert' ? invalideaza('lot refuzat de BD: ' + String(r.error.message || r.error.code).slice(0, 200)) : out(503, 'necunoscut', { import_id: importId, pas: 'adauga_sursa' })
    const d = r.data
    if (!d?.ok) {
      if (d?.cod === 'DREPT_LIPSA' || d?.cod === 'FLUX_INACTIV') return out(d.cod === 'FLUX_INACTIV' ? 409 : 403, d.cod, { import_id: importId })
      return invalideaza(`lot refuzat (${d?.cod || '?'}): ${d?.mesaj || ''}`.slice(0, 300), { probleme: [d?.mesaj || d?.cod || 'lot refuzat'] })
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
  if (tip_subiect !== null && !/^[a-z][a-z0-9_]{2,60}$/.test(String(tip_subiect))) return out(400, 'cerere_invalida', { camp: 'tip_subiect' })
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return out(400, 'cerere_invalida', { camp: 'fisier' })
  if (bytes.length > LIMITE.fisier_comprimat) return out(413, 'fisier_prea_mare', { limita: LIMITE.fisier_comprimat })
  const z = await inspecteazaZip(bytes)
  if (!z.ok) return out(422, 'fisier_respins', { motiv: z.motiv })   // înaintea creării: nimic în BD
  const sha256 = hex(await deps.sha256(bytes))
  const determinist = obiect_uuid !== null
  const obiect = `GAZPET/${luna.slice(0, 7)}/${determinist ? obiect_uuid : deps.uuid()}.xlsx`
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
    const r = await deps.rpcServer('contab_expert_intern_invalideaza', { p_import_id: d.import_id, p_motiv: 'fisierul sursa nu s-a putut citi din storage', p_raport: null, p_identitate_tehnica: IDENTITATE_REIA, p_actor: actor })
    return out(r?.error ? 503 : 502, 'fisier_necitibil', { import_id: d.import_id })
  }
  const sha256 = hex(await deps.sha256(f.data))
  if (sha256 !== d.sha256_fisier) {
    await deps.rpcServer('contab_expert_intern_invalideaza', { p_import_id: d.import_id, p_motiv: 'fisierul din storage nu mai are sha256-ul importului sursa', p_raport: null, p_identitate_tehnica: IDENTITATE_REIA, p_actor: actor })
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
