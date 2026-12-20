// Mutanți pe gărzile ecranelor F1b (portal angajat): fiecare mutant schimbă EXACT un loc (textul trebuie să apară o singură dată),
// rulează testele (src/concediiF1b.test.js + src/tabConcediiSecurizare.test.js + src/portal/PortalFormulare.dom.test.jsx, acesta cu
// REDARI_JSDOM_DIR) și TREBUIE să le facă să pice; după fiecare mutant
// fișierul se restaurează octet cu octet (verificat). Mutanții marcați „contract” rulează proba scripts/portal/test_f1b_contract.mjs (PGlite).
//   node scripts/portal/f1b_mutanti.mjs            Ieșire: 0 = toți prinși; 1 = cel puțin unul supraviețuiește / restaurare eșuată
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
// testele de ecran (jsdom) cer REDARI_JSDOM_DIR; fără jsdom suita lor pică explicit, deci martorul oprește rularea
const TESTE = ['src/concediiF1b.test.js', 'src/tabConcediiSecurizare.test.js', 'src/portal/PortalFormulare.dom.test.jsx']
const M = [
  // registrul intenției / clasificarea (L04 / L05)
  ['src/portal/portalLogica.js', "if (st === 401 || st === 403) return 'necunoscut'", "if (st === 401) return 'necunoscut'", '403 tratat ca refuz cert'],
  ['src/portal/portalLogica.js', "if (c === 'ok') return res.data && typeof res.data === 'object' && Number.isInteger(res.data.id) ? 'gata' : 'pastreaza'", "if (c === 'ok') return 'gata'", 'ok fără rândul întors = gata'],
  ['src/portal/portalLogica.js', "'PORTAL_CONCEDIU_SUPRAPUNERE', 'PORTAL_CONCEDIU_DATE_LIPSA', 'PORTAL_CHEIE_FOLOSITA']", "'PORTAL_CONCEDIU_SUPRAPUNERE', 'PORTAL_CONCEDIU_DATE_LIPSA', 'PORTAL_CHEIE_FOLOSITA', 'PORTAL_RUTA_INVALIDA']", 'ruta invalidă închide intenția'],
  ['src/portal/portalLogica.js', 'return storage.getItem(cheieRegistru(uid, formular)) === val', 'return true', 'scrierea registrului fără recitire'],
  ['src/portal/portalLogica.js', "if (!acelasiContinut(reg.in_zbor.continut, continut)) return { stare: 'blocat', intentie: reg.in_zbor }", '', 'alt conținut peste o intenție în zbor = trimis'],
  // trimiteIntentie (Jakarinos r1 P1-1 / P1-2, r2 P1-1 / P1-2 / P2)
  ['src/portal/portalLogica.js', 'intentie = { cheie: peEcran.cheie, continut: peEcran.continut, nr: peEcran.nr, gen: peEcran.gen, creat_la: peEcran.creat_la || null }', 'intentie = { cheie: cheieNoua(), continut: peEcran.continut, nr: peEcran.nr, gen: peEcran.gen, creat_la: null }', 'retrimiterea de pe ecran cu cheie nouă (r1 P1-1)'],
  ['src/portal/portalLogica.js', "if (reg.in_zbor && reg.in_zbor.cheie !== peEcran.cheie) return { stare: 'blocat', intentie: reg.in_zbor }", '', 'retrimiterea peste altă intenție în zbor'],
  ['src/portal/portalLogica.js', 'const inZbor = reg.in_zbor && reg.in_zbor.cheie === intentie.cheie ? null : reg.in_zbor', 'const inZbor = null', 'finalizare fără verificarea cheii (r1 P1-2)'],
  ['src/portal/portalLogica.js', "if (identica && confirmIdentica !== true) return { stare: 'identica_recenta', intentie: identica }", '', 'a doua trimitere identică fără confirmare'],
  ['src/portal/portalLogica.js', 'if (identica && confirmIdentica !== true)', 'if (identica && !confirmIdentica)', 'confirmarea = orice valoare adevărată (r2 P1-1)'],
  ['src/portal/portalLogica.js', 'if (!scrieRegistru(storage, uid, formular, { gen, in_zbor: intentie, finalizate: reg.finalizate, recuperate: reg.recuperate, seq })) return { stare: \'fara_registru\', intentie }', 'if (!scrieRegistru(storage, uid, formular, { gen, in_zbor: intentie, finalizate: [], recuperate: reg.recuperate, seq })) return { stare: \'fara_registru\', intentie }', 'scrierea intenției șterge finalizatele (r2 P1-2)'],
  ['src/portal/portalLogica.js', 'if (!scrieRegistru(storage, uid, formular, { gen, in_zbor: intentie, finalizate: reg.finalizate, recuperate: reg.recuperate, seq })) return { stare: \'fara_registru\', intentie }', 'scrieRegistru(storage, uid, formular, { gen, in_zbor: intentie, finalizate: reg.finalizate, recuperate: reg.recuperate, seq })', 'trimitere fără registrul verificat'],
  // depozitul paginii și salvarea locală a rezultatului dovedit (Jakarinos r8)
  ['src/portal/portalLogica.js', 'if (peEcran && p?.dovedit && p.intentie.cheie === peEcran.cheie) {', 'if (false) {', 'rezultatul dovedit retrimis la server (r8 P2)'],
  ['src/portal/portalLogica.js', "  else if (r?.stare === 'blocat' && !arePeEcran && intrareValida(r.intentie)) retinePeEcran(storage, uid, formular, r.intentie)\n", '', 'intenția adoptată după blocat nu e reținută de pagină (r11 P1)'],
  ["src/portal/portalLogica.js", "  else if (r?.stare === 'blocat' && !arePeEcran && intrareValida(r.intentie))", "  else if (r?.stare === 'blocat' && intrareValida(r.intentie))", 'blocarea înlocuiește intenția de pe ecran în depozit (r12 P1)'],
  ['src/portal/PortalObservatii.jsx', "        if (r.stare === 'blocat' && !peEcran && r.intentie && !r.intentie.corupt) {", "        if (r.stare === 'blocat' && r.intentie && !r.intentie.corupt) {", 'observații: blocarea înlocuiește intenția de pe ecran (r12 P1)'],
  ['src/portal/PortalConcediu.jsx', "        if (r.stare === 'blocat' && !peEcran && r.intentie && !r.intentie.corupt) {", "        if (r.stare === 'blocat' && r.intentie && !r.intentie.corupt) {", 'concediu: blocarea înlocuiește intenția de pe ecran (r12 P1)'],
  // recuperarea doar la inițializare; „blocat” aduce intenția pe ecran (Jakarinos r10 P2)
  ['src/portal/PortalObservatii.jsx', 'useState(() => ({ existenta: intentieDeschisa(storage, uid, FORMULAR), dovedit: intentiePastrata(storage, uid, FORMULAR)?.dovedit || null }))', '[{ existenta: intentieDeschisa(storage, uid, FORMULAR), dovedit: intentiePastrata(storage, uid, FORMULAR)?.dovedit || null }]', 'recuperarea la fiecare randare (r10 P2)'],
  ['src/portal/PortalObservatii.jsx', "if (r.stare === 'blocat' && !peEcran && r.intentie && !r.intentie.corupt) { setIntentie(r.intentie); setForm({ ...r.intentie.continut }) }", '', 'observații: blocat fără intenția pe ecran (r10 P2)'],
  ['src/portal/PortalConcediu.jsx', "if (r.stare === 'blocat' && !peEcran && r.intentie && !r.intentie.corupt) { setIntentie(r.intentie); setSel({ start: r.intentie.continut.start, sfarsit: r.intentie.continut.sfarsit }) }", '', 'concediu: blocat fără intenția pe ecran (r10 P2)'],
  // intenția recuperată / afișată reținută în depozit (Jakarinos r9 P1)
  ['src/portal/portalLogica.js', '  if (reg.in_zbor) retinePeEcran(storage, uid, formular, reg.in_zbor)\n', '', 'intenția recuperată la deschidere nu e reținută (r9 P1)'],
  ['src/portal/portalLogica.js', '  retinePeEcran(storage, uid, formular, intentie)\n  return subLacat', '  return subLacat', 'renunțarea nu reține intenția înainte de operație (r9 P1)'],
  ['src/portal/portalLogica.js', "    if (!peEcran && p) return { stare: 'blocat', intentie: p.intentie }\n", '', 'cerere nouă peste intenția păstrată de pagină'],
  ['src/portal/portalLogica.js', '    if (peEcran) retinePeEcran(storage, uid, formular, peEcran)\n', '', 'retrimiterea nu reține intenția înainte de operație'],
  ['src/portal/portalLogica.js', '  if (p) return p.intentie\n', '', 'redeschiderea ignoră intenția păstrată de pagină (r8 P1)'],
  ['src/portal/portalLogica.js', '  if (ramaneIntentia(r)) m.set(', '  if (false) m.set(', 'intenția de pe ecran nu e păstrată la navigare (r8 P1)'],
  ['src/portal/portalLogica.js', "  else if (['gata', 'refuz', 'renuntata'].includes(r?.stare) && m.get(k)?.intentie?.cheie === r.intentie?.cheie) m.delete(k)\n", '', 'intenția salvată rămâne în depozit'],
  // renunțarea cu intenția completă (Jakarinos r6 P1)
  ['src/portal/portalLogica.js', "      if (!intrareValida(intentie)) return { stare: 'sters_corupt' }\n", '', 'renunțarea pe registrul deteriorat pierde intenția de pe ecran (r7 P1-1)'],
  ['src/portal/portalLogica.js', 'const gen = reg.gen || genNoua()\n  const inZbor', 'const gen = reg.gen\n  const inZbor', 'evidența nu reface registrul pierdut (r7 P1-2)'],
  ['src/portal/portalLogica.js', "export const renuntareReusita = r => ['renuntata', 'sters_corupt'].includes(r?.stare)", "export const renuntareReusita = r => ['renuntata', 'sters_corupt', 'neschimbat', 'invalida'].includes(r?.stare)", 'renunțarea fără evidență salvată deblochează'],
  ['src/portal/portalLogica.js', "      if (!intrareValida(intentie)) return { stare: 'invalida' }\n", '', 'renunțarea acceptă o intenție fără formă validă'],
  // intențiile recuperate din alte generații (Jakarinos r5 P1)
  ['src/portal/portalLogica.js', 'const identica = [...reg.finalizate, ...reg.recuperate].find(', 'const identica = [...reg.finalizate].find(', 'recuperatele ignorate la verificarea duplicatului (r5 P1)'],
  ['src/portal/portalLogica.js', '    recuperate: cuRecuperata(reg.recuperate, intentie, gen, acum), seq })', '    recuperate: reg.recuperate, seq })', 'intenția recuperată lămurită nu lasă urmă (r5 P1, r6 P1)'],
  ['src/portal/portalLogica.js', '{ gen, in_zbor: intentie, finalizate: reg.finalizate, recuperate: reg.recuperate, seq }', '{ gen, in_zbor: intentie, finalizate: reg.finalizate, recuperate: [], seq }', 'scrierea intenției șterge recuperatele'],
  ['src/portal/portalLogica.js', 'if (intentie.gen === gen || recuperate.some(x => x.cheie === intentie.cheie)) return recuperate', 'if (intentie.gen === gen) return recuperate', 'aceeași cheie de două ori în recuperate'],
  // ordinea intențiilor (Jakarinos r3 P1) și renunțarea (r3 P2)
  ['src/portal/portalLogica.js', '.sort((a, b) => a.nr - b.nr).slice(-MAX_FINALIZATE)', '.slice(-MAX_FINALIZATE)', 'finalizatele ordonate după lămurire, nu după creare (r3 P1)'],
  ['src/portal/portalLogica.js', 'if (intentie.gen !== gen || finalizate.some(x => x.cheie === intentie.cheie)) return finalizate', 'if (finalizate.some(x => x.cheie === intentie.cheie)) return finalizate', 'intenția din altă generație intră în listă (r4 P1)'],
  ['src/portal/portalLogica.js', 'if (intentie.gen !== gen || finalizate.some(x => x.cheie === intentie.cheie)) return finalizate', 'if (intentie.gen !== gen) return finalizate', 'aceeași cheie de două ori în finalizate'],
  ['src/portal/portalLogica.js', 'nu îl atinge\n    const seq = intentie.gen === gen ? Math.max(reg.seq, intentie.nr) : reg.seq', 'nu îl atinge\n    const seq = Math.max(reg.seq, intentie.nr)', 'intenția din altă generație mută contorul (r4 P1)'],
  ['src/portal/portalLogica.js', 'nu îl atinge\n    const seq = intentie.gen === gen ? Math.max(reg.seq, intentie.nr) : reg.seq', 'nu îl atinge\n    const seq = reg.seq', 'contorul nu urmează intenția din aceeași generație'],
  ['src/portal/portalLogica.js', "intentie = { cheie: cheieNoua(), continut, nr: reg.seq + 1, gen, creat_la: new Date().toISOString() }", "intentie = { cheie: cheieNoua(), continut, nr: 1, gen, creat_la: new Date().toISOString() }", 'intențiile noi fără număr de ordine crescător'],
  ['src/portal/portalLogica.js', "if (!nrValid(peEcran.nr) || !RE_UUID.test(peEcran.cheie) || !RE_UUID.test(peEcran.gen)) return { stare: 'blocat' }", '', 'retrimitere fără număr de ordine valid'],
  ['src/portal/portalLogica.js', "; if (storage.getItem(cheieRegistru(uid, formular)) !== null) return { stare: 'fara_registru' } }", ' }', 'ștergerea registrului deteriorat neverificată (r4 P2)'],
  ['src/portal/portalLogica.js', "      catch { return { stare: 'fara_registru' } }\n      // registrul deteriorat a fost șters", "      catch { return { stare: 'sters_corupt' } }\n      // registrul deteriorat a fost șters", 'excepția la ștergerea registrului deteriorat = reușită (r4 P2)'],
  ['src/portal/PortalObservatii.jsx', "if (!renuntareReusita(r)) { setMesaj({ tip: 'eroare', text: mesajRenuntare(r, 'observația') }); return }", "if (r.stare === 'fara_lacat' || r.stare === 'ocupat') { setMesaj({ tip: 'eroare', text: mesajRenuntare(r, 'observația') }); return }", 'renunțarea nesalvată prezentată ca reușită (r3 P2)'],
  ['src/portal/PortalConcediu.jsx', "if (!renuntareReusita(r)) { setEroare(mesajRenuntare(r, 'cererea')); return }", "if (r.stare === 'fara_lacat' || r.stare === 'ocupat') { setEroare(mesajRenuntare(r, 'cererea')); return }", 'concediu: renunțarea nesalvată prezentată ca reușită (r3 P2)'],
  ['src/portal/portalLogica.js', "if (!locks || typeof locks.request !== 'function' || typeof AbortController !== 'function') return { stare: 'fara_lacat' }", "if (!locks || typeof locks.request !== 'function' || typeof AbortController !== 'function') return fn()", 'trimitere fără lacăt'],
  ['src/portal/portalLogica.js', 'const t = setTimeout(() => ac.abort(), asteptareMs)', 'const t = setTimeout(() => {}, asteptareMs)', 'așteptare nelimitată a lacătului (r2 P2)'],
  ['src/portal/portalLogica.js', "if ((d === 'gata' || d === 'refuz') && !finalizeazaIntentie(storage, uid, formular, intentie, new Date(), genNoua)) {", "if ((d === 'gata' || d === 'refuz') && !finalizeazaIntentie(storage, uid, formular, intentie, new Date(), genNoua) && false) {", 'salvarea evidenței ignorată (r7 P1-2)'],
  ['src/portal/portalLogica.js', "if ((d === 'gata' || d === 'refuz') && !finalizeazaIntentie(", "if (!finalizeazaIntentie(", 'intenția închisă la orice rezultat'],
  ['src/portal/portalLogica.js', "export const ramaneIntentia = r => ['necunoscut', 'gata_nesalvat', 'refuz_nesalvat'].includes(r?.stare) && !!r?.intentie", "export const ramaneIntentia = r => ['necunoscut'].includes(r?.stare) && !!r?.intentie", 'ecranul elimină intenția nesalvată (r7 P1-2)'],
  ['src/portal/portalLogica.js', 'finalizate: cuFinalizata(reg.finalizate, intentie, gen, acum),\n', 'finalizate: reg.finalizate,\n', 'finalizarea nu mai ține evidența'],
  ['src/portal/PortalConcediu.jsx', 'const peEcran = intentie || null', 'const peEcran = null', 'formularul ignoră intenția pornită'],
  ['src/portal/PortalObservatii.jsx', 'onClick={() => trimite(false)} disabled={busy}', 'onClick={trimite} disabled={busy}', 'clicul trimite evenimentul (r2 P1-1)'],
  ['src/portal/PortalObservatii.jsx', 'if (reconfirma && viuRef.current) trimite(true)', '', 'confirmarea omului nu mai trimite'],
  ['src/HrObservatiiPortal.jsx', 'const viu = () => viuRef.current && g === gen.current && f === filtruRef.current', 'const viu = () => viuRef.current && g === gen.current', 'HR: rezultatul unui filtru vechi aplicat (r1 P2-4)'],
  ['src/HrObservatiiPortal.jsx', 'const x = noua ? (noua.find(y => y.id === o.id) ?? null) : undefined', 'const x = noua ? noua.find(y => y.id === o.id) : undefined', 'HR: rând dispărut = reîncărcare eșuată (r1 P2-5)'],
  ['src/ConcediiDeAprobat.jsx', "} else if (r === 'refuz' && res.error?.message === 'CONCEDIU_MOTIV') {", "} else if (r === 'refuz') {", 'MP: refuzul 42501 fără reîncărcare (r1 P2-3)'],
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
// Rezultatul unei rulări: 'trece' (cod 0), 'pica' (cod > 0 dat de test), 'invalid' (procesul nu a pornit, semnal, fără cod) — un rezultat
// invalid NU e un mutant prins
const stare = r => (r.error || r.signal || !Number.isInteger(r.status)) ? 'invalid' : r.status === 0 ? 'trece' : 'pica'
const ruleazaTeste = () => stare(spawnSync(process.execPath, [join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', ...TESTE], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }))
const ruleazaContract = () => stare(spawnSync(process.execPath, [join(ROOT, 'scripts/portal/test_f1b_contract.mjs')], { cwd: ROOT, encoding: 'utf8' }))

let prinsi = 0, esec = 0
// martorii: pe codul neschimbat testele și proba de contract TREBUIE să treacă, altfel o cădere nu dovedește nimic -> oprire
const martorT = ruleazaTeste(), martorC = ruleazaContract()
console.log(`martor: teste -> ${martorT}, contract -> ${martorC}`)
if (martorT !== 'trece' || martorC !== 'trece') { console.log('MUTANTI: OPRIT - martorul nu trece, rezultatele mutanților nu ar însemna nimic'); process.exit(1) }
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
  if (st === 'pica') { prinsi++; console.log(`  OK  prins: ${desc} (${fis})`) }
  else if (st === 'invalid') { esec++; console.log(`  NU  rulare INVALIDĂ (proces nepornit / semnal): ${desc} (${fis})`) }
  else { esec++; console.log(`  NU  SUPRAVIEȚUIEȘTE: ${desc} (${fis})`) }
}
console.log(`MUTANTI: ${prinsi} prinși, ${esec} nu, din ${M.length}`)
process.exit(esec ? 1 : 0)
