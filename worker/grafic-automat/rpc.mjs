// Clientul RPC al workerului: PostgREST (/rest/v1/rpc/…) cu cheia PUBLICĂ anon (trece doar gateway-ul) + secretul propriu GRAFIC_WORKER_SECRET ca argument
// (verificat în BD de fn_verifica_secret, migrarea 20270214a). Fără service_role, fără bibliotecă nouă (fetch-ul din Node).
// Clasificarea erorilor (L05): 4xx = REFUZ cert (cererea n-a scris nimic: secret greșit, preluare pierdută PT409, formă invalidă 22023); rețea / timeout /
// 5xx / răspuns ilizibil = NECUNOSCUT (poate s-a scris) → apelantul reia ACELAȘI apel idempotent sau recitește starea, nu presupune eșecul.
// Secretul nu apare în mesajele de eroare sau în jurnale (doar numele funcției, statusul și codul SQLSTATE).

export class EroareRpc extends Error {
  constructor(mesaj, { tip, status = null, cod = null } = {}) {
    super(mesaj)
    this.name = 'EroareRpc'
    this.tip = tip            // 'refuz' | 'necunoscut'
    this.status = status
    this.cod = cod
  }
}

const RE_FUNCTIE = /^ofertare_grafic_w_[a-z]+$/

export function creeazaRpc({ url, cheieAnon, fetch: f = globalThis.fetch, timeoutMs = 60000 }) {
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(String(url || ''))) throw new Error('URL Supabase invalid (https://<proiect>.supabase.co, fără cale)')
  if (!cheieAnon || typeof cheieAnon !== 'string') throw new Error('lipsește cheia anon')
  return async function rpc(fn, args) {
    if (!RE_FUNCTIE.test(fn)) throw new Error(`funcție nepermisă: ${fn}`)
    let r
    try {
      r = await f(`${url}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: { apikey: cheieAnon, Authorization: `Bearer ${cheieAnon}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(args), signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (e) {
      throw new EroareRpc(`${fn}: rețea / timeout (${e?.name || 'eroare'})`, { tip: 'necunoscut' })
    }
    let text = null
    try { text = await r.text() } catch { text = null }
    let corp
    try { corp = text === null || text === '' ? undefined : JSON.parse(text) } catch { corp = undefined }
    if (r.status >= 200 && r.status < 300) {
      if (corp === undefined) throw new EroareRpc(`${fn}: răspuns ilizibil (HTTP ${r.status})`, { tip: 'necunoscut', status: r.status })
      return corp
    }
    const cod = corp && typeof corp === 'object' && typeof corp.code === 'string' ? corp.code : null
    const tip = r.status >= 400 && r.status < 500 ? 'refuz' : 'necunoscut'
    throw new EroareRpc(`${fn}: HTTP ${r.status}${cod ? ' ' + cod : ''}`, { tip, status: r.status, cod })
  }
}

// Învelișul pe cerere: argumentele cu numele EXACTE ale parametrilor RPC-urilor din 20270214a; secretul legat o singură dată.
export function creeazaCoada(rpc, secret) {
  if (!/^[0-9a-f]{64}$/.test(String(secret || ''))) throw new Error('GRAFIC_WORKER_SECRET trebuie să fie 64 de caractere hex')
  const s = { p_secret: secret }
  return {
    preia: lucrator => rpc('ofertare_grafic_w_preia', { ...s, p_lucrator: lucrator }),
    intrari: (id, preluare) => rpc('ofertare_grafic_w_intrari', { ...s, p_coada_id: id, p_preluare: preluare }),
    document: (id, preluare, documentId) => rpc('ofertare_grafic_w_document', { ...s, p_coada_id: id, p_preluare: preluare, p_document_id: documentId }),
    semnal: (id, preluare, etapa) => rpc('ofertare_grafic_w_semnal', { ...s, p_coada_id: id, p_preluare: preluare, p_etapa: etapa }),
    rezerva: (id, preluare, cheie, suma, model) => rpc('ofertare_grafic_w_rezerva', { ...s, p_coada_id: id, p_preluare: preluare, p_cheie: cheie, p_suma: suma, p_model: model }),
    deconteaza: (id, cheie, rezultat, cost = null, tokeniIn = null, tokeniOut = null) => rpc('ofertare_grafic_w_deconteaza',
      { ...s, p_coada_id: id, p_cheie: cheie, p_rezultat: rezultat, p_cost: cost, p_tokeni_in: tokeniIn, p_tokeni_out: tokeniOut }),
    rezultat: (id, preluare, rezultat) => rpc('ofertare_grafic_w_rezultat', { ...s, p_coada_id: id, p_preluare: preluare, p_rezultat: rezultat }),
  }
}

// Reia un apel IDEMPOTENT doar pe eroare NECUNOSCUTĂ (aceleași argumente, deci aceeași cheie); un refuz cert se întoarce imediat.
export async function cuReluare(fn, { incercari = 3, pauzaMs = 2000, asteapta = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let ultima
  for (let i = 0; i < incercari; i++) {
    try { return await fn() } catch (e) {
      if (!(e instanceof EroareRpc) || e.tip !== 'necunoscut') throw e
      ultima = e
      if (i < incercari - 1) await asteapta(pauzaMs * (i + 1))
    }
  }
  throw ultima
}
