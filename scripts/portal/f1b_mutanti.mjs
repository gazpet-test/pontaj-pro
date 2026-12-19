// Mutanți pe gărzile ecranelor F1b (portal angajat): fiecare mutant schimbă EXACT un loc (textul trebuie să apară o singură dată),
// rulează testele (src/concediiF1b.test.js + src/tabConcediiSecurizare.test.js) și TREBUIE să le facă să pice; după fiecare mutant
// fișierul se restaurează octet cu octet (verificat). Mutanții marcați „contract” rulează proba scripts/portal/test_f1b_contract.mjs (PGlite).
//   node scripts/portal/f1b_mutanti.mjs            Ieșire: 0 = toți prinși; 1 = cel puțin unul supraviețuiește / restaurare eșuată
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const TESTE = ['src/concediiF1b.test.js', 'src/tabConcediiSecurizare.test.js']
const M = [
  // registrul intenției / clasificarea (L04 / L05)
  ['src/portal/portalLogica.js', "if (st === 401 || st === 403) return 'necunoscut'", "if (st === 401) return 'necunoscut'", '403 tratat ca refuz cert'],
  ['src/portal/portalLogica.js', "if (c === 'ok') return res.data && typeof res.data === 'object' && Number.isInteger(res.data.id) ? 'gata' : 'pastreaza'", "if (c === 'ok') return 'gata'", 'ok fără rândul întors = gata'],
  ['src/portal/portalLogica.js', "'PORTAL_CONCEDIU_SUPRAPUNERE', 'PORTAL_CONCEDIU_DATE_LIPSA', 'PORTAL_CHEIE_FOLOSITA']", "'PORTAL_CONCEDIU_SUPRAPUNERE', 'PORTAL_CONCEDIU_DATE_LIPSA', 'PORTAL_CHEIE_FOLOSITA', 'PORTAL_RUTA_INVALIDA']", 'ruta invalidă închide intenția'],
  ['src/portal/portalLogica.js', 'return storage.getItem(cheieRegistru(uid, formular)) === val', 'return true', 'scrierea registrului fără recitire'],
  ['src/portal/portalLogica.js', "? { stare: 'retrimite', intentie: existenta } : { stare: 'blocat', intentie: existenta }", "? { stare: 'retrimite', intentie: existenta } : { stare: 'noua', intentie: { cheie: cheieNoua(), continut } }", 'alt conținut peste o intenție deschisă = cheie nouă'],
  ['src/portal/portalLogica.js', "if (st === 429 && cod !== 'PORTAL_OBS_LIMITA_ZI') return 'necunoscut'", '', '429 fără codul nostru = refuz'],
  ['src/portal/portalLogica.js', 'if (!Number.isInteger(st) || st < 400 || st >= 500 || st === 408) return', 'if (!Number.isInteger(st) || st < 400 || st >= 500) return', '408 = refuz'],
  // paginarea (L23)
  ['src/portal/portalLogica.js', 'if (res.data.length === 0) return tot', 'if (res.data.length < pas) { tot.push(...res.data); return tot }', 'oprire la pagina incompletă'],
  ['src/portal/portalLogica.js', 'if (res?.error) throw res.error', 'if (res?.error) return tot', 'eroare = listă parțială'],
  // zile / validări (L17)
  ['src/portal/portalLogica.js', "new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest',", "new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC',", 'ziua în UTC'],
  ['src/portal/portalLogica.js', 'return { min: adaugaZile(azi, -(OBS_ZILE - 1)), max: azi }', 'return { min: adaugaZile(azi, -OBS_ZILE), max: azi }', 'fereastra de 63 de zile'],
  ['src/portal/portalLogica.js', "if (anDin(start) !== anDin(sfarsit)) return 'PORTAL_CONCEDIU_PESTE_ANI'", '', 'perioadă peste ani acceptată'],
  ['src/portal/portalLogica.js', 'if (n < 1 || n > OBS_MAX ||', 'if (n < 1 || t.length > OBS_MAX ||'.replace('t.length', 'c.length'), 'lungime în unități UTF-16'],
  ['src/portal/portalLogica.js', "if (iso < sel.start) return { start: iso, sfarsit: null }", '', 'sfârșit înaintea începutului'],
  // identitatea contului teren
  ['src/portal/portalLogica.js', "export const esteContTeren = session => rolJwt(session?.access_token) === 'teren'", "export const esteContTeren = session => rolJwt(session?.access_token) === 'teren' || session?.user?.app_metadata?.tip_cont === 'teren'", 'teren din app_metadata'],
  ['src/AppMobilManageri.jsx', "      if (esteContTeren(session)) { setTeren({ uid: session.user?.id || null }); setLoading(false); return }\n", '', 'fără ramura teren în /m'],
  // ecranele: CAS-ul pe versiune
  ['src/portal/PortalConcediu.jsx', 'p_cerere: c.id, p_versiune_asteptata: c.versiune', 'p_cerere: c.id, p_versiune_asteptata: c.versiune + 0 || 1', 'anularea fără versiunea văzută'],
  ['src/portal/PortalConcediu.jsx', "if (!scrieIntentie(storage, uid, FORMULAR, alegere.intentie)) { setEroare('Telefonul nu a putut salva cererea înainte de trimitere. Nu s-a trimis nimic.'); return }", "scrieIntentie(storage, uid, FORMULAR, alegere.intentie)", 'trimitere fără registrul verificat'],
  ['src/portal/PortalObservatii.jsx', "if (d === 'gata' || d === 'refuz') {", "if (d !== 'x') {", 'intenția ștearsă la orice rezultat'],
  ['src/ConcediiDeAprobat.jsx', 'p_stare_asteptata: c.stare, p_versiune_asteptata: c.versiune', "p_stare_asteptata: 'depusa', p_versiune_asteptata: c.versiune", 'MP: starea fixă, nu cea văzută'],
  ['src/TabConcedii.jsx', "p_pas: 'respinge', p_motiv: motiv.trim(), p_stare_asteptata: c.status, p_versiune_asteptata: c.versiune", "p_pas: 'respinge', p_motiv: motiv.trim(), p_stare_asteptata: c.status, p_versiune_asteptata: c.versiune + 1", 'HR respingere fără versiunea văzută'],
  ['src/TabConcedii.jsx', "p_cerere: cerere.id, p_data_start: dataStart, p_data_sfarsit: dataSfarsit, p_stare_asteptata: cerere.status, p_versiune_asteptata: cerere.versiune", "p_id: cerere.id, p_data_start: dataStart, p_data_sfarsit: dataSfarsit, p_nr_zile: nrZile", 'perioada pe RPC-ul vechi (forma)'],
  ['src/TabConcedii.jsx', "const res = await apelRpc('fn_concediu_hr_decide', { p_cerere: c.id, p_pas: rol,", "const res = await apelRpc('fn_concediu_hr_semneaza', { p_cerere: c.id, p_pas: rol,", 'semnarea pe RPC-ul retras'],
  ['src/HrObservatiiPortal.jsx', "supabase.from('portal_observatii').select(COLOANE_OBS)", "supabase.from('portal_observatii').select('*')", 'HR: select * pe observații'],
  ['src/hrObservatiiLogica.js', "{ re: new RegExp(`(?<![${L}])(șantier|santier|şantier)`, 'i'), text: 'șantierul' },", '', 'fără semnalul de șantier'],
  // logica HR / MP
  ['src/concediiHr.js', "if (c.sursa === 'portal') return true", '', 'motivul pasului MP nu e cerut pe portal'],
  ['src/concediiHr.js', "if (!Number.isInteger(st) || st < 400 || st >= 500 || st === 408 || st === 429) return 'necunoscut'", "if (!Number.isInteger(st) || st >= 500) return 'necunoscut'", 'acțiune: status 0 / 408 = refuz'],
  ['src/concediiHr.js', "const REINCARCA = new Set(['CONFLICT_STARE', 'CERERE_INEXISTENTA', 'CONCEDIU_CONFLICT',", "const REINCARCA = new Set(['CONFLICT_STARE', 'CERERE_INEXISTENTA',", 'conflictul nu reîncarcă'],
  ['src/concediiHr.js', "if (!p?.id || p.id === cerere?.aprobator_id || p.employee_id == null || p.employee_id === cerere?.employee_id) continue", "if (!p?.id || p.employee_id == null) continue", 'reasignare: aprobatorul actual / solicitantul în listă'],
  // contractul pe PGlite: cheia trimisă de ecran schimbată (PostgREST nu ar găsi funcția)
  ['src/ConcediiDeAprobat.jsx', "client.rpc('fn_concediu_mp_lista', { p_dupa_id: dupa, p_limita: lim })", "client.rpc('fn_concediu_mp_lista', { p_dupa: dupa, p_limita: lim })", 'cheie greșită (contract)', 'contract'],
]

