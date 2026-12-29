// Mesajele vocale, partea fără ecran (chatVocal.js): formatul după contract (tipurile admise de 20270327a), durata, textul mesajului
// (același ca al serverului), explicațiile la microfon refuzat și CONTROLORUL înregistrării cu un MediaRecorder / microfon FALS:
// microfonul cerut doar la pornire, eliberat mereu, oprire automată la 5 minute, fila ascunsă / microfonul pierdut = oprire cu păstrare,
// renunțarea cât se cere permisiunea, marcajul unei file închise.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  formatDinTip, alegeTip, textDurata, continutVocal, rezumatVocal, durataDeclarata, verificaVocal, motivMicrofon, textMotiv,
  creeazaInregistrare, inregistrarePierduta, poateFiVocal, DURATA_MAXIMA_S,
} from './chatVocal.js'
import { stocareMemorie } from './chatMotor.js'
import { MIME_AUDIO } from './chatDocumenteFals.testutil.js'

// copia tabelului „inregistrare” din fixtura migrării (supabase/tests/fixtures/20270327a_chat_audio_tipuri.json, PR #1549)
const INREGISTRARE = [
  ['audio/webm;codecs=opus', 'webm', 'audio/webm'], ['audio/webm', 'webm', 'audio/webm'], ['audio/ogg;codecs=opus', 'ogg', 'audio/ogg'],
  ['audio/mp4', 'm4a', 'audio/mp4'], ['audio/mp4;codecs=mp4a.40.2', 'm4a', 'audio/mp4'], ['audio/aac', 'aac', 'audio/aac'],
  ['audio/mpeg', 'mp3', 'audio/mpeg'], ['audio/wav', 'wav', 'audio/wav'],
]
const FIXTURA = path.resolve(__dirname, '../../supabase/tests/fixtures/20270327a_chat_audio_tipuri.json')
const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
const UA_PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'

