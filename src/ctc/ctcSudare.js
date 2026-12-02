// ctcSudare.js — logica PURĂ a filelor „🔥 WPS și sudori” și „✍️ Semnatari” (CTC S9a, migrarea 20270126a; contractul: docs/ctc/S9A_WPS_SUDORI.md).
// Fără React și fără Supabase direct: testată cu vitest (ctcSudare.test.js); fluxul acțiunilor stă în ctcSudareControler.js.
//   * listele vin DOAR din BD (fn_ctc_sudare_optiuni): forma minimă se verifică, nu se inventează valori (L19);
//   * numerele se citesc cu helper-ul EXISTENT parseNumar (separatori RO / EN) și se refuză zecimalele în plus (coloanele numeric(6,2) / (7,1) — L17);
//   * verificarea (trecut / neconcordanta / necunoscut) o calculează SERVERUL (fn_ctc_sudori_verificare); aici doar se grupează și se etichetează;
//   * L05: argumentele RPC-urilor au O SINGURĂ formă (aceeași la retrimitere); decizia după un apel = decizieSudare (ca în registrul S0b + 40001).
import { parseNumar, areMaxZecimale } from '../izoDocumenteLogica.js'
import { decizieIntentie, ETICHETE_ROL } from './ctcRegistru.js'

export const PREFIX_SUDARE = 'ctc_sudare_intentie:'
// domeniul intențiilor locale: datele firmei (proceduri, poansoane, domenii) n-au carte → 0; execuțiile / sudorii → cartea
export const DOMENIU_FIRMA = 0

export function optiuniSudareValide(o) {
  if (!o || typeof o !== 'object') return false
  const lista = (x) => Array.isArray(x) && x.length > 0 && x.every(v => typeof v === 'string')
  if (!lista(o.tipuri_procedura) || !lista(o.procedee) || !lista(o.material_grupe) || !lista(o.pozitii) || !lista(o.tip_imbinare) || !lista(o.roluri)) return false
  if (!lista(o.roluri_rubrica) || !lista(o.roluri_fara_sursa) || !o.roluri_hr || typeof o.roluri_hr !== 'object') return false
  if (typeof o.poanson_re !== 'string' || !Number.isInteger(o.remediere_max)) return false
  return true
}

// separatoarele celulei de poanson, pentru textul de ajutor: citite din listele BD (fn_ctc_sudare_optiuni().poanson_separatori — aceeași valoare pe care
// o folosește desfacerea din server, L19; „;” intră de la 20270127a). Forma acceptată: o clasă de caractere „[...]+” cu caractere simple și [:space:];
// orice altă formă (lipsă, escape, alte clase POSIX) = null, iar ecranul nu inventează lista.
export function separatoarePoanson(optiuni) {
  const re = optiuni?.poanson_separatori
  if (typeof re !== 'string') return null
  const m = /^\[((?:\[:[a-z]+:\]|[^\]\\[])+)\]\+$/.exec(re)
  if (!m) return null
  const rez = []
  for (const t of m[1].match(/\[:[a-z]+:\]|[^]/gu)) {
    if (t === '[:space:]') rez.push('spațiu')
    else if (t.length > 1) return null
    else rez.push(`„${t}”`)
  }
  return rez
}
export function textSeparatoarePoanson(optiuni) {
  const s = separatoarePoanson(optiuni)
  if (!s?.length) return 'separatoarele din server'
  return s.length === 1 ? s[0] : `${s.slice(0, -1).join(', ')} și ${s[s.length - 1]}`
}

