// Teste pentru reguli de afișare E4 (instruiriTrimitere.js): fără rețea / BD.
import { describe, it, expect } from 'vitest'
import { esteTarziu, seTrimiteAutomat, mesajTrimitere } from './instruiriTrimitere.js'

const LA = (d, h, m) => new Date(`${d}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+02:00`)   // iarnă: EET = UTC+2

describe('instruiriTrimitere', () => {
  it('esteTarziu: altă zi SAU de la 09:00 ora României', () => {
    expect(esteTarziu('2027-02-15', LA('2027-02-15', 8, 59))).toBe(false); expect(esteTarziu('2027-02-15', LA('2027-02-15', 9, 0))).toBe(true); expect(esteTarziu('2027-02-15', LA('2027-02-16', 7, 0))).toBe(true)
  })
  it('seTrimiteAutomat: aceeași zi și confirmare dinainte de 08:59:00 (cronul rulează la minute întregi; de la 08:54 trimiterea e imediată, planul beneficiarului)', () => {
    expect(seTrimiteAutomat('2027-02-15', LA('2027-02-15', 8, 58))).toBe(true); expect(seTrimiteAutomat('2027-02-15', LA('2027-02-15', 8, 59))).toBe(false); expect(seTrimiteAutomat('2027-02-14', LA('2027-02-15', 8, 0))).toBe(false)
  })
  it('mesajul de după confirmare NU promite necondiționat trimiterea automată: o condiționează de rolul confirmatorului (MP / șef / administrator) și indică „Trimite acum” pentru alt caz', () => {
    const m = mesajTrimitere('2027-02-15', LA('2027-02-15', 8, 0))
    expect(m).toMatch(/Dacă ai confirmat ca MP, șef de șantier sau administrator/); expect(m).toMatch(/în alt caz folosește „Trimite acum”/); expect(m).not.toMatch(/^ PDF-ul se trimite automat/)
    expect(mesajTrimitere('2027-02-15', LA('2027-02-15', 8, 0))).toMatch(/în ~5 minute/); expect(mesajTrimitere('2027-02-15', LA('2027-02-15', 8, 56))).toMatch(/imediat \(confirmare târzie/)
    expect(mesajTrimitere('2027-02-15', LA('2027-02-15', 8, 59))).toMatch(/Nu se mai trimite automat \(după 08:58/)
    expect(mesajTrimitere('2027-02-15', LA('2027-02-15', 8, 0), false)).toBe('')   // migrarea E4 neaplicată: nicio promisiune despre trimitere
  })
})
