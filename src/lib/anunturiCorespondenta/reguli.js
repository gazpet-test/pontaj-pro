// Clasificare pe reguli (spec §9.2) + semnele de „document despre o persoană” (spec §9.4).
import { normalizeaza, normalizeazaNume } from './normalizare.js'

export const VERSIUNE_REGULI = 'r1'

// Ordinea = prioritatea la egalitate de scor.
export const TIPURI = [
  'ordin_sistare', 'ordin_reluare', 'ordin_incepere', 'predare_amplasament', 'convocare_receptie',
  'notificare_penalitati', 'garantie', 'factura',
  'nota_constatare', 'act_aditional', // adăugate la decizia owner-ului din 10.12.2026: se anunță și ele
  'adresa_cu_termen', 'rutina', 'altul',
]
// Tipurile „tari”: când oricare are scor, `adresa_cu_termen` nu se mai dă.
const TIPURI_TARI = TIPURI.slice(0, TIPURI.indexOf('adresa_cu_termen'))
export const TIPURI_ANUNTABILE = TIPURI.slice(0, TIPURI.indexOf('rutina'))
export const TIPURI_CU_SUMA = ['notificare_penalitati', 'garantie', 'factura']

// Expresia de termen: folosită și la extragerea termenului (campuri.js).
export const EXPR_TERMEN = /(?:pana la(?: data de)?|in termen de|cel tarziu(?: la)?)/
const DATA_SAU_ZILE = /(?:\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2} (?:ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie) \d{4}|\d{1,3} (?:de )?zile)/
const ADRESA_CU_TERMEN = new RegExp(EXPR_TERMEN.source + '.{0,40}?' + DATA_SAU_ZILE.source)

const EXPRESII = {
  ordin_sistare: [/ordin(?:ul)? (?:administrativ )?de sistare/, /sistarea (?:executiei|lucrarilor)/],
  ordin_reluare: [/ordin(?:ul)? (?:administrativ )?de reluare/, /reluarea (?:executiei|lucrarilor)/],
  ordin_incepere: [/ordin(?:ul)? (?:administrativ )?de incepere/],
  predare_amplasament: [/proces[- ]verbal de predare[- ]primire (?:a )?amplasament/, /predare(?:a)? (?:a )?amplasament/],
  notificare_penalitati: [/penalitati/, /daune[- ]interese/, /notificare(?: de)? intarziere/],
  garantie: [/garanti(?:e|a) de buna executie/, /scrisoare de garantie/, /polita de garantie/],
  factura: [/factura (?:fiscala|nr|seria)/],
  nota_constatare: [/nota de constatare/],
  // actul adițional la o poliță de asigurare e hârtie de asigurator, nu act la contractul de lucrări
  // (și cu număr în orice formă uzuală: „nr. 2”, „nr. 2/2026”, „nr 2 2026” din numele de fișier, „6 din 25.11.2026”)
  act_aditional: [/act(?:ul)? aditional(?!(?: nr\.?)?(?: ?(?:din )?[\d./-]+){0,3} la polit)/],
  adresa_cu_termen: [ADRESA_CU_TERMEN],
  rutina: [/raport (?:zilnic|saptamanal|lunar)/, /jurnal(?:e)? de santier/, /situati(?:e|i) de lucrari/, /centralizator/, /minuta/],
}

const GREUTATE = { text: 3, nume: 2, subiect: 1 }
const RANDURI_TEXT = 40

// „convocare” și „recepție” în același rând sau în rânduri vecine.
const RECEPTIE = /recepti(?:e|a|ei)(?![a-z])/ // și formele articulate: recepția, recepției
function areConvocareReceptie(t) {
  const r = t.split('\n')
  for (let i = 0; i < r.length; i++) {
    if (!/convoca(?:re|tor)/.test(r[i])) continue
    if (RECEPTIE.test(r[i]) || RECEPTIE.test(r[i - 1] || '') || RECEPTIE.test(r[i + 1] || '')) return true
  }
  return false
}