export const ETICHETE_REZULTAT = { trecut: 'trecut', neconcordanta: 'neconcordanță', necunoscut: 'necunoscut' }
export const CULOARE_REZULTAT = { trecut: 'green', neconcordanta: 'red', necunoscut: 'yellow' }
export const ETICHETE_CRITERIU = { procedura: 'procedura', autorizatie: 'autorizația', valabilitate: 'valabilitatea', proces: 'procesul', grosime: 'grosimea', diametru: 'diametrul' }
export const ORDINE_CRITERII = ['procedura', 'autorizatie', 'valabilitate', 'proces', 'grosime', 'diametru']
// motivele întoarse de server (o etichetă pe motiv; un motiv nou apare brut, nu se pierde)
export const ETICHETE_MOTIV = {
  criteriu_lipsa: 'criteriul lipsește din răspunsul serverului',
  procedura_lipsa: 'nicio procedură aleasă', procedura_retrasa: 'procedura e retrasă', data_executie_lipsa: 'data execuției lipsește',
  procedura_emisa_dupa: 'procedura e emisă după execuție', procedura_fara_expirare: 'procedură fără expirare', procedura_valabilitate_lipsa: 'valabilitatea procedurii lipsește',
  procedura_expirata: 'procedura era expirată', procedura_emitere_lipsa: 'emiterea procedurii lipsește', procedura_valabila: 'procedura era valabilă',
  fara_sudori: 'execuția nu are sudori', autorizatie_lipsa: 'autorizația nu e aleasă', autorizatie_stearsa: 'autorizația e ștearsă',
  autorizatie_alt_tip: 'autorizația nu e de sudor', autorizatie_alt_titular: 'autorizația e a altei persoane', autorizatie_a_titularului: 'autorizația sudorului',
  emitere_lipsa: 'data emiterii autorizației lipsește', emisa_dupa_executie: 'autorizația e emisă după execuție', fara_expirare: 'autorizație fără expirare',
  expirare_lipsa: 'data expirării lipsește', expirata_la_executie: 'autorizația era expirată', valabila_la_executie: 'autorizația era valabilă',
  proces_executie_lipsa: 'procesul execuției lipsește', domeniu_neconfirmat: 'domeniul autorizației nu e confirmat de CTC', proces_acoperit: 'procesul e acoperit',
  proces_neacoperit: 'procesul NU e acoperit', grosime_executie_lipsa: 'grosimea execuției lipsește', grosime_acoperita: 'grosimea e acoperită',
  grosime_neacoperita: 'grosimea NU e acoperită', diametru_executie_lipsa: 'diametrul execuției lipsește', diametru_acoperit: 'diametrul e acoperit',
  diametru_neacoperit: 'diametrul NU e acoperit',
  // semnatari
  semnatar_titular: 'semnatarul e titularul', semneaza_altcineva: 'semnează altcineva decât titularul', fara_titular_la_data: 'niciun titular la data semnării',
  perioada_nesigura: 'perioada titularului e nesigură (date lipsă în HR)', semnatar_extern: 'semnatar extern (fără identitate în ERP)', rol_fara_sursa_in_erp: 'rolul nu are sursă în ERP',
}
export const etichetaMotiv = (m) => ETICHETE_MOTIV[m] || m || '—'
export const ETICHETE_SURSA = { hr_decizie: 'decizie HR', rubrica_ctc: 'rubrica Responsabili CTC', fara_sursa: 'fără sursă în ERP' }
export const ETICHETE_STARE_PROPUNERE = { gasit: 'găsit', ambiguu: 'ambiguu', cod_necunoscut: 'cod necunoscut', fara_data: 'fără dată' }
export const etichetaRolS9a = (r) => ETICHETE_ROL[r] || r
export const etichetaRemediere = (n) => (Number(n) === 0 ? 'inițială' : Number(n) === 1 ? 'R' : `R${n}`)

