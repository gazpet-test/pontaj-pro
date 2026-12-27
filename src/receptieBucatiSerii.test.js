import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { seriiDuplicate, sablonTip, areUnghi } from './receptieBucatiSerii.js'
import { cheieDubluraRand, serieCanon } from './izoDocumenteLogica.js'

// nomenclatorul ca pe server (supabase/tests/izometrie_e2a_schelet.sql:73–75: id, nume, categorie, cheie): țeavă 1, tub 2 (categoria 'teava',
// cheia 'tub_protectie' → pe server tip_cod 'alt'), curbă 3, robinet 11, fitinguri 12
const TIPURI = {
  1: { id: 1, nume: 'Țeavă conductă', categorie: 'teava', cheie: 'teava', are_lungime: true },
  2: { id: 2, nume: 'Tub de protecție', categorie: 'teava', cheie: 'tub_protectie', are_lungime: true },
  3: { id: 3, nume: 'Curbă', categorie: 'fiting', cheie: 'curba', are_lungime: false },
  11: { id: 11, nume: 'Robinet', categorie: 'armatura', cheie: 'robinet', are_lungime: false },
  12: { id: 12, nume: 'Fitinguri', categorie: 'fiting', cheie: 'fitinguri', are_lungime: false },
}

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

// review r2 #1537 (P1 + P2): identitatea bucății = regulile EXISTENTE ale registrului (izoDocumenteLogica.cheieDubluraRand), nu „serie unică”
describe('recepția de bucăți: cheia de dublură e cea a registrului (țeavă / curbă / armătură)', () => {
  // oglinda lui fn_izo_tip_cod (20261102a_izometrie_e2a_registru.sql): CASE cheie WHEN 'teava' → teava, WHEN 'curba' → curba, ELSE 'alt'
  it('tipul → forma cheii, după CHEIE ca pe server: curba → curbe, teava → țeavă, tubul de protecție (categoria teava, cheia tub_protectie) și restul → alt (serie + tip)', () => {
    expect(sablonTip(TIPURI[3])).toBe('lista_ambalare_curbe')
    expect(sablonTip(TIPURI[1])).toBe('aviz_teava')
    expect(sablonTip(TIPURI[2])).toBe('aviz_armaturi')   // jak r2 P1: pe 13fe73bd era pus la țeavă după categorie
    expect(sablonTip(TIPURI[11])).toBe('aviz_armaturi')
    expect(sablonTip(TIPURI[12])).toBe('aviz_armaturi')
    expect(sablonTip(undefined)).toBe('aviz_armaturi')
    expect(areUnghi(TIPURI[3])).toBe(true)
    expect(areUnghi(TIPURI[12])).toBe(false)
    expect(areUnghi({ id: 99, nume: 'Curbă indusă', categorie: 'fiting', cheie: 'altele' })).toBe(false)   // numele nu decide, cheia da
  })
  it('țeavă „T-100” și tub de protecție „T 100”: chei diferite pe server (teava vs alt) → NU e dublură (pe 13fe73bd formularul refuza)', () => {
    expect(seriiDuplicate([{ tip_material_id: 1, serie: 'T-100' }, { tip_material_id: 2, serie: 'T 100' }], TIPURI)).toBe('')
    // două tuburi cu aceeași serie canonică = dublură pe forma serie + tip
    expect(seriiDuplicate([{ tip_material_id: 2, serie: 'T-100' }, { tip_material_id: 2, serie: 'T 100' }], TIPURI)).toMatch(/Seria „T-100” pe tipul „Tub de protecție” apare de două ori/)
  })
  // exemplul din supabase/tests/izometrie_e3.test.sql (E11d–f): seria 870, șarja 2520914, 22,5° și 30° = două curbe distincte în registru
  it('curbe: aceeași serie + șarjă la 22,5° și la 30° = două bucăți legitime (pe fb743146 recepția era refuzată)', () => {
    const linii = [{ tip_material_id: 3, serie: '870', sarja: '2520914', unghi_curba: '22,5' }, { tip_material_id: 3, serie: '870', sarja: '2520914', unghi_curba: '30' }]
    expect(seriiDuplicate(linii, TIPURI)).toBe('')
    // aceeași cheie ca a registrului, calculată independent din regula E3
    const chei = linii.map(l => cheieDubluraRand({ serie_canon: serieCanon(l.serie), sarja: l.sarja, unghi_doc: Number(l.unghi_curba.replace(',', '.')) }, 'lista_ambalare_curbe'))
    expect(new Set(chei).size).toBe(2)
  })
  it('curbe: aceeași serie + șarjă + același unghi (22,5 scris și 22.5) = dublură, cu șarja și unghiul în mesaj', () => {
    const m = seriiDuplicate([{ tip_material_id: 3, serie: '870', sarja: '2520914', unghi_curba: '22,5' }, { tip_material_id: 3, serie: '8-70', sarja: '2520914', unghi_curba: 22.5 }], TIPURI)
    expect(m).toMatch(/Curba „870” \/ șarja „2520914” la 22,5°/)
    expect(m).toMatch(/rândurile 1 și 2/)
    expect(m).toMatch(/„8-70” e aceeași serie scrisă altfel/)
  })
  it('curbe: aceeași serie, altă șarjă, același unghi = distincte', () => {
    expect(seriiDuplicate([{ tip_material_id: 3, serie: '870', sarja: '2520914', unghi_curba: '30' }, { tip_material_id: 3, serie: '870', sarja: '2520915', unghi_curba: '30' }], TIPURI)).toBe('')
  })
  it('țeavă: „999TS00101” și „999 TS 00101” sunt aceeași serie (seria canonică, ca serie_canon din bază) → dublură (pe fb743146 trecea)', () => {
    const m = seriiDuplicate([{ tip_material_id: 1, serie: '999TS00101' }, { tip_material_id: 1, serie: '999 TS 00101' }], TIPURI)
    expect(m).toMatch(/Seria „999TS00101” apare de două ori/)
    expect(m).toMatch(/rândurile 1 și 2 \(„999 TS 00101” e aceeași serie scrisă altfel\)/)
    expect(seriiDuplicate([{ tip_material_id: 1, serie: '999TS00101' }, { tip_material_id: 1, serie: '999.ts_00101' }], TIPURI)).toMatch(/aceeași serie scrisă altfel/)
  })
  it('țeavă: șarja / unghiul nu intră în cheie (aceeași serie cu altă șarjă = tot dublură)', () => {
    expect(seriiDuplicate([{ tip_material_id: 1, serie: '247EK08603', sarja: 'A' }, { tip_material_id: 1, serie: '247EK08603', sarja: 'B' }], TIPURI)).toMatch(/„247EK08603”/)
  })
  it('armături: aceeași serie pe tipuri diferite = distincte; aceeași serie pe același tip = dublură, cu tipul în mesaj', () => {
    expect(seriiDuplicate([{ tip_material_id: 11, serie: 'R-77' }, { tip_material_id: 12, serie: 'R-77' }], TIPURI)).toBe('')
    const m = seriiDuplicate([{ tip_material_id: 11, serie: 'R-77' }, { tip_material_id: 11, serie: 'R 77' }], TIPURI)
    expect(m).toMatch(/Seria „R-77” pe tipul „Robinet” apare de două ori/)
  })
})

describe('ReceptieBucatiModal: comportamentul de azi + două gărzi locale, fără registru / lacăt în browser', () => {
  const src = readFileSync(new URL('./ReceptieBucatiModal.jsx', import.meta.url), 'utf8').split('\r').join('')
  it('nu mai importă garda cu registru local / lacăt între taburi (regula ține de bază, separat)', () => {
    expect(src).not.toMatch(/receptieBucatiGarda|navigator\.locks|localStorage|receptie_cheie/)
    expect(src).toMatch(/import \{ seriiDuplicate, areLungime, areUnghi \} from '\.\/receptieBucatiSerii\.js'/)
    expect(src).not.toMatch(/\nconst areUnghi = /)   // o singură definiție (ecran + cheia de dublură)
  })
  it('al doilea click pe același buton nu trimite a doua oară (ref sincron + „salvat”), dublurile (cu nomenclatorul) sunt refuzate la validare', () => {
    expect(src).toMatch(/if \(inZbor\.current \|\| salvat\) return\n\s*const err = validare\(\)/)
    expect(src).toMatch(/const dup = seriiDuplicate\(linii, tipuriMap\)\n\s*if \(dup\) return dup/)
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
