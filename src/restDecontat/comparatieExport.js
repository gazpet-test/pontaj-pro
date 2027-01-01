// Execuție → „💰 Rest de decontat” → „📊 Comparația la o dată”: exportul Excel (xlsx-js-style, deja în proiect). Rândurile vin calculate de
// comparaLaData (jurnalOferta.js) și totaluriCuIndirecte (jurnalEcranLogica.js); aici doar se așază. Valorile sunt CHELTUIELI DIRECTE
// (prețul unitar din ofertă); coloanele „cu indirecte + profit” apar doar unde factorul devizului e cunoscut (oferta încărcată din Doclib).
import * as XLSX_mod from 'xlsx-js-style'
const XLSX = XLSX_mod.default || XLSX_mod

const BORDURA = { top: { style: 'thin', color: { rgb: 'BFBFBF' } }, bottom: { style: 'thin', color: { rgb: 'BFBFBF' } },
  left: { style: 'thin', color: { rgb: 'BFBFBF' } }, right: { style: 'thin', color: { rgb: 'BFBFBF' } } }
const ANTET = { font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: 'FFFFFF' } }, fill: { patternType: 'solid', fgColor: { rgb: '1F5FA8' } },
  alignment: { vertical: 'center', wrapText: true }, border: BORDURA }
const CELULA = { font: { name: 'Calibri', sz: 11 }, border: BORDURA }
const GALBEN = { ...CELULA, fill: { patternType: 'solid', fgColor: { rgb: 'FFF2CC' } } }
const nr = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? '' : Number(v))

const CAMPURI = [['valoare_revizuita', 'Revizuit'], ['valoare_lucrata_in_limita', 'Lucrat (în limita revizuitului)'], ['valoare_decontata', 'Decontat'], ['valoare_nefacturata', 'De facturat']]
export const CAP_TOTAL = (prima) => [prima, 'Articole', 'Fără jurnal', 'Incerte', ...CAMPURI.map(([, e]) => `${e} (directe)`), 'Renunțat prin act, dar lucrat (directe)',
  'Lucrat peste revizuit (directe)', ...CAMPURI.map(([, e]) => `${e} — articole incerte (directe)`), ...CAMPURI.map(([, e]) => `${e} cu indirecte + profit`)]
/** un rând de total: valorile certe, cele ale articolelor incerte (separat, niciodată amestecate) și valorile cu indirecte (sau gol = necunoscut) */
export const randTotal = (eticheta, t, cu) => [eticheta, nr(t.articole), nr(t.fara_jurnal), nr(t.incerte), ...CAMPURI.map(([c]) => nr(t[c])), nr(t.valoare_renuntat_lucrat),
  nr(t.valoare_peste_revizuit), ...CAMPURI.map(([c]) => nr(t[`${c}_incert`])), ...CAMPURI.map(([c]) => (cu && cu.cunoscut ? nr(cu[c]) : ''))]

export const CAP_ARTICOL = ['Obiect', 'Deviz', 'Tip lucrare', 'Nr', 'Cod', 'Denumire', 'UM', 'Preț unitar', 'Cantitate ofertă', 'NR', 'NCS', 'AA', 'Revizuit', 'Sursa revizuitului',
  'Lucrat la dată', 'Decontat la dată', 'De facturat (cant.)', 'De facturat (lei, directe)', 'Renunțat prin act, dar lucrat', 'Rând în jurnal', 'Incert', 'De ce incert', 'Avertismente']
const deCe = a => [...(a.oferta_incert || []), ...(a.revizuit_incert || []), ...(a.lucrat_incert || []), ...(a.jurnal_incert || []), ...(a.decontat_incert || [])].join('; ')
export const randArticol = a => [a.obiect_cod || '', a.deviz_cod || '', a.tip_lucrare || '', a.nr || '', a.cod || '', a.denumire || '', a.um || '', nr(a.pret_unitar),
  nr(a.cantitate_oferta), nr(a.nr_cant), nr(a.ncs_cant), nr(a.aa_cant), nr(a.revizuit), a.revizuit_sursa || '', nr(a.lucrat), nr(a.decontat), nr(a.nefacturat),
  nr(a.valoare_nefacturata), a.renuntat_lucrat ? 'da' : '', a.jurnal_rand ?? '', a.incert ? 'da' : '', deCe(a), (a.avertismente || []).join('; ')]

function foaie(rows, latimi, stil) {
  const ws = XLSX.utils.aoa_to_sheet(rows)
  rows.forEach((row, r) => row.forEach((_, c) => {
    const a = XLSX.utils.encode_cell({ r, c })
    if (!ws[a]) ws[a] = { t: 's', v: '' }
    ws[a].s = r === 0 ? ANTET : (stil ? stil(r, c) : CELULA)
  }))
  ws['!cols'] = latimi.map(w => ({ wch: w }))
  ws['!rows'] = [{ hpt: 45 }]
  if (rows.length > 1) ws['!autofilter'] = { ref: `A1:${XLSX.utils.encode_col(rows[0].length - 1)}${rows.length}` }
  return ws
}

