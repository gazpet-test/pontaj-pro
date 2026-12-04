// ctcPvla.js — logica PURĂ a filei „📑 Catalog PVLA” (CTC S4a, migrarea 20270131a; contractul: docs/ctc/S4_PVLA.md §1, §2.1–§2.3, §4).
// Fără React și fără Supabase direct: testată cu vitest (ctcPvla.test.js); fluxul acțiunilor stă în ctcPvlaControler.js.
//   * listele vin DOAR din BD (fn_ctc_pvla_optiuni): forma minimă se verifică, nu se inventează valori (L19);
//   * regulile cărții: toate setările obligatorii, „necunoscut” explicit (L18: necunoscut ≠ „nu se aplică”); toleranța = număr cu cel mult 2 zecimale (refuz,
//     nu rotunjire, L17) sau „necunoscut”; data limitei doar la „permis până la”;
//   * textele: câmpurile {…} = forma exactă; câmpurile permise = cele comune + cantitățile fazei (aceeași regulă ca fn_ctc_pvla_text_problema din BD — serverul
//     decide oricum; aici e doar previzualizarea);
//   * cine poate face ce (D12) = flag-urile calculate de server (fn_ctc_pvla_rolurile_mele), nu ghicite aici;
//   * L05: argumentele RPC-urilor au O SINGURĂ formă (aceeași la retrimitere); decizia după un apel = decizieSudare (registrul S0b + 40001 al CAS-ului).
import { numarOptional, decizieSudare } from './ctcSudare.js'

export const PREFIX_PVLA = 'ctc_pvla_intentie:'

export function optiuniPvlaValide(o) {
  if (!o || typeof o !== 'object') return false
  const lista = (x) => Array.isArray(x) && x.length > 0 && x.every(v => typeof v === 'string')
  for (const k of ['lanturi', 'formulare', 'obiecte', 'bm', 'text_stari', 'text_tranzitii', 'text_pasi', 'reguli_chei', 'pccvi_formulare', 'pccvi_semnatari', 'pccvi_da_nu',
    'pccvi_isc', 'pccvi_granularitati', 'campuri_comune', 'operatii']) if (!lista(o[k])) return false
  if (!o.reguli || typeof o.reguli !== 'object' || !o.cantitati || typeof o.cantitati !== 'object' || !o.text_max || typeof o.text_max !== 'object') return false
  if (!Object.values(o.reguli).every(v => lista(v) && v.includes('necunoscut'))) return false
  if (!['titlu', 'concluzie', 'se_poate_trece_la', 'motiv'].every(k => Number.isInteger(o.text_max[k]) && o.text_max[k] > 0)) return false
  return o.text_tranzitii.every(t => /^[a-z_]+>[a-z_]+$/.test(t))
}

export const ETICHETE_LANT = { fir_curent: 'Fir curent', subtr_lest: 'Subtraversare cu lest', subtr_tub: 'Subtraversare cu tub de protecție',
  traversare_utilitate: 'Traversare de utilitate', alte: 'Alte faze' }
