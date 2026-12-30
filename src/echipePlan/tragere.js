// tragere.js — tras cu Pointer Events (mouse + deget + creion), FĂRĂ librărie și FĂRĂ stare React în timpul mișcării: fantoma și ținta evidențiată
// se mută direct în DOM, deci panoul (300 de cartonașe) NU se re-randează la fiecare mișcare a degetului. React află doar rezultatul (onLasa).
//   • mouse: tragerea pornește după 5 px de mișcare cu butonul stâng apăsat;
//   • ecran tactil / creion: pornește la APĂSARE LUNGĂ (implicit 400 ms) fără mișcare; dacă degetul se mișcă înainte, e derulare normală;
//   • ținta = cel mai apropiat element cu [data-tinta] de sub deget (TINTA_NEALOCATI = Nealocați, altfel id-ul echipei);
//   • derulare automată când degetul / mouse-ul e lângă marginea containerelor derulabile ([data-derulare]) sau a ferestrei;
//   • Escape, pointercancel, ieșirea din fereastră, pierderea focusului ferestrei, eliberarea în afara unei ținte = NIMIC mutat;
//   • al doilea deget pe ecran = gestul se anulează, fără să pornească altul (doar un contact primar pornește un gest). Se ascultă pe FEREASTRĂ, în faza
//     de captură, cât gestul există (și în așteptarea apăsării lungi): orice alt pointer apăsat oriunde (fundal, bifă, un element care oprește propagarea).
const PRAG_MOUSE = 5, PRAG_TACTIL = 8, MARGINE = 48, VITEZA = 14
// identificatorul țintei „Nealocați” în DOM (nu șirul „null”: unele motoare de selectori îl confundă cu atributul lipsă)
export const TINTA_NEALOCATI = 'nealocati'

