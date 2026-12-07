// PIN-urile QR ale șoferilor (Logistica → QR & Reconciliere → PIN-uri șoferi), migrarea 20270210a.
// Regula stă în BD (fn_pin_qr_drept, SECURITY DEFINER): owner, SAU date personale (can_access_personal_data), SAU cheia 'pin_qr_soferi'
// (viewer = vede PIN-urile; editor / admin = le și setează / activează / dezactivează). Interfața doar ascunde ce BD-ul oricum ar refuza
// (aceeași regulă, testul PGlite o compară pe aceeași matrice de conturi, L19) și explică rezultatul. Cheia NU are punct: 'logistica.x'
// ar deschide tot modulul Logistica prin potrivirea pe prefix (hasModuleAccess).
// Contul cu dreptul PIN NU vede alte date personale: RPC-ul de listă întoarce DOAR id, nume, funcție, fișa activă și cele 3 coloane PIN.
export const CHEIE_PIN_QR = 'pin_qr_soferi'
export const RPC_LISTA = 'fn_pin_qr_lista'
export const RPC_SCRIE = 'fn_pin_qr_scrie'
export const COLOANE_LISTA = 'id,name,functie,activ,qr_pin,qr_pin_active,qr_pin_creat_la'
// Același format ca în BD (fn_pin_qr_scrie: '^[0-9]{6}$'): un PIN NOU are exact 6 cifre. PIN-urile vechi de 4–5 cifre rămân valabile.
export const PIN_NOU = /^[0-9]{6}$/
const PAGINA = 500
const SCRIERE = ['editor', 'admin']

// Regula de cont, identică cu fn_pin_qr_drept: { citire, scriere }.
export function dreptPinQr(profile) {
  if (!profile) return { citire: false, scriere: false }
  if (profile.is_owner === true || profile.can_access_personal_data === true) return { citire: true, scriere: true }
  const nivel = profile.module_access_levels?.[CHEIE_PIN_QR]
  const scriere = SCRIERE.includes(nivel)
  return { citire: scriere || nivel === 'viewer', scriere }
}

// Răspunsul unui RPC → tip (L05 / L18):
//   indisponibil = funcția nu există (migrarea neaplicată): PGRST202 / 42883;
//   refuz        = 42501 (dreptul);
//   conflict     = PT409 (PIN-ul s-a schimbat între timp, CAS);
//   duplicat     = 23505 (PIN-ul e deja al altui angajat activ);
//   eroare       = alt cod SQLSTATE / PGRST: cererea a ajuns la bază și tranzacția a fost ANULATĂ (nimic scris), deci determinat;
//   necunoscut   = fără cod (rețea, timeout, poarta 5xx): nu se știe dacă s-a scris → se recitește lista.
const SQLSTATE = /^[0-9A-Z]{5}$/
export function clasificaEroare(error) {
  const cod = String(error?.code || '')
  if (cod === 'PGRST202' || cod === '42883') return { tip: 'indisponibil' }
  if (cod === '42501') return { tip: 'refuz', mesaj: error.message || cod }
  if (cod === 'PT409') return { tip: 'conflict', mesaj: error.message || cod }
  if (cod === '23505') return { tip: 'duplicat', mesaj: error.message || cod }
  if (SQLSTATE.test(cod) || /^PGRST\d{3}$/.test(cod)) return { tip: 'eroare', mesaj: error.message || cod }
  return { tip: 'necunoscut', mesaj: error?.message || 'fără răspuns de la server' }
}

async function apel(cerere) {
  try { return await cerere() }
  catch (e) { return { data: null, error: { message: String(e?.message || e) } } }
}

// Lista PIN-urilor prin RPC, keyset pe id până la pagina goală (L23: plafonul PostgREST de 1000 nu taie lista în tăcere).
// Întoarce { tip: 'ok', randuri } sau tipul erorii (o eroare NU devine listă goală, L18).
export async function incarcaPinuri(client, { pagina = PAGINA } = {}) {
  const randuri = []
  let ultim = null
  for (;;) {
    const { data, error } = await apel(() => {
      let q = client.rpc(RPC_LISTA).select(COLOANE_LISTA).order('id').limit(pagina)
      if (ultim !== null) q = q.gt('id', ultim)
      return q
    })
    if (error) return clasificaEroare(error)
    if (!Array.isArray(data)) return { tip: 'necunoscut', mesaj: 'răspuns fără listă' }
    if (!data.length) break
    for (const r of data) {
      const id = Number(r?.id)
      if (!Number.isSafeInteger(id) || (ultim !== null && id <= ultim)) return { tip: 'necunoscut', mesaj: 'paginare invalidă' }
      ultim = id
      randuri.push({ ...r, id })
    }
  }
  return { tip: 'ok', randuri }
}