// verificarea, grupată pe execuție (rândurile vin ordonate de server); rezultatul execuției = cel mai rău dintre sudori
const RANG = { neconcordanta: 2, necunoscut: 1, trecut: 0 }
export function grupeazaVerificare(randuri) {
  const m = new Map()
  for (const r of randuri || []) {
    if (!m.has(r.executie_id)) m.set(r.executie_id, { executie_id: r.executie_id, sudura_id: r.sudura_id, tronson_id: r.tronson_id, nr: r.nr, sufix: r.sufix,
      remediere: r.remediere, data_executie: r.data_executie, sudori: [], rezultat: 'trecut' })
    const g = m.get(r.executie_id)
    // rezultatul AFIȘAT al rândului = cel mai rău dintre al serverului (necunoscut dacă nu e unul din cele trei) și al criteriilor (un criteriu lipsă /
    // incomplet = necunoscut): un răspuns incomplet nu apare „trecut” nici în insigne, nici în rezumat (review ecran r2)
    const rez = rezultatEfectiv(r)
    g.sudori.push({ ...r, rezultat: rez, rezultat_server: r.rezultat })
    if (RANG[rez] > RANG[g.rezultat]) g.rezultat = rez
  }
  return [...m.values()]
}
export function rezumatVerificare(grupe) {
  const r = { executii: 0, trecut: 0, neconcordanta: 0, necunoscut: 0 }
  for (const g of grupe || []) { r.executii++; r[g.rezultat] = (r[g.rezultat] || 0) + 1 }
  return r
}
// criteriile unui rând, în ordinea fixă: [criteriu, rezultat, motiv]
// TOATE cele șase criterii, în ordinea fixă: un criteriu lipsă sau cu altă formă din răspunsul serverului = „necunoscut / criteriu_lipsa” (nu se ascunde și
// nu se socotește trecut — review ecran r1)
const REZULTATE = ['trecut', 'neconcordanta', 'necunoscut']
export function criterii(verificari) {
  return ORDINE_CRITERII.map(k => {
    const v = verificari?.[k]
    return Array.isArray(v) && v.length === 2 && REZULTATE.includes(v[0]) && typeof v[1] === 'string' && v[1].trim() !== ''
      ? [k, v[0], v[1]] : [k, 'necunoscut', 'criteriu_lipsa']
  })
}
// „toate criteriile trecute” doar când TOATE cele șase sunt prezente și trecute
export const toateTrecute = (verificari) => criterii(verificari).every(([, r]) => r === 'trecut')
// rezultatul unui rând de verificare, pentru afișare: cel mai rău dintre al serverului și al celor șase criterii validate (nimic „trecut” din date incomplete)
export function rezultatEfectiv(rand) {
  const server = REZULTATE.includes(rand?.rezultat) ? rand.rezultat : 'necunoscut'
  return criterii(rand?.verificari).reduce((rau, [, r]) => (RANG[r] > RANG[rau] ? r : rau), server)
}
export const codSudura = (s) => `${s?.nr ?? '?'}${s?.sufix || ''}`