export function creeazaTragere({ onLasa, onPornit = () => {}, onOprit = () => {}, intarziereTactil = 400 } = {}) {
  let s = null   // starea gestului curent (sau null)
  let anulator = null   // evenimentul (alt pointer) care a anulat ultimul gest: același eveniment ajuns apoi la un cartonaș NU pornește un gest nou

  const win = () => globalThis.window
  const doc = () => globalThis.document
  const sub = (x, y) => {
    const el = doc().elementFromPoint ? doc().elementFromPoint(x, y) : null
    return el && el.closest ? el.closest('[data-tinta]') : null
  }
  function evidentiaza(el) {
    if (s.tinta === el) return
    if (s.tinta) { s.tinta.style.outline = ''; s.tinta.removeAttribute('data-peste') }
    s.tinta = el
    if (el) { el.style.outline = '2px dashed #58A6FF'; el.setAttribute('data-peste', '1') }
  }
  function fantoma() {
    const g = doc().createElement('div')
    g.setAttribute('data-fantoma', '1')
    g.textContent = s.chei.length > 1 ? `${s.eticheta} + încă ${s.chei.length - 1}` : s.eticheta
    Object.assign(g.style, { position: 'fixed', left: '0px', top: '0px', zIndex: '3000', pointerEvents: 'none', padding: '6px 10px', borderRadius: '8px',
      background: '#1F6FEB', color: '#fff', fontSize: '12px', fontWeight: '700', boxShadow: '0 6px 18px rgba(0,0,0,.5)', whiteSpace: 'nowrap', maxWidth: '260px',
      overflow: 'hidden', textOverflow: 'ellipsis' })
    doc().body.appendChild(g)
    return g
  }
  const muta = () => { if (s?.fantoma) s.fantoma.style.transform = `translate(${s.x + 12}px, ${s.y + 12}px)` }

  function porneste() {
    if (!s || s.activ) return
    s.activ = true
    // cartonașele trase se estompează (direct în DOM; se refac la oprire)
    s.estompate = s.chei.map(c => doc().querySelector(`[data-cartonas="${c}"]`)).filter(Boolean)
    for (const el of s.estompate) el.style.opacity = '0.4'
    s.fantoma = fantoma(); muta()
    evidentiaza(sub(s.x, s.y))
    onPornit(s.chei)
    bucla()
  }
  // derulare automată: containerele [data-derulare] sub deget (orizontal / vertical) + fereastra
  function bucla() {
    if (!s?.activ) return
    const w = win()
    const dy = s.y < MARGINE ? -VITEZA : s.y > w.innerHeight - MARGINE ? VITEZA : 0
    if (dy) w.scrollBy?.(0, dy)
    for (const el of doc().querySelectorAll('[data-derulare]')) {
      const r = el.getBoundingClientRect()
      if (s.x < r.left || s.x > r.right || s.y < r.top || s.y > r.bottom) continue
      if (el.scrollWidth > el.clientWidth) { if (s.x < r.left + MARGINE) el.scrollLeft -= VITEZA; else if (s.x > r.right - MARGINE) el.scrollLeft += VITEZA }
      if (el.scrollHeight > el.clientHeight) { if (s.y < r.top + MARGINE) el.scrollTop -= VITEZA; else if (s.y > r.bottom - MARGINE) el.scrollTop += VITEZA }
    }
    evidentiaza(sub(s.x, s.y))   // conținutul s-a putut derula sub deget: ținta se recalculează
    s.raf = w.requestAnimationFrame ? w.requestAnimationFrame(bucla) : null
  }
  function opreste(lasa) {
    if (!s) return
    const g = s
    s = null
    clearTimeout(g.timer)
    if (g.raf != null) win().cancelAnimationFrame?.(g.raf)
    const w = win()
    w.removeEventListener('pointerdown', laAltPointer, true)
    w.removeEventListener('pointermove', laMiscare, true)
    w.removeEventListener('pointerup', laEliberare, true)
    w.removeEventListener('pointercancel', laAnulare, true)
    w.removeEventListener('keydown', laTasta, true)
    w.removeEventListener('blur', laAnulare)
    w.removeEventListener('touchmove', blocheazaDerulare, { capture: true })
    doc().documentElement?.removeEventListener('pointerleave', laAnulare)
    if (g.tinta) { g.tinta.style.outline = ''; g.tinta.removeAttribute('data-peste') }
    g.fantoma?.remove()
    for (const el of g.estompate || []) el.style.opacity = ''
    if (g.activ) {
      onOprit()
      if (lasa && g.tinta) onLasa(g.chei, g.tinta.getAttribute('data-tinta') === TINTA_NEALOCATI ? null : g.tinta.getAttribute('data-tinta'))
    }
  }
  function laMiscare(e) {
    if (!s || e.pointerId !== s.pointerId) return
    s.x = e.clientX; s.y = e.clientY
    const dist = Math.hypot(s.x - s.x0, s.y - s.y0)
    if (!s.activ) {
      if (s.tactil) { if (dist > PRAG_TACTIL) opreste(false) }   // s-a mișcat înainte de apăsarea lungă = derulare, nu tragere
      else if (dist > PRAG_MOUSE) porneste()
      return
    }
    e.preventDefault?.()
    muta()
    evidentiaza(sub(s.x, s.y))
  }
  const laEliberare = e => { if (s && e.pointerId === s.pointerId) { if (s.activ) { s.x = e.clientX; s.y = e.clientY; evidentiaza(sub(s.x, s.y)) } opreste(true) } }
  const laAnulare = () => opreste(false)
  // alt pointer apăsat ORIUNDE cât gestul există (pornit sau în așteptarea apăsării lungi) = anulare; captura pe fereastră vine înaintea oricărui
  // element din pagină, deci un element care oprește propagarea nu-l poate ascunde
  const laAltPointer = e => { if (s && e.pointerId !== s.pointerId) { anulator = e; opreste(false) } }
  const laTasta = e => { if (e.key === 'Escape' && s) { e.preventDefault?.(); opreste(false) } }
  // cât tragerea e activă, degetul nu mai derulează pagina (altfel browserul preia gestul și trimite pointercancel)
  const blocheazaDerulare = e => { if (s?.activ && e.cancelable) e.preventDefault() }

  return {
    // pe pointerdown-ul unui cartonaș: chei = ce se trage (cartonașul sau toată selecția), eticheta = textul fantomei
    apasa(e, chei, eticheta) {
      // al doilea deget (sau alt pointer) cât un gest e în curs = gestul se ANULEAZĂ și nu pornește altul; un contact nou pornește
      // gestul doar dacă e primar (primul deget pe ecran, după ce s-au ridicat toate). Același pointer (mouse cu un gest rămas) = reluare.
      // evenimentul care tocmai a anulat gestul (prins pe fereastră) nu pornește altul, chiar dacă e un pointer primar de alt tip (creion + mouse)
      if ((e.nativeEvent || e) === anulator) return
      if (s) { const altPointer = s.pointerId !== e.pointerId; opreste(false); if (altPointer) return }
      if (e.isPrimary === false) return
      const tactil = e.pointerType === 'touch' || e.pointerType === 'pen'
      if (!tactil && e.button !== 0) return
      // pe ecranele tactile browserul „prinde” implicit degetul pe cartonaș: îl eliberăm, ca ținta de sub deget să se calculeze corect
      try { if (e.target?.hasPointerCapture?.(e.pointerId)) e.target.releasePointerCapture(e.pointerId) } catch { /* fără captură */ }
      s = { pointerId: e.pointerId, tactil, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, chei, eticheta, activ: false, tinta: null, fantoma: null, raf: null, timer: null }
      const w = win()
      w.addEventListener('pointerdown', laAltPointer, true)
      w.addEventListener('pointermove', laMiscare, true)
      w.addEventListener('pointerup', laEliberare, true)
      w.addEventListener('pointercancel', laAnulare, true)
      w.addEventListener('keydown', laTasta, true)
      w.addEventListener('blur', laAnulare)
      w.addEventListener('touchmove', blocheazaDerulare, { capture: true, passive: false })
      doc().documentElement?.addEventListener('pointerleave', laAnulare)
      if (tactil) s.timer = setTimeout(porneste, intarziereTactil)
    },
    anuleaza: () => opreste(false),
    activ: () => !!s?.activ,
  }
}
