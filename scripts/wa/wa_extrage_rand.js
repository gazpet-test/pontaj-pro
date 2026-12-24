// Extractorul conversatiei WhatsApp Web (rulat IN BROWSER de wa_colector.CititorCdp prin page.evaluate, intr-UN SINGUR apel sincron: titlul antetului si
// toate randurile sunt capturate ATOMIC, din acelasi DOM — alt proces nu poate schimba conversatia intre ele). Testat in Node cu jsdom: scripts/wa/test_wa_extrage_rand.mjs.
// DOAR citire: nu modifica DOM-ul, nu face click. Fiecare rand -> un obiect; o eroare pe un rand = {eroare} (nu dispare).
// Forma DOM-ului (WhatsApp Web, verificata pe conversatia de proba 08.12.2026, docs/wa/CONTINUITATE_WHATSAPP.md §3.1):
//   * titlul = #main header [data-testid="conversation-info-header-chat-title"] (fara alt selector de rezerva: lipsa lui = refuz in colector);
//   * numarul = [data-testid="chat-info-drawer"] („Detalii contact”, deschis de colector) — capturat cu titlul si randurile;
//   * fiecare rand [role=row] are un [data-id] = DOAR id-ul mesajului (hex, fara true_/false_ si fara JID) si data-testid="conv-msg-<acelasi id>";
//   * randurile din afara ecranului sunt SCHELETE: au id, dar nu au continut (nici msg-container, nici mesaj de sistem) -> incarcat = false;
//   * mesajele de sistem (anuntul de criptare etc.) au si ele id, plus [data-testid="system_message"];
//   * clasele message-in / message-out NU mai exista: directia vine din semnale (vezi colectorul): eticheta expeditorului (span[aria-label] „Tu:” /
//     „<titlu>:”), starea din msg-meta (bifele, aria-label „Citit” / „Livrat” …, doar la mesajele trimise), coada (tail-in / tail-out), pozitia bulei si
//     alinierea calculata a parintelui flex al msg-container (align-items flex-end / flex-start: nu depinde de latimea ferestrei);
//   * separatoarele de zi („duminică” / „Ieri” / „Azi”) = elemente fara role=row intre randuri -> marcajele fiecarui rand (ziua o rezolva colectorul);
//   * data-pre-plain-text EXTERIOR (pe .copyable-text, nu in text) = „[HH:MM, ZZ.LL.AAAA] Expeditor: ”; documentele / media fara text NU il au ->
//     ora din msg-meta („HH:MM”, fara data; data se deduce in colector doar intre doua mesaje datate din aceeasi zi);
//   * listele din mesaje: ul/ol > li > span.selectable-text[data-pre-plain-text="* "] (imbricate in textul mesajului): prefixul se pune in text, liniile
//     raman intregi; un mesaj lung restrans („Citeste mai mult”, [data-testid="caption-read-more-button"]) are textul INCOMPLET in DOM -> restrans = true.
// Textul: elementele span.selectable-text de NIVEL SUPERIOR (nu imbricate), cu continutul fidel (text, <br> = newline, emoji <img alt> = alt, prefixul
// data-pre-plain-text al elementelor imbricate), FARA trim si FARA lipire cu spatii: fiecare element separat e o „parte”. Randurile fara continut extras primesc
// `brut` (textul vizibil, max. 200) pentru recunoasterea POZITIVA a randurilor de sistem (data, criptare) — orice altceva fara continut e „nerecunoscut” in colector.
(radacina) => {
  const d = radacina || document
  const titluEl = d.querySelector('#main header [data-testid="conversation-info-header-chat-title"]')
  const titlu = titluEl ? String(titluEl.textContent || '') : null
  const panou = d.querySelector('#main [data-testid="conversation-panel-messages"]')
  const dp = panou && panou.getBoundingClientRect ? panou.getBoundingClientRect() : null
  const text = (el) => {
    let s = ''
    for (const n of el.childNodes) {
      if (n.nodeType === 3) s += n.nodeValue
      else if (n.nodeName === 'BR') s += '\n'
      else if (n.nodeName === 'IMG') s += n.getAttribute('alt') || ''
      else if (n.nodeType === 1 && String(n.nodeName).toLowerCase() !== 'svg') s += (n.getAttribute('data-pre-plain-text') || '') + text(n)
    }
    return s
  }
  // textul vizibil pentru recunoastere (fara iconitele SVG, al caror <title> ar intra in textContent)
  const vizibil = (el) => {
    let s = ''
    for (const n of el.childNodes) {
      if (n.nodeType === 3) s += n.nodeValue
      else if (n.nodeType === 1 && String(n.nodeName).toLowerCase() !== 'svg') s += ' ' + vizibil(n)
    }
    return s
  }
  const extrage = (r) => {
    try {
      const q = (s) => r.querySelector(s)
      const idEl = q('[data-id]')
      const id = idEl ? (idEl.getAttribute('data-id') || '') : ''
      const tid = idEl ? (idEl.getAttribute('data-testid') || '') : ''
      const idTest = tid.startsWith('conv-msg-') ? tid.slice(9) : null
      const cont = q('[data-testid="msg-container"]')
      const sistem = !!q('[data-testid="system_message"]')
      const incarcat = !!(cont || sistem || q('[data-testid="msg-notification-container"]'))
      // data-pre-plain-text EXTERIOR: nu cel al unui element de lista din text („* ”)
      const preEl = [...r.querySelectorAll('[data-pre-plain-text]')].find((e) => !e.closest('span.selectable-text'))
      const pre = preEl ? (preEl.getAttribute('data-pre-plain-text') || '') : ''
      let doc = ''
      for (const e of r.querySelectorAll('[title]')) {
        const m = (e.getAttribute('title') || '').match(/^(?:Vezi|Descarcă|Descarca|Deschide|View|Download|Open) „(.+)”$/)
        if (m) { doc = m[1]; break }
      }
      const voice = !!q('[data-icon="audio-play"], [data-icon="ptt-status"], [aria-label*="vocal"], [aria-label*="Voice"], [aria-label*="voice"], audio')
      const video = !!q('[data-testid="video-content"], [data-icon="media-play"], [data-icon="video-pip"], video')
      const sticker = !!q('img[alt*="tick"]')
      const img = !!q('[data-testid="image-thumb"]') || [...r.querySelectorAll('img')].some((i) => (i.src || '').startsWith('blob:') && (i.naturalWidth > 60 || i.width > 60))
      const media = !!(doc || voice || video || sticker || img)
      let sel = [...r.querySelectorAll('span.selectable-text')].filter((e) => !(e.parentElement && e.parentElement.closest('span.selectable-text')))
      // mesajul DOAR cu emoji (DOM-ul real 09.12.2026): textul e un DIV[data-testid=selectable-text] cu emoji (img alt), fara niciun span.selectable-text;
      // folosit DOAR cand randul nu are span.selectable-text si nicio media (textul mesajelor obisnuite si al celor cu media ramane exact ca inainte)
      if (!sel.length && !media) sel = [...r.querySelectorAll('div[data-testid="selectable-text"]')].filter((e) => !(e.parentElement && e.parentElement.closest('[data-testid="selectable-text"], .selectable-text')))
      const parti = sel.map(text)
      const restrans = !!q('[data-testid="caption-read-more-button"], [data-testid*="read-more"]')
      // semnalele directiei (decizia o ia colectorul): eticheta expeditorului (prima, in afara msg-meta), etichetele din msg-meta (starea), coada, pozitia
      const meta = q('[data-testid="msg-meta"]')
      const etEl = [...r.querySelectorAll('span[aria-label]')].find((e) => /:$/.test(e.getAttribute('aria-label') || '') && !e.closest('[data-testid="msg-meta"]'))
      const eticheta = etEl ? etEl.getAttribute('aria-label') : ''
      const stare = meta ? [...meta.querySelectorAll('[aria-label]')].map((e) => (e.getAttribute('aria-label') || '').trim()) : []
      const oraM = meta ? vizibil(meta).match(/(?:^|[^0-9])([0-9]{1,2}:[0-9]{2})(?:[^0-9]|$)/) : null
      const coada = (q('[data-icon="tail-in"]') ? 'in' : '') + (q('[data-icon="tail-out"]') ? 'out' : '')
      let poz = null
      if (cont && dp && cont.getBoundingClientRect) {
        const b = cont.getBoundingClientRect()
        if (b.width > 0 && dp.width > 0) poz = Math.round((b.left + b.right) / 2 - (dp.left + dp.right) / 2)
      }
      // alinierea calculata a containerului bulei (DOM-ul real: parintele flex al msg-container are align-items flex-end la trimise, flex-start la primite)
      const pc = cont && cont.parentElement
      const vz = pc && pc.ownerDocument && pc.ownerDocument.defaultView
      const aliniere = vz && vz.getComputedStyle ? String(vz.getComputedStyle(pc).alignItems || '') : ''
      // mesajul de sistem: DOAR textul lui (span[dir] din system_message), nu punctul ascuns / iconita / „Afla mai multe” din fata
      const smEl = q('[data-testid="system_message"] span[dir]')
      const brut = (!parti.length && !media) ? String(smEl ? text(smEl) : vizibil(r)).replace(/\s+/g, ' ').trim().slice(0, 200) : ''
      // iconitele randului (titlurile SVG, in afara msg-meta) si, la bulele fara text / media, textele proprii ale bulei (fara msg-meta, butoane si ora
      // ascunsa „HH:MM”): colectorul recunoaste POZITIV din ambele mesajul sters („Ai şters acest mesaj” + ic-block) si cel cu afisare unica
      const icone = [...r.querySelectorAll('svg title')].filter((t) => !t.closest('[data-testid="msg-meta"]')).map((t) => String(t.textContent || '').trim()).filter((t) => t).slice(0, 10)
      const nota = []
      if (cont && !parti.length && !media) {
        const umbla = (e) => {
          for (const n of e.childNodes) {
            if (n.nodeType === 3) {
              const t = String(n.nodeValue || '').replace(/\s+/g, ' ').trim()
              if (t && !/^[0-9]{1,2}:[0-9]{2}$/.test(t)) nota.push(t.length > 200 ? '<lung>' : t)
            } else if (n.nodeType === 1) {
              const nm = String(n.nodeName).toLowerCase()
              if (nm !== 'svg' && nm !== 'button' && n.getAttribute('role') !== 'button' && n.getAttribute('data-testid') !== 'msg-meta') umbla(n)
            }
          }
        }
        umbla(cont)
      }
      return { id, idTest, incarcat, sistem, pre, parti, doc, voice, video, sticker, img, restrans, eticheta, stare, meta: !!meta, ora_meta: oraM ? oraM[1] : '', coada, poz, aliniere, brut,
        icone, nota: nota.length > 6 ? ['<multe>'] : nota }
    } catch (e) {
      return { eroare: 'EVALUARE: ' + ((e && e.name) || 'Error') }
    }
  }
  // marcajele dintre randuri (separatoarele de zi „duminică” / „Ieri” / „Azi” — DOM-ul real 08.12.2026: elemente fara role=row intre randuri, randate si
  // langa schelete): parcurgere in ordinea documentului a panoului de mesaje; fiecare rand primeste textele (vizibile, max. 60) ale elementelor fara rand
  // intalnite de la randul anterior. Rand neatins de parcurgere = marcaje null (ziua lui ramane necunoscuta in colector).
  const marcaje = new Map()
  if (panou) {
    let pana = []
    const parcurge = (e) => {
      if (e.getAttribute('role') === 'row') { marcaje.set(e, pana); pana = []; return }
      if (e.querySelector('[role="row"]')) { for (const c of e.children) parcurge(c); return }
      const t = String(vizibil(e)).replace(/\s+/g, ' ').trim()
      if (t) pana.push(t.length > 60 ? '<lung>' : t)
    }
    for (const c of panou.children) parcurge(c)
  }
  const acum = new Date()
  const doua = (x) => String(x).padStart(2, '0')
  // data browserului (ora lui locala, cu care WhatsApp scrie „Azi” / „Ieri”); colectorul o foloseste doar daca e ziua Romaniei
  const ziBrowser = acum.getFullYear() + '-' + doua(acum.getMonth() + 1) + '-' + doua(acum.getDate())
  // „Detalii contact” (tinut DESCHIS de colector pe toata citirea): numerele de telefon din panou, in ACEEASI captura cu titlul si randurile —
  // identitatea conversatiei legata de numar la fiecare instantaneu (doua contacte pot avea acelasi nume salvat)
  // doar subtitlul contactului (contul personal) si cardul „despre si numar” al conturilor DE AFACERI (container_with_separator > selectable-text, DOM-ul
  // real 09.12.2026), fara listele de grupuri comune (listitem / chat-subtitle), doar forma „+cifre…”: datele / numaratorile din panou nu sunt numere
  // „Info grup” (20270216a, conversatiile de GRUP): acelasi panou din dreapta (sonda 10.12.2026: chat-info-drawer, cu group-info-drawer-body in el; ambele
  // nume acceptate), colectorul cere oricum titlul (titlu_comparabil) + marcajul „Grup · Membri: N” / „Grup · N membri” in textele panoului, altfel IDENTITATE
  const pEl = d.querySelector('[data-testid="chat-info-drawer"]') || d.querySelector('[data-testid="group-info-drawer"]')
  const numere = []
  // textele panoului pentru TITLU (elementele frunza, FARA listele de membri / grupuri comune si fara iconite): textContent BRUT, null peste 120 de puncte
  // de cod (jak #1503 r1 P1: colectorul le compara cu titlu_comparabil, ca _JS_ADUCE / _JS_EXTINDE; nici \p{Cf} scos, nici santinele in comparatie)
  const panouGrup = []
  // textele BRUTE ale ACELORASI frunze (textContent neprelucrat, peste 120 de puncte de cod = '<lung>') + compusele scurte: DOAR din ele verifica
  // colectorul marcajul de grup (jak #1359 r2: nici \p{Cf} scos, nici trim inainte)
  const panouGrupBrut = []
  // textPanou = ACELASI ca _JS_TEXT_PANOU din wa_colector.py (verificat textual de test_wa_marcaj_grup.mjs); serveste DOAR alegerii frunzelor candidate
  // (text nevid dupa \p{Cf} scos + trim; un text cu caractere de control in forma BRUTA = '<control>', tot candidat; jak #1359 r1)
  const textPanou = (b) => {
    const s = String(b || '').replace(/\p{Cf}/gu, '').trim()
    if (!s) return ''
    for (let i = 0; i < b.length; i++) { const k = b.charCodeAt(i); if (k < 32 || (k > 126 && k < 160) || k === 8232 || k === 8233) return '<control>' }
    return s
  }
  if (pEl) {
    for (const e of pEl.querySelectorAll('[data-testid="contact-info-secondary-title"] span, [data-testid="contact-info-secondary-title"] div, [data-testid="container_with_separator"] [data-testid="selectable-text"], [data-testid="container_with_separator"] [data-testid="selectable-text"] span')) {
      if (e.children.length || e.closest('[role="listitem"], [data-testid="chat-subtitle"]')) continue
      const s = String(e.textContent || '').replace(/\p{Cf}/gu, '').trim()
      if (/^\+[0-9][0-9 ()\-.]{7,}$/.test(s)) numere.push(s)
    }
    // candidatii panoului = ACEEASI functie ca _JS_CANDIDATI_PANOU din wa_colector.py (verificat textual de test_wa_marcaj_grup.mjs; jak #1360 r1):
    // frunzele (primele 60 cu text) dau titlul; marcajul se cauta pe frunze SI pe compusele mici (forma reala 10.12.2026: <span><span>Grup</span>  ·
    // <button>Membri: 19</button></span>) — compus = cel mult 4 elemente in el, fara liste / subtitlu / iconite / <br> in el, cel mult 120 de puncte de cod
    const candidatiPanou = (pEl, textPanou) => {
    const ex = '[role="listitem"], [role="list"], [data-testid="chat-subtitle"], svg'
    const frunze = [], compuse = []
    for (const e of pEl.querySelectorAll('*')) {
      if (e.closest(ex)) continue
      if (!e.children.length) { if (frunze.length < 60 && textPanou(e.textContent)) frunze.push(e); continue }
      if (compuse.length >= 60 || e.querySelector(ex + ', br') || e.querySelectorAll('*').length > 4) continue
      const b = String(e.textContent || '')
      if (b.trim() && [...b].length <= 120) compuse.push(e)
    }
    return { frunze, compuse }
  }
    const cand = candidatiPanou(pEl, textPanou)
    for (const e of cand.frunze) {
      const b = String(e.textContent || ''), lung = [...b].length > 120
      panouGrup.push(lung ? null : b); panouGrupBrut.push(lung ? '<lung>' : b)
    }
    for (const e of cand.compuse) panouGrupBrut.push(String(e.textContent || ''))
  }
  const cuMarcaje = (r) => {
    const o = extrage(r)
    // prea multe marcaje intre doua randuri = forma necunoscuta (nu se taie: ultimul, cel mai apropiat de rand, ar disparea)
    if (!o.eroare) o.marcaje = marcaje.has(r) ? (marcaje.get(r).length > 10 ? ['<multe>'] : marcaje.get(r)) : null
    return o
  }
  // fusul IANA al browserului: colectorul refuza citirea daca nu e Europe/Bucharest (orele si etichetele de zi sunt scrise in el)
  let fus = null
  try { fus = Intl.DateTimeFormat().resolvedOptions().timeZone || null } catch (e) { fus = null }
  return { titlu, panou: !!pEl, numere, panou_grup: panouGrup, panou_grup_brut: panouGrupBrut, zi_browser: ziBrowser, fus, randuri: [...d.querySelectorAll('#main [role="row"]')].map(cuMarcaje) }
}
