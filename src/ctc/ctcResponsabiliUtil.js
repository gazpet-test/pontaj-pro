// Rubrica „Responsabili CTC” ai firmei (CTC S2b, migrarea 20270121a, cerința owner-ului din 01.12.2026): logica din client, fără React.
// Testată în src/ctc/ctcResponsabiliUtil.test.js. Datele: tabelul ctc_responsabili (citire pentru orice cont logat) + numele din employees;
// scrierea DOAR prin RPC-urile fn_ctc_responsabil_adauga / fn_ctc_responsabil_retrage (owner-ul, verificat în BD — ecranul doar ascunde butoanele).
// Dreptul pe buletine (fn_sud_drept_buletine) nu se calculează aici: rubrica e sursa lui în BD (L19), ecranul doar o arată.
import { paginareKeyset } from '../hrDeciziiUtil.js'
import { generatii, fmtZi } from './ctcAutorizatiiUtil.js'

export { generatii, fmtZi }
export const MAX_MOTIV = 500          // CHECK-ul tabelului + RPC-urile
export const MAX_ZILE_DE_LA = 366     // fn_ctc_responsabil_adauga: de_la la cel mult un an de azi

// ziua de business Europe/Bucharest ca 'AAAA-LL-ZZ' (L17: nu data locală a browserului), aceeași regulă ca _hr_azi() din BD
export function aziBucuresti(acum = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(acum)
  const g = k => p.find(x => x.type === k)?.value
  return `${g('year')}-${g('month')}-${g('day')}`
}
const E_ZI = /^\d{4}-\d{2}-\d{2}$/
// diferența în zile între două 'AAAA-LL-ZZ' (fără fus orar: UTC pe ambele)
export const zileIntre = (a, b) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86400000)

export const STARI = {
  activ:      { label: 'Activ',      culoare: 'green' },
  viitor:     { label: 'Din viitor', culoare: 'yellow' },
  retras:     { label: 'Retras',     culoare: 'muted' },
  necunoscut: { label: 'Necunoscut', culoare: 'red' },
}
// starea unui rând față de ziua de business: activ | viitor (de_la după azi) | retras; alt format = necunoscut (L18: nu „activ” din greșeală)
export function stareRand(r, azi) {
  if (!r || typeof r.activ !== 'boolean' || typeof r.de_la !== 'string' || !E_ZI.test(r.de_la)) return 'necunoscut'
  if (!r.activ) return 'retras'
  return r.de_la > azi ? 'viitor' : 'activ'
}

// ordinea afișării: cei în vigoare (activ, apoi viitor) după nume, apoi retrașii cu retragerea cea mai recentă întâi, apoi id
export function ordoneaza(rows, nume = {}, azi = aziBucuresti()) {
  const rang = { activ: 0, viitor: 1, necunoscut: 2, retras: 3 }
  const n = r => String(nume[r.employee_id] || '')
  return [...(rows || [])].sort((a, b) => {
    const sa = stareRand(a, azi), sb = stareRand(b, azi)
    if (rang[sa] !== rang[sb]) return rang[sa] - rang[sb]
    if (sa === 'retras') return String(b.retras_la || '').localeCompare(String(a.retras_la || '')) || Number(b.id) - Number(a.id)
    return n(a).localeCompare(n(b), 'ro') || Number(a.id) - Number(b.id)
  })
}

// angajații care se pot adăuga: cei fără rând activ în rubrică (un singur rând activ pe angajat — indexul unic), ordonați după nume
export function angajatiDisponibili(angajati, rows) {
  const activi = new Set((rows || []).filter(r => r.activ === true).map(r => Number(r.employee_id)))
  return [...(angajati || [])].filter(a => !activi.has(Number(a.id))).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ro'))
}

// validarea formularului de adăugare (aceleași reguli ca RPC-ul; serverul le reimpune): { ok, erori, valori }
export function valideazaAdaugare({ employeeId, deLa, motiv } = {}, azi = aziBucuresti()) {
  const erori = {}
  const emp = Number(employeeId)
  if (!Number.isInteger(emp) || emp <= 0) erori.employeeId = 'Alege angajatul.'
  const d = typeof deLa === 'string' && deLa.trim() ? deLa.trim() : azi
  if (!E_ZI.test(d)) erori.deLa = 'Data trebuie să fie AAAA-LL-ZZ.'
  else if (Math.abs(zileIntre(azi, d)) > MAX_ZILE_DE_LA) erori.deLa = 'Data de început trebuie să fie la cel mult un an de azi.'
  const m = String(motiv ?? '').replace(/\s+/g, ' ').trim()
  if (m.length > MAX_MOTIV) erori.motiv = `Motivul are peste ${MAX_MOTIV} de caractere.`
  return { ok: Object.keys(erori).length === 0, erori, valori: { employeeId: emp, deLa: d, motiv: m || null } }
}
// validarea retragerii: motivul e obligatoriu (RPC-ul refuză cu 22023 fără el)
export function valideazaRetragere(motiv) {
  const m = String(motiv ?? '').replace(/\s+/g, ' ').trim()
  if (!m) return { ok: false, eroare: 'Scrie motivul retragerii.', motiv: null }
  if (m.length > MAX_MOTIV) return { ok: false, eroare: `Motivul are peste ${MAX_MOTIV} de caractere.`, motiv: null }
  return { ok: true, eroare: null, motiv: m }
}

