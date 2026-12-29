// Mențiunile „@nume” (chatMentiuni.js): contractul din antet, cu valori scrise de mână (nume inventate).
import { describe, it, expect } from 'vitest'
import { gasesteMentiuni, impartePeMentiuni, mentioneaza, interogareActiva, filtreazaMembri, inlocuiesteMentiune, tiparLike, tiparNumeMaiLungi, prenume, normalizeazaNume } from './chatMentiuni.js'

const ION = { user_id: 'u-ion', nume: 'Ion' }
const ION_POP = { user_id: 'u-ionpop', nume: 'Ion Pop' }
const ANA = { user_id: 'u-ana', nume: 'Ana Marin' }
const STEF = { user_id: 'u-stef', nume: 'Ștefan Țăranu' }
const MEMBRI = [ION, ION_POP, ANA, STEF]
const poz = (t, m = MEMBRI) => gasesteMentiuni(t, m).map(x => [x.start, x.end, x.user_id])

describe('recunoașterea mențiunilor', () => {
  it('la început, după spațiu / paranteză / rând nou; NU într-un mail', () => {
    expect(poz('@Ana Marin vino')).toEqual([[0, 10, 'u-ana']])
    expect(poz('salut (@Ana Marin)')).toEqual([[7, 17, 'u-ana']])
    expect(poz('rând\n@Ana Marin')).toEqual([[5, 15, 'u-ana']])
    expect(poz('scrie la ana@Ana Marin.ro')).toEqual([])
    expect(poz('x1@Ana Marin')).toEqual([])
  })
  it('punctuația după nume e graniță; litera / cifra nu', () => {
    expect(poz('@Ana Marin, @Ana Marin. @Ana Marin!')).toEqual([[0, 10, 'u-ana'], [12, 22, 'u-ana'], [24, 34, 'u-ana']])
    expect(poz('@Ana Marinescu')).toEqual([])
    expect(poz('@Ana Marin2')).toEqual([])
  })
  it('nume suprapuse: câștigă cel mai lung; „Ion Popescu” nu e nici Ion Pop, ci Ion', () => {
    expect(poz('@Ion Pop azi')).toEqual([[0, 8, 'u-ionpop']])
    expect(poz('@Ion azi')).toEqual([[0, 4, 'u-ion']])
    expect(poz('@Ion Popescu')).toEqual([[0, 4, 'u-ion']])
    // ordinea din listă nu contează
    expect(poz('@Ion Pop', [ION_POP, ION])).toEqual([[0, 8, 'u-ionpop']])
  })
  it('fără diferență de majuscule, inclusiv pe diacritice; diacriticele lipsă nu se potrivesc (ca ILIKE)', () => {
    expect(poz('@ana marin')).toEqual([[0, 10, 'u-ana']])
    expect(poz('@ȘTEFAN ȚĂRANU')).toEqual([[0, 14, 'u-stef']])
    expect(poz('@ștefan țăranu')).toEqual([[0, 14, 'u-stef']])
    expect(poz('@Stefan Taranu')).toEqual([])
  })
  it('două mențiuni; nume care nu e printre membri = text simplu', () => {
    expect(poz('@Ion Pop și @Ana Marin')).toEqual([[0, 8, 'u-ionpop'], [12, 22, 'u-ana']])
    expect(poz('@Vasile Necunoscut')).toEqual([])
    expect(poz('@ Ana Marin')).toEqual([])
  })
  it('nume cu caractere speciale de regex / LIKE se potrivesc literal', () => {
    const ciudat = [{ user_id: 'u-x', nume: 'Dan (a.b)* 50%_x\\y' }]
    expect(poz('@Dan (a.b)* 50%_x\\y gata', ciudat)).toEqual([[0, 19, 'u-x']])
    expect(poz('@Dan (aXb)* 50%_x\\y', ciudat)).toEqual([])
    expect(poz('@Dan (a.b) 50%_x\\y', ciudat)).toEqual([])
  })
  it('spațiile multiple din profil se comprimă (forma contractului)', () => {
    expect(normalizeazaNume('  Ana \t  Marin ')).toBe('Ana Marin')
    expect(poz('@Ana Marin', [{ user_id: 'u-ana', nume: 'Ana   Marin' }])).toEqual([[0, 10, 'u-ana']])
    expect(poz('@Ana  Marin', [{ user_id: 'u-ana', nume: 'Ana Marin' }])).toEqual([])
  })
  it('bucățile de afișat și „mă menționează?”', () => {
    expect(impartePeMentiuni('salut @Ion Pop, vezi\nasta', MEMBRI)).toEqual([{ text: 'salut ' }, { text: '@Ion Pop', user_id: 'u-ionpop' }, { text: ', vezi\nasta' }])
    expect(impartePeMentiuni('<b>@Ana Marin</b>', MEMBRI)).toEqual([{ text: '<b>' }, { text: '@Ana Marin', user_id: 'u-ana' }, { text: '</b>' }])
    expect(impartePeMentiuni('', MEMBRI)).toEqual([])
    expect(mentioneaza('hei @Ion Pop', 'u-ionpop', MEMBRI)).toBe(true)
    expect(mentioneaza('hei @Ion Pop', 'u-ion', MEMBRI)).toBe(false)
    expect(mentioneaza('hei @Ion Pop', 'u-ion', [])).toBe(false)
  })
  it('prenumele pentru notificare (profiles.name = „NUME PRENUME”)', () => {
    expect(prenume('POPESCU ANA MARIA')).toBe('ANA MARIA')
    expect(prenume('Ion')).toBe('Ion')
    expect(prenume('')).toBe('Cineva')
  })
})

