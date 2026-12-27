// V1: reguli locale, numai citire. Nu scrie drepturi, notificări sau statusuri.
import { proiecteFaraEticheta, proiecteFaraFiltruGmail } from './documenteDeRepartizatLogic.js'
import { activStationar } from './lib/logisticaActivStationar.js'
import { rovinietaNeaplicabila } from './lib/declaratieTehnicaCerinte.js'
export const ADMIN_ALERTE_KEY = 'admin_alerte'
export const SURSE_ADMIN = [
  { id: 'ofertare', label: 'Ofertare', module: 'ofertare', path: '/ofertare' },
  { id: 'hr', label: 'HR · autorizații', module: 'hr', path: '/hr' },
  { id: 'flota', label: 'Logistică · documente', module: 'logistica', path: '/logistica?tab=documente&sub=alerte' },
  { id: 'firma', label: 'Documente firmă', module: 'administrativ', submodule: 'administrativ.documente', path: '/administrativ' },
  { id: 'gbe', label: 'Garanții GBE', module: 'financiar', path: '/financiar?tab=gbe' },
  // Polițe 20261205a: scadențele polițelor active (contract + Registru nelegat), din v_polite_scadente — aceeași regulă ca mailurile
  { id: 'polite', label: 'Polițe CAR / GBE', module: 'financiar', path: '/financiar?tab=garantii' },
  { id: 'comenzi', label: 'Aprobări comenzi', module: 'achizitii', path: '/achizitii', approval: true },
  { id: 'transport', label: 'Aprobări transport', module: 'logistica', path: '/logistica?tab=transporturi', approval: true },
  // 29.09.2026 (R1/R2): administrarea conturilor e doar a owner-ului — și în BD (poarta din fn_admin_conturi_alerte).
  { id: 'conturi', label: 'Conturi platformă', module: 'admin_alerte', ownerOnly: true, path: '/admin?tab=managers' },
  // 13.10.2026: proiecte active fără etichetă Gmail → corespondența lor nu intră automat în ERP (scriptul Ingestie Corespondența)
  { id: 'gmail', label: 'Proiecte fără etichetă Gmail', module: 'executie', ownerOnly: true, path: '/executie' },
  // 04.11.2026 (20261130d): soldul SMSLink sub prag / citire veche / eroare — vederea v_sms_sold (din fn_sold_sms_citeste: doar owner, și în BD)
  { id: 'sms_sold', label: 'SMS · sold SMSLink', module: 'sms', ownerOnly: true, path: '/admin?tab=sms' },
  // 20270309a (refacerea PR #1378): porțile de siguranță ale bazei (Izometrie, portal …) care nu mai sunt verzi — v_porti_alerte, doar owner (și în BD)
  { id: 'porti', label: 'Porți de siguranță', module: 'admin_alerte', ownerOnly: true, path: '/admin?tab=automatizari' },
]

// Cheia transversală este explicită inclusiv pentru owner. Nu moștenește dreptul HR.
export function areAccesAdministrator(profile) {
  return !!profile?.id && (profile.module_access || []).includes(ADMIN_ALERTE_KEY)
}

export function areAccesSursa(profile, source) {
  if (!areAccesAdministrator(profile)) return false
  if (source.ownerOnly) return profile.is_owner === true
  if (profile.is_owner === true) return true
  const modules = profile.module_access || []
  return modules.includes(source.module) || (!!source.submodule && modules.includes(source.submodule))
}

export function ziBucuresti(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)
  const get = type => parts.find(p => p.type === type).value
  return `${get('year')}-${get('month')}-${get('day')}`
}

function ziValida(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const stamp = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === value ? stamp : null
}

export function zileRamase(value, today) {
  const date = ziValida(value), now = ziValida(today)
  return date == null || now == null ? null : Math.round((date - now) / 86400000)
}

const ordine = { critical: 0, week: 1, attention: 2, missing: 3 }
export function sorteazaAlerte(rows) {
  return [...rows].sort((a, b) => (ordine[a.priority] - ordine[b.priority]) || (a.date || '9999').localeCompare(b.date || '9999') || a.id.localeCompare(b.id))
}

function alerta(source, id, fields) {
  return { id: `${source}:${id}`, source, owner: 'Responsabil de confirmat', priority: 'attention', date: null, estimated: false, ...fields }
}

function expirare(source, id, title, date, today, fields = {}) {
  const days = zileRamase(date, today)
  if (days != null && days > 30) return null
  return alerta(source, id, {
    title, date: days == null ? null : date,
    priority: days == null ? 'missing' : days < 0 ? 'critical' : days <= 7 ? 'week' : 'attention',
    impact: days == null ? 'Valabilitatea nu poate fi stabilită. Verifică documentul.' : days < 0 ? `Expirat de ${Math.abs(days)} zile. Verifică utilizarea și reînnoirea.` : days === 0 ? 'Expiră astăzi. Verifică reînnoirea.' : `Expiră în ${days} zile. Urmărește reînnoirea.`,
    reason: 'Data documentului, comparată cu ziua curentă în România. Lipsa datei nu înseamnă document expirat.',
    ...fields,
  })
}