/** Fișierul .xlsx (Uint8Array). rez = comparaLaData; cu = totaluriCuIndirecte; surse = { jurnal, devize fără factor } pentru foaia „Despre”. */
export function construiesteExportComparatie({ rez, cu, proiect, jurnal, generatLa }) {
  const lat = n => [26, ...Array(n - 1).fill(15)]
  const rT = [CAP_TOTAL('Tronson (obiect)'), ...rez.totaluri.pe_tronson.map(t => randTotal(`${t.obiect_cod || '—'} ${t.obiect_nume || ''}`.trim(), t, cu.pe_tronson.get(t.id)))]
  if (rez.totaluri.proiect) rT.push(randTotal('TOTAL PROIECT', rez.totaluri.proiect, cu.proiect))
  const rL = [CAP_TOTAL('Tip de lucrare'), ...rez.totaluri.pe_tip_lucrare.map(t => randTotal(t.tip_lucrare || '—', t, cu.pe_tip_lucrare.get(t.id)))]
  const art = rez.articole
  const rA = [CAP_ARTICOL, ...art.map(randArticol)]
  const rV = [['Rând în jurnal', 'Cod', 'UM', 'Stadiu', 'Lucrat la dată (UM jurnal)', 'De ce'], ...rez.liste.jurnal_de_verificat.map(j => [j.rand, j.cod || '', j.um || '', j.stadiu || '', nr(j.lucrat), j.motiv || ''])]
  const peCheie = new Map(art.map(a => [a.cheie, a]))
  const rR = [CAP_ARTICOL, ...rez.liste.renuntat_lucrat.map(k => randArticol(peCheie.get(k)))]
  const info = [['Ce', 'Valoare'],
    ['Proiect', proiect ? `${proiect.cod_intern || ''} ${proiect.nume || ''}`.trim() : ''],
    ['Data comparației', rez.data],
    ['Jurnal', jurnal ? `${jurnal.fisier || ''} (zile ${jurnal.prima_zi || '—'} – ${jurnal.ultima_zi || '—'})` : 'lipsește'],
    ['Valori', 'CHELTUIELI DIRECTE (prețul unitar din ofertă). „Cu indirecte + profit” = directe × (total general / cheltuieli directe din articole) al devizului, doar unde factorul e cunoscut (oferta din Doclib); altfel gol.'],
    ['Revizuit', 'cantitatea din ofertă + modificările (NR / NCS / AA) citite separat din notele aprobate și actele adiționale active din ERP; unde nu se pot separa, revizuitul e necunoscut (cu motivul); fără modificări în ERP, din coloanele jurnalului'],
    ['Rotunjire', 'fiecare valoare pe articol e rotunjită la bani; totalurile (tronson, tip, proiect) = suma acestor valori' +
      ([...(rez.totaluri.proiect?.diferente_rotunjire || []), ...(cu.proiect?.diferente_rotunjire || [])].length
        ? ` — fără rotunjire pe articol: ${[...(rez.totaluri.proiect?.diferente_rotunjire || []), ...(cu.proiect?.diferente_rotunjire || []).map(x => ({ ...x, camp: `${x.camp} cu indirecte` }))].map(x => `${x.camp} ${x.nerotunjit} (afișat ${x.afisat})`).join('; ')}`
        : '')],
    ['Modificări neluate în calcul', rez.liste.modificari_nelegate.length ? rez.liste.modificari_nelegate.map(m => `${m.cheie || [m.obiect_cod, m.deviz_cod, m.cod].filter(Boolean).join(' · ')}: ${m.motiv}`).join('; ') : '—'],
    ['Lucrat', 'suma cantităților din jurnal până la data aleasă'],
    ['Decontat', 'situațiile detaliate confirmate ale lunilor încheiate până la data aleasă'],
    ['De facturat', 'min(lucrat, revizuit) − decontat, doar articolele certe; cele incerte stau separat'],
    ['Devize fără factor', (cu.devize_fara_factor || []).join(', ') || '—'],
    ['Complet', rez.complet ? 'da' : `nu: ${rez.motive_incomplet.join('; ')}`],
    ['Exportat la', generatLa || ''],
  ]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, foaie(rT, lat(rT[0].length), (r) => (r === rT.length - 1 && rez.totaluri.proiect ? GALBEN : CELULA)), 'Pe tronson')
  XLSX.utils.book_append_sheet(wb, foaie(rL, lat(rL[0].length)), 'Pe tip de lucrare')
  XLSX.utils.book_append_sheet(wb, foaie(rA, [10, 10, 16, 6, 12, 50, 8, 11, 12, 10, 10, 10, 12, 12, 12, 12, 12, 14, 10, 9, 8, 50, 50], (r) => (art[r - 1]?.incert ? GALBEN : CELULA)), 'Pe articol')
  XLSX.utils.book_append_sheet(wb, foaie(rV, [10, 14, 8, 40, 14, 80]), 'De verificat')
  XLSX.utils.book_append_sheet(wb, foaie(rR, [10, 10, 16, 6, 12, 50, 8, 11, 12, 10, 10, 10, 12, 12, 12, 12, 12, 14, 10, 9, 8, 50, 50]), 'Renunțat dar lucrat')
  XLSX.utils.book_append_sheet(wb, foaie(info, [22, 120]), 'Despre')
  return XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true })
}

export const numeFisierComparatie = (cod, data) => `Comparatie_jurnal_${String(cod || 'proiect').replace(/[^A-Za-z0-9_-]+/g, '_')}_${String(data).split('-').reverse().join('.')}.xlsx`