// ── numerele (L17: helper-ul existent; gol = NULL; text nenumeric / zecimale în plus = eroare, nu rotunjire) ──
export function numarOptional(text, zecimale, eticheta) {
  const v = parseNumar(text)
  if (v === null) return { valoare: null }
  if (!Number.isFinite(v) || v <= 0) return { eroare: `${eticheta}: număr pozitiv (sau gol = necunoscut)` }
  if (!areMaxZecimale(v, zecimale)) return { eroare: `${eticheta}: cel mult ${zecimale} zecimale` }
  return { valoare: v }
}
function interval(minText, maxText, zecimale, eticheta) {
  const a = numarOptional(minText, zecimale, eticheta + ' minim'), b = numarOptional(maxText, zecimale, eticheta + ' maxim')
  if (a.eroare || b.eroare) return { eroare: a.eroare || b.eroare }
  if (a.valoare != null && b.valoare != null && a.valoare > b.valoare) return { eroare: `${eticheta}: minimul e peste maxim` }
  return { min: a.valoare, max: b.valoare }
}
const listaSauNull = (x) => (Array.isArray(x) && x.length ? [...new Set(x)].sort() : null)
const dataValida = (s) => s == null || s === '' || (/^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')))

// formularele → payload-ul intenției (sau eroarea de afișat); serverul verifică oricum totul
export function payloadProcedura(f, optiuni) {
  if (!optiuni?.tipuri_procedura?.includes(f?.tip)) return { eroare: 'Alege tipul (WPS / WPQR).' }
  const numar = String(f.numar ?? '').trim()
  if (!numar || numar.length > 60) return { eroare: 'Numărul e obligatoriu (max. 60).' }
  if (String(f.revizie ?? '').trim().length > 20) return { eroare: 'Revizia are cel mult 20 de caractere.' }
  if (!dataValida(f.data_emitere) || !dataValida(f.valabil_pana)) return { eroare: 'Datele au forma AAAA-LL-ZZ.' }
  if (f.fara_expirare && f.valabil_pana) return { eroare: '„Fără expirare” exclude data de valabilitate.' }
  const g = interval(f.grosime_min, f.grosime_max, 2, 'Grosimea'); if (g.eroare) return { eroare: g.eroare }
  const d = interval(f.diametru_min, f.diametru_max, 1, 'Diametrul'); if (d.eroare) return { eroare: d.eroare }
  if (f.tip !== 'wps' && (f.wpqr || []).length) return { eroare: 'Doar un WPS se sprijină pe WPQR-uri.' }
  return { payload: { tip: f.tip, numar, revizie: String(f.revizie ?? '').trim(), data_emitere: f.data_emitere || null, valabil_pana: f.valabil_pana || null,
    fara_expirare: !!f.fara_expirare, procedee: listaSauNull(f.procedee), material_grupe: listaSauNull(f.material_grupe), grosime_min: g.min, grosime_max: g.max,
    diametru_min: d.min, diametru_max: d.max, pozitii: listaSauNull(f.pozitii), tip_imbinare: listaSauNull(f.tip_imbinare),
    wpqr: f.tip === 'wps' && (f.wpqr || []).length ? [...new Set(f.wpqr.map(Number))].sort((a, b) => a - b) : null,
    observatii: String(f.observatii ?? '').trim() || null } }
}
export function payloadPoanson(f, optiuni) {
  const cod = String(f?.cod ?? '').trim().toUpperCase()
  if (!cod || !new RegExp(optiuni?.poanson_re || '^$').test(cod)) return { eroare: 'Codul: litere / cifre / „.” / „-”, cel mult 20, fără spații.' }
  const [tip, id] = String(f.titular || '').split(':')
  if (!['e', 'x'].includes(tip) || !Number.isInteger(Number(id)) || Number(id) <= 0) return { eroare: 'Alege titularul.' }
  if (!f.de_la || !dataValida(f.de_la) || !dataValida(f.pana_la)) return { eroare: 'Data de început e obligatorie (AAAA-LL-ZZ).' }
  if (f.pana_la && f.pana_la < f.de_la) return { eroare: 'Sfârșitul e înaintea începutului.' }
  return { payload: { cod, employee: tip === 'e' ? Number(id) : null, extern: tip === 'x' ? Number(id) : null, de_la: f.de_la, pana_la: f.pana_la || null } }
}
export function payloadDomeniu(f, versiuneCurenta) {
  const g = interval(f?.grosime_min, f?.grosime_max, 2, 'Grosimea'); if (g.eroare) return { eroare: g.eroare }
  const d = interval(f?.diametru_min, f?.diametru_max, 1, 'Diametrul'); if (d.eroare) return { eroare: d.eroare }
  const motiv = String(f?.motiv ?? '').trim()
  if (versiuneCurenta != null && !motiv) return { eroare: 'O corectură cere motivul.' }
  if (motiv.length > 500) return { eroare: 'Motivul are peste 500 de caractere.' }
  return { payload: { autorizatie: Number(f.autorizatie), procedee: listaSauNull(f.procedee), grosime_min: g.min, grosime_max: g.max, diametru_min: d.min, diametru_max: d.max,
    versiune: versiuneCurenta ?? null, motiv: versiuneCurenta != null ? motiv : null, observatii: String(f?.observatii ?? '').trim() || null } }
}
export function payloadExecutie(f, optiuni, existenta) {
  const rem = Number(f?.remediere)
  if (!Number.isInteger(rem) || rem < 0 || rem > (optiuni?.remediere_max ?? 9)) return { eroare: 'Remedierea: 0 (inițiala) … 9.' }
  if (!dataValida(f.data)) return { eroare: 'Data are forma AAAA-LL-ZZ (sau gol = necunoscută).' }
  const gr = numarOptional(f.grosime, 2, 'Grosimea'); if (gr.eroare) return { eroare: gr.eroare }
  const di = numarOptional(f.diametru, 1, 'Diametrul'); if (di.eroare) return { eroare: di.eroare }
  const motiv = String(f.motiv ?? '').trim()
  if (existenta && !motiv) return { eroare: 'O corectură cere motivul.' }
  if (motiv.length > 500) return { eroare: 'Motivul are peste 500 de caractere.' }
  return { payload: { sudura: Number(f.sudura), remediere: rem, data: f.data || null, procedura: f.procedura ? Number(f.procedura) : null, procedee: listaSauNull(f.procedee),
    grosime: gr.valoare, diametru: di.valoare, observatii: String(f.observatii ?? '').trim() || null,
    // corectura = CAS pe execuția CITITĂ (id) și pe versiunea ei: o execuție retrasă și recreată nu primește corectura celei vechi
    executie: existenta ? existenta.id : null, versiune: existenta ? existenta.versiune : null, motiv: existenta ? motiv : null } }
}
export function payloadSudor(f) {
  const [tip, id] = String(f?.titular || '').split(':')
  if (!['e', 'x'].includes(tip) || !(Number(id) > 0)) return { eroare: 'Alege sudorul.' }
  return { payload: { executie: Number(f.executie), employee: tip === 'e' ? Number(id) : null, extern: tip === 'x' ? Number(id) : null,
    autorizatie: f.autorizatie ? Number(f.autorizatie) : null, poanson: f.poanson ? Number(f.poanson) : null } }
}
export function valideazaMotiv(motiv, max = 500) {
  const m = String(motiv ?? '').trim()
  if (!m) return 'Motivul e obligatoriu.'
  if (m.length > max) return `Motivul are peste ${max} de caractere.`
  return null
}

// ── argumentele RPC-urilor: O SINGURĂ formă pe operație, folosită și la retrimitere (aceeași cerere pe aceeași cheie) ──
export const OPERATII = {
  procedura_adauga: { rpc: 'fn_ctc_procedura_adauga', domeniu: 'firma', args: (i, p) => ({ p_cheie: i.cheie, p_tip: p.tip, p_numar: p.numar, p_revizie: p.revizie,
    p_data_emitere: p.data_emitere, p_valabil_pana: p.valabil_pana, p_fara_expirare: p.fara_expirare, p_procedee: p.procedee, p_material_grupe: p.material_grupe,
    p_grosime_min: p.grosime_min, p_grosime_max: p.grosime_max, p_diametru_min: p.diametru_min, p_diametru_max: p.diametru_max, p_pozitii: p.pozitii,
    p_tip_imbinare: p.tip_imbinare, p_wpqr: p.wpqr, p_observatii: p.observatii }), succes: () => '✓ Procedura a fost adăugată.' },
  procedura_retrage: { rpc: 'fn_ctc_procedura_retrage', domeniu: 'firma', args: (i, p) => ({ p_cheie: i.cheie, p_procedura: p.procedura, p_motiv: p.motiv }), succes: () => '✓ Procedura a fost retrasă.' },
  poanson_adauga: { rpc: 'fn_ctc_poanson_adauga', domeniu: 'firma', args: (i, p) => ({ p_cheie: i.cheie, p_cod: p.cod, p_employee: p.employee, p_extern: p.extern,
    p_de_la: p.de_la, p_pana_la: p.pana_la }), succes: (d) => `✓ Poansonul ${d?.cod || ''} a fost adăugat.` },
  poanson_inchide: { rpc: 'fn_ctc_poanson_inchide', domeniu: 'firma', args: (i, p) => ({ p_cheie: i.cheie, p_poanson: p.poanson, p_pana_la: p.pana_la,
    p_pana_la_citit: p.pana_la_citit }), succes: () => '✓ Perioada poansonului a fost închisă.' },
  poanson_retrage: { rpc: 'fn_ctc_poanson_retrage', domeniu: 'firma', args: (i, p) => ({ p_cheie: i.cheie, p_poanson: p.poanson, p_motiv: p.motiv }), succes: () => '✓ Poansonul a fost retras.' },
  domeniu_confirma: { rpc: 'fn_ctc_domeniu_confirma', domeniu: 'firma', args: (i, p) => ({ p_cheie: i.cheie, p_autorizatie: p.autorizatie, p_procedee: p.procedee,
    p_grosime_min: p.grosime_min, p_grosime_max: p.grosime_max, p_diametru_min: p.diametru_min, p_diametru_max: p.diametru_max, p_versiune_curenta: p.versiune,
    p_motiv: p.motiv, p_observatii: p.observatii }), succes: (d) => `✓ Domeniul autorizației a fost confirmat (versiunea ${d?.versiune ?? '?'}).` },
  executie_salveaza: { rpc: 'fn_ctc_executie_salveaza', domeniu: 'carte', args: (i, p) => ({ p_cheie: i.cheie, p_sudura: p.sudura, p_remediere: p.remediere, p_data: p.data,
    p_procedura: p.procedura, p_procedee: p.procedee, p_grosime: p.grosime, p_diametru: p.diametru, p_observatii: p.observatii, p_executie: p.executie, p_versiune: p.versiune, p_motiv: p.motiv }),
    succes: (d) => `✓ Execuția a fost salvată (versiunea ${d?.versiune ?? '?'}).` },
  executie_retrage: { rpc: 'fn_ctc_executie_retrage', domeniu: 'carte', args: (i, p) => ({ p_cheie: i.cheie, p_executie: p.executie, p_motiv: p.motiv }), succes: () => '✓ Execuția a fost retrasă.' },
  sudor_adauga: { rpc: 'fn_ctc_sudor_adauga', domeniu: 'carte', args: (i, p) => ({ p_cheie: i.cheie, p_executie: p.executie, p_employee: p.employee, p_extern: p.extern,
    p_autorizatie: p.autorizatie, p_poanson: p.poanson }), succes: () => '✓ Sudorul a fost adăugat.' },
  sudor_retrage: { rpc: 'fn_ctc_sudor_retrage', domeniu: 'carte', args: (i, p) => ({ p_cheie: i.cheie, p_sudor: p.sudor, p_motiv: p.motiv }), succes: () => '✓ Sudorul a fost retras.' },
}
export const argumenteOperatie = (i) => OPERATII[i.operatie].args(i, i.payload)

// L05: ca registrul S0b (decizieIntentie) + CAS-ul S9a: 40001 dovedit (HTTP 4xx) = tranzacția anulată, nimic revendicat → refuz (o corectură = cerere nouă)
export function decizieSudare(error, opts = {}) {
  if (error && String(error.code) === '40001') {
    const s = Number(error.status)
    return Number.isInteger(s) && s >= 400 && s < 500 && s !== 408 ? { actiune: 'scoate', tip: 'refuz' } : { actiune: 'pastreaza', tip: 'necunoscut' }
  }
  return decizieIntentie(error, opts)
}
export function mesajRefuzSudare(error) {
  const cod = String(error?.code || '')
  if (cod === '42501') return 'Nu ai dreptul de scriere în modulul CTC (sau proiectul nu e permis contului / obiectul nu există).'
  if (cod === '40001') return 'Datele s-au schimbat între timp (alt utilizator): reîncarcă și reia, dacă mai e cazul.'
  if (cod === '23505') return error?.message || 'Există deja o înregistrare vie cu aceeași cheie (cod / persoană / procedură).'
  return error?.message || 'Serverul a refuzat scrierea.'
}