export function alerteOfertare(rows, now = new Date()) {
  const today = ziBucuresti(now)
  return rows.flatMap(row => {
    if (!['identificata', 'analiza', 'go', 'in_lucru'].includes(row.status) || row.decizie_go === 'no_go') return []
    const deadline = row.termen_depunere ? new Date(row.termen_depunere) : null
    const valid = deadline && Number.isFinite(deadline.getTime())
    const date = valid ? ziBucuresti(deadline) : null
    const days = zileRamase(date, today)
    const unassigned = !row.responsabil_id && !row.responsabil2_id   // 20261121a: neatribuit = niciunul dintre cei doi
    if (valid && days > 7 && !unassigned) return []
    const late = valid && deadline < now
    const committed = ['go', 'in_lucru'].includes(row.status)
    const priority = !valid ? 'missing' : committed && (late || (unassigned && days <= 3)) ? 'critical' : days <= 7 ? 'week' : 'attention'
    const issues = [!valid ? 'Termen lipsă sau invalid' : late ? 'Termen depășit; status rămas deschis' : `Depunere în ${days} zile`, unassigned ? 'Responsabil neatribuit' : null].filter(Boolean)
    return [alerta('ofertare', row.id, {
      title: row.nr_anunt || `Licitație #${row.id}`, reference: row.obiect || row.autoritate || '',
      priority, date, timestamp: valid ? row.termen_depunere : null,
      owner: unassigned ? 'Neatribuit' : 'Responsabil desemnat · vezi fișa',
      impact: issues.join(' · '),
      reason: `Status: ${row.status}. Termenul se verifică la ora exactă. Licitațiile depuse, câștigate, pierdute sau abandonate nu sunt incluse. Nu se evaluează acoperirea cerințelor.`,
      locator: `ofertare_licitatii · ID ${row.id}`,
    })]
  })
}

export function alerteHr(rows, today) {
  // audit 02.11 #18: autorizațiile înlocuite de una nouă nu mai alertează (antetul HR le exclude la fel)
  return rows.filter(row => row.inlocuita_de_id == null).flatMap(row => {
    const fields = { reference: `${row.employee_name || 'Titular necunoscut'} · ${row.numar_autorizatie || 'fără număr'}`, locator: `hr_autorizatii · ID ${row.id}`, reason: 'Autorizație din evidența HR curentă. Titularii cu contract încheiat și autorizațiile șterse sunt excluse de sursă. Impactul în licitații/șantiere nu este dedus.' }
    const result = []
    if (!row.fara_expirare) result.push(expirare('hr', row.id, row.tip_denumire || 'Autorizație', row.data_expirare, today, fields))
    if (row.necesita_confirmare_rsvti) result.push(expirare('hr', `${row.id}:viza`, `Viză RSVTI · ${row.tip_denumire || 'autorizație'}`, row.rsvti_urmatoarea_confirmare, today, fields))
    return result.filter(Boolean)
  })
}

export function alerteFirma(rows, today) {
  return rows.filter(row => row.activ && !row.fara_expirare && !row.se_reemite).map(row => expirare('firma', row.id, row.denumire || 'Document firmă', row.data_valabilitate, today, {
    reference: row.numar_document || `Document #${row.id}`, locator: `documente_firma · ID ${row.id}`,
  })).filter(Boolean)
}

/**
 * Audit 26.12.2026 D12: pe fiecare (entitate, activ, tip) rămâne UN singur document — cel cu data de expirare cea mai târzie — ca reînnoirea
 * (rând nou, rândul vechi rămâne) să nu lase ITP-ul / RCA-ul vechi să strige „Expirat de N zile” pe veci.
 * Rangul: un document DATAT bate orice document fără dată (între cele datate câștigă data cea mai târzie). Între documentele FĂRĂ dată
 * câștigă cel mai NOU (id-ul cel mai mare), indiferent de flagul `fara_expirare`: până la 26.12.2026 „Citește orice” punea flagul automat
 * când nu citea data (review #1530 r1 P1), deci flagul unui document VECHI nu vorbește pentru un document nou fără dată — acela trebuie să
 * strige „valabilitatea nu poate fi stabilită” (review Astra 6.3 P1: RCA nou nedatat, tăcut din cauza unui document vechi cu flag). Un
 * document nou cu flagul bifat de om tace, ca înainte.
 * Review Jakarinos #1530 r63 P2: un document datat ascunde doar documentele fără dată MAI VECHI decât el (id mai mic) — un document NOU
 * fără dată (RCA reînnoit, data necitită) rămâne pe listă chiar dacă există un RCA vechi datat (pe main alerta apărea; nu se pierde).
 * Deci pe o pereche pot rămâne DOUĂ documente: cel datat cel mai târziu + cel mai nou dintre cele fără dată apărute DUPĂ el.
 */
const idNr = d => Number(d.id) || 0
export function ultimulDocumentPeTip(docs) {
  const perechi = new Map()   // cheie → { datat, nedatat }
  for (const d of docs || []) {
    const cheie = `${d.entitate_tip || 'activ'}|${d.active_id ?? d.entitate_id}|${d.tip_id}`
    const p = perechi.get(cheie) || { datat: null, nedatat: null }
    // (Jakarinos r7 P2) la aceeași dată de expirare câștigă id-ul mai mare, indiferent de ordinea rândurilor — altfel un document nedatat
    // intermediar putea rămâne vizibil deși exista o reînnoire datată mai nouă
    if (d.data_expirare) { if (!p.datat || d.data_expirare > p.datat.data_expirare || (d.data_expirare === p.datat.data_expirare && idNr(d) > idNr(p.datat))) p.datat = d }
    else if (!p.nedatat || idNr(d) > idNr(p.nedatat)) p.nedatat = d
    perechi.set(cheie, p)
  }
  return [...perechi.values()].flatMap(({ datat, nedatat }) =>
    [datat, nedatat && (!datat || idNr(nedatat) > idNr(datat)) ? nedatat : null].filter(Boolean))
}