// eroarea unui apel (select / rpc) → { tip, mesaj } (L18: fără drept ≠ eroare ≠ neactivat ≠ listă goală; L05: rețea / 5xx = necunoscut → recitire)
export function clasificaEroare(error, status = null) {
  const cod = String(error?.code ?? '')
  const msg = String(error?.message ?? '')
  const curat = msg.replace(/^ctc:\s*/i, '').trim()
  if (cod === '42501') return { tip: 'fara_drept', mesaj: 'Doar owner-ul poate schimba rubrica responsabililor CTC.' }
  if (cod === '23505') return { tip: 'duplicat', mesaj: 'Angajatul e deja în rubrică (activ). Lista se recitește.' }
  if (cod === '55000') return { tip: 'stare', mesaj: 'Rândul nu mai e activ (a fost retras între timp). Lista se recitește.' }
  if (cod === '22023') return { tip: 'validare', mesaj: curat || 'Date invalide.' }
  if (cod === 'PGRST202' || cod === '42883' || cod === 'PGRST205' || cod === '42P01') {
    return { tip: 'neactivat', mesaj: 'Rubrica nu e încă activă pe server (se activează odată cu actualizarea bazei de date, migrarea 20270121a).' }
  }
  // un cod de eroare (SQLSTATE / PGRST) = răspuns determinist al serverului, chiar fără status în obiect; fără cod, 5xx sau rețea = necunoscut
  const st = Number(status ?? error?.status ?? 0)
  if (!cod || st >= 500 || /failed to fetch|network|timeout|aborted/i.test(msg)) {
    return { tip: 'necunoscut', mesaj: 'Răspunsul serverului nu a ajuns (rețea / timeout). Nu se știe dacă operația a trecut: lista se recitește din bază.' }
  }
  return { tip: 'eroare', mesaj: curat || `Eroare ${cod}` }
}

// toată rubrica (keyset pe id până la pagina goală, L23) + numele angajaților din ea (id-urile pe bucăți în .in()); eroare = aruncată (nu listă goală)
export async function incarcaRubrica(sb, pas = 1000) {
  const rows = await paginareKeyset((ultim, n) => {
    const q = sb.from('ctc_responsabili').select('id, employee_id, activ, de_la, pana_la, motiv, creat_de, creat_la, retras_de, retras_la, retras_motiv').order('id', { ascending: true }).limit(n)
    return ultim == null ? q : q.gt('id', ultim)
  }, pas)
  const ids = [...new Set(rows.map(r => Number(r.employee_id)).filter(Number.isFinite))]
  const nume = {}
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await sb.from('employees').select('id, name').in('id', ids.slice(i, i + 200))
    if (error) throw error
    for (const e of data || []) nume[e.id] = e.name
  }
  return { rows, nume }
}
// toți angajații (pentru alegerea celui adăugat): keyset pe id (L23)
export function incarcaAngajati(sb, pas = 1000) {
  return paginareKeyset((ultim, n) => {
    const q = sb.from('employees').select('id, name').order('id', { ascending: true }).limit(n)
    return ultim == null ? q : q.gt('id', ultim)
  }, pas)
}
// RPC-urile (owner-ul): întorc { id } sau aruncă eroarea clasificată (cu .clasificare)
async function rpc(sb, nume, args) {
  const r = await sb.rpc(nume, args)
  if (r.error) { const e = new Error(r.error.message || nume); e.clasificare = clasificaEroare(r.error, r.status); e.cod = r.error.code; throw e }
  return { id: Number(r.data) }
}
export const adaugaResponsabil = (sb, { employeeId, deLa, motiv }) => rpc(sb, 'fn_ctc_responsabil_adauga', { p_employee: employeeId, p_de_la: deLa, p_motiv: motiv })
export const retrageResponsabil = (sb, { id, motiv }) => rpc(sb, 'fn_ctc_responsabil_retrage', { p_id: id, p_motiv: motiv })
