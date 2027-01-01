// ════════════════════════════════════════════════════════════════
// dashFila.js — citirile care apar DOAR în fila „📈 Dashboard” din Execuție (NU pe televizor): Contract, Situații de plată neîncasate (doar owner),
// Autorizații care expiră la oamenii prezenți pe șantier. DOAR citire (select), cu drepturile utilizatorului logat (RLS).
// Fără valori în lei, fără prețuri. Necunoscut ≠ zero (L18): o citire picată e eroare, o citire care nu poate dovedi nimic e „neverificat”.
// Reguli refolosite (L19): urgenta / STARI_DESCHISE / sorteaza (executieContractRepere.js), stareAutorizatie (ctc/ctcTabelSudori.js),
// estePrezenta (lib/pontajPrezenta.js), zileRamase (adminAlerte.js).
// ════════════════════════════════════════════════════════════════
import { citesteToate } from '../lib/citireCompleta.js'
import { estePrezenta } from '../lib/pontajPrezenta.js'
import { zileRamase, ziBucuresti } from '../adminAlerte.js'
import { urgenta, ziNr, sorteaza, STARI_DESCHISE, STARE_INFO } from '../executieContractRepere.js'
import { stareAutorizatie } from '../ctc/ctcTabelSudori.js'
import { VECHIME_MAX_VREME_ORE, fmtMoment, fmtZiRo } from './tvVreme.js'

const txt = v => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim()
const isoZi = v => (v ? String(v).slice(0, 10) : null)
const bucati = (lista, n = 100) => { const r = []; for (let i = 0; i < lista.length; i += n) r.push(lista.slice(i, i + n)); return r }
// 'YYYY-MM-DD' ± zile (UTC pe zi calendaristică, L17)
const adunaZile = (zi, n) => { const t = Date.parse(`${zi}T00:00:00Z`); return Number.isFinite(t) ? new Date(t + n * 86400000).toISOString().slice(0, 10) : null }

// ── B. Contract ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export const MESAJ_CONTRACT_GOL = 'Termenele din contract nu sunt completate în fila Contract.'
// Eticheta unui act adițional: „Act 2”; dacă numărul scris în fișă începe deja cu „Act” („Act adițional nr. 1”) nu se dublează cuvântul
export function etichetaAct(numar) {
  const n = txt(numar)
  if (!n || n === '—') return 'Act fără număr'
  return /^act/i.test(n) ? n : `Act ${n}`   // „Act …”, „Actul …”, „ACT …”
}
// acte = executie_acte_aditionale (fără valori), repere = executie_contract_repere (secțiunile „termen” și „eveniment”)
export function sumarContract({ acte, repere }, azi) {
  // activ = false nu apare; activ lipsă (NULL) = activ (ca în Rest de decontat: coalesce(activ, true))
  const acteActive = (acte || []).filter(a => a && a.activ !== false)
    .map(a => ({ id: a.id, numar: txt(a.numar_act) || '—', dataSemnare: isoZi(a.data_semnare), prelungireLuni: Number.isFinite(Number(a.prelungire_luni)) ? Number(a.prelungire_luni) : 0 }))
    .sort((a, b) => (a.dataSemnare == null) - (b.dataSemnare == null) || String(a.dataSemnare).localeCompare(String(b.dataSemnare)) || (a.id - b.id))
  const prelungireLuni = acteActive.reduce((s, a) => s + (a.prelungireLuni > 0 ? a.prelungireLuni : 0), 0)
  const active = (repere || []).filter(r => r && r.activ !== false && (r.sectiune === 'termen' || r.sectiune === 'eveniment'))
  // evenimentele DESCHISE (aceeași listă ca fila Contract) cu „următorul termen”: cele mai apropiate întâi, depășitele primele
  const deschise = active.filter(r => r.sectiune === 'eveniment' && STARI_DESCHISE.includes(r.stare))
  const termene = deschise.filter(r => ziNr(r.termen_urmator) != null)
    .map(r => ({ id: r.id, cod: r.cod, titlu: txt(r.titlu), ce: txt(r.termen_ce), stare: STARE_INFO[r.stare]?.label || r.stare, termen: r.termen_urmator, ...urgenta(r.termen_urmator, azi) }))
    .sort((a, b) => (a.zile - b.zile) || String(a.cod).localeCompare(String(b.cod)))
  const faraData = deschise.filter(r => ziNr(r.termen_urmator) == null).map(r => ({ id: r.id, cod: r.cod, titlu: txt(r.titlu), stare: STARE_INFO[r.stare]?.label || r.stare }))
  // termenele de notificare / răspuns ale contractului (secțiunea „termen”): text, fără dată (în fișă nu au dată)
  const reguli = sorteaza(active.filter(r => r.sectiune === 'termen'), 'termen').map(r => ({ id: r.id, cod: r.cod, titlu: txt(r.titlu), text: txt(r.termen_text) }))
  return { acte: acteActive, prelungireLuni, termene, faraData, reguli, depasite: termene.filter(t => t.nivel === 'depasit').length, completat: active.length > 0 }
}

