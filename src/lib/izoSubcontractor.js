import * as XLSX from 'xlsx-js-style'
import { parseCentralizator, randCentralizator } from './izoCentralizator.js'

export const MAX_FISIER = 50 * 1024 * 1024
export const RPC_SUBCONTR = 'fn_sud_subcontr_pachet_creeaza'
// L05, mai multe file: O INTRARE PE INTENȚIE (cheia UUID în numele intrării), nu o intrare comună pe tronson. O filă scrie / șterge doar
// intenția ei; intențiile nereconciliate ale altor file rămân și se găsesc prin prefix.
export const prefixLocal = (user, proiect, tronson) => `izo-subcontr-v2:${user}:${proiect}:${tronson}:`
export const cheieLocala = (user, proiect, tronson, uuid) => prefixLocal(user, proiect, tronson) + uuid
// Intențiile salvate pentru utilizator / proiect / tronson: valide (ordonate după momentul creării) + cheile ilizibile (nu se ignoră tăcut).
export function intentiiLocale(storage, user, proiect, tronson) {
  const prefix = prefixLocal(user, proiect, tronson), intentii = [], corupte = []
  for (let k = 0; k < storage.length; k++) {
    const nume = storage.key(k)
    if (!nume || !nume.startsWith(prefix)) continue
    try {
      const i = JSON.parse(storage.getItem(nume))
      if (i?.user !== user || i.proiect !== proiect || i.tronson !== tronson || !i.payload?.p_cheie || nume !== prefix + i.payload.p_cheie) throw new Error('forma')
      intentii.push(i)
    } catch { corupte.push(nume) }
  }
  intentii.sort((a, b) => String(a.creat_la || '').localeCompare(String(b.creat_la || '')) || a.payload.p_cheie.localeCompare(b.payload.p_cheie))
  return { intentii, corupte }
}
// Scriere verificată prin recitire: fără intenție salvată durabil nu se încarcă și nu se trimite nimic.
export function scrieIntentie(storage, i) {
  const k = cheieLocala(i.user, i.proiect, i.tronson, i.payload.p_cheie), t = JSON.stringify(i)
  storage.setItem(k, t)
  if (storage.getItem(k) !== t) throw new Error('Intenția nu a putut fi salvată local; nu se trimite nimic')
}
export const stergeIntentie = (storage, i) => storage.removeItem(cheieLocala(i.user, i.proiect, i.tronson, i.payload.p_cheie))
export const rezultatCert = r => r && r.cheie && r.pachet_id != null && r.marcaj_id != null && Number.isInteger(r.nr_randuri) && r.nr_randuri > 0
// Erorile de validare explicite (22 / 23 / P0001, 4xx) sunt deterministe: nimic scris. Transportul / gateway / 5xx (și 40001 / 55P03, pe care
// PostgREST le dă ca 5xx) rămân necunoscute, inclusiv răspunsul fără date. 42501 NU dovedește nimic: dreptul se verifică înaintea cheii,
// deci o reluare după un succes pierdut + drept retras ar da 42501 cu pachetul deja creat → intenția rămâne (L05).
export const refuzCert = ({ error, status }) => status >= 400 && status < 500 && /^(22|23|P0001)/.test(error?.code || '')

export async function citesteCentralizator(file, tronsonCod) {
  if (!file || !/\.(xlsx|xls)$/i.test(file.name) || file.size > MAX_FISIER || !file.size) throw new Error('Alege un Excel XLS/XLSX de maximum 50 MiB')
  // sheetStubs + cellFormula: celulele cu formulă fără rezultat salvat NU dispar la citire (altfel cantitatea devenea „lipsă” în tăcere);
  // parserul strict le refuză explicit
  const parsed = parseCentralizator(XLSX.read(await file.arrayBuffer(), { type: 'array', sheetStubs: true, cellFormula: true }), { strict: true })
  const norm = s => s?.trim().toUpperCase().replace(/^TR/, 'T')
  if (parsed.summary.tronsonExcel && norm(parsed.summary.tronsonExcel) !== norm(tronsonCod)) throw new Error('Excel-ul este al altui tronson')
  if (!parsed.rows.some(r => r.tip_rand !== 'separator')) throw new Error('Centralizatorul nu are rânduri de date')
  return parsed
}
// Cheia codului = aceeași normalizare ca serverul / marcajul (trim, fără spații, majuscule); baza = fără sufixul „_rev_<revizia declarată>”.
export const cheieCod = s => String(s ?? '').trim().replace(/\s+/g, '').toUpperCase()
export function bazaCod(cod, revizie) {
  const k = cheieCod(cod), suf = revizie > 0 ? `_REV_${revizie}` : ''
  return suf && k.endsWith(suf) ? k.slice(0, -suf.length) : k
}
// Codul din Excel vine prin parserul existent (codClean: fără „rev.X”, liniuțele ca „_”, regula importului obișnuit).
export function verificaIdentitateExcel(parsed, cod, revizie) {
  const excel = parsed.summary.codClean ? bazaCod(parsed.summary.codClean, revizie) : null
  if (excel && excel !== bazaCod(cod, revizie)) throw new Error(`Codul real introdus diferă de cel din Excel (${parsed.summary.codExcel})`)
  if (parsed.summary.revExcel != null && parsed.summary.revExcel !== revizie) throw new Error(`Revizia diferă de cea din Excel (rev. ${parsed.summary.revExcel})`)
}
// Rândurile trimise: ca la importul obișnuit, separatoarele (goluri) NU se importă; restul, toate, în ordinea din Excel.
export const randuriDeImportat = parsed => parsed.rows.filter(r => r.tip_rand !== 'separator')
// lungime_m e numeric(8,3) pe server: mai mult de 3 zecimale = refuz (nu rotunjire), cu rândul din Excel
export function verificaLungimi(randuri) {
  const rau = randuri.find(r => r.lungime_m != null && Math.round(r.lungime_m * 1000) / 1000 !== r.lungime_m)
  if (rau) throw new Error(`Rândul ${rau._row} din Excel: lungimea ${rau.lungime_m} are mai mult de 3 zecimale`)
}
// Mesajul serverului numără rândurile trimise (1..n); îl traducem în rândul din Excel.
export const mesajCuRandExcel = (mesaj, randuriExcel) => String(mesaj || '').replace(/randul (\d+)/, (m, i) =>
  Array.isArray(randuriExcel) && randuriExcel[i - 1] != null ? `rândul ${randuriExcel[i - 1]} din Excel` : m)