export const ETICHETE_OBIECT = { conducta: 'conductă', tub_protectie: 'tub de protecție' }
export const ETICHETE_FORMULAR = { pv: 'PV', pvla: 'PVLA', pv_bm: 'PV + BM', pvla_bm: 'PVLA + BM' }
export const ETICHETE_OBLIG = { cerut: 'cerut', conditionat: 'condiționat', optional: 'opțional', de_confirmat: 'de confirmat (necunoscut)' }
export const ETICHETE_CONDITIE = { pat_pe_fir: 'dacă regula „pat cerut” = pe fir și la lest', pat_pe_lest: 'dacă regula „pat cerut” include lestul' }
export const ETICHETE_STARE_TEXT = { propus: 'propus (CTC)', aprobat_ctc_rte: 'confirmat CTC + RTE', aprobat: 'aprobat', respins: 'respins', inlocuit: 'înlocuit' }
export const CULOARE_STARE_TEXT = { propus: 'yellow', aprobat_ctc_rte: 'yellow', aprobat: 'green', respins: 'red', inlocuit: 'muted' }
export const ETICHETE_REGULI = {
  montaj_echivalat_lansare: { titlu: 'Montajul pe culoar ține loc de lansare (istoric)', valori: { permis_pana_la: 'permis până la data limită (cu dovadă pe fiecare PV)', interzis: 'nu', necunoscut: 'necunoscut' } },
  pat_cerut: { titlu: 'Patul din pământ mărunțit e cerut', valori: { F_si_L: 'pe fir și la subtraversările cu lest', doar_L: 'doar la subtraversările cu lest', nu: 'nu', necunoscut: 'necunoscut' } },
  restante_ciorne: { titlu: 'Ciornele PV-urilor restante le pregătește', valori: { erp: 'ERP-ul (verifică și semnează CTC)', ctc: 'CTC', necunoscut: 'necunoscut' } },
  anunt_10_zile: { titlu: 'Anunțul scris cu 10 zile înaintea verificării', valori: { verificat: 'se verifică', neverificat: 'nu se verifică', necunoscut: 'necunoscut' } },
  serie_pvla: { titlu: 'Seria numerelor PV-urilor noi', valori: { continua_serie_istorica: 'continuă seria „A” de pe hârtie', serie_noua: 'serie nouă de la 1', necunoscut: 'necunoscut' } },
}
export const ETICHETE_DA_NU = { da: 'da', nu: 'nu', nu_se_aplica: 'nu se aplică', necunoscut: 'necunoscut' }
export const ETICHETE_ISC = { da: 'da', partial: 'parțial', nu: 'nu', necunoscut: 'necunoscut' }
export const eticheta = (harta, v) => (v == null ? '—' : harta[v] || v)

export const tranzitiePermisa = (optiuni, din, in_) => !!optiuni?.text_tranzitii?.includes(`${din}>${in_}`)