const sha = b => createHash('sha256').update(b).digest('hex')
const ruleazaTeste = () => spawnSync(process.execPath, [join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', ...TESTE], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).status
const ruleazaContract = () => spawnSync(process.execPath, [join(ROOT, 'scripts/portal/test_f1b_contract.mjs')], { cwd: ROOT, encoding: 'utf8' }).status

let prinsi = 0, esec = 0
console.log(`martor: testele pe codul neschimbat -> ${ruleazaTeste() === 0 ? 'trec' : 'PICA (mutantii nu au sens)'}`)
for (const [fis, din, in_, desc, tip] of M) {
  const cale = join(ROOT, fis)
  const orig = readFileSync(cale)
  const text = orig.toString('utf8')
  // fișierele CRLF: textul mutantului se caută pe forma cu CRLF
  const crlf = text.includes('\r\n')
  const dinF = crlf ? din.replace(/\n/g, '\r\n') : din, inF = crlf ? in_.replace(/\n/g, '\r\n') : in_
  const n = text.split(dinF).length - 1
  if (n !== 1) { console.log(`  NU  [${desc}] textul apare de ${n} ori în ${fis}`); esec++; continue }
  writeFileSync(cale, text.replace(dinF, () => inF))
  let st
  try { st = tip === 'contract' ? ruleazaContract() : ruleazaTeste() }
  finally { writeFileSync(cale, orig) }
  if (sha(readFileSync(cale)) !== sha(orig)) { console.log(`  NU  [${desc}] restaurarea ${fis} a eșuat`); esec++; break }
  if (st !== 0) { prinsi++; console.log(`  OK  prins: ${desc} (${fis})`) } else { esec++; console.log(`  NU  SUPRAVIEȚUIEȘTE: ${desc} (${fis})`) }
}
console.log(`MUTANTI: ${prinsi} prinși, ${esec} nu, din ${M.length}`)
process.exit(esec ? 1 : 0)