function potriveste(tip, t, sursa) {
  if (tip === 'convocare_receptie') return areConvocareReceptie(t)
  if (tip === 'factura' && sursa === 'nume') return false // numele fișierului singur nu ajunge
  return (EXPRESII[tip] || []).some(rx => rx.test(t))
}

/** Tipul sugerat de numele fișierului (pentru alegerea documentului principal), sau null. */
export function tipDinNume(numeFisier) {
  const n = normalizeazaNume(numeFisier)
  for (const tip of TIPURI_ANUNTABILE) {
    if (tip === 'adresa_cu_termen') continue
    if (tip === 'convocare_receptie' ? areConvocareReceptie(n) : EXPRESII[tip].some(rx => rx.test(n))) return tip
  }
  return null
}

/**
 * @returns {{ tip: string, dovezi: {tip: string, sursa: 'text'|'nume'|'subiect'}[] }}
 */
export function clasificaReguli(subiect, numeFisier, text) {
  const surse = {
    // rândurile goale se păstrează: și la limita de 40, și la „rânduri vecine” (convocare / recepție)
    text: normalizeaza(text).split('\n').slice(0, RANDURI_TEXT).join('\n'),
    nume: normalizeazaNume(numeFisier),
    subiect: normalizeaza(subiect).replace(/\n/g, ' '),
  }
  const scor = {}
  const dovezi = []
  for (const tip of TIPURI) {
    if (tip === 'altul') continue
    for (const sursa of ['text', 'nume', 'subiect']) {
      if (potriveste(tip, surse[sursa], sursa)) { scor[tip] = (scor[tip] || 0) + GREUTATE[sursa]; dovezi.push({ tip, sursa }) }
    }
  }
  // adresa_cu_termen doar când niciun tip „tare” (primele 8) nu are scor
  if (TIPURI_TARI.some(t => scor[t])) delete scor.adresa_cu_termen
  // rutina bate adresa_cu_termen doar dacă expresia de rutină e în subiect sau în numele fișierului
  if (scor.rutina && scor.adresa_cu_termen) {
    const rutinaTare = dovezi.some(d => d.tip === 'rutina' && d.sursa !== 'text')
    if (rutinaTare) delete scor.adresa_cu_termen; else delete scor.rutina
  }
  let tip = 'altul'
  let max = 0
  for (const t of TIPURI) if ((scor[t] || 0) > max) { max = scor[t]; tip = t } // strict „>”: la egalitate rămâne prioritatea
  return { tip, dovezi: dovezi.filter(d => scor[d.tip]) }
}

// ── §9.4: documentul este despre o persoană? ──
const SEMNE = [
  ['hr_cv', /curriculum vitae|(?:^|[^a-z0-9])cv(?:$|[^a-z0-9])/],
  ['hr_contract_munca', /contract individual de munca/],
  ['hr_decizie', /decizie de (?:incetare|suspendare|sanctionare)/],
  ['hr_concediu_medical', /concediu medical/],
  ['hr_adeverinta', /adeverinta de (?:salariat|venit)/],
  ['hr_stat_plata', /stat de plata/],
  ['hr_fisa_postului', /fisa postului/],
  ['pers_cnp_forma', /(?:^|\D)[1-8]\d{12}(?:\D|$)/],
  ['pers_cnp', /(?:^|[^a-z0-9])cnp(?:$|[^a-z0-9])/],
  ['pers_domiciliu', /domiciliat|cu domiciliul/],
  ['pers_act_identitate', /carte de identitate|(?:^|[^a-z0-9])ci seria(?:$|[^a-z0-9])/],
  ['pers_persoana_fizica', /persoana fizica/],
  ['pers_subsemnatul', /subsemnat(?:ul|a)/],
]

/** Lista semnelor găsite (goală = curat). Orice semn → apelantul dă `neclar`, fără text propus. */
export function semneSensibile(subiect, numeFisier, text) {
  const t = [normalizeaza(subiect), normalizeazaNume(numeFisier), normalizeaza(text)].join('\n')
  return SEMNE.filter(([, rx]) => rx.test(t)).map(([cod]) => cod)
}