// ── câmpurile {…} ale unui text: aceeași formă ca fn_ctc_pvla_text_campuri (null = acolade în afara formei) ──
const RE_CAMP = /\{([a-zA-Z][a-zA-Z0-9_]{0,39})\}/g
export function campuriText(t) {
  if (t == null) return []
  const s = String(t)
  if (/[{}]/.test(s.replace(RE_CAMP, ''))) return null
  return [...new Set([...s.matchAll(RE_CAMP)].map(m => m[1]))]
}
// problema unui text față de pas (null = în regulă); faza = rândul din ctc_pvla_faze (cantitati)
export function problemaText(f, faza, optiuni) {
  const c = [f.titlu, f.concluzie, f.se_poate].map(campuriText)
  if (c.some(x => x === null)) return 'Acolade în afara formei {camp}.'
  const permise = new Set([...(optiuni?.campuri_comune || []), ...(faza?.cantitati || [])])
  const straine = [...new Set(c.flat())].filter(x => !permise.has(x))
  return straine.length ? `Câmpuri necunoscute pentru această fază: ${straine.join(', ')}.` : null
}
const curat = (v) => String(v ?? '').replace(/^\s+|\s+$/g, '')
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/
// formularul unui text nou → payload (sau eroarea); pas = rândul din ctc_pvla_lanturi, faza = rândul din ctc_pvla_faze
export function payloadText(f, pas, faza, optiuni, carte) {
  if (!optiuniPvlaValide(optiuni)) return { eroare: 'Listele PVLA nu s-au încărcat.' }
  const m = optiuni.text_max
  const titlu = curat(f.titlu), concluzie = curat(f.concluzie), seRaw = curat(f.se_poate), motiv = curat(f.motiv)
  const se = f.fara_se_poate ? null : seRaw
  if (!titlu || !concluzie || !motiv) return { eroare: 'Titlul, concluzia și motivul sunt obligatorii.' }
  if (!f.fara_se_poate && !se) return { eroare: 'Completează „Se poate trece la” (sau bifează că CTC cere textul fără acest rând).' }
  if (titlu.length > m.titlu || concluzie.length > m.concluzie || (se && se.length > m.se_poate_trece_la) || motiv.length > m.motiv) {
    return { eroare: `Lungimi maxime: titlu ${m.titlu}, concluzie ${m.concluzie}, „Se poate trece la” ${m.se_poate_trece_la}, motiv ${m.motiv}.` }
  }
  if ([titlu, se || '', motiv].some(x => /[\n\r]/.test(x) || CONTROL.test(x)) || CONTROL.test(concluzie.replace(/\n/g, ''))) {
    return { eroare: 'Fără caractere de control; rând nou doar în concluzie.' }
  }
  const p = problemaText({ titlu, concluzie, se_poate: se }, faza, optiuni)
  if (p) return { eroare: p }
  return { payload: { carte: Number(carte), lant: pas.lant, faza: pas.faza_cod, obiect: pas.obiect, titlu, concluzie, se_poate: se, motiv } }
}
// formularul pornit din textul aprobat al cărții (dacă există) sau din modelul catalogului
export function formularTextDin(pas, aprobat) {
  const s = aprobat || { titlu: pas.titlu_model, concluzie: pas.concluzie_model, se_poate_trece_la: pas.se_poate_model }
  return { titlu: s.titlu || '', concluzie: s.concluzie || '', se_poate: s.se_poate_trece_la || '', fara_se_poate: !!aprobat && aprobat.se_poate_trece_la == null,
    motiv: aprobat ? '' : 'Propunerea catalogului (cea mai deasă variantă din istoric, cu greșelile de șablon reparate)' }
}
// decizia pe un text: pașii permiși contului (rolurile calculate de server) pe starea citită
export function pasiPermisi(text, roluri) {
  if (!text || !roluri) return []
  const r = []
  if (text.stare === 'propus') { if (roluri.rte) r.push('confirma_rte'); if (roluri.ctc || roluri.rte) r.push('respinge') }
  if (text.stare === 'aprobat_ctc_rte') { if (roluri.mp) r.push('aproba'); if (roluri.rte || roluri.mp) r.push('respinge') }
  return r
}
export function payloadDecizie(text, pas, motiv) {
  const m = curat(motiv)
  if (pas === 'respinge' && !m) return { eroare: 'Respingerea cere motivul.' }
  if (m.length > 500) return { eroare: 'Motivul are peste 500 de caractere.' }
  return { payload: { text: text.id, stare_citita: text.stare, pas, motiv: pas === 'respinge' ? m : null } }
}

