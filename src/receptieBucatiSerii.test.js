import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { seriiDuplicate } from './receptieBucatiSerii.js'

describe('recepția de bucăți: seriile din formular sunt distincte', () => {
  it('serii diferite / fără serie = nimic de reproșat', () => {
    expect(seriiDuplicate([{ serie: 'A1' }, { serie: 'A2' }, { serie: '' }, { serie: null }, {}])).toBe('')
    expect(seriiDuplicate([])).toBe('')
    expect(seriiDuplicate(undefined)).toBe('')
  })
  it('aceeași serie de două ori (și cu spații / litere mici) = refuz, cu rândurile', () => {
    const m = seriiDuplicate([{ serie: 'S1' }, { serie: 'X' }, { serie: ' s1 ' }])
    expect(m).toMatch(/„S1”/)
    expect(m).toMatch(/rândurile 1 și 3/)
  })
  it('rândurile fără serie nu se consideră duplicate între ele', () => {
    expect(seriiDuplicate([{ serie: '' }, { serie: '  ' }, { serie: null }])).toBe('')
  })
})

describe('ReceptieBucatiModal: comportamentul de azi + două gărzi locale, fără registru / lacăt în browser', () => {
  const src = readFileSync(new URL('./ReceptieBucatiModal.jsx', import.meta.url), 'utf8').split('\r').join('')
  it('nu mai importă garda cu registru local / lacăt între taburi (regula ține de bază, separat)', () => {
    expect(src).not.toMatch(/receptieBucatiGarda|navigator\.locks|localStorage|receptie_cheie/)
    expect(src).toMatch(/import \{ seriiDuplicate \} from '\.\/receptieBucatiSerii\.js'/)
  })
  it('al doilea click pe același buton nu trimite a doua oară (ref sincron + „salvat”), seriile duplicate sunt refuzate la validare', () => {
    expect(src).toMatch(/if \(inZbor\.current \|\| salvat\) return\n\s*const err = validare\(\)/)
    expect(src).toMatch(/const dup = seriiDuplicate\(linii\)\n\s*if \(dup\) return dup/)
    expect(src).toMatch(/const \{ error \} = await supabase\.from\('magazie_bucati'\)\.insert\(rows\)\n\s*if \(error\) throw error\n\s*setSalvat\(true\)/)
    expect(src).toMatch(/disabled=\{saving \|\| salvat \|\| linii\.length === 0\}/)
  })
  it('eroarea la legarea packing list-ului de comandă se vede (recepția rămâne salvată); 0 rânduri sau o excepție = tot „nu s-a legat”, nu „salvare eșuată”', () => {
    expect(src).toMatch(/const \{ data: dPl, error: ePl \} = await supabase\.from\('comenzi_furnizor'\)\n\s*\.update\(\{ packing_list_path: mtcPath, updated_at: new Date\(\)\.toISOString\(\) \}\)\n\s*\.eq\('id', comandaFurnizorId\)\.select\('id'\)\n\s*if \(ePl\) throw ePl\n\s*if \(!Array\.isArray\(dPl\) \|\| dPl\.length !== 1\) throw new Error\(/)
    expect(src).toMatch(/\} catch \(ePl\) \{ console\.error\('packing_list_path update:', ePl\); notaPl = /)
    expect(src).toMatch(/packing list-ul NU s-a putut lega de comandă/)
    expect(src).not.toMatch(/\/\* nu blochează recepția \*\//)
  })
  it('închiderea amânată de după salvare stă într-un ref și se anulează la demontare / închidere (r2, P1)', () => {
    expect(src).toMatch(/const inchidereAmanata = useRef\(null\)\n\s*const deschis = useRef\(false\)\n\s*useEffect\(\(\) => \{\n\s*deschis\.current = !!open\n\s*return \(\) => \{ deschis\.current = false; clearTimeout\(inchidereAmanata\.current\); inchidereAmanata\.current = null \}\n\s*\}, \[open\]\)/)
    // r7: răspunsul sosit după închidere nu mai programează temporizatorul (părintele e totuși anunțat)
    expect(src).toMatch(/onSuccess\?\.\(rows\.length\)\n\s*\/\/[^\n]*\n\s*if \(!deschis\.current\) return\n\s*flash\(notaPl \? 'err' : 'ok'/)
    expect(src).toMatch(/inchidereAmanata\.current = setTimeout\(\(\) => onClose\?\.\(\), notaPl \? 4000 : 900\)/)
    expect(src).not.toMatch(/\n\s*setTimeout\(\(\) => onClose/)
  })
})