export function alerteFlota(docs, assets, types, today) {
  const byAsset = new Map(assets.map(a => [String(a.id), a]))
  const byType = new Map(types.map(t => [String(t.id), t.nume]))
  return ultimulDocumentPeTip(docs).flatMap(row => {
    if (row.fara_expirare || (row.entitate_tip && row.entitate_tip !== 'activ')) return []
    const asset = byAsset.get(String(row.active_id || row.entitate_id))
    // activ nefuncțional / în service: documentele lui nu sunt alerte cât stă (aceeași regulă ca în Logistică)
    if (!asset || asset.vandut || asset.deep_sleep || activStationar(asset)) return []
    // A152: rovinieta veche la Camion / Cap tractor (taxa pe km) nu mai e alertă; documentul rămâne în istoric
    if (rovinietaNeaplicabila(byType.get(String(row.tip_id)), asset)) return []
    const item = expirare('flota', row.id, `${byType.get(String(row.tip_id)) || 'Document'} · ${asset.nr_inmatriculare || asset.cod_intern || `Activ #${asset.id}`}`, row.data_expirare, today, {
      reference: [asset.marca, asset.model, row.numar_document].filter(Boolean).join(' · '), locator: `logistica_documente · ID ${row.id}; activ ${asset.id}`,
      reason: 'Document asociat unui activ nevândut, în uz (nu nefuncțional / în service), în afara deep-sleep. Nu se deduce automat blocarea unui transport sau șantier.',
    })
    return item ? [item] : []
  })
}

export function alerteGbeAdmin(balances, policies, contracts, today) {
  const byContract = new Map(contracts.map(c => [String(c.id), c]))
  const rows = balances.flatMap(row => {
    if (['reziliat', 'draft'].includes(row.status) || !(Number(row.gbe_ramas) > 0)) return []
    const days = zileRamase(row.gbe_data_estimata_recuperare, today)
    const fields = { reference: row.denumire || '', locator: `v_gbe_per_contract · contract ${row.contract_id}`, amount: Number(row.gbe_ramas), currency: 'RON', estimated: true }
    const result = []
    if (days == null || days <= 30) result.push(alerta('gbe', `${row.contract_id}:recuperare`, {
      ...fields, title: `Recuperare GBE · ${row.numar_contract || row.contract_id}`,
      priority: days == null ? 'missing' : days >= 0 && days <= 7 ? 'week' : 'attention',
      date: days == null ? null : row.gbe_data_estimata_recuperare,
      impact: days == null ? 'Sold rămas; lipsește termenul estimat de recuperare.' : days < 0 ? 'Estimarea recuperării a trecut. Verifică recepția și condițiile contractuale.' : `Recuperare estimată în ${days} zile. Pregătește verificarea condițiilor.`,
      reason: 'Soldul este cel din evidența GBE existentă (reținut minus restituit). Data este o estimare, nu o scadență contractuală confirmată. Nu se declară automat sumă exigibilă.',
    }))
    if (row.gbe_cont_valabil_pana) result.push(expirare('gbe', `${row.contract_id}:cont`, `Cont GBE · ${row.numar_contract || row.contract_id}`, row.gbe_cont_valabil_pana, today, { ...fields, estimated: false }))
    return result.filter(Boolean)
  })
  for (const policy of policies) {
    const contract = byContract.get(String(policy.contract_id))
    if (!contract || ['reziliat', 'draft'].includes(contract.status) || !policy.activ) continue
    const item = expirare('gbe', `polita:${policy.id}`, `Poliță GBE · ${policy.numar_polita || policy.id}`, policy.data_expirare, today, {
      reference: contract.numar_contract || `Contract ${policy.contract_id}`, locator: `gbe_polite · ID ${policy.id}`, reason: 'Poliță activă, pe contract nereziliat și semnat. Alerta urmărește valabilitatea, fără a declara automat o sumă de recuperat.',
    })
    if (item) rows.push(item)
  }
  return rows
}

// ---- Polițe CAR / GBE (20261205a) -------------------------------------------------------------
// Pragul vine din BD (fn_polite_scadente: 60 / 30 / 15 / 0 / săptămânal după expirare); aici doar prioritatea afișată.
const textPrag = (prag, zile) => prag === '0' ? (zile === 0 ? 'expiră azi' : `a expirat acum ${-zile} zile`)
  : prag?.startsWith('r') ? `expirată de ${-zile} zile, fără prelungire` : `expiră în ${zile} zile`
export function alertePolite(rows) {
  return (rows || []).filter(r => r.prag != null || r.data_expirare == null).map(r => alerta('polite', r.cheie, {
    title: `Poliță ${r.tip || ''} ${r.nr_polita || 'fără număr'} · ${r.data_expirare == null ? 'fără dată de expirare' : textPrag(r.prag, r.zile)}`,
    reference: [r.asigurator, r.numar_contract && `contract ${r.numar_contract}`, r.proiect_nume].filter(Boolean).join(' · '),
    date: r.data_expirare || null,
    priority: r.data_expirare == null ? 'missing' : r.zile < 0 ? 'critical' : r.zile <= 7 ? 'week' : 'attention',
    owner: 'Financiar · Execuție (proiect)',
    path: r.proiect_id ? `/executie?proiect=${r.proiect_id}` : '/financiar?tab=garantii',
    impact: r.data_expirare == null ? 'Polița activă nu are dată de expirare: completeaz-o pe contract, altfel nu primește alerte.'
      : 'Cere asigurătorului prelungirea (act adițional) și încarc-o pe contract; dacă polița nu se mai prelungește, marcheaz-o închisă.',
    reason: 'Expirarea efectivă = cea mai târzie dată din actele adiționale, altfel data poliței. Aceeași regulă trimite și mailurile de alertă.',
    locator: `v_polite_scadente · ${r.cheie}`,
  }))
}

// ---- Conturi platformă (R1 legare cont↔fișă, R2 cont închis la încetare) --------------------
// Prioritățile din docs/CONTURI_CICLU_VIATA.md B.8. Acțiunile (legare, închidere, restaurare)
// se fac DOAR din Admin → Manageri; aici numai citire.
const CONTURI = {
  fara_angajat:            { priority: 'attention', title: 'Cont fără fișă de angajat' },
  cont_activ_fost_angajat: { priority: 'critical',  title: 'Cont activ pentru un angajat inactiv' },
  inchis_dar_deblocat:     { priority: 'critical',  title: 'Cont închis, dar logarea e deblocată' },
  inchis_cu_acces_rest:    { priority: 'critical',  title: 'Cont închis cu acces rămas' },
  reactivat_acces_neredat: { priority: 'week',      title: 'Angajat reactivat, contul rămâne închis' },
  alocari_ramase:          { priority: 'attention', title: 'Alocări rămase pe un cont închis' },
  inactiv_fara_data:       { priority: 'missing',   title: 'Fișă inactivă fără dată de încetare' },
}
export const PRIORITATE_CONTURI = Object.fromEntries(Object.entries(CONTURI).map(([cod, c]) => [cod, c.priority]))

