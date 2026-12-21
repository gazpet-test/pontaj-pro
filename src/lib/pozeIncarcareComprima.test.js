// comprima() (src/lib/pozeIncarcare.js) pentru pozele alese DIN GALERIE (21.12.2026): pe iPhone galeria dă fotografii HEIC, pe Android
// pot veni PNG / WebP / HEIC. Contractul verificat aici, cu Image / canvas / URL înlocuite (Node nu le are):
//   * orice imagine pe care browserul o DECODEAZĂ (indiferent de tip: image/heic, image/png...) iese JPEG (toBlob 'image/jpeg', 0,8),
//     latura mare <= 1600 px, URL-ul temporar eliberat;
//   * o imagine pe care browserul NU o poate decoda = eroarea existentă „Imaginea nu poate fi citita. Alege JPEG.” (ecranul o afișează),
//     fără canvas, URL-ul temporar eliberat;
//   * un fișier care nu se declară imagine = „Alege o imagine.”, fără să fie citit.
import { afterEach, beforeEach, it, expect, vi, describe } from 'vitest'
import { comprima } from './pozeIncarcare.js'

let urlCreat, urlEliberat, canvasuri, decodeaza
beforeEach(() => {
  urlCreat = []; urlEliberat = []; canvasuri = []; decodeaza = () => ({ width: 4032, height: 3024 })
  vi.stubGlobal('URL', { createObjectURL: f => { urlCreat.push(f); return 'blob:test/' + urlCreat.length }, revokeObjectURL: u => { urlEliberat.push(u) } })
  // Image falsă: la setarea src „decodează” (onload cu dimensiunile date) sau eșuează (onerror), asincron ca în browser
  vi.stubGlobal('Image', class {
    set src(u) { this._src = u; setTimeout(() => { const d = decodeaza(); if (d) { this.width = d.width; this.height = d.height; this.onload?.() } else this.onerror?.(new Event('error')) }, 0) }
    get src() { return this._src }
  })
  vi.stubGlobal('document', { createElement: tag => {
    if (tag !== 'canvas') throw new Error('element neasteptat ' + tag)
    const c = { width: 0, height: 0, desenat: [], toBlobArgs: null,
      getContext: () => ({ drawImage: (_img, x, y, w, h) => c.desenat.push([x, y, w, h]) }),
      toBlob: (cb, tip, calitate) => { c.toBlobArgs = [tip, calitate]; setTimeout(() => cb(new Blob([new Uint8Array(32)], { type: tip })), 0) } }
    canvasuri.push(c); return c
  } })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('comprima: poze din galerie', () => {
  for (const tip of ['image/heic', 'image/heif', 'image/png', 'image/webp', 'image/jpeg']) {
    it(`${tip} decodabil -> JPEG 0,8, latura mare 1600, URL eliberat`, async () => {
      const f = new File([new Uint8Array(100)], 'galerie', { type: tip })
      const b = await comprima(f)
      expect(b.type).toBe('image/jpeg')
      expect(canvasuri.length).toBe(1)
      expect(canvasuri[0].toBlobArgs).toEqual(['image/jpeg', 0.8])
      expect([canvasuri[0].width, canvasuri[0].height]).toEqual([1600, 1200])     // 4032x3024 -> 1600x1200
      expect(canvasuri[0].desenat).toEqual([[0, 0, 1600, 1200]])
      expect(urlCreat).toEqual([f])
      expect(urlEliberat).toEqual(['blob:test/1'])
    })
  }
  it('imagine mică (portret) nu se mărește', async () => {
    decodeaza = () => ({ width: 900, height: 1200 })
    await comprima(new File([new Uint8Array(10)], 'p', { type: 'image/heic' }))
    expect([canvasuri[0].width, canvasuri[0].height]).toEqual([900, 1200])
  })
  it('imagine pe care browserul NU o decodează (ex. HEIC pe Chrome Android) -> mesajul existent, fără canvas, URL eliberat', async () => {
    decodeaza = () => null
    await expect(comprima(new File([new Uint8Array(10)], 'x.heic', { type: 'image/heic' }))).rejects.toThrow('Imaginea nu poate fi citita. Alege JPEG.')
    expect(canvasuri.length).toBe(0)
    expect(urlEliberat).toEqual(['blob:test/1'])
  })
  it('comprimarea refuzată de browser (toBlob null) -> eroare, URL eliberat', async () => {
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage: () => {} }), toBlob: cb => setTimeout(() => cb(null), 0) }) })
    await expect(comprima(new File([new Uint8Array(10)], 'p', { type: 'image/png' }))).rejects.toThrow('Comprimarea a esuat.')
    expect(urlEliberat).toEqual(['blob:test/1'])
  })
  for (const tip of ['', 'application/pdf', 'video/mp4']) {
    it(`fișier care nu se declară imagine (${tip || 'tip gol'}) -> „Alege o imagine.”, necitit`, async () => {
      await expect(comprima(new File([new Uint8Array(10)], 'f', { type: tip }))).rejects.toThrow('Alege o imagine.')
      expect(urlCreat).toEqual([])
    })
  }
})