// Starea secțiunii „PIN-uri șoferi” (ecranul Logistica): ce vede contul. incarcaVechi = calea de azi (date personale), folosită DOAR când RPC-ul lipsește
// (migrarea 20270210a neaplicată: PGRST202 / 42883) și DOAR pentru owner / date personale; orice altă eroare rămâne eroare (L18), nu listă goală / „fără drept”.
// Dreptul (citire / scriere) se calculează aici, cu nivelul cheii pin_qr_soferi CITIT pentru contul profilului (user_module_access, rândul propriu):
// profilul primit de la ecranul Logistica (profiles.select('*')) NU are module_access_levels — fără citire, contul doar cu dreptul PIN ar fi văzut
// „fără drept” (review #1307 r2). Citirea eșuată = eroare (L18), nu „fără drept”.
// → { stare: 'ok' | 'fara_drept' | 'indisponibil' | 'eroare', randuri, cale: 'rpc' | 'vechi', mesaj, drept: { citire, scriere } }
const NICIUN_DREPT = { citire: false, scriere: false }
export async function nivelPinQr(client, profileId) {
  if (!profileId) return { tip: 'ok', nivel: null }
  const { data, error } = await apel(() => client.from('user_module_access').select('access_level')
    .eq('profile_id', profileId).eq('module', CHEIE_PIN_QR).maybeSingle())
  if (error) return clasificaEroare(error)
  if (data != null && typeof data?.access_level !== 'string') return { tip: 'necunoscut', mesaj: 'răspuns invalid' }
  return { tip: 'ok', nivel: data?.access_level ?? null }
}
export async function stareSectiunePin(client, profile, incarcaVechi) {
  const personal = profile?.is_owner === true || profile?.can_access_personal_data === true
  let drept
  if (personal) drept = dreptPinQr(profile)
  else {
    const n = await nivelPinQr(client, profile?.id)
    if (n.tip !== 'ok') return { stare: 'eroare', randuri: [], cale: 'rpc', drept: NICIUN_DREPT, mesaj: 'Dreptul PIN nu s-a putut verifica' + (n.mesaj ? ': ' + n.mesaj : '') + '. Reîncarcă lista.' }
    drept = dreptPinQr({ module_access_levels: { [CHEIE_PIN_QR]: n.nivel } })
  }
  if (!drept.citire) return { stare: 'fara_drept', randuri: [], cale: 'rpc', mesaj: '', drept: NICIUN_DREPT }
  const r = await incarcaPinuri(client)
  if (r.tip === 'ok') return { stare: 'ok', randuri: r.randuri, cale: 'rpc', mesaj: '', drept }
  if (r.tip === 'refuz') return { stare: 'fara_drept', randuri: [], cale: 'rpc', mesaj: '', drept: NICIUN_DREPT }
  if (r.tip === 'indisponibil') {
    if (!personal) return { stare: 'indisponibil', randuri: [], cale: 'rpc', mesaj: '', drept }
    try {
      const randuri = await incarcaVechi()
      if (!Array.isArray(randuri)) throw new Error('listă invalidă')
      return { stare: 'ok', randuri: randuri.map(x => ({ ...x, activ: true })), cale: 'vechi', mesaj: '', drept }
    } catch {
      return { stare: 'eroare', randuri: [], cale: 'vechi', mesaj: 'Nu pot încărca PIN-urile. Reîncarcă lista.', drept }
    }
  }
  return { stare: 'eroare', randuri: [], cale: 'rpc', drept, mesaj: r.tip === 'necunoscut' ? 'PIN-urile nu s-au putut încărca (fără răspuns de la server). Reîncarcă lista.'
    : 'PIN-urile nu s-au putut încărca: ' + (r.mesaj || 'eroare') + '. Reîncarcă lista.' }
}

// Scrie PIN-ul unui angajat prin RPC (CAS pe valorile citite în listă). Fără reîncercare automată: la necunoscut, ecranul recitește lista
// (L05; o a doua încercare a omului trece din nou prin CAS, deci nu poate suprascrie o scriere întârziată).
export async function scriePin(client, { id, actiune, pin = null, pinCitit, activCitit }) {
  if (!['seteaza', 'activeaza', 'dezactiveaza'].includes(actiune)) return { tip: 'eroare', mesaj: 'acțiune necunoscută' }
  if (actiune === 'seteaza' && !PIN_NOU.test(String(pin ?? ''))) return { tip: 'eroare', mesaj: 'PIN-ul are exact 6 cifre' }
  const { data, error } = await apel(() => client.rpc(RPC_SCRIE, {
    p_employee_id: id, p_actiune: actiune, p_pin: actiune === 'seteaza' ? pin : null,
    p_pin_citit: pinCitit ?? null, p_activ_citit: activCitit === true,
  }))
  if (error) return clasificaEroare(error)
  if (Number(data?.id) !== Number(id) || typeof data?.schimbat !== 'boolean') return { tip: 'necunoscut', mesaj: 'răspuns fără confirmare' }
  return { tip: 'ok', schimbat: data.schimbat }
}

// Textul pentru om, după scriere (ok = doar când BD-ul a confirmat).
export function mesajScriere(r, actiune) {
  switch (r?.tip) {
    case 'ok': {
      const t = { seteaza: 'PIN setat ✓', activeaza: 'PIN activat ✓', dezactiveaza: 'PIN dezactivat' }[actiune] || 'Salvat ✓'
      return { ok: true, text: r.schimbat ? t : t + ' (era deja așa)' }
    }
    case 'conflict': return { ok: false, text: 'PIN-ul acestui angajat s-a schimbat între timp — lista s-a reîncărcat, încearcă din nou.' }
    case 'duplicat': return { ok: false, text: 'PIN-ul e deja folosit de alt angajat (PIN activ). Alege alt PIN.' }
    case 'refuz': return { ok: false, text: 'Baza de date a refuzat: contul nu are dreptul „PIN-uri QR șoferi” de scriere (îl acordă owner-ul).' }
    case 'indisponibil': return { ok: false, text: 'Funcția PIN-uri QR nu e încă activă (actualizarea bazei de date nu e aplicată).' }
    case 'eroare': return { ok: false, text: 'PIN-ul nu s-a salvat: ' + (r.mesaj || 'eroare') }
    default: return { ok: false, text: 'Nu se știe dacă PIN-ul s-a salvat (' + (r?.mesaj || 'fără răspuns') + ') — lista se reîncarcă; verifică înainte să încerci din nou.' }
  }
}
