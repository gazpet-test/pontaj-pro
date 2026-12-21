// ════════════════════════════════════════════════════════════════════════════
// Km / ore curente din BORD (migrarea 20270306a, TKT-2026-0380 / TKT-2026-0413)
// ════════════════════════════════════════════════════════════════════════════
// v_active_km_ore.km_live / ore_live = ultima citire de bord acceptată (alimentare, fișă de service, ajustare manuală, contor FleetLink)
// + parcursul EvoGPS de DUPĂ ea (doar zilele cu tracker legat sigur de utilaj). Calculul e în BD (v_active_km_ore_bord, o singură
// definiție, L19); aici doar citim rândurile și scriem pentru om de unde vine cifra. Fără migrare (view-ul lipsește) nu afișăm nimic
// în plus; orice altă eroare se spune (L18: eroare ≠ „nimic de spus”).
// Capcană de nume: v_active_km_ore_bord.activ_id (fără E), tip = 'km' | 'ore'.

const fmtNr = n => Number(n).toLocaleString('ro-RO', { maximumFractionDigits: 0 })
const ZI = /^\d{4}-\d{2}-\d{2}$/
const fmtZi = z => (typeof z === 'string' && ZI.test(z.slice(0, 10)) ? `${z.slice(8, 10)}.${z.slice(5, 7)}.${z.slice(0, 4)}` : '')
const nr = v => (v == null || v === '' ? null : (Number.isFinite(Number(v)) ? Number(v) : null))

// Coduri care înseamnă „view-ul nu există încă” (aplicația ajunge pe server înaintea migrării): PostgREST PGRST205 (tabel / view
// necunoscut), PostgreSQL 42P01. Doar acestea se tratează ca „fără informație”; restul (inclusiv PGRST200, relație) sunt erori.
const LIPSA = new Set(['PGRST205', '42P01'])

export function descrieCitireBord(sursa, id) {
  const n = id != null ? ` #${id}` : ''
  if (sursa === 'alimentare') return `alimentarea${n}`
  if (sursa === 'fisa') return `fișa de service${n}`
  if (sursa === 'ajustare') return `ajustarea manuală${n}`
  if (sursa === 'fleetlink') return 'contorul FleetLink'
  return 'o citire de bord'
}

// rand = rândul din v_active_km_ore_bord pentru tipul dat (sau null). Întoarce textul sursei sau null (nimic de spus).
export function textSursaKmOre(rand, tip) {
  if (!rand) return null
  const u = tip === 'ore' ? 'h' : 'km'
  const respinse = nr(rand.citiri_respinse) || 0
  const nesigure = nr(rand.randuri_evogps_nesigure) || 0
  const deVerificat = respinse > 0 ? ` · ${respinse} ${respinse === 1 ? 'citire de bord respinsă' : 'citiri de bord respinse'} (de verificat)` : ''
  if (nr(rand.bord_val) == null) {
    if (!respinse) return null
    return `nicio citire de bord sigură — se afișează cea mai mare valoare din toate sursele${deVerificat}`
  }
  const parcurs = nr(rand.parcurs_evogps) || 0
  const zi = fmtZi(rand.bord_data)
  let t = `bord ${fmtNr(rand.bord_val)} ${u} (${descrieCitireBord(rand.bord_sursa, rand.bord_sursa_id)}${zi ? ` din ${zi}` : ''})`
  t += parcurs > 0 ? ` + ${fmtNr(parcurs)} ${u} EvoGPS de după` : ' (fără parcurs EvoGPS de după)'
  if (nesigure > 0) t += ` · ${nesigure} ${nesigure === 1 ? 'zi' : 'zile'} EvoGPS neadunate (tracker nelegat sigur de utilaj)`
  return t + deVerificat
}

// ─── Ajustarea manuală (Logistică și fișa de service) ───────────────────────────────────────────────────────────────
// Regula activă pe server: true = 20270306a aplicată (view-ul există), false = nu; altă eroare = aruncă (apelantul NU salvează).
export async function regulaBordActiva(client) {
  const { error } = await client.from('v_active_km_ore_bord').select('activ_id').limit(1)
  if (!error) return true
  if (LIPSA.has(error.code)) return false
  throw new Error(error.message || String(error))
}

// Ce câmpuri se ajustează. Regula veche: doar valorile diferite de cele de pe activ. Regula nouă: orice valoare introdusă e o
// citire de bord (poate fi egală cu km_actuali și totuși să schimbe valoarea afișată, ex. când aceasta vine din maximul surselor).
export function campuriAjustare({ kmNou, oreNou, kmCurent, oreCurent }, regulaBord) {
  const km = nr(kmNou), ore = nr(oreNou)
  return {
    kmModificat: km != null && (regulaBord || km !== nr(kmCurent)),
    oreModificat: ore != null && (regulaBord || ore !== nr(oreCurent)),
  }
}

// Salvarea. Regula nouă: DOAR rândul din jurnal — trigger-ul din BD scrie activul în aceeași instrucțiune (atomic); un al doilea
// UPDATE ar putea rescrie ajustarea mai nouă a altcuiva. Regula veche: jurnal + UPDATE, ca înainte. Erorile se aruncă.
export async function salveazaAjustareKmOre(client, { activId, km = null, ore = null, kmVechi = null, oreVechi = null, motiv = null, createdBy = null }, regulaBord) {
  const { error: e1 } = await client.from('logistica_active_km_ore_ajustari').insert({
    activ_id: activId, km_vechi: km != null ? kmVechi : null, km_nou: km, ore_vechi: ore != null ? oreVechi : null, ore_nou: ore, motiv, created_by: createdBy,
  })
  if (e1) throw e1
  if (regulaBord) return
  const upd = {}
  if (km != null) upd.km_actuali = km
  if (ore != null) upd.ore_functionare_actuale = ore
  const { error: e2 } = await client.from('logistica_active').update(upd).eq('id', activId)
  if (e2) throw e2
}

// Citește rândurile unui activ. Întoarce { km, ore, lipsa: bool, eroare: string|null }.
export async function incarcaKmOreBord(client, activId) {
  const id = Number(activId)
  if (!Number.isFinite(id)) return { km: null, ore: null, lipsa: false, eroare: null }
  const { data, error } = await client.from('v_active_km_ore_bord')
    .select('activ_id, tip, bord_val, bord_data, bord_sursa, bord_sursa_id, parcurs_evogps, zile_evogps, randuri_evogps_nesigure, citiri_respinse, valoare_curenta')
    .eq('activ_id', id)
  if (error) {
    if (LIPSA.has(error.code)) return { km: null, ore: null, lipsa: true, eroare: null }
    return { km: null, ore: null, lipsa: false, eroare: error.message || String(error) }
  }
  const rows = Array.isArray(data) ? data : []
  return { km: rows.find(r => r.tip === 'km') || null, ore: rows.find(r => r.tip === 'ore') || null, lipsa: false, eroare: null }
}