describe('formatul', () => {
  it('ce raportează înregistrarea → extensia și tipul canonic (fixtura contractului); orice altceva = null', () => {
    for (const [tip, ext, mime] of INREGISTRARE) expect(formatDinTip(tip)).toEqual({ extensie: ext, mime })
    for (const t of ['video/webm', 'audio/x-m4a', 'audio/flac', 'audio/3gpp', '', null, 'audio/webm2']) expect(formatDinTip(t)).toBeNull()
    expect(formatDinTip('AUDIO/WEBM; codecs=opus')).toEqual({ extensie: 'webm', mime: 'audio/webm' })
  })
  it('extensiile și tipurile alese sunt exact cele ale listei pozitive a serverului', () => {
    for (const [, ext, mime] of INREGISTRARE) expect(MIME_AUDIO[ext]).toBe(mime)
  })
  it.skipIf(!fs.existsSync(FIXTURA))('paritate cu fixtura migrării (după îmbinarea ei)', () => {
    const f = JSON.parse(fs.readFileSync(FIXTURA, 'utf8'))
    expect(f.inregistrare).toEqual(INREGISTRARE)
  })
  it('iPhone: mp4 întâi; Android / calculator: webm (opus) întâi; doar ce suportă browserul', () => {
    const MR = sup => ({ isTypeSupported: t => sup.includes(t) })
    expect(alegeTip(MR(['audio/mp4', 'audio/webm;codecs=opus']), { ua: UA_IPHONE })).toBe('audio/mp4')
    expect(alegeTip(MR(['audio/mp4', 'audio/webm;codecs=opus']), { ua: UA_ANDROID })).toBe('audio/webm;codecs=opus')
    expect(alegeTip(MR(['audio/mp4']), { ua: UA_PC })).toBe('audio/mp4')
    expect(alegeTip(MR([]), { ua: UA_PC })).toBeNull()
    expect(alegeTip({}, { ua: UA_PC })).toBeNull()
    // iPad cu „mod desktop” (Macintosh + atingeri)
    expect(alegeTip(MR(['audio/mp4', 'audio/webm']), { ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', atingeri: 5 })).toBe('audio/mp4')
  })
})

describe('durata și textul', () => {
  it('textul mesajului e EXACT al serverului (chr(127908) + „ Mesaj vocal (m:ss)”)', () => {
    expect(continutVocal(42)).toBe('\u{1F3A4} Mesaj vocal (0:42)')
    expect(continutVocal(300)).toBe('\u{1F3A4} Mesaj vocal (5:00)')
    expect(continutVocal(61)).toBe('\u{1F3A4} Mesaj vocal (1:01)')
    expect(rezumatVocal(42)).toBe('Mesaj vocal (0:42)')
    expect(textDurata(0)).toBe('0:00')
    expect(poateFiVocal({ content: continutVocal(5) })).toBe(true)
    expect(poateFiVocal({ content: 'Mesaj vocal (0:05)' })).toBe(false)
  })
  it('durata declarată: rotunjită, 1..300; sub o jumătate de secundă = prea scurt', () => {
    expect(durataDeclarata(499)).toBeNull()
    expect(durataDeclarata(500)).toBe(1)
    expect(durataDeclarata(1499)).toBe(1)
    expect(durataDeclarata(1500)).toBe(2)
    expect(durataDeclarata(42_400)).toBe(42)
    expect(durataDeclarata(301_000)).toBe(300)
    expect(durataDeclarata(NaN)).toBeNull()
  })
  it('verificarea înainte de trimitere: format, durată, mărime', () => {
    const blob = new Blob([new Uint8Array(10)], { type: 'audio/webm' })
    expect(verificaVocal({ blob, durata_s: 42, extensie: 'webm', mime: 'audio/webm' })).toMatchObject({ ok: true, marime: 10 })
    expect(verificaVocal({ blob, durata_s: 42, extensie: 'webm', mime: 'audio/mp4' }).ok).toBe(false)
    expect(verificaVocal({ blob, durata_s: 0, extensie: 'webm', mime: 'audio/webm' }).ok).toBe(false)
    expect(verificaVocal({ blob, durata_s: 301, extensie: 'webm', mime: 'audio/webm' }).ok).toBe(false)
    expect(verificaVocal({ blob, durata_s: 4.5, extensie: 'webm', mime: 'audio/webm' }).ok).toBe(false)
    expect(verificaVocal({ blob: new Blob([]), durata_s: 4, extensie: 'webm', mime: 'audio/webm' }).ok).toBe(false)
  })
})

describe('microfonul refuzat / lipsă: explicație simplă, pe telefon', () => {
  it('motivele după numele erorii', () => {
    expect(motivMicrofon({ name: 'NotAllowedError' })).toBe('refuzat')
    expect(motivMicrofon({ name: 'SecurityError' })).toBe('refuzat')
    expect(motivMicrofon({ name: 'NotFoundError' })).toBe('fara_microfon')
    expect(motivMicrofon({ name: 'NotReadableError' })).toBe('ocupat')
    expect(motivMicrofon({ name: 'Ceva' })).toBe('eroare')
  })
  it('iPhone: Setări → Safari → Microfon; Android: lacătul / Permisiuni; calculator: lacătul din bara adresei', () => {
    expect(textMotiv('refuzat', { ua: UA_IPHONE })).toContain('Setări → Safari → Microfon')
    expect(textMotiv('refuzat', { ua: UA_ANDROID })).toContain('Permisiuni → Microfon')
    expect(textMotiv('refuzat', { ua: UA_PC })).toContain('lacătul din stânga adresei')
    expect(textMotiv('refuzat', { ua: UA_PC })).not.toContain('iPhone')
  })
})

// ─── controlorul, cu un microfon / MediaRecorder fals ───
function scena({ suport = ['audio/webm;codecs=opus', 'audio/webm'], raportat = null, eroareMicrofon = null, amanaMicrofon = false, vizibil = 'visible' } = {}) {
  let t = 1_000_000
  const timere = new Map(); let n = 0
  const piste = []
  let elibMicrofon = null
  const cereri = []
  const documentul = new EventTarget(); documentul.visibilityState = vizibil
  const fereastra = new EventTarget()
  class MR {
    static isTypeSupported(x) { return suport.includes(x) }
    constructor(stream, opt) { this.stream = stream; this.mimeType = raportat ?? opt?.mimeType ?? 'audio/webm'; this.state = 'inactive'; MR.ultim = this }
    start(ms) { this.state = 'recording'; this.felie = ms }
    stop() {
      if (this.state === 'inactive') return
      this.state = 'inactive'
      Promise.resolve().then(() => { this.ondataavailable?.({ data: new Blob([new Uint8Array(1234)]) }); this.onstop?.() })
    }
  }
  const navigatorul = {
    userAgent: UA_ANDROID, maxTouchPoints: 0,
    mediaDevices: {
      getUserMedia: c => {
        cereri.push(c)
        if (eroareMicrofon) return Promise.reject(Object.assign(new Error('x'), { name: eroareMicrofon }))
        const pista = { oprit: false, onended: null, stop() { this.oprit = true } }
        piste.push(pista)
        const s = { getTracks: () => [pista] }
        if (amanaMicrofon) return new Promise(res => { elibMicrofon = () => res(s) })
        return Promise.resolve(s)
      },
    },
  }
  const stocare = stocareMemorie()
  const stari = []
  const mediu = {
    navigatorul, MediaRecorder: MR, documentul, fereastra, stocare, uid: 'u1',
    acum: () => t,
    setTimeout: (f, ms) => { const id = ++n; timere.set(id, { f, la: t + ms, tip: 't' }); return id },
    clearTimeout: id => timere.delete(id),
    setInterval: (f, ms) => { const id = ++n; timere.set(id, { f, la: t + ms, ms, tip: 'i' }); return id },
    clearInterval: id => timere.delete(id),
  }
  // trece timpul: rulează temporizările ajunse la scadență, în ordine
  const trece = async ms => {
    const tinta = t + ms
    for (;;) {
      const urm = [...timere.entries()].filter(([, x]) => x.la <= tinta).sort((a, b) => a[1].la - b[1].la)[0]
      if (!urm) break
      const [id, x] = urm
      t = x.la
      if (x.tip === 'i') x.la += x.ms; else timere.delete(id)
      x.f()
      await new Promise(r => setTimeout(r, 0))
    }
    t = tinta
    await new Promise(r => setTimeout(r, 0))
  }
  const c = creeazaInregistrare({ mediu, onStare: s => stari.push(s) })
  return { c, piste, cereri, stari, trece, documentul, fereastra, stocare, MR, elibereaza: () => elibMicrofon?.(), timere }
}
const asteapta = () => new Promise(r => setTimeout(r, 0))

describe('controlorul înregistrării', () => {
  it('microfonul se cere DOAR la pornire; oprirea omului → previzualizare cu tipul canonic, durata rotunjită, microfonul eliberat', async () => {
    const x = scena()
    expect(x.cereri).toHaveLength(0)
    await x.c.porneste()
    expect(x.cereri).toEqual([{ audio: true }])
    expect(x.c.stare().faza).toBe('inregistreaza')
    expect(x.MR.ultim.felie).toBe(1000)
    await x.trece(42_400)
    expect(x.c.stare().secunde).toBe(42)
    const s = await x.c.opreste('om')
    expect(s).toMatchObject({ faza: 'gata', durata_s: 42, extensie: 'webm', mime: 'audio/webm', oprire: 'om' })
    expect(s.blob.type).toBe('audio/webm')
    expect(s.blob.size).toBe(1234)
    expect(x.piste.every(p => p.oprit)).toBe(true)
    expect(x.timere.size).toBe(1)                                                    // doar bătaia marcajului, până la Trimite / Renunță
    x.c.incheie()
    expect(x.timere.size).toBe(0)
  })

  it('iPhone (Safari): se înregistrează mp4 → .m4a, audio/mp4', async () => {
    const x = scena({ suport: ['audio/mp4'], raportat: 'audio/mp4;codecs=mp4a.40.2' })
    await x.c.porneste()
    await x.trece(3000)
    expect(await x.c.opreste()).toMatchObject({ faza: 'gata', extensie: 'm4a', mime: 'audio/mp4', durata_s: 3 })
  })

  it('cel mult 5 minute: oprire automată, previzualizare (nimic trimis), microfonul eliberat', async () => {
    const x = scena()
    await x.c.porneste()
    await x.trece(DURATA_MAXIMA_S * 1000 + 50)
    await asteapta()
    expect(x.c.stare()).toMatchObject({ faza: 'gata', durata_s: 300, oprire: 'maxim' })
    expect(x.piste[0].oprit).toBe(true)
  })

  it('ecran stins / altă aplicație (fila ascunsă): oprire cu PĂSTRAREA înregistrării, microfonul eliberat', async () => {
    const x = scena()
    await x.c.porneste()
    await x.trece(7000)
    x.documentul.visibilityState = 'hidden'
    x.documentul.dispatchEvent(new Event('visibilitychange'))
    await asteapta(); await asteapta()
    expect(x.c.stare()).toMatchObject({ faza: 'gata', durata_s: 7, oprire: 'ascuns' })
    expect(x.c.stare().blob.size).toBeGreaterThan(0)
    expect(x.piste[0].oprit).toBe(true)
  })

  it('microfonul pierdut (apel telefonic): oprire cu păstrare', async () => {
    const x = scena()
    await x.c.porneste()
    await x.trece(5000)
    x.piste[0].onended()
    await asteapta(); await asteapta()
    expect(x.c.stare()).toMatchObject({ faza: 'gata', oprire: 'microfon', durata_s: 5 })
  })

  it('renunțarea cât se cere permisiunea: microfonul primit după aceea se eliberează imediat, nimic nu înregistrează', async () => {
    const x = scena({ amanaMicrofon: true })
    const p = x.c.porneste()
    x.c.renunta()
    x.elibereaza()
    await p
    expect(x.piste[0].oprit).toBe(true)
    expect(x.MR.ultim).toBeUndefined()
    expect(x.c.stare().faza).toBe('inchis')
  })

  it('renunțarea în timpul înregistrării și închiderea filei (pagehide): microfonul eliberat, nimic păstrat', async () => {
    const x = scena()
    await x.c.porneste()
    await x.trece(2000)
    x.c.renunta()
    expect(x.piste[0].oprit).toBe(true)
    expect(x.c.stare()).toMatchObject({ faza: 'inchis', blob: null })
    const y = scena()
    await y.c.porneste()
    y.fereastra.dispatchEvent(new Event('pagehide'))
    expect(y.piste[0].oprit).toBe(true)
  })

  it('permisiunea refuzată: eroare „refuzat”, nimic pornit; formatul nepermis de contract: eroare înainte de înregistrare', async () => {
    const x = scena({ eroareMicrofon: 'NotAllowedError' })
    await x.c.porneste()
    expect(x.c.stare()).toMatchObject({ faza: 'eroare', motiv: 'refuzat' })
    const y = scena({ suport: [], raportat: 'audio/x-caf' })
    await y.c.porneste()
    expect(y.c.stare()).toMatchObject({ faza: 'eroare', motiv: 'format' })
    expect(y.piste[0].oprit).toBe(true)
  })

  it('prea scurt (sub o jumătate de secundă): eroare, nimic de trimis', async () => {
    const x = scena()
    await x.c.porneste()
    await x.trece(300)
    expect(await x.c.opreste()).toMatchObject({ faza: 'eroare', motiv: 'scurt', blob: null })
    expect(x.piste[0].oprit).toBe(true)
  })

  it('browser fără înregistrare: „nesuportat”, fără cerere de microfon', async () => {
    const x = scena()
    const c = creeazaInregistrare({ mediu: { navigatorul: {}, MediaRecorder: undefined, documentul: new EventTarget(), fereastra: new EventTarget() } })
    await c.porneste()
    expect(c.stare()).toMatchObject({ faza: 'eroare', motiv: 'nesuportat' })
    expect(x.cereri).toHaveLength(0)
  })

  it('marcajul „în curs”: bătăi la fiecare secundă; o filă închisă = „pierdută” la următoarea deschidere; o filă vie nu', async () => {
    const x = scena()
    await x.c.porneste()
    await x.trece(3000)
    const v = JSON.parse(x.stocare.getItem('chat_vocal_in_curs:u1'))
    expect(v.bataie - v.inceput).toBe(3000)
    expect(inregistrarePierduta(x.stocare, 'u1', v.bataie + 1000)).toBeNull()       // alta filă înregistrează chiar acum
    expect(inregistrarePierduta(x.stocare, 'u1', v.bataie + 6000)).toEqual({ inceput: v.inceput })
    expect(x.stocare.getItem('chat_vocal_in_curs:u1')).toBeNull()                   // se spune o singură dată
    // trimiterea și renunțarea șterg marcajul
    for (const gata of ['incheie', 'renunta']) {
      const y = scena()
      await y.c.porneste(); await y.trece(2000); await y.c.opreste()
      expect(y.stocare.getItem('chat_vocal_in_curs:u1')).not.toBeNull()
      y.c[gata]()
      expect(y.stocare.getItem('chat_vocal_in_curs:u1')).toBeNull()
      y.fereastra.dispatchEvent(new Event('pagehide'))
      expect(y.stocare.getItem('chat_vocal_in_curs:u1')).toBeNull()
    }
  })

  it('fila închisă (pagehide) în timpul înregistrării sau în previzualizare: pierderea se spune la următoarea deschidere', async () => {
    const x = scena()
    await x.c.porneste(); await x.trece(2000)
    x.fereastra.dispatchEvent(new Event('pagehide'))
    expect(x.piste[0].oprit).toBe(true)
    expect(inregistrarePierduta(x.stocare, 'u1', 5000)).not.toBeNull()
    const y = scena()
    await y.c.porneste(); await y.trece(2000); await y.c.opreste()
    y.fereastra.dispatchEvent(new Event('pagehide'))
    expect(y.c.stare().faza).toBe('gata')                                            // pagina poate reveni: înregistrarea e tot acolo
    expect(inregistrarePierduta(y.stocare, 'u1', 5000)).not.toBeNull()
  })
})