// ── regulile cărții ──
export function formularReguliDin(sursa) {
  if (!sursa) return { montaj_echivalat_lansare: 'necunoscut', montaj_echivalat_pana_la: '', pat_cerut: 'necunoscut', restante_ciorne: 'necunoscut', toleranta: '', toleranta_necunoscuta: true,
    anunt_10_zile: 'necunoscut', serie_pvla: 'necunoscut', motiv: '' }
  return { montaj_echivalat_lansare: sursa.montaj_echivalat_lansare, montaj_echivalat_pana_la: sursa.montaj_echivalat_pana_la || '', pat_cerut: sursa.pat_cerut,
    restante_ciorne: sursa.restante_ciorne, toleranta: sursa.toleranta_lungime_pct == null ? '' : String(Number(sursa.toleranta_lungime_pct)).replace('.', ','),
    toleranta_necunoscuta: sursa.toleranta_lungime_pct == null, anunt_10_zile: sursa.anunt_10_zile, serie_pvla: sursa.serie_pvla, motiv: '' }
}
const dataValida = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s
export function payloadReguli(f, optiuni, activa, carte) {
  if (!optiuniPvlaValide(optiuni)) return { eroare: 'Listele PVLA nu s-au încărcat.' }
  const setari = {}
  for (const k of Object.keys(optiuni.reguli)) {
    if (!optiuni.reguli[k].includes(f[k])) return { eroare: `Alege „${ETICHETE_REGULI[k]?.titlu || k}” (sau „necunoscut”).` }
    setari[k] = f[k]
  }
  const data = curat(f.montaj_echivalat_pana_la)
  if (f.montaj_echivalat_lansare === 'permis_pana_la') {
    if (!dataValida(data) || data < '2000-01-01' || data > '2100-12-31') return { eroare: 'Data limită a echivalării (AAAA-LL-ZZ) e obligatorie la „permis până la”.' }
    setari.montaj_echivalat_pana_la = data
  } else {
    if (data) return { eroare: 'Data limită se dă doar la „permis până la”.' }
    setari.montaj_echivalat_pana_la = null
  }
  if (f.toleranta_necunoscuta) setari.toleranta_lungime_pct = 'necunoscut'
  else {
    const t = numarOptional(f.toleranta, 2, 'Toleranța')
    if (t.eroare) return { eroare: t.eroare }
    if (t.valoare == null || t.valoare < 0 || t.valoare > 100) return { eroare: 'Toleranța de lungime = 0…100 % (cu cel mult 2 zecimale) sau „necunoscută”.' }
    setari.toleranta_lungime_pct = t.valoare
  }
  const motiv = curat(f.motiv)
  if (!motiv || motiv.length > 500) return { eroare: 'Motivul e obligatoriu (max. 500; rămâne în istoricul versiunilor).' }
  // ordinea cheilor = reguli_chei din BD (o singură formă a cererii, L05)
  const ordonat = Object.fromEntries(optiuni.reguli_chei.map(k => [k, setari[k]]))
  if (Object.keys(ordonat).length !== Object.keys(setari).length) return { eroare: 'Setările nu corespund listei din baza de date.' }
  return { payload: { carte: Number(carte), versiune_citita: activa ? activa.versiune : null, setari: ordonat, motiv } }
}
export function reguliIdentice(p, activa) {
  if (!activa || !p) return false
  const s = p.setari
  return s.montaj_echivalat_lansare === activa.montaj_echivalat_lansare && (s.montaj_echivalat_pana_la || null) === (activa.montaj_echivalat_pana_la || null)
    && s.pat_cerut === activa.pat_cerut && s.restante_ciorne === activa.restante_ciorne && s.anunt_10_zile === activa.anunt_10_zile && s.serie_pvla === activa.serie_pvla
    && (s.toleranta_lungime_pct === 'necunoscut' ? activa.toleranta_lungime_pct == null : activa.toleranta_lungime_pct != null && Number(activa.toleranta_lungime_pct) === s.toleranta_lungime_pct)
}

// ── PCCVI pe coloane ──
export function formularColoaneDin(k) {
  return { formular: k?.formular ?? null, semnatari: k?.semnatari ?? null, bm_cerute: k?.bm_cerute ?? null, sondaj_proiectant: k?.sondaj_proiectant || 'necunoscut',
    isc_participa: k?.isc_participa || 'necunoscut', granularitate: k?.granularitate || 'necunoscut' }
}
// listele: null = necunoscut; tablou (poate fi gol = „niciunul”) în ordinea listei din BD
export function payloadColoane(f, rand, coloane, optiuni) {
  if (!optiuniPvlaValide(optiuni)) return { eroare: 'Listele PVLA nu s-au încărcat.' }
  const lista = (v, l) => (v == null ? null : l.filter(x => v.includes(x)))
  for (const [k, l] of [['formular', optiuni.pccvi_formulare], ['semnatari', optiuni.pccvi_semnatari], ['bm_cerute', optiuni.bm]]) {
    if (f[k] != null && (!Array.isArray(f[k]) || f[k].some(x => !l.includes(x)))) return { eroare: `Valoare în afara listei la ${k}.` }
  }
  if (!optiuni.pccvi_da_nu.includes(f.sondaj_proiectant) || !optiuni.pccvi_isc.includes(f.isc_participa) || !optiuni.pccvi_granularitati.includes(f.granularitate)) {
    return { eroare: 'Alege valorile din liste („necunoscut” explicit).' }
  }
  const c = { formular: lista(f.formular, optiuni.pccvi_formulare), semnatari: lista(f.semnatari, optiuni.pccvi_semnatari), sondaj_proiectant: f.sondaj_proiectant,
    isc_participa: f.isc_participa, granularitate: f.granularitate, bm_cerute: lista(f.bm_cerute, optiuni.bm) }
  return { payload: { rand: rand.id, versiune_citita: coloane ? coloane.versiune : null, coloane: c } }
}