export async function shaFisier(file) {
  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join('')
}
export async function pregatesteIntentie({ user, proiect, tronson, cod, revizie, subcontractor, pdf, excel, parsed }) {
  if (!user || !Number.isSafeInteger(proiect) || !Number.isSafeInteger(tronson)) throw new Error('Ținta / sesiunea lipsește')
  if (!cod.trim() || cod.length > 200 || !Number.isInteger(revizie) || revizie < 0 || revizie > 999 || !subcontractor.trim() || subcontractor.length > 200) throw new Error('Completează codul real, revizia 0–999 și subcontractorul')
  if (!pdf || !/\.pdf$/i.test(pdf.name) || !pdf.size || pdf.size > MAX_FISIER) throw new Error('Alege PDF-ul aprobat de maximum 50 MiB')
  const randuri = parsed ? randuriDeImportat(parsed) : []
  if (!excel || !randuri.length || randuri.length > 5000) throw new Error('Alege și verifică centralizatorul Excel (1–5000 rânduri de date)')
  verificaIdentitateExcel(parsed, cod, revizie)
  verificaLungimi(randuri)
  const cheie = crypto.randomUUID()
  const [pdfSha, excelSha] = await Promise.all([shaFisier(pdf), shaFisier(excel)])
  if (pdfSha === excelSha) throw new Error('PDF-ul și Excel-ul trebuie să fie fișiere diferite')
  return { user, proiect, tronson, faza: 'upload', creat_la: new Date().toISOString(), randuriExcel: randuri.map(r => r._row), payload: {
    p_tronson: tronson, p_cod_document: cod.trim(), p_revizie: revizie, p_subcontractor: subcontractor.trim(),
    p_pdf_path: `${proiect}/${tronson}/${cheie}.pdf`, p_pdf_nume: pdf.name, p_pdf_sha256: pdfSha,
    p_excel_path: `${proiect}/${tronson}/${cheie}.xlsx`, p_excel_nume: excel.name, p_excel_sha256: excelSha,
    p_randuri: randuri.map(randCentralizator), p_cheie: cheie,
  } }
}
// Reia EXCLUSIV contractul idempotent. Niciun remove, upsert sau schimbare de cheie la rezultat necunoscut.
export async function aplicaIntentie(client, intentie) {
  try {
    const r = await client.rpc(RPC_SUBCONTR, intentie.payload)
    if (!r.error && rezultatCert(r.data) && r.data.cheie === intentie.payload.p_cheie) return { stare: 'succes', rezultat: r.data }
    return { stare: refuzCert(r) ? 'refuz' : 'necunoscut', mesaj: r.error?.message || 'Răspuns incomplet. Reia verificarea cu aceeași intenție.' }
  } catch { return { stare: 'necunoscut', mesaj: 'Rezultat necunoscut (rețea). Reia verificarea cu aceeași intenție.' } }
}
export async function citesteMarcaje(client, proiect, tronson, curenta = () => true) {
  const rows = []
  let dupa = 0
  for (;;) {
    if (!curenta()) return []
    const { data, error } = await client.from('sud_pachete_subcontractor').select('*').eq('proiect_id', proiect)
      .eq('tronson_id', tronson).eq('activ', true).gt('id', dupa).order('id').limit(500)
    if (error) throw new Error('Marcajele subcontractorilor nu pot fi citite: ' + error.message)
    if (!Array.isArray(data)) throw new Error('Răspuns invalid la citirea marcajelor')
    if (!data.length) return rows
    if (data.some(r => r.id <= dupa)) throw new Error('Paginarea marcajelor este inconsistentă')
    rows.push(...data); dupa = data.at(-1).id
  }
}