export async function citesteContract(client, proiectId) {
  const [acte, repere] = await Promise.all([
    citesteToate(() => client.from('executie_acte_aditionale').select('id,proiect_id,numar_act,data_semnare,prelungire_luni,activ').eq('proiect_id', proiectId)),
    citesteToate(() => client.from('executie_contract_repere').select('id,proiect_id,sectiune,cod,ordine,titlu,termen_text,stare,termen_urmator,termen_ce,activ')
      .eq('proiect_id', proiectId).in('sectiune', ['termen', 'eveniment'])),
  ])
  return { acte: acte.filter(a => String(a.proiect_id) === String(proiectId)), repere: repere.filter(r => String(r.proiect_id) === String(proiectId)) }
}

// ── C. Situații de plată facturate și neîncasate (DOAR owner: apelantul nu pornește citirea pentru ceilalți) ─────────────────
export const MESAJ_FARA_DATA_FACTURA = 'data facturii lipsește'
const lunaText = (luna, an) => {
  const l = Number(luna), a = Number(an)
  if (Number.isInteger(l) && l >= 1 && l <= 12) return Number.isInteger(a) && a > 0 ? `${String(l).padStart(2, '0')}.${a}` : String(l).padStart(2, '0')
  return txt(luna) ? `${txt(luna)}${Number.isInteger(a) && a > 0 ? '.' + a : ''}` : '—'
}
export function situatiiNeincasate(lista, azi) {
  const r = (lista || []).filter(s => s && s.status === 'facturata').map(s => {
    const dataFactura = isoZi(s.data_factura)
    const zile = dataFactura ? zileRamase(azi, dataFactura) : null
    return { id: s.id, numar: txt(s.nr_situatie) || '—', factura: txt(s.nr_factura) || null, luna: lunaText(s.luna, s.an), dataFactura: zile == null ? null : dataFactura, zile }
  })
  // cele mai vechi facturi întâi; fără dată (de completat) la final, ca să nu pară „cele mai noi”
  return r.sort((a, b) => (a.zile == null) - (b.zile == null) || (b.zile ?? 0) - (a.zile ?? 0) || (a.id - b.id))
}
export async function citesteSituatii(client, proiectId) {
  const rows = await citesteToate(() => client.from('executie_situatii_plata').select('id,proiect_id,nr_situatie,nr_factura,luna,an,status,data_factura')
    .eq('proiect_id', proiectId).eq('status', 'facturata'))
  return rows.filter(s => String(s.proiect_id) === String(proiectId))
}

// ── D. Autorizații care expiră (≤ 45 de zile) sau au expirat, la oamenii PREZENȚI pe șantier în ultimele 14 zile de pontaj ──────
export const ZILE_EXPIRARE = 45
export const ZILE_PREZENTA = 14
export const MESAJ_AUT_NEVERIFICAT = 'neverificat: nicio autorizație vizibilă în HR pentru oamenii prezenți (lipsă de drept de citire sau autorizații necompletate)'
// prezente = rânduri pontaj_records; autorizatii = rânduri v_hr_autorizatii_status
export function autorizatiiLaOameni({ prezente, autorizatii }, azi) {
  const oameni = new Set((prezente || []).filter(estePrezenta).map(r => String(r.employee_id)))
  const pana = adunaZile(azi, ZILE_EXPIRARE)
  const aleLor = (autorizatii || []).filter(a => a && oameni.has(String(a.employee_id)))
  const lista = []
  let faraData = 0
  for (const a of aleLor) {
    const st = stareAutorizatie({ inlocuita: a.inlocuita_de_id != null, fara_expirare: a.fara_expirare === true, data_expirare: a.data_expirare }, azi)
    if (st === 'inlocuita') continue
    if (st === 'necunoscuta') { faraData++; continue }
    const exp = isoZi(a.data_expirare)
    if (st === 'valabila' && (a.fara_expirare === true || exp > pana)) continue
    lista.push({ id: a.id, employee_id: a.employee_id, nume: txt(a.employee_name) || `angajat ${a.employee_id}`, tip: txt(a.tip_denumire) || txt(a.tip_cod) || 'autorizație',
      expirare: exp, zile: zileRamase(exp, azi), expirata: st === 'expirata' })
  }
  lista.sort((a, b) => a.expirare.localeCompare(b.expirare) || a.nume.localeCompare(b.nume, 'ro'))
  const peTip = new Map()
  for (const x of lista) { const t = peTip.get(x.tip) || { tip: x.tip, expirate: 0, expira: 0 }; if (x.expirata) t.expirate++; else t.expira++; peTip.set(x.tip, t) }
  return {
    oameni: oameni.size, vizibile: aleLor.length, faraData,
    // oameni prezenți, dar NICIO autorizație vizibilă: nu se poate spune „zero probleme” (poate fi lipsa dreptului) → neverificat
    neverificat: oameni.size > 0 && aleLor.length === 0,
    lista, peTip: [...peTip.values()].sort((a, b) => (b.expirate + b.expira) - (a.expirate + a.expira) || a.tip.localeCompare(b.tip, 'ro')),
  }
}
// ── E. Date vechi: UN rând sus când raportul de lucru / utilajele / vremea sunt mai vechi decât pragul (cu data ultimei actualizări) ───────
// Pragurile: raportul de lucru și lista de utilaje vin din ULTIMUL raport (peste 3 zile = vechi; vinerea → luni nu e „vechi”);
// vremea: peste VECHIME_MAX_VREME_ORE de la ultima actualizare (sau fără dată de actualizare). O citire picată NU e „vechi” aici
// (o arată cardul ei); lipsa oricărui raport nu are dată de arătat (o spun cardurile).
export const PRAG_RAPORT_ZILE = 3
export const PRAG_UTILAJE_ZILE = 3
/**
 * @param d rezultatul citesteTot (ultimulRaport, utilaje, meteo; azi / acumMs = momentul CITIRII, doar rezervă)
 * @param acumCeas ceasul CURENT al ecranului (ms; tick la 1 minut): zilele și orele se socotesc pe el, ca o citire blocată să nu înghețe rândul
 * @returns {null | { elemente: Array<{cheie, ce, la}>, text: string }}
 */