// ── legăturile pas → rând PCCVI: propunerea = rândurile cărții cu identificatorul din pccvi_ref al pasului ──
export function propuneriPccvi(pas, randuri, legaturi) {
  const active = new Set((legaturi || []).filter(l => l.stare === 'activa' && l.lant === pas.lant && l.faza_cod === pas.faza_cod && l.obiect === pas.obiect).map(l => l.pccvi_rand_id))
  return (randuri || []).filter(r => (pas.pccvi_ref || []).includes(r.identificator) && !active.has(r.id))
}
export function payloadLegatura(carte, pas, rand) {
  if (!pas || !rand) return { eroare: 'Alege rândul PCCVI.' }
  return { payload: { carte: Number(carte), lant: pas.lant, faza: pas.faza_cod, obiect: pas.obiect, rand: Number(rand.id ?? rand) } }
}
export function payloadRetragere(legatura, motiv) {
  const m = curat(motiv)
  if (!m || m.length > 500) return { eroare: 'Motivul retragerii e obligatoriu (max. 500).' }
  return { payload: { legatura: legatura.id, motiv: m } }
}

// ── vederea catalogului: pașii pe lanțuri, cu faza, textele cărții și legăturile ──
const cheiePas = (x) => `${x.lant}|${x.faza_cod}|${x.obiect}`
export function grupeazaCatalog({ lanturi, faze, texte, legaturi, optiuni }) {
  const fazaDupaCod = new Map((faze || []).map(f => [f.cod, f]))
  const texteDupaPas = new Map()
  for (const t of texte || []) { const k = cheiePas(t); if (!texteDupaPas.has(k)) texteDupaPas.set(k, []); texteDupaPas.get(k).push(t) }
  const ordine = optiuni?.lanturi || []
  return ordine.map(l => ({
    lant: l,
    pasi: (lanturi || []).filter(p => p.lant === l).sort((a, b) => a.ordine - b.ordine).map(p => {
      const versiuni = (texteDupaPas.get(cheiePas(p)) || []).slice().sort((a, b) => b.versiune - a.versiune)
      return { ...p, faza: fazaDupaCod.get(p.faza_cod) || null, versiuni, aprobat: versiuni.find(t => t.stare === 'aprobat') || null,
        inLucru: versiuni.find(t => t.stare === 'propus' || t.stare === 'aprobat_ctc_rte') || null,
        legaturi: (legaturi || []).filter(x => cheiePas(x) === cheiePas(p)) }
    }),
  })).filter(g => g.pasi.length)
}