export function descriereCandidati(candidati) {
  const list = Array.isArray(candidati) ? candidati : []
  if (!list.length) return 'niciun candidat'
  if (list.length === 1) return `1 candidat: ${list[0].employee_name || `fișa #${list[0].employee_id}`}${list[0].profil_legat ? ', are deja cont' : ''}`
  return `${list.length} candidați: ${list.map(c => c.employee_name || `fișa #${c.employee_id}`).join(', ')}`
}

// Unde se reasignează fiecare alocare rămasă (tabelele din fn_admin_conturi_alerte → ecranul real).
// path null = nu există ecran de editare: modificarea se face în BD (cu Claude, preview → confirmare).
export const ALOCARI_CONTURI = {
  comenzi_aprobatori:           { label: 'Achiziții → tab Aprobatori (aprobator comenzi)', path: '/achizitii' },
  hr_recrutare_pozitii:         { label: 'HR → Recrutare (responsabil poziție)', path: '/hr?tab=recrutare' },
  necesar_responsabili:         { label: 'Consumabile → responsabil necesar (fără ecran de editare: în BD, cu Claude)', path: null },
  hr_aprobatori:                { label: 'HR → aprobator concedii (fără ecran de editare: în BD, cu Claude)', path: null },
  hr_concediu_rute:             { label: 'HR → Concedii → rută de aprobare (fără ecran de editare: în BD, cu Claude)', path: null },
  marketing_aprobatori:         { label: 'Marketing → aprobator postări (fără ecran de editare: în BD, cu Claude)', path: null },
  tichete_default_responsabili: { label: 'Tichete → responsabil implicit departament (fără ecran de editare: în BD, cu Claude)', path: null },
}
function descriereAlocari(alocari) {
  const entries = Object.entries(alocari || {}).filter(([, n]) => Number(n) > 0)
  return entries.length ? entries.map(([tabel, n]) => `${ALOCARI_CONTURI[tabel]?.label || tabel} (${n})`).join('; ') : 'nicio alocare'
}
function caleAlocari(alocari) {
  const tabel = Object.keys(ALOCARI_CONTURI).find(t => Number(alocari?.[t]) > 0 && ALOCARI_CONTURI[t].path)
  return tabel ? ALOCARI_CONTURI[tabel].path : null
}

// Runda 3: motivul calculat în BD (fn_admin_conturi_alerte → alocari.motiv_neinchis) pentru care un cont al unui
// angajat inactiv NU s-a închis automat. Fără motiv (rânduri vechi) se păstrează explicația după dată.
export function motivNeinchis(row, today) {
  const a = row?.alocari || {}
  const alt = a.alt_contract ? `fișa #${a.alt_contract}` : 'altă fișă'
  const q = a.coada || {}
  switch (a.motiv_neinchis) {
    case 'owner': return 'OWNER: nu se închide automat, decide manual.'
    case 'tip_cont': return `Contul e marcat „${row.tip_cont || '?'}”: nu se închide automat.`
    case 'fara_data': return 'Fișa e inactivă fără dată de încetare.'
    case 'data_viitoare': return `Dezactivat înainte de data încetării (${row.termination_date}); închiderea e programată pentru data încetării.`
    case 'cnp_lipsa': return 'CNP lipsă (nici în datele personale, nici pe fișă): nu se poate verifica dacă omul are alt contract activ. Completează CNP-ul (Admin → Angajați → date personale) sau închide manual.'
    case 'alt_contract_activ': return `Are alt contract ACTIV (${alt}, același CNP): contul rămâne deschis cât timp lucrează pe celălalt contract.`
    case 'posibil_alt_contract': return `Posibil alt contract ACTIV (${alt}: același nume de familie sau email, fără CNP). Completează CNP-ul acelei fișe sau închide manual dacă e altă persoană.`
    case 'in_coada': return `Închiderea e în coadă (${q.tip || '?'}; încercări: ${q.incercari ?? 0}${q.ultima_eroare ? `; ultima eroare: ${q.ultima_eroare}` : ''}).`
    case 'esuat_abandonat': return `Închiderea automată a eșuat de ${q.incercari ?? '?'} ori și coada s-a oprit (ultima eroare: ${q.ultima_eroare || '?'}). Elimină cauza și închide contul acum.`
    case 'restaurat': return `Restaurat de owner (jurnal #${a.restaurat?.jurnal_id ?? '?'}): nu se re-închide automat la corecții ale fișei; se închide la o nouă plecare sau manual.`
    case 'esuat_sau_neprins': return 'Contul NU s-a închis automat: fișa a fost dezactivată înainte de data încetării (triggerul prinde doar trecerea activ → inactiv) sau închiderea a eșuat (vezi notificarea „închidere eșuată”).'
    default: {
      const zile = zileRamase(row.termination_date, today)
      return !row.termination_date ? 'Fișa e inactivă fără dată de încetare.'
        : zile > 0 ? `Dezactivat înainte de data încetării (${row.termination_date}).`
        : 'Contul NU s-a închis automat: fișa a fost dezactivată înainte de data încetării (triggerul prinde doar trecerea activ → inactiv) sau închiderea a eșuat (vezi notificarea „închidere eșuată”).'
    }
  }
}

