// Exclusiv date inventate: fără nume, prețuri sau cantități copiate din proiect.
import XLSX from 'xlsx-js-style'

export function fixture() {
  const ws = { '!ref': 'A1:U28',
    B22: { t: 's', v: 'CAPITOL DE LUCRĂRI' }, D22: { t: 's', v: 'U.M.' }, E22: { t: 's', v: 'CANT.' },
    T21: { t: 'n', v: 45782 }, U21: { t: 'n', v: 45783 },
    B24: { t: 's', v: 'Obiect nr.' }, C24: { t: 's', v: '99 TRONSON FICTIV' },
    B25: { t: 's', v: 'STADIUL FIZIC :' }, C25: { t: 's', v: '9.9.9/1 Firul conductei' },
    B26: { t: 's', v: 'GA04J1' }, C26: { t: 's', v: 'Articol sintetic pentru test' }, D26: { t: 's', v: 'HM.' },
    T26: { t: 'n', v: 2.25 }, U26: { t: 'n', v: -0.5 },
    B27: { t: 's', v: 'GA04J1' }, C27: { t: 's', v: 'Alt rând sintetic' }, D27: { t: 's', v: 'HM.' },
    T27: { t: 'n', v: 0 }, U27: { t: 'n', v: 3.75 },
  }
  return { SheetNames: ['Baza Date'], Sheets: { 'Baza Date': ws } }
}
export function roundtrip(wb) {
  return XLSX.read(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer', cellFormula: true, sheetStubs: true, cellNF: true })
}