// ── argumentele RPC-urilor: O SINGURĂ formă pe operație, folosită și la retrimitere (aceeași cerere pe aceeași cheie) ──
export const OPERATII = {
  reguli_noua: { rpc: 'fn_ctc_pvla_reguli_noua', args: (i, p) => ({ p_cheie: i.cheie, p_carte: p.carte, p_versiune_citita: p.versiune_citita, p_setari: p.setari, p_motiv: p.motiv }),
    succes: (d) => `✓ Regulile cărții au fost salvate (versiunea ${d?.versiune ?? '?'}).`, eticheta: (p) => 'regulile cărții' },
  text_propune: { rpc: 'fn_ctc_pvla_text_propune', args: (i, p) => ({ p_cheie: i.cheie, p_carte: p.carte, p_lant: p.lant, p_faza: p.faza, p_obiect: p.obiect, p_titlu: p.titlu,
    p_concluzie: p.concluzie, p_se_poate: p.se_poate, p_motiv: p.motiv }), succes: (d) => `✓ Textul a fost propus (versiunea ${d?.versiune ?? '?'}); urmează confirmarea RTE.`,
    eticheta: (p) => `text ${p?.faza || ''}` },
  text_decide: { rpc: 'fn_ctc_pvla_text_decide', args: (i, p) => ({ p_cheie: i.cheie, p_text: p.text, p_stare_citita: p.stare_citita, p_pas: p.pas, p_motiv: p.motiv }),
    succes: (d) => `✓ Textul e acum: ${eticheta(ETICHETE_STARE_TEXT, d?.stare)}.`, eticheta: (p) => `decizie pe text (${p?.pas || ''})` },
  pccvi_leaga: { rpc: 'fn_ctc_pvla_pccvi_leaga', args: (i, p) => ({ p_cheie: i.cheie, p_carte: p.carte, p_lant: p.lant, p_faza: p.faza, p_obiect: p.obiect, p_rand: p.rand }),
    succes: () => '✓ Legătura cu rândul PCCVI a fost confirmată.', eticheta: (p) => `legătura ${p?.faza || ''}` },
  pccvi_retrage: { rpc: 'fn_ctc_pvla_pccvi_retrage', args: (i, p) => ({ p_cheie: i.cheie, p_legatura: p.legatura, p_motiv: p.motiv }),
    succes: () => '✓ Legătura a fost retrasă.', eticheta: () => 'retragerea unei legături' },
  pccvi_preia_model: { rpc: 'fn_ctc_pvla_pccvi_preia_model', args: (i, p) => ({ p_cheie: i.cheie, p_carte: p.carte }),
    succes: (d) => `✓ Modelul PCCVI: ${d?.inserate ?? '?'} rânduri noi (extrase, de confirmat în „Schelet carte”), ${d?.existente ?? '?'} existau deja (neatinse).`,
    eticheta: () => 'preluarea modelului PCCVI' },
  pccvi_coloane: { rpc: 'fn_ctc_pccvi_coloane_salveaza', args: (i, p) => ({ p_cheie: i.cheie, p_rand: p.rand, p_versiune_citita: p.versiune_citita, p_coloane: p.coloane }),
    succes: (d) => `✓ Coloanele rândului PCCVI au fost salvate (versiunea ${d?.versiune ?? '?'}); confirmarea PCCVI a cărții trebuie refăcută.`, eticheta: () => 'coloanele unui rând PCCVI' },
}
export const argumenteOperatie = (i) => OPERATII[i.operatie].args(i, i.payload)
// cine retrimite IDENTIC o intenție rămasă de lămurit: dreptul ACELEI operații, cu rolurile calculate de server pe carte. Deciziile D12 (text_decide) le au
// RTE-ul / MP-ul / CTC-ul titular și fără scrierea generică în CTC; restul cer scrierea CTC (poateScrie = scriere + proiect + configurație). Serverul
// reverifică oricum (L19); ascunderea greșită ar lăsa intenția doar „de lămurit” (L05).
export function poateRetrimite(operatie, { poateScrie, roluri, cont } = {}) {
  if (!cont || !OPERATII[operatie] || roluri?.proiect !== true) return false
  if (operatie === 'text_decide') return roluri.rte === true || roluri.mp === true || roluri.ctc === true
  return poateScrie === true
}
export const deciziePvla = decizieSudare
// jurnalul serverului (ctc_pvla_intentii.rezultat jsonb) → forma registrului comun (rezultat_id = id-ul scris, dacă există)
export const jurnalNormalizat = (randuri) => (randuri || []).map(r => ({ cheie: r.cheie, operatie: r.operatie, creat_la: r.creat_la,
  rezultat_id: r.rezultat == null ? null : (r.rezultat.id ?? r.rezultat.rand_id ?? 'ok') }))
export function mesajRefuzPvla(error) {
  const cod = String(error?.code || '')
  if (cod === '42501') return error?.message?.includes('D12') ? error.message : 'Nu ai dreptul pentru această acțiune (modulul CTC, proiectul cărții sau rolul cerut: CTC / RTE / MP).'
  if (cod === '40001') return 'Datele s-au schimbat între timp (alt utilizator): formularul s-a închis și catalogul s-a recitit; reia acțiunea pe starea nouă, dacă mai e cazul.'
  if (cod === '23505') return error?.message || 'Există deja o înregistrare la fel (identică sau în lucru).'
  return error?.message || 'Serverul a refuzat scrierea.'
}
