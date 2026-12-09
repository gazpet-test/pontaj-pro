// TKT-2026-0399 (Jak #1301 r1): deschiderea cărții scanate — protecția CVE-2024-4367 și identitatea fiecărei încărcări.
// Mediu node: pdf.js e înlocuit cu un fals pe window.pdfjsLib (în aplicație vine din CDN).
import { describe, it, expect, beforeEach } from 'vitest'
import { OPTIUNI_PDFJS, deschideCarteScanata } from './CtcPaginiCarte.jsx'

const fisier = (nume, tip = 'application/pdf') => ({ name: nume, type: tip, size: 3, arrayBuffer: async () => new Uint8Array([37, 80, 68]).buffer })

describe('deschideCarteScanata', () => {
  let apeluri
  beforeEach(() => {
    apeluri = []
    globalThis.window = { pdfjsLib: { GlobalWorkerOptions: {}, getDocument: (o) => { apeluri.push(o); return { promise: Promise.resolve({ numPages: 6, destroy() {} }) } } } }
  })

  it('PDF-ul se deschide cu isEvalSupported:false și fără XFA (CVE-2024-4367)', async () => {
    expect(OPTIUNI_PDFJS).toMatchObject({ isEvalSupported: false, enableXfa: false })
    await deschideCarteScanata(fisier('carte.pdf'))
    expect(apeluri[0]).toMatchObject({ isEvalSupported: false, enableXfa: false })
    expect(apeluri[0].data).toBeInstanceOf(Uint8Array)
  })

  it('două încărcări cu ACELAȘI nume au identități diferite (miniaturile nu se reutilizează)', async () => {
    const a = await deschideCarteScanata(fisier('carte.pdf'))
    const b = await deschideCarteScanata(fisier('carte.pdf'))
    expect(a.nume).toBe(b.nume)
    expect(a.id).not.toBe(b.id)
    expect(b.nrPagini).toBe(6)
  })

  it('alt tip de fișier → eroare, pdf.js neapelat', async () => {
    await expect(deschideCarteScanata(fisier('poza.jpg', 'image/jpeg'))).rejects.toThrow(/PDF/)
    expect(apeluri).toHaveLength(0)
  })
})