// Runda 3 (P12b): marcajele de identitate ale unui cont nelegat (emailul de logare ≠ profil / neconfirmat).
export function marcajeIdentitate(alocari) {
  const m = []
  if (alocari?.email_diferit) m.push(`⚠️ Emailul de logare diferă de cel din profil (${alocari.email_profil || 'gol'}): verifică identitatea; „Leagă automat” îl sare.`)
  if (alocari?.email_neconfirmat) m.push('⚠️ Emailul de logare e neconfirmat: „Leagă automat” îl sare până la confirmare.')
  return m.join(' ')
}

export function alerteConturi(rows, today) {
  return rows.flatMap(row => {
    const meta = CONTURI[row.cod]
    if (!meta) return []
    const cod = row.cod
    const date = row.termination_date || (row.inchis_la ? ziBucuresti(new Date(row.inchis_la)) : null)
    const angajat = cod === 'inactiv_fara_data'
    let impact
    let priority = meta.priority
    if (cod === 'fara_angajat') {
      const marcaje = marcajeIdentitate(row.alocari)
      impact = `${marcaje ? marcaje + ' ' : ''}Leagă fișa (Editează → Fișă angajat) sau marchează tipul (extern/test/sistem). Potrivire: ${descriereCandidati(row.candidati)}.`
    }
    if (cod === 'cont_activ_fost_angajat') {
      if (row.is_owner) impact = 'OWNER: nu se închide automat, decide manual.'
      else impact = `Închide contul acum sau corectează fișa. ${motivNeinchis(row, today)}`
      // decizia conștientă a owner-ului (restaurare) nu e o urgență: amintire săptămânală, nu alertă critică
      if (row.alocari?.motiv_neinchis === 'restaurat') priority = 'week'
    }
    if (cod === 'inchis_dar_deblocat' || cod === 'inchis_cu_acces_rest') impact = `Reaplică închiderea (Admin → Manageri → Edit → „🔒 Reaplică închiderea”; jurnal #${row.jurnal_id}). NU folosi „Restaurează”: redă TOT accesul — doar dacă omul revine în firmă.`
    if (cod === 'inchis_cu_acces_rest' && row.alocari?.flaguri_abandonate) impact += ' Resetarea automată a flagurilor s-a oprit după eșecuri repetate.'
    else if (cod === 'inchis_cu_acces_rest' && row.alocari?.flaguri_in_coada) impact += ' Flagurile de acces sunt în coadă (se pun pe false la următoarea rulare, ≤ 5 min).'
    if (cod === 'reactivat_acces_neredat') impact = `Dacă revine în firmă: Restaurează din jurnal #${row.jurnal_id}. Altfel verifică reactivarea.`
    if (cod === 'alocari_ramase') impact = `Reasignează: ${descriereAlocari(row.alocari)}.`
    const caleAloc = cod === 'alocari_ramase' ? caleAlocari(row.alocari) : null
    if (cod === 'inactiv_fara_data') impact = 'Completează data încetării sau șterge fișa demo.'
    return [alerta('conturi', row.id, {
      title: meta.title,
      reference: [row.email || (row.profile_id ? 'cont fără email' : 'fără cont'), row.employee_name ? `${row.employee_name} (#${row.employee_id})` : null].filter(Boolean).join(' · '),
      priority, date,
      owner: angajat ? 'HR · Admin → Angajați' : 'Owner · Admin → Manageri',
      path: angajat ? `/admin?tab=employees&angajat=${row.employee_id}` : caleAloc || `/admin?tab=managers&cont=${row.profile_id}`,
      impact,
      reason: 'Diagnostic calculat din conturi, fișele de angajat și jurnalul închiderilor. Dreptul de logare și accesul nu se modifică de aici; acțiunile se fac doar din Admin, de owner.',
      locator: `v_admin_conturi_alerte · ${cod}`,
    })]
  })
}

