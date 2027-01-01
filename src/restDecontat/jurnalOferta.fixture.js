// Fixturi SINTETICE pentru ofertaDoclib / jurnalSantier / jurnalOferta (teste): nume, coduri, cantități și prețuri inventate.
// Forma rândurilor / celulelor copiază formatul fișierelor reale (calibrat local), nu conținutul lor.

/** rândurile unei oferte .xls (ca sheet_to_json header: 1); `articole` = [nr, simbol, denumire, cant, um, [PU mat, man, uti, tra]] */
export function randuriOferta({
  obiect = 'Obiectul:    0003  45000000    TRONSON FICTIV 3', deviz = 'Deviz oferta ZZ0301 4.1.3/1 Firul conductei tr.3', devizContinuare = null,
  articole = ARTICOLE_OFERTA, note = {}, alte = [['Contributie asiguratorie pentru munca', 0.0225]], indirecte = 0.1, profit = 0.05,
  strica = {},
} = {}) {
  const r = []
  r.push([])
  r.push(['Obiectivul:  0999  45000000    OBIECTIV DE TEST'])
  r.push([obiect])
  r.push(['Lista cu cantitatile de lucrari'])
  r.push([deviz])
  if (devizContinuare) r.push([devizContinuare])
  r.push(['Categoria de lucrari: 0999'])
  r.push(['Preturile sunt exprimate in RON'])
  r.push([]); r.push([])
  r.push(['Nr.\ncrt.', 'Simbol', 'Capitol de lucr.\n sau', 'Cantitatea', 'UM', 'P.U.\n(lei / U.M.)', null, null, null, 'VALOARE', null, null, null, '\nTOTAL'])
  r.push([null, null, 'Subcapitol (norma comasata)\nDenumire', null, null, 'Material\n', 'Manopera', 'Utilaj', 'Transport', 'Material\n(col. 3 x col. 5)', 'Manopera\n(col. 3 x col. 6)', 'Utilaj\n(col. 3 x col. 7)', 'Transport\n(col. 3 x col. 8)', 'GENERAL'])
  if (!strica.faraIndex) r.push(Array.from({ length: 14 }, (_, j) => String(j)))
  r.push([])
  const s = [0, 0, 0, 0]
  for (const [nr, simbol, den, q, um, pu] of articole) {
    const v = pu.map(p => q * p)
    v.forEach((x, j) => { s[j] += x })
    r.push([nr, simbol, den, q, um, ...pu, ...v, v.reduce((a, b) => a + b, 0)])
    if (note[nr]) r.push([null, null, note[nr]])
  }
  r.push([])
  r.push([' ', ' ', 'Cheltuieli directe din articole:'])
  const art = [s[0], s[1], s[2], s[3], s.reduce((a, b) => a + b, 0)]
  const lab = ['   MATERIALE', '   MANOPERA', '   UTILAJ', '   TRANSPORT', '   TOTAL']
  lab.forEach((l, j) => r.push([null, null, l, strica.controlArticole != null && j === 4 ? strica.controlArticole : art[j]]))
  r.push([])
  r.push([null, null, 'Detaliere transporturi:'])
  r.push([null, null, '-Articole TRA', null, null, s[3]])
  r.push([])
  r.push([null, null, 'Alte cheltuieli directe:'])
  let alteSuma = 0
  for (const [den, p] of alte) { const v = p * s[1]; alteSuma += v; r.push([null, null, den, p, null, v]) }
  r.push([])
  r.push([null, null, 'Total cheltuieli directe:'])
  const td = [s[0], s[1] + alteSuma, s[2], s[3], art[4] + alteSuma + (strica.saltNeexplicat || 0)]
  lab.forEach((l, j) => r.push([null, null, l, td[j]]))
  r.push([])
  const ind = indirecte * td[4], pr = profit * (td[4] + ind)
  r.push([null, null, 'Cheltuieli indirecte:', indirecte, null, ind])
  r.push([null, null, 'Profit:', profit, null, pr])
  r.push([null, null, 'TOTAL GENERAL DEVIZ:', null, null, Math.round((td[4] + ind + pr) * 100) / 100 + (strica.totalGeneral || 0)])
  return r
}
// 4 articole: unul cu fază, un cod repetat (nr intră în cheie), un transport (TONA), un material (BUC.)
export const ARTICOLE_OFERTA = [
  ['001', 'QA01X1    [ 1]', 'SAPATURA SINTETICA IN TEREN', 12.5, '100 MC.', [0, 40, 60, 0]],
  ['002', 'QB02X1', 'MONTAJ TEAVA SINTETICA', 3, 'HM.', [10, 200, 100, 0]],
  ['003', 'QB02X1', 'MONTAJ TEAVA SINTETICA, A DOUA POZITIE', 2, 'HM.', [10, 200, 100, 0]],
  ['004', 'TRZ01', 'TRANSPORT SINTETIC', 20, 'TONA', [0, 0, 0, 5]],
  ['005', '7000001', 'Piesa sintetica', 4, 'BUC.', [25, 0, 0, 0]],
]

