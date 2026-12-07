// Extractorul conversatiei WhatsApp Web (rulat IN BROWSER de wa_colector.CititorCdp prin page.evaluate, intr-UN SINGUR apel sincron: titlul antetului si
// toate randurile sunt capturate ATOMIC, din acelasi DOM — alt proces nu poate schimba conversatia intre ele). Testat in Node cu jsdom: scripts/wa/test_wa_extrage_rand.mjs.
// DOAR citire: nu modifica DOM-ul, nu face click. Fiecare rand -> un obiect; o eroare pe un rand = {eroare} (nu dispare).
// Textul: elementele span.selectable-text de NIVEL SUPERIOR (nu imbricate), cu continutul fidel (text, <br> = newline, emoji <img alt> = alt), FARA trim si FARA
// lipire cu spatii: fiecare element separat e o „parte”. Randurile fara continut extras primesc `brut` (textul vizibil, max. 200) pentru recunoasterea POZITIVA a
// randurilor de sistem (data, criptare) — orice altceva fara continut e „nerecunoscut” in colector.
(radacina) => {
  const d = radacina || document
  const titluEl = d.querySelector('#main header span[dir="auto"]')
  const titlu = titluEl ? String(titluEl.textContent || '') : null
  const text = (el) => {
    let s = ''
    for (const n of el.childNodes) {
      if (n.nodeType === 3) s += n.nodeValue
      else if (n.nodeName === 'BR') s += '\n'
      else if (n.nodeName === 'IMG') s += n.getAttribute('alt') || ''
      else if (n.nodeType === 1) s += text(n)
    }
    return s
  }
  const extrage = (r) => {
    try {
      const q = (s) => r.querySelector(s)
      const idEl = q('[data-id]')
      const id = idEl ? (idEl.getAttribute('data-id') || '') : ''
      const preEl = q('[data-pre-plain-text]')
      const pre = preEl ? (preEl.getAttribute('data-pre-plain-text') || '') : ''
      const out = !!q('[data-icon="tail-out"], .message-out')
      const sel = [...r.querySelectorAll('span.selectable-text')].filter((e) => !(e.parentElement && e.parentElement.closest('span.selectable-text')))
      const parti = sel.map(text)
      let doc = ''
      for (const e of r.querySelectorAll('[title]')) {
        const m = (e.getAttribute('title') || '').match(/^(?:Vezi|Descarcă|Descarca|Deschide|View|Download|Open) „(.+)”$/)
        if (m) { doc = m[1]; break }
      }
      const voice = !!q('[data-icon="audio-play"], [data-icon="ptt-status"], [aria-label*="vocal"], [aria-label*="Voice"], [aria-label*="voice"], audio')
      const video = !!q('[data-icon="media-play"], [data-icon="video-pip"], video')
      const sticker = !!q('img[alt*="tick"]')
      const img = [...r.querySelectorAll('img')].some((i) => (i.src || '').startsWith('blob:') && (i.naturalWidth > 60 || i.width > 60))
      const media = !!(doc || voice || video || sticker || img)
      const brut = (!parti.length && !media) ? String(r.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200) : ''
      return { id, pre, out, parti, doc, voice, video, sticker, img, brut }
    } catch (e) {
      return { eroare: 'EVALUARE: ' + ((e && e.name) || 'Error') }
    }
  }
  return { titlu, randuri: [...d.querySelectorAll('#main [role="row"]')].map(extrage) }
}