export function statusuriTransport(profile) {
  const name = (profile?.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  return [...(profile?.is_owner || name.includes('mitrache') ? ['submitata'] : []), ...(profile?.is_owner || name.includes('puscasu') ? ['aprobata_mitrache'] : [])]
}

// Paginare cu număr exact: o limită sau o pagină incompletă nu devine succes cu date tăiate.
export async function citesteToate(makeQuery, signal) {
  const rows = [], size = 500, cap = 20000
  let expected = null
  for (let offset = 0; offset < cap; offset += size) {
    if (signal?.aborted) throw new Error('Citire întreruptă')
    const { data, error, count } = await makeQuery().range(offset, offset + size - 1).abortSignal(signal)
    if (error) throw error
    if (!Array.isArray(data) || !Number.isInteger(count)) throw new Error('Răspuns incomplet al sursei')
    if (expected != null && count !== expected) throw new Error('Sursa s-a schimbat în timpul citirii. Reîmprospătează.')
    expected = count
    if (count > cap) throw new Error('Sursa depășește limita de 20.000 înregistrări; evaluare incompletă')
    rows.push(...data)
    if (rows.length === count) return rows
    if (data.length < size) throw new Error('Sursă incompletă; numărul de rânduri nu corespunde')
  }
  throw new Error('Evaluare incompletă')
}

// Proiecții explicite, reutilizabile în verificarea API. Niciun SELECT * pe personal/financiar.
export const SELECT_ADMIN = {
  ofertare_licitatii: 'id,nr_anunt,obiect,autoritate,status,decizie_go,responsabil_id,responsabil2_id,termen_depunere',
  v_hr_autorizatii_status: 'id,employee_id,employee_name,tip_denumire,numar_autorizatie,data_expirare,fara_expirare,necesita_confirmare_rsvti,rsvti_urmatoarea_confirmare,inlocuita_de_id',
  documente_firma: 'id,denumire,numar_document,data_valabilitate,fara_expirare,se_reemite,activ',
  logistica_documente: 'id,active_id,entitate_id,entitate_tip,tip_id,numar_document,data_expirare,fara_expirare',
  logistica_active: 'id,cod_intern,nr_inmatriculare,marca,model,vandut,deep_sleep,stare,logistica_categorii(tip)',
  logistica_tipuri_documente: 'id,nume',
  v_gbe_per_contract: 'contract_id,numar_contract,denumire,gbe_ramas,gbe_data_estimata_recuperare,gbe_cont_valabil_pana,status',
  gbe_polite: 'id,contract_id,numar_polita,data_expirare,activ',
  v_polite_scadente: 'cheie,sursa,ref_id,contract_id,numar_contract,contract_denumire,proiect_id,proiect_nume,tip,asigurator,nr_polita,valoare,moneda,data_expirare,zile,prag',
  contracte_terti: 'id,numar_contract,status',
  comenzi_furnizor_aprobari: 'id,comanda:comenzi_furnizor(id,numar_comanda,moneda,status,linii:comenzi_furnizor_linii(cantitate,pret_unitar))',
  logistica_comenzi_transport: 'id,numar_comanda,data_transport,status',
  v_admin_conturi_alerte: 'id,cod,profile_id,email,tip_cont,is_owner,employee_id,employee_name,employee_active,termination_date,banned_until,jurnal_id,inchis_la,candidati,alocari',
  executie_proiecte: 'id,nume,cod_intern,eticheta_gmail,filtru_gmail_from,filtru_gmail_subject,filtru_gmail_query,activ',
  v_sms_sold: 'id,credit,citit_la,eroare,eroare_la,prag,sub_prag,citire_veche,eroare_dupa_citire,alerta,furnizor_ultim,furnizor_la,simulator,monitorizare_oprita,furnizor_neconfigurat',
  v_porti_alerte: 'id,functie,stare,lipsuri,rosu_din,verificat_la',
}

// ---- Porți de siguranță (20270309a) ---------------------------------------------------------
// Starea o decide BD-ul (fn_porti_verifica scrie porti_stare; fn_porti_alerte = doar ce nu e verde + „neverificat”).
// Aici doar textul. Modulul = partea din nume dintre fn_ și _porti (fn_izo_porti_lipsa → izo).
const MODULE_PORTI = { izo: 'Izometrie', portal: 'Portal angajat', probe: 'Probe' }
export function modulPoarta(functie) {
  const m = /^fn_([a-z0-9]+)_porti/.exec(String(functie || ''))
  return m ? (MODULE_PORTI[m[1]] || m[1]) : 'necunoscut'
}
const MARCAJ = 'PORTI_GARDA:'
const textLipsa = l => String(l).startsWith(MARCAJ) ? String(l).slice(MARCAJ.length) : String(l)
export function alertePorti(rows, acum = Date.now()) {
  return (rows || []).flatMap(r => {
    const lipsuri = Array.isArray(r.lipsuri) ? r.lipsuri : []
    if (r.stare === 'neverificat') {
      const ultima = r.verificat_la && Number.isFinite(Date.parse(r.verificat_la)) ? r.verificat_la : null
      return [alerta('porti', 'verificare', {
        title: ultima ? 'Verificarea automată a porților nu a mai rulat de peste 2 ore' : 'Verificarea automată a porților nu rulează încă',
        reference: ultima ? `Ultima verificare: ${new Date(ultima).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest', dateStyle: 'short', timeStyle: 'short' })}` : 'Nicio verificare înregistrată',
        priority: 'missing', timestamp: ultima ? new Date(Math.min(Date.parse(ultima), acum)).toISOString() : null,
        owner: 'Owner',
        impact: 'Starea porților e necunoscută: o poartă roșie nu ar apărea aici. Pornește (sau repornește) verificarea periodică.',
        reason: 'Calculat în BD (fn_porti_alerte) din momentul ultimei verificări. Necunoscut nu înseamnă verde.',
        locator: 'v_porti_alerte · verificare',
      })]
    }
    if (!['rosu', 'eroare', 'absenta'].includes(r.stare)) return []
    const modul = modulPoarta(r.functie)
    const titlu = r.stare === 'absenta' ? `Poarta ${modul} a dispărut din bază (${r.functie})`
      : r.stare === 'eroare' ? `Poarta ${modul} nu se poate verifica (${r.functie})`
        : `Poarta ${modul} e roșie (${r.functie}): ${lipsuri.length} ${lipsuri.length === 1 ? 'lipsă' : 'lipsuri'}`
    const primele = lipsuri.slice(0, 5).map(textLipsa).join(' · ')
    return [alerta('porti', r.functie, {
      title: titlu,
      reference: primele + (lipsuri.length > 5 ? ` · și încă ${lipsuri.length - 5}` : ''),
      priority: 'critical',
      timestamp: r.rosu_din && Number.isFinite(Date.parse(r.rosu_din)) ? r.rosu_din : null,
      owner: 'Owner · modulul porții',
      impact: 'O protecție a bazei de date nu mai e întreagă. Nu livra migrări pe modul până nu se lămurește; cere analiza lipsurilor.',
      reason: 'Calculat în BD (fn_porti_verifica): funcția porții întoarce lipsurile găsite. „Din” = prima verificare care a găsit-o roșie, nu momentul exact al defectului.',
      locator: `v_porti_alerte · ${r.functie}`,
    })]
  })
}

// Proiect activ fără etichetă Gmail: corespondența lui rămâne nesortată (sau ajunge în coada „de repartizat”).
export function alerteGmail(proiecte) {
  return proiecteFaraEticheta(proiecte).map(p => alerta('gmail', p.id, {
    title: `Proiect activ fără etichetă Gmail: ${p.nume || p.cod_intern || '#' + p.id}`,
    reference: [p.cod_intern, p.propusa ? `etichetă propusă: ${p.propusa}` : null].filter(Boolean).join(' · '),
    priority: 'attention', owner: 'Owner · Execuție → proiect → Editează',
    path: `/executie?proiect=${p.id}`,
    impact: `Mailurile proiectului nu intră automat în ERP. Setează eticheta Gmail (propunere: ${p.propusa || '—'}) și, dacă e cazul, filtrul.`,
    reason: 'Calculat din executie_proiecte (activ = true, eticheta_gmail goală). Nu se modifică nimic automat.',
    locator: `executie_proiecte #${p.id}`,
  })).concat(proiecteFaraFiltruGmail(proiecte).map(p => alerta('gmail', p.id, {
    title: `Corespondența pe mail nu e legată: ${p.nume || p.cod_intern || '#' + p.id}`,
    reference: [p.cod_intern, `etichetă: ${p.eticheta}`].filter(Boolean).join(' · '),
    priority: 'attention', owner: 'Owner · Execuție → proiect → Editează',
    path: `/executie?proiect=${p.id}`,
    impact: 'Proiectul are etichetă Gmail, dar niciun filtru (expeditor / subiect / căutare): mailurile noi nu se etichetează și nu intră în ERP. Completează expeditorul beneficiarului (ex. dcc…@transgaz.ro) sau cuvintele din subiect.',
    reason: 'Calculat din executie_proiecte (activ = true, eticheta_gmail completată, filtru_gmail_from / _subject / _query goale). Nu se modifică nimic automat.',
    locator: `executie_proiecte #${p.id}`,
  })))
}

// Soldul SMSLink: alerta o decide BD-ul (fn_sold_sms_stare: sub_prag / citire_veche / eroare_dupa_citire / monitorizare_oprita); aici
// doar textul. r2 (#971, Copilot P2-07): O alertă combinată, cu TOATE motivele active; un sold vechi e „ultimul sold cunoscut”.
// P3-02: ora cronului 05:10 UTC (07:10 / 08:10 RO). r4: simulatorul suprimă alerta doar confirmat recent (BD: simulator = true doar cu
// furnizor_la < 36 h). r5 (Copilot r4 P2-01 / P2-02 / P3-01, Jakarinos r4 P3):
//   * titlul pune primul motivul cel mai grav / cel mai sigur: furnizor neconfigurat > monitorizare oprită > sub prag (doar cu
//     monitorizarea activă) > eroare de citire > citire veche. Cu monitorizarea oprită, un sold sub prag e „ultimul sold cunoscut”,
//     nu un sold SMSLink activ (nu se cere reîncărcarea pe baza lui);
//   * momentul alertei = motivul activ cel mai recent: expirarea (max(furnizor_la, citit_la) + 36 h) pentru monitorizare oprită / citire
//     veche; eroarea DOAR dacă e mai nouă decât expirarea.
// r6 (Copilot r5 P2-01 = Jakarinos r5 P3): momentul alertei = momentul la care motivul activ cel mai recent a DEVENIT activ, niciodată
// după „acum”: citire veche = citit_la + 36 h; monitorizare oprită = max(furnizor_la, citit_la) + 36 h; eroare = eroare_la. Un moment
// calculat în viitor înseamnă că motivul nu e încă activ (nu intră); rezultatul e limitat la min(…, acum).
export function momentAlertaSold(st, acum = Date.now()) {
  const ms = v => { const t = v ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null }
  const ZI_SI_JUM = 36 * 3600 * 1000
  const citit = ms(st.citit_la), furn = ms(st.furnizor_la)
  const candidati = [
    st.citire_veche === true && citit != null ? citit + ZI_SI_JUM : null,
    st.monitorizare_oprita === true && (furn != null || citit != null) ? Math.max(furn ?? -Infinity, citit ?? -Infinity) + ZI_SI_JUM : null,
    st.eroare_dupa_citire === true ? ms(st.eroare_la) : null,
  ].filter(t => t != null && t <= acum)
  const t = candidati.length ? Math.max(...candidati) : (citit ?? ms(st.eroare_la))
  return t == null ? null : new Date(Math.min(t, acum)).toISOString()
}

export function alerteSmsSold(st, acum = Date.now()) {
  if (!st || st.alerta !== true || st.simulator === true) return []
  const credit = Number.isInteger(st.credit) ? st.credit : null
  const fmt = v => new Date(v).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest', dateStyle: 'short', timeStyle: 'short' })
  const sub = st.sub_prag === true, veche = st.citire_veche === true, err = st.eroare_dupa_citire === true
  const oprita = st.monitorizare_oprita === true, neconf = st.furnizor_neconfigurat === true || (err && st.eroare === 'furnizor_neconfigurat')
  const istoric = veche || err || oprita || neconf
  const sold = credit == null ? null : `${istoric ? 'ultimul sold cunoscut' : 'sold'} ${credit} SMS${st.citit_la ? ` (la ${fmt(st.citit_la)})` : ''}`
  // r6 (Copilot r5 P2-02): „sub prag” activ (prioritate + reîncărcare) DOAR pe un sold actualizat: fără citire veche, monitorizare oprită,
  // eroare după citire sau furnizor neconfigurat; altfel e doar „ultimul sold cunoscut era sub prag”, prioritate „date lipsă”
  const subActiv = sub && !oprita && !neconf && !veche && !err
  const titlu = neconf ? 'SMS: furnizorul nu e configurat (SMS_FURNIZOR) — soldul SMSLink nu se citește'
    : oprita ? `Monitorizarea soldului SMSLink e oprită (niciun apel sms-sold de peste 36 de ore)${sold ? `; ${sold}` : ''}`
      : subActiv ? `Sold SMSLink sub prag (${st.prag}): ${sold}${veche || err ? ' — neactualizat' : ''}`
        : err ? `Soldul SMSLink nu s-a putut citi (${st.eroare || 'eroare'})`
          : credit == null ? 'Soldul SMSLink nu a fost citit încă' : 'Soldul SMSLink nu a mai fost citit de peste 36 de ore'
  const impact = [
    neconf && 'SMS_FURNIZOR lipsește sau are o valoare necunoscută în Edge Secrets (așteptat: smslink sau simulator).',
    oprita && `Ultimul apel sms-sold: ${st.furnizor_la ? fmt(st.furnizor_la) : '—'}${st.furnizor_ultim ? ` (${st.furnizor_ultim})` : ''}. Verifică jobul sms_sold_zilnic (05:10 UTC = 07:10 iarna / 08:10 vara, ora României) și funcția edge sms-sold.`,
    subActiv && 'Reîncarcă creditul în contul SMSLink. La credit 0 trimiterea se oprește automat (eroarea 8).',
    sub && !subActiv && `Ultimul sold cunoscut era sub prag (${credit} < ${st.prag}): confirmă soldul după repornirea citirii.`,
    err && !neconf && `Ultima încercare a eșuat (${st.eroare || 'eroare'}${st.eroare_la ? `, ${fmt(st.eroare_la)}` : ''}): verifică conexiunea ERP-PROD (connection_id / parolă / IP) și secretele SMSLINK_* din Edge Secrets.`,
    veche && !oprita && 'Nicio citire reușită în ultimele 36 de ore: verifică jobul sms_sold_zilnic (05:10 UTC = 07:10 iarna / 08:10 vara, ora României) și funcția edge sms-sold.',
  ].filter(Boolean).join(' ')
  return [alerta('sms_sold', 'sold', {
    title: titlu,
    reference: sold ? sold[0].toUpperCase() + sold.slice(1) : 'Nicio citire reușită încă',
    priority: subActiv ? (credit === 0 ? 'critical' : 'week') : 'missing',
    timestamp: momentAlertaSold(st, acum),
    owner: 'Owner · cont SMSLink',
    impact,
    reason: 'Calculat în BD (fn_sold_sms_stare) din ultima citire mode=Credit a cronului zilnic. Nu se trimite nimic automat.',
    locator: 'sms_sold · fn_sold_sms_citeste',
  })]
}

export async function incarcaSursaAdmin(client, source, profile, { signal, now = new Date() } = {}) {
  if (!areAccesSursa(profile, source)) return { state: 'denied', rows: [], message: 'Acces neacordat la modulul sursă.' }
  const today = ziBucuresti(now)
  const read = (table, filter = q => q, order = 'id') => citesteToate(() => filter(client.from(table).select(SELECT_ADMIN[table], { count: 'exact' })).order(order), signal)
  try {
    let rows = []
    if (source.id === 'ofertare') rows = alerteOfertare(await read('ofertare_licitatii', q => q.in('status', ['identificata', 'analiza', 'go', 'in_lucru'])), now)
    if (source.id === 'hr') rows = alerteHr(await read('v_hr_autorizatii_status'), today)
    if (source.id === 'conturi') rows = alerteConturi(await read('v_admin_conturi_alerte'), today)
    if (source.id === 'polite') rows = alertePolite(await read('v_polite_scadente', q => q, 'cheie'))
    if (source.id === 'sms_sold') rows = alerteSmsSold((await read('v_sms_sold'))[0] ?? null, now.getTime())
    if (source.id === 'porti') rows = alertePorti(await read('v_porti_alerte'), now.getTime())
    if (source.id === 'gmail') rows = alerteGmail(await read('executie_proiecte', q => q.eq('activ', true)))
    if (source.id === 'firma') rows = alerteFirma(await read('documente_firma', q => q.eq('activ', true)), today)
    if (source.id === 'flota') {
      const [docs, assets, types] = await Promise.all([read('logistica_documente'), read('logistica_active'), read('logistica_tipuri_documente')])
      rows = alerteFlota(docs, assets, types, today)
    }
    if (source.id === 'gbe') {
      const [balances, policies, contracts] = await Promise.all([read('v_gbe_per_contract', q => q.gt('gbe_ramas', 0), 'contract_id'), read('gbe_polite', q => q.eq('activ', true)), read('contracte_terti')])
      rows = alerteGbeAdmin(balances, policies, contracts, today)
    }
    if (source.id === 'comenzi') rows = (await read('comenzi_furnizor_aprobari', q => q.eq('profile_id', profile.id).eq('status', 'in_asteptare')))
      .filter(a => a.comanda?.status === 'in_aprobare').map(a => ({
        id: `comenzi:${a.id}`, source: 'comenzi', title: a.comanda.numar_comanda || `Comandă #${a.comanda.id}`,
        amount: (a.comanda.linii || []).reduce((sum, line) => sum + Number(line.cantitate || 0) * Number(line.pret_unitar || 0), 0), currency: a.comanda.moneda,
        path: `/achizitii?id=${a.comanda.id}`, impact: 'Așteaptă aprobarea ta. Decizia se ia în fișa comenzii.',
      }))
    if (source.id === 'transport') {
      const statuses = statusuriTransport(profile)
      rows = statuses.length ? (await read('logistica_comenzi_transport', q => q.in('status', statuses))).map(row => ({
        id: `transport:${row.id}`, source: 'transport', title: row.numar_comanda || `Transport #${row.id}`, date: row.data_transport,
        impact: row.status === 'submitata' ? 'Pasul 1 · Mitrache' : 'Pasul 2 · Pușcașu', path: source.path,
      })) : []
    }
    return { state: 'ok', rows, evaluatedAt: new Date().toISOString(), message: rows.length ? '' : 'Nicio situație în datele vizibile utilizatorului.' }
  } catch (error) {
    const denied = ['42501', 'PGRST301', 'PGRST302'].includes(error.code)
    return { state: denied ? 'denied' : 'error', rows: [], message: denied ? 'Citirea a fost refuzată de sursă.' : `Evaluare nereușită${error.code ? ` (${error.code})` : ''}. Reîmprospătează sau verifică modulul sursă.` }
  }
}
