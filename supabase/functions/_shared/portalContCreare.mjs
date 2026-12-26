// portalContCreare.mjs — logica edge-ului „portal-cont-creeaza” (portal angajat F1c, spec 6.1 varianta A). NEDEPLOYAT (decizie separată).
// Fluxul (cine face ce, spec 6.1 [Jak r4 P1]):
//   1. ecranul HR „Conturi portal” cheamă fn_portal_cont_pregateste(fișa, cheie) cu JWT-ul HR (fluxul EXISTENT din 20261119a, neschimbat):
//      rezervă emailul și provisioning_id;
//   2. ecranul cheamă acest edge cu JWT-ul HR și provisioning_id. POARTA DE ROL ÎN COD: rezervarea se citește prin
//      fn_portal_cont_creare_drept cu JWT-ul apelantului (owner sau modulul hr, ACELAȘI utilizator care a rezervat) — altfel 403;
//   3. stare 'rezervat' -> API-ul admin Auth creează utilizatorul FĂRĂ parolă cunoscută (una aleatoare, aruncată), cu app_metadata
//      {tip_cont:'teren', employee_id, provisioning_id}; trigger-ul existent handle_new_user leagă contul ('creat');
//      stare 'creat' -> fn_portal_cont_finalizeaza (service_role; contractul migrării 19a) -> 'finalizat'; 'finalizat' -> idempotent.
//   4. rezultat ambiguu (timeout / 5xx) = NECUNOSCUT: se recitește starea cu ACELAȘI provisioning_id (niciodată căutare după alt email,
//      niciodată creare oarbă); dacă tot nu e clar -> 503 'necunoscut' (ecranul reîncearcă același provisioning_id).
// service_role: DOAR API-ul admin Auth + fn_portal_cont_finalizeaza (singurul rol permis de migrare). Comutator: PORTAL_CONT_CREARE_ACTIV = 'da'.

import { antetCors } from './portalAcces.mjs'

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Apelat din browserul HR (supabase.functions.invoke): preflight OPTIONS + antetele CORS pe TOATE raspunsurile, doar pentru originea aplicatiei.
function json(status, corp, cors = {}) {
  return new Response(JSON.stringify(corp), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors } })
}
export function parolaAruncata(rnd = globalThis.crypto) {
  const b = new Uint8Array(32); rnd.getRandomValues(b)
  // prefixul fix acopera regulile Auth (litera mica + mare + cifra); 32 de octeti aleatori raman, 67 de caractere < 72 (bcrypt)
  return 'Aa1' + Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
}

/** deps = { sbUtilizator(jwt) -> client cu cheia anon + JWT-ul HR, sb (service_role), env } */
export async function trateazaCreare(req, deps) {
  const { sb, sbUtilizator, env } = deps
  const cors = antetCors(req, env)
  const r = (status, c) => json(status, c, cors)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (req.method !== 'POST') return r(405, { ok: false })
  if (env('PORTAL_CONT_CREARE_ACTIV') !== 'da') return r(503, { ok: false, eroare: 'inactiv' })
  const auth = req.headers.get('authorization') || ''
  const jwt = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  if (!jwt) return r(401, { ok: false, eroare: 'neautentificat' })
  let corp
  try { corp = await req.json() } catch { return r(400, { ok: false, eroare: 'cerere' }) }
  const pid = typeof corp?.provisioning_id === 'string' ? corp.provisioning_id : ''
  if (!RE_UUID.test(pid)) return r(400, { ok: false, eroare: 'cerere' })
  const u = sbUtilizator(jwt)
  const citeste = async () => {
    const r = await u.rpc('fn_portal_cont_creare_drept', { p_provisioning_id: pid })
    if (r.error) {
      // 42501 = fara drept / alta rezervare (raspuns cert); orice altceva = necunoscut
      return { eroare: r.error.code === '42501' ? 'interzis' : 'necunoscut' }
    }
    return { rez: r.data }
  }
  let c = await citeste()
  if (c.eroare === 'interzis') return r(403, { ok: false, eroare: 'interzis' })
  if (c.eroare) return r(503, { ok: false, eroare: 'necunoscut' })
  if (c.rez.stare === 'anulat') return r(409, { ok: false, eroare: 'anulat' })
  if (c.rez.stare === 'rezervat') {
    let creat
    try {
      creat = await sb.auth.admin.createUser({
        email: c.rez.email, email_confirm: true, password: parolaAruncata(),
        app_metadata: { tip_cont: 'teren', employee_id: String(c.rez.employee_id), provisioning_id: pid }
      })
    } catch { creat = { error: { status: 0 } } }
    // orice rezultat (si eroarea) se reconciliaza pe ACELASI provisioning_id: handle_new_user trece rezervarea in 'creat' in aceeasi tranzactie
    c = await citeste()
    if (c.eroare) return r(503, { ok: false, eroare: 'necunoscut' })
    if (c.rez.stare === 'rezervat') {
      const st = creat?.error?.status
      return Number.isInteger(st) && st >= 400 && st < 500 ? r(409, { ok: false, eroare: 'creare_refuzata' }) : r(503, { ok: false, eroare: 'necunoscut' })
    }
  }
  if (c.rez.stare === 'creat') {
    let f
    try { f = await sb.rpc('fn_portal_cont_finalizeaza', { p_provisioning_id: pid }) } catch { f = { error: {} } }
    if (f.error || f.data?.stare !== 'finalizat') {
      c = await citeste()
      if (c.eroare || c.rez.stare !== 'finalizat') return r(503, { ok: false, eroare: 'necunoscut' })
    } else c = { rez: { ...c.rez, stare: 'finalizat', auth_user_id: f.data.auth_user_id } }
  }
  if (c.rez.stare === 'finalizat') return r(200, { ok: true, stare: 'finalizat', auth_user_id: c.rez.auth_user_id })
  return r(503, { ok: false, eroare: 'necunoscut' })
}
