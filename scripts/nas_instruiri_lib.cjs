'use strict'
// nas_instruiri_lib.cjs — logica (fără rețea, cu fs injectat) a workerului NAS „Instruiri zilnice” (E4): copiază PDF-ul dosarelor confirmate / trimise în
// <NAS_BASE>/<folder proiect>/instruiri zilnice/. Model: nas_sync_corespondenta.js. Testată cu vitest (src/nasInstruiriLib.test.js). Planul / fișa a–e: docs/executie/INSTRUIRI_E4.md.
const path = require('path')
const crypto = require('crypto')

const SUBFOLDER = 'instruiri zilnice'
const MAX_PDF = 10 * 1024 * 1024
// aceeași formă ca CHECK-ul instruiri_setari_folder_nas_ck din 20270226a: un singur nivel, fără separatori / „..”
const FOLDER_OK = /^[A-Za-z0-9ĂÂÎȘȚăâîșț][A-Za-z0-9ĂÂÎȘȚăâîșț ._()+&,-]*$/
const folderOk = f => typeof f === 'string' && f.length >= 1 && f.length <= 120 && f === f.trim() && FOLDER_OK.test(f) && !f.includes('..')
const caleOk = (proiectId, data, cale) => Number.isInteger(Number(proiectId)) && /^\d{4}-\d{2}-\d{2}$/.test(String(data)) && typeof cale === 'string'
  && new RegExp(`^${Number(proiectId)}/instruiri/${data}/instruiri_${data}_[a-z0-9]+\\.pdf$`).test(cale)
const pdfValid = b => Buffer.isBuffer(b) && b.length > 100 && b.length <= MAX_PDF && b.subarray(0, 5).toString('latin1') === '%PDF-'
const sha = b => crypto.createHash('sha256').update(b).digest('hex')
const numeFisier = (data, ziId, sufix = false) => `instruiri_zilnice_${data}${sufix ? '_' + Number(ziId) : ''}.pdf`

// calea fizică + verificarea că rămâne în NAS_BASE (fără traversare); folderul proiectului TREBUIE să existe deja (nu se creează foldere de proiect din greșeală)
function caleFizica(base, folder, fisier) {
  if (!folderOk(folder)) return null
  const b = path.resolve(base), dirProiect = path.resolve(b, folder), dir = path.resolve(dirProiect, SUBFOLDER), f = path.resolve(dir, fisier)
  if (path.dirname(dirProiect) !== b || path.dirname(dir) !== dirProiect || path.dirname(f) !== dir || !/^instruiri_zilnice_\d{4}-\d{2}-\d{2}(_\d+)?\.pdf$/.test(path.basename(f))) return null
  return { dirProiect, dir, fisier: f, relativ: `${path.basename(b)}/${folder}/${SUBFOLDER}/${fisier}` }
}

// căile FIZICE: folderul proiectului și „instruiri zilnice” trebuie să fie foldere REALE (nu legături simbolice) aflate direct sub rădăcina reală NAS_BASE; `path.resolve` verifică doar forma lexicală,
// iar statSync urmărește symlink-urile, deci aici se folosesc lstat + realpath. Risc rezidual (documentat în INSTRUIRI_E4.md): o înlocuire cu symlink exact între verificare și link nu poate fi exclusă fără
// openat() (inexistent în Node); folderele NAS sunt gestionate de personal de încredere, iar verificarea se repetă înainte și după creare / publicare, iar marcarea se face doar dacă și ultima verificare trece.
function folderReal(fs, p, asteptat) {
  try { const st = fs.lstatSync(p); return !st.isSymbolicLink() && st.isDirectory() && fs.realpathSync(p) === asteptat } catch { return false }
}
function caleFizicaOk(fs, base, c, cuSubfolder) {
  let rb
  try { rb = fs.realpathSync(base) } catch { return false }
  const proj = path.join(rb, path.basename(c.dirProiect))
  return folderReal(fs, c.dirProiect, proj) && (!cuSubfolder || folderReal(fs, c.dir, path.join(proj, SUBFOLDER)))
}

// FĂRĂ lock: corectitudinea nu depinde de excluderea reciprocă a proceselor (un lock pe fișiere nu poate fi făcut atomic fără sprijin de la filesystem), ci de PUBLICAREA ATOMICĂ FĂRĂ SUPRASCRIERE:
// fișierul complet se scrie întâi într-un temporar cu nume unic, apoi se publică printr-un link dur (linkSync eșuează cu EEXIST dacă ținta există; fișierul apare dintr-o dată și complet).
// Două procese pe aceeași țintă: unul publică, celălalt primește EEXIST și compară conținutul (identic = gata; diferit = nume cu sufix, unic pe dosar). Nu există stare intermediară vizibilă.
// FĂRĂ rezervă „copyFile”: o copiere nu e atomică (fișier parțial vizibil după o întrerupere). Dacă filesystemul nu admite link-uri dure, publicarea EȘUEAZĂ cu mesaj clar (verificare de instalare: docs/executie/INSTRUIRI_E4.md).
// ținta existentă trebuie să fie un FIȘIER REGULAT (lstat, nu stat): un symlink spre un PDF identic din altă parte NU e o copie în folderul cerut
function tintaExista(fs, fisier) {
  let st
  try { st = fs.lstatSync(fisier) } catch (e) { if (e && e.code === 'ENOENT') return false; throw e }
  if (st.isSymbolicLink() || !st.isFile()) throw new Error('tinta exista, dar nu e un fisier regulat (symlink?): nu se foloseste')
  return true
}
function incearca(fs, fisier, bytes, h, sufixTmp) {
  const citit = () => { tintaExista(fs, fisier); return sha(fs.readFileSync(fisier)) === h ? 'identic' : 'diferit' }
  if (tintaExista(fs, fisier)) return citit()
  const tmp = `${fisier}.${sufixTmp()}.tmp`
  fs.writeFileSync(tmp, bytes)
  try { fs.linkSync(tmp, fisier); return 'scris' } catch (e) {
    if (e && e.code === 'EEXIST') return citit()
    throw new Error(`publicare fara suprascriere imposibila (link dur indisponibil pe acest sistem de fisiere?): ${e && (e.code || e.message)}`)
  } finally { try { fs.unlinkSync(tmp) } catch { /* temporar deja sters */ } }
}