describe('compozitorul: „@” în curs, filtrarea, înlocuirea', () => {
  it('interogarea activă la cursor (și la mijlocul textului)', () => {
    expect(interogareActiva('salut @an', 9)).toEqual({ start: 6, interogare: 'an' })
    expect(interogareActiva('@', 1)).toEqual({ start: 0, interogare: '' })
    expect(interogareActiva('salut @an și restul', 9)).toEqual({ start: 6, interogare: 'an' })
    expect(interogareActiva('ana@firma', 9)).toBeNull()
    expect(interogareActiva('@an\nx', 5)).toBeNull()
    expect(interogareActiva('@ an', 4)).toBeNull()
    expect(interogareActiva('@Ion Pop ', 9)).toBeNull()          // după alegere lista nu se redeschide
    expect(interogareActiva('@ion p', 6)).toEqual({ start: 0, interogare: 'ion p' })
  })
  it('filtrarea: orice cuvânt care începe așa, fără diacritice / majuscule; fără mine, fără inactivi, fără nume', () => {
    const m = [...MEMBRI, { user_id: 'eu', nume: 'Ana Eu' }, { user_id: 'u-in', nume: 'Ana Inactiva', activ: false }, { user_id: 'u-fara', nume: null }]
    const nume = (q) => filtreazaMembri(m, q, 'eu').map(x => x.nume)
    expect(nume('')).toEqual(['Ana Marin', 'Ion', 'Ion Pop', 'Ștefan Țăranu'])
    expect(nume('ma')).toEqual(['Ana Marin'])
    expect(nume('TARA')).toEqual(['Ștefan Țăranu'])
    expect(nume('stef')).toEqual(['Ștefan Țăranu'])
    expect(nume('po')).toEqual(['Ion Pop'])
    expect(nume('ion p')).toEqual(['Ion Pop'])
    expect(nume('arin')).toEqual([])
    expect(filtreazaMembri([], 'a', 'eu')).toEqual([])
  })
  it('înlocuirea la mijlocul textului: „@Nume ” în locul interogării, cursorul după spațiu', () => {
    expect(inlocuiesteMentiune('salut @an și restul', 6, 9, 'Ana Marin')).toEqual({ text: 'salut @Ana Marin și restul', cursor: 17 })
    expect(inlocuiesteMentiune('@io', 0, 3, 'Ion Pop')).toEqual({ text: '@Ion Pop ', cursor: 9 })
    expect(inlocuiesteMentiune('x @a', 2, 4, 'Ana   Marin')).toEqual({ text: 'x @Ana Marin ', cursor: 13 })
  })
})

describe('citirea „ai mențiuni necitite”', () => {
  it('tiparul ILIKE scapă \\ % _ și neutralizează * (PostgREST)', () => {
    expect(tiparLike('Ana Marin')).toBe('%@Ana Marin%')
    expect(tiparLike('Dan 50%_x\\y*')).toBe('%@Dan 50\\%\\_x\\\\y_%')
    expect(tiparLike('  ')).toBeNull()
  })
})

describe('suprapuneri (Jak r1)', () => {
  it('doi membri cu același nume sunt menționați amândoi; un nume mai lung din listă câștigă', () => {
    const doi = [{ user_id: 'a', nume: 'ION POP' }, { user_id: 'b', nume: 'Ion Pop' }]
    expect(mentioneaza('salut @ion pop', 'a', doi)).toBe(true)
    expect(mentioneaza('salut @ion pop', 'b', doi)).toBe(true)
    expect(mentioneaza('@Ion Pop', 'c', [{ user_id: 'c', nume: 'Ion' }, ...doi])).toBe(false)
    expect(mentioneaza('@Ion Pop', 'c', [{ user_id: 'c', nume: 'Ion' }])).toBe(true)
  })
  it('tiparul numelor care încep cu al meu: caractere scăpate, spațiul prinde și spații multiple', () => {
    expect(tiparNumeMaiLungi(' POP_A  50% ')).toBe('%POP\\_A%50\\%%')
    expect(tiparNumeMaiLungi('')).toBeNull()
  })
})