export function randDateVechi(d, acumCeas) {
  if (!d) return null
  const acum = Number.isFinite(acumCeas) ? acumCeas : Number.isFinite(d.acumMs) ? d.acumMs : Date.now()
  const azi = ziBucuresti(new Date(acum))
  const el = []
  const rap = d.ultimulRaport
  if (rap?.ok && rap.date) {
    const v = zileRamase(azi, rap.date)
    if (v != null && v > PRAG_RAPORT_ZILE) el.push({ cheie: 'raport', ce: 'raportul de lucru', la: `ultimul raport din ${fmtZiRo(String(rap.date).slice(0, 10))}` })
  }
  const u = d.utilaje
  const vu = u?.ok && u.date?.total > 0 && u.date.dinData ? zileRamase(azi, String(u.date.dinData).slice(0, 10)) : null
  if (vu != null && vu > PRAG_UTILAJE_ZILE) {
    el.push({ cheie: 'utilaje', ce: 'utilajele', la: `ultimul raport din ${fmtZiRo(String(u.date.dinData).slice(0, 10))}` })
  }
  const m = d.meteo
  if (m?.ok && m.date) {
    const t = Date.parse(m.date.actualizat_la || '')
    if (!Number.isFinite(t)) el.push({ cheie: 'vremea', ce: 'vremea', la: 'fără dată de actualizare' })
    else if (acum - t > VECHIME_MAX_VREME_ORE * 3600000) el.push({ cheie: 'vremea', ce: 'vremea', la: `ultima actualizare ${fmtMoment(m.date.actualizat_la)}` })
  }
  if (!el.length) return null
  // același „la” (raportul și utilajele vin din același raport) = o singură bucată: „raportul de lucru și utilajele: ultimul raport din …”
  const grupe = []
  for (const e of el) { const g = grupe.find(x => x.la === e.la); if (g) g.ce.push(e.ce); else grupe.push({ la: e.la, ce: [e.ce] }) }
  const text = `Date vechi: ${grupe.map(g => `${g.ce.join(' și ')} (${g.la})`).join(' · ')}.`
  return { elemente: el, text }
}

export async function citesteAutorizatii(client, siteId, azi) {
  const de = adunaZile(azi, -(ZILE_PREZENTA - 1))
  const prezente = await citesteToate(() => client.from('pontaj_records').select('id,employee_id,date,site_id,check_in,norma')
    .eq('site_id', siteId).gte('date', de).lte('date', azi).not('check_in', 'is', null))
  const ids = [...new Set(prezente.filter(r => String(r.site_id) === String(siteId) && estePrezenta(r)).map(r => r.employee_id))]
  const autorizatii = []
  for (const b of bucati(ids)) {
    for (const x of await citesteToate(() => client.from('v_hr_autorizatii_status').select('id,employee_id,employee_name,tip_cod,tip_denumire,data_expirare,fara_expirare,inlocuita_de_id').in('employee_id', b))) autorizatii.push(x)
  }
  return { prezente: prezente.filter(r => String(r.site_id) === String(siteId)), autorizatii }
}