// rows = rezultatul fn_instruiri_nas_de_facut; rpc(nume,args) → {data,error}; descarca(cale) → Buffer; fs = { existsSync, mkdirSync, readFileSync, writeFileSync, linkSync, statSync, unlinkSync }
async function proceseaza({ rows, rpc, descarca, fs, base, dryRun = false, log = () => {}, sufixTmp = () => crypto.randomBytes(4).toString('hex') }) {
  const rez = { copiate: 0, sarite: 0, esuate: 0 }
  const esec = async (z, motiv) => {   // notează încercarea (rotația cozii) și motivul; eșecul notării nu oprește bucla
    if (dryRun) return
    try { const r = await rpc('fn_instruiri_nas_esec', { p_zi: z.zi_id, p_eroare: motiv }); if (r && r.error) log(`  (nu am putut nota esecul #${z.zi_id}: ${r.error.message || r.error})`) } catch (e) { log(`  (nu am putut nota esecul #${z.zi_id}: ${e.message})`) }
  }
  for (const z of rows) {
    try {
      if (!z.cale_ok || !caleOk(z.proiect_id, z.data, z.pdf_path)) { log(`skip #${z.zi_id}: calea PDF invalida`); await esec(z, 'calea PDF invalida'); rez.sarite++; continue }
      if (!z.folder_nas) { log(`skip #${z.zi_id}: proiectul ${z.proiect_id} nu are folder_nas (nu se ghiceste folderul)`); rez.sarite++; continue }
      let c = caleFizica(base, z.folder_nas, numeFisier(z.data, z.zi_id))
      if (!c) { log(`skip #${z.zi_id}: folder_nas invalid`); await esec(z, 'folder_nas invalid'); rez.sarite++; continue }
      if (!caleFizicaOk(fs, base, c, false)) { log(`skip #${z.zi_id}: folderul proiectului nu exista pe NAS sau nu e un folder real (symlink?): ${z.folder_nas}`); await esec(z, 'folderul proiectului nu exista pe NAS sau nu e un folder real'); rez.sarite++; continue }
      const bytes = await descarca(z.pdf_path)
      if (!pdfValid(bytes)) throw new Error('PDF lipsa / prea mare / nu e PDF')
      if (dryRun) { log(`[DRY] as scrie ${c.relativ}`); rez.copiate++; continue }
      fs.mkdirSync(c.dir, { recursive: true })   // doar subfolderul „instruiri zilnice” se creeaza daca lipseste
      if (!caleFizicaOk(fs, base, c, true)) throw new Error('subfolderul „instruiri zilnice” nu e un folder real sub folderul proiectului (symlink?): nu se scrie')
      const h = sha(bytes)
      let t = incearca(fs, c.fisier, bytes, h, sufixTmp)
      if (t === 'diferit') { c = caleFizica(base, z.folder_nas, numeFisier(z.data, z.zi_id, true)); t = incearca(fs, c.fisier, bytes, h, sufixTmp) }   // alt conținut sub același nume: nu se suprascrie, sufix cu id-ul dosarului
      if (t === 'diferit') throw new Error('fisierul tinta exista cu alt continut (nu se suprascrie)')
      if (!caleFizicaOk(fs, base, c, true)) throw new Error('calea fizica s-a schimbat in timpul publicarii (symlink?): nu se marcheaza')
      const r = await rpc('fn_instruiri_nas_marcheaza', { p_zi: z.zi_id, p_pdf_path: z.pdf_path, p_nas_path: c.relativ })
      if (r.error) throw new Error('marcare: ' + (r.error.message || r.error))
      if (r.data !== true) throw new Error('marcare respinsa (dosarul nu mai e eligibil, e deja marcat sau PDF-ul s-a schimbat)')
      log(`ok #${z.zi_id} ${c.relativ}`); rez.copiate++
    } catch (e) { log(`ESEC #${z.zi_id}: ${e.message}`); await esec(z, e.message); rez.esuate++ }
  }
  return rez
}
module.exports = { SUBFOLDER, MAX_PDF, folderOk, caleOk, pdfValid, numeFisier, caleFizica, proceseaza }