/** o foaie SheetJS de jurnal („Baza Date”): etichetele pe rândul `L` (0-based), zilele pe rândul L−1 de la coloana `primaZi`; rânduri = [{ b, c, d, e, f, g, h, q, s, zile: { 'AAAA-LL-ZZ': valoare | celulă } }] */
export const COL = c => { let s = ''; for (let x = c + 1; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s; return s }
export const serial = iso => Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000)
export function foaieJurnal({ L = 21, primaZi = 19, zile = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05'], randuri = [], eticheteStricate = {}, dataRaport = '2026-03-05', extra = {} } = {}) {
  const ws = {}
  const pune = (r, c, v) => { ws[`${COL(c)}${r + 1}`] = typeof v === 'object' && v !== null ? v : (typeof v === 'number' ? { t: 'n', v } : { t: 's', v }) }
  pune(L - 6, 0, 'DATA RAPORTULUI :'); if (dataRaport) pune(L - 6, 2, serial(dataRaport))
  // tabelul de căutare din colțul de sus (numere care NU sunt cantități și nici zile)
  pune(1, 20, 1); pune(1, 21, serial('2026-03-02'))
  pune(L - 1, 0, 'SECȚIUNEA TEHNICĂ'); pune(L - 1, 8, 'STADIU SĂPT.')
  pune(L - 1, 16, eticheteStricate.realizat ?? 'REALIZAT TOTAL'); pune(L - 1, 18, eticheteStricate.rest ?? 'REST DE\r\nREALIZAT')
  const et = { 0: 'POZ.', 1: 'CAPITOL DE LUCRĂRI', 3: 'U.M.', 4: 'CANT.', 5: 'NOTE DE RENUNȚARE', 6: 'NOTE COMANDĂ SUPLIMENTARĂ', 7: 'CANTITATE REVIZUITĂ', 8: 'TOTAL', 16: 'CANTITATE', 17: '%', ...eticheteStricate.L }
  for (const [c, v] of Object.entries(et)) if (v != null) pune(L, Number(c), v)
  // zilele săptămânii curente (9–15) — copii, nu se adună
  zile.slice(0, 7).forEach((z, i) => { if (typeof z === 'string') pune(L, 9 + i, serial(z)) })
  zile.forEach((z, i) => { if (z != null) pune(L - 1, primaZi + i, typeof z === 'object' ? z : serial(z)); pune(L, primaZi + i, 'MON') })
  for (let c = 0; c <= 18; c++) pune(L + 1, c, c)
  randuri.forEach((rd, i) => {
    const r = L + 2 + i
    const m = { b: 1, c: 2, d: 3, e: 4, f: 5, g: 6, h: 7, q: 16, s: 18 }
    for (const [k, c] of Object.entries(m)) if (rd[k] !== undefined) pune(r, c, rd[k])
    for (const [z, v] of Object.entries(rd.zile || {})) { const j = zile.indexOf(z); pune(r, j >= 0 ? primaZi + j : Number(z), v) }
    if (rd.saptamana) rd.saptamana.forEach((v, j) => pune(r, 9 + j, v))
  })
  Object.assign(ws, extra)
  let maxR = 0, maxC = 0
  for (const k of Object.keys(ws)) { const m = /^([A-Z]+)(\d+)$/.exec(k); if (!m) continue; let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64; maxC = Math.max(maxC, c); maxR = Math.max(maxR, +m[2]) }
  ws['!ref'] = `A1:${COL(maxC - 1)}${maxR}`
  return ws
}
