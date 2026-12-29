// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: MESAJELE VOCALE (etapa 3, migrarea 20270327a), partea fără React.
//   - formatul: cel pe care îl suportă browserul (Safari / iPhone: mp4 (aac); Chrome / Android: webm (opus)), DOAR dintre tipurile
//     admise de contract (fn_chatdoc_mime: m4a, aac, ogg, wav, webm, mp3); încărcarea folosește tipul CANONIC al extensiei, fără „codecs=”;
//   - înregistrarea (creeazaInregistrare): microfonul se cere DOAR la apăsare; cel mult 5 minute, apoi oprire automată; fila ascunsă
//     (ecran stins, apel, altă aplicație) sau microfonul pierdut = oprire cu păstrarea a ce s-a înregistrat; microfonul se eliberează
//     MEREU (track.stop) la oprire, renunțare, eroare, închiderea filei; trimiterea o face doar omul (aici nu se trimite nimic);
//   - marcajul „înregistrare în curs” din stocare (cu bătăi la 1 s): o filă închisă în timpul înregistrării se spune la următoarea
//     deschidere („s-a pierdut”), nu dispare în tăcere.
// ════════════════════════════════════════════════════════════════════════════

export const DURATA_MAXIMA_S = 300
export const PREFIX_VOCAL = String.fromCodePoint(0x1F3A4) + ' Mesaj vocal ('
const MARIME_MAXIMA = 25 * 1024 * 1024

// ce raportează MediaRecorder (fără parametri) → extensia aleasă și tipul canonic (fixtura 20270327a_chat_audio_tipuri.json, „inregistrare”)
const DIN_INREGISTRARE = Object.freeze({
  'audio/webm': ['webm', 'audio/webm'],
  'audio/ogg': ['ogg', 'audio/ogg'],
  'audio/mp4': ['m4a', 'audio/mp4'],
  'audio/aac': ['aac', 'audio/aac'],
  'audio/mpeg': ['mp3', 'audio/mpeg'],
  'audio/wav': ['wav', 'audio/wav'],
})
/** tipul raportat de înregistrare („audio/webm;codecs=opus”) → { extensie, mime } sau null (tip nepermis de contract) */
export function formatDinTip(tip) {
  const baza = String(tip ?? '').split(';')[0].trim().toLowerCase()
  const f = DIN_INREGISTRARE[baza]
  return f ? { extensie: f[0], mime: f[1] } : null
}

export const eIphone = (ua = '', atingeri = 0) => /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && atingeri > 1)
export const eAndroid = (ua = '') => /Android/i.test(ua)

/** tipul cerut înregistrării: primul suportat, în ordinea potrivită dispozitivului; null = browserul nu raportează niciunul */
export function alegeTip(MR, { ua = '', atingeri = 0 } = {}) {
  const ios = eIphone(ua, atingeri)
  const ordine = ios
    ? ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm']
    : ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4']
  if (typeof MR?.isTypeSupported !== 'function') return null
  for (const t of ordine) { try { if (MR.isTypeSupported(t)) return t } catch { /* următorul */ } }
  return null
}

/** „m:ss” (secunde întregi, nenegative) */
export function textDurata(s) {
  const n = Math.max(0, Math.floor(Number(s) || 0))
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`
}
/** textul mesajului (la fel ca serverul: „🎤 Mesaj vocal (m:ss)”) */
export const continutVocal = durata => `${PREFIX_VOCAL}${textDurata(durata)})`
/** rezumatul din listă / notificare: fără emoji, „Mesaj vocal (0:42)” */
export const rezumatVocal = durata => `Mesaj vocal (${textDurata(durata)})`
/** mesajul poate fi un vocal (prefixul exact; confirmarea vine din chat_documente.vocal) */
export const poateFiVocal = m => !!m && !m.imagine_path && typeof m.content === 'string' && m.content.startsWith(PREFIX_VOCAL)

/** durata declarată serverului: secunde rotunjite, 1..300; sub o jumătate de secundă = prea scurt (null) */
export function durataDeclarata(ms) {
  const v = Number(ms)
  if (!Number.isFinite(v) || v < 500) return null
  return Math.min(DURATA_MAXIMA_S, Math.max(1, Math.round(v / 1000)))
}

/** verificarea înregistrării înainte de trimitere: { ok, extensie, mime, durata_s, marime } sau { ok: false, motiv } */
export function verificaVocal({ blob, durata_s, extensie, mime } = {}) {
  const f = formatDinTip(mime)
  if (!f || f.extensie !== extensie) return { ok: false, motiv: 'Formatul înregistrării nu e acceptat.' }
  if (!(Number.isInteger(durata_s) && durata_s >= 1 && durata_s <= DURATA_MAXIMA_S)) return { ok: false, motiv: 'Înregistrarea e prea scurtă sau prea lungă.' }
  const marime = Number(blob?.size)
  if (!(marime > 0)) return { ok: false, motiv: 'Înregistrarea e goală (microfonul n-a trimis sunet).' }
  if (marime > MARIME_MAXIMA) return { ok: false, motiv: 'Înregistrarea e prea mare.' }
  return { ok: true, extensie: f.extensie, mime: f.mime, durata_s, marime }
}

/** eroarea de la getUserMedia → motivul (refuzat | fara_microfon | ocupat | nesuportat | eroare) */
export function motivMicrofon(e) {
  const n = String(e?.name || '')
  if (n === 'NotAllowedError' || n === 'PermissionDeniedError' || n === 'SecurityError') return 'refuzat'
  if (n === 'NotFoundError' || n === 'DevicesNotFoundError' || n === 'OverconstrainedError') return 'fara_microfon'
  if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') return 'ocupat'
  if (n === 'TypeError' || n === 'NotSupportedError') return 'nesuportat'
  return 'eroare'
}
/** explicația pe înțeles, după motiv și telefon */
export function textMotiv(motiv, { ua = '', atingeri = 0 } = {}) {
  const ios = eIphone(ua, atingeri), android = eAndroid(ua)
  if (motiv === 'refuzat') {
    if (ios) return 'Microfonul e blocat pentru Chat Gazpet. Pe iPhone: Setări → Safari → Microfon → „Permite” (sau „Întreabă”), apoi deschide din nou Chat Gazpet. Din Safari mai poți apăsa „aA” din bara adresei → Setări site web → Microfon.'
    if (android) return 'Microfonul e blocat pentru Chat Gazpet. Apasă pe lacătul (sau pe ⓘ) din stânga adresei → Permisiuni → Microfon → Permite, apoi încearcă din nou. Dacă ai aplicația instalată: Setări telefon → Aplicații → Chrome → Permisiuni → Microfon.'
    return 'Microfonul e blocat în browser. Apasă pe lacătul din stânga adresei → Microfon → Permite, apoi încearcă din nou.'
  }
  if (motiv === 'fara_microfon') return 'Nu s-a găsit niciun microfon pe acest dispozitiv.'
  if (motiv === 'ocupat') return 'Microfonul e folosit de altă aplicație (sau de un apel). Închide-o și încearcă din nou.'
  if (motiv === 'nesuportat') return ios ? 'Browserul acestui iPhone nu poate înregistra. Actualizează iOS (Setări → General → Actualizare software) și încearcă din nou.'
    : 'Browserul acesta nu poate înregistra mesaje vocale. Folosește Chrome sau Safari actualizat.'
  if (motiv === 'scurt') return 'Înregistrarea e prea scurtă. Ține cel puțin o secundă.'
  if (motiv === 'gol') return 'Nu s-a înregistrat niciun sunet. Verifică microfonul și încearcă din nou.'
  if (motiv === 'format') return 'Browserul acesta înregistrează într-un format pe care Chat Gazpet nu-l primește. Folosește Chrome sau Safari actualizat.'
  return 'Înregistrarea nu a pornit. Încearcă din nou.'
}

// ─── marcajul „înregistrare în curs” (o filă închisă în timpul înregistrării se spune la următoarea deschidere) ───
const cheieMarcaj = uid => `chat_vocal_in_curs:${uid}`
function scrieMarcaj(stocare, uid, v) {
  try { if (v) stocare?.setItem(cheieMarcaj(uid), JSON.stringify(v)); else stocare?.removeItem(cheieMarcaj(uid)) } catch { /* stocare plină / blocată */ }
}
/** o înregistrare rămasă de la o filă închisă (bătaia ei e mai veche de 5 s): { inceput } și marcajul se șterge; altfel null */
export function inregistrarePierduta(stocare, uid, acum = Date.now()) {
  let v = null
  try { v = JSON.parse(stocare?.getItem(cheieMarcaj(uid)) || 'null') } catch { v = null }
  if (!v || typeof v !== 'object') return null
  if (Number.isFinite(v.bataie) && acum - v.bataie < 5000) return null       // altă filă înregistrează chiar acum
  scrieMarcaj(stocare, uid, null)
  return Number.isFinite(v.inceput) ? { inceput: v.inceput } : { inceput: null }
}

/**
 * Controlorul unei înregistrări. mediu (injectabil în teste): { navigatorul, MediaRecorder, documentul, fereastra, acum, setTimeout,
 * clearTimeout, setInterval, clearInterval, stocare, uid, ua, atingeri }. onStare(st) la fiecare schimbare.
 * st = { faza: 'cere' | 'inregistreaza' | 'opreste' | 'gata' | 'eroare' | 'inchis', secunde, blob, durata_s, extensie, mime, motiv, oprire }
 * oprire = null | 'om' | 'maxim' | 'ascuns' | 'microfon' (de ce s-a oprit; la 'ascuns' / 'microfon' omul e anunțat).
 */
export function creeazaInregistrare({ mediu = {}, onStare = () => {} } = {}) {
  const nav = mediu.navigatorul ?? globalThis.navigator
  const MR = mediu.MediaRecorder ?? globalThis.MediaRecorder
  const doc = mediu.documentul ?? globalThis.document
  const fer = mediu.fereastra ?? globalThis.window
  const acum = mediu.acum ?? (() => Date.now())
  const sT = mediu.setTimeout ?? ((f, ms) => setTimeout(f, ms)), cT = mediu.clearTimeout ?? (id => clearTimeout(id))
  const sI = mediu.setInterval ?? ((f, ms) => setInterval(f, ms)), cI = mediu.clearInterval ?? (id => clearInterval(id))
  const { stocare = null, uid = null } = mediu
  const opt = { ua: mediu.ua ?? nav?.userAgent ?? '', atingeri: mediu.atingeri ?? nav?.maxTouchPoints ?? 0 }
  let st = { faza: 'inchis', secunde: 0, blob: null, durata_s: null, extensie: null, mime: null, motiv: null, oprire: null }
  let stream = null, rec = null, bucati = [], inceput = 0, sfarsit = 0, timerMax = null, timerOprire = null, ceas = null, renuntat = false, tipCerut = null
  const asteptari = []
  const set = p => { st = { ...st, ...p }; try { onStare(st) } catch { /* ecranul */ } }
  const elibereaza = () => {
    if (stream) { for (const t of stream.getTracks?.() || []) { try { t.onended = null; t.stop() } catch { /* nimic */ } } }
    stream = null
    if (timerMax) { cT(timerMax); timerMax = null }
    if (timerOprire) { cT(timerOprire); timerOprire = null }
    if (ceas) { cI(ceas); ceas = null }
    doc?.removeEventListener?.('visibilitychange', laVizibilitate)
    fer?.removeEventListener?.('pagehide', laPlecare)
    scrieMarcaj(stocare, uid, null)
  }
  const laVizibilitate = () => { if (doc?.visibilityState === 'hidden') opreste('ascuns') }
  // fila se închide cu o înregistrare netrimisă (în curs sau în previzualizare): microfonul se eliberează, iar marcajul RĂMÂNE, cu bătaia 0,
  // ca pierderea să fie spusă la următoarea deschidere. În previzualizare nu se renunță: pagina poate reveni din memorie (bătaia continuă).
  const laPlecare = () => {
    if (st.faza !== 'gata') renunta()
    scrieMarcaj(stocare, uid, { inceput, bataie: 0 })
  }
  let terminat = false
  const termina = () => {
    if (terminat) return                     // o singură încheiere pe înregistrare („stop” întârziat după temporizarea de siguranță)
    terminat = true
    const ms = Math.max(0, (sfarsit || acum()) - inceput)
    const tip = rec?.mimeType || tipCerut || ''
    const f = formatDinTip(tip)
    const blob = bucati.length ? new Blob(bucati, { type: f?.mime || tip }) : null
    elibereaza()
    rec = null
    const durata = durataDeclarata(ms)
    if (renuntat) set({ faza: 'inchis', blob: null })
    else if (!f) set({ faza: 'eroare', motiv: 'format', blob: null })
    else if (!blob || !blob.size) set({ faza: 'eroare', motiv: 'gol', blob: null })
    else if (durata == null) set({ faza: 'eroare', motiv: 'scurt', blob: null })
    else {
      // previzualizarea nu e încă trimisă: marcajul trăiește până la Trimite / Renunță (telefonul poate închide fila din fundal)
      const bate = () => scrieMarcaj(stocare, uid, { inceput, bataie: acum() })
      bate(); ceas = sI(bate, 1000)
      fer?.addEventListener?.('pagehide', laPlecare)
      set({ faza: 'gata', blob, durata_s: durata, extensie: f.extensie, mime: f.mime, secunde: durata })
    }
    // cine aștepta oprirea (Trimite în timpul înregistrării) primește rezultatul, oricare ar fi
    while (asteptari.length) asteptari.shift()(st)
  }

  async function porneste() {
    if (st.faza !== 'inchis' && st.faza !== 'eroare') return st
    renuntat = false; bucati = []; terminat = false
    set({ faza: 'cere', secunde: 0, blob: null, durata_s: null, motiv: null, oprire: null })
    if (typeof MR !== 'function' || typeof nav?.mediaDevices?.getUserMedia !== 'function') { set({ faza: 'eroare', motiv: 'nesuportat' }); return st }
    let s
    try { s = await nav.mediaDevices.getUserMedia({ audio: true }) } catch (e) { set({ faza: 'eroare', motiv: motivMicrofon(e) }); return st }
    stream = s
    // a renunțat cât se cerea microfonul: se eliberează imediat, nimic nu înregistrează
    if (renuntat) { elibereaza(); set({ faza: 'inchis' }); return st }
    tipCerut = alegeTip(MR, opt)
    try { rec = tipCerut ? new MR(s, { mimeType: tipCerut }) : new MR(s) } catch { try { rec = new MR(s) } catch { rec = null } }
    if (!rec) { elibereaza(); set({ faza: 'eroare', motiv: 'nesuportat' }); return st }
    // formatul real (Safari poate raporta altceva decât s-a cerut): verificat ÎNAINTE de înregistrare, ca omul să nu vorbească degeaba
    if (rec.mimeType && !formatDinTip(rec.mimeType)) { rec = null; elibereaza(); set({ faza: 'eroare', motiv: 'format' }); return st }
    rec.ondataavailable = e => { if (e?.data && e.data.size > 0) bucati.push(e.data) }
    rec.onstop = () => termina()
    rec.onerror = () => { renuntat = false; opreste('microfon') }
    for (const t of s.getTracks?.() || []) t.onended = () => opreste('microfon')
    doc?.addEventListener?.('visibilitychange', laVizibilitate)
    fer?.addEventListener?.('pagehide', laPlecare)
    try { rec.start(1000) } catch { rec = null; elibereaza(); set({ faza: 'eroare', motiv: 'eroare' }); return st }
    inceput = acum(); sfarsit = 0
    scrieMarcaj(stocare, uid, { inceput, bataie: inceput })
    timerMax = sT(() => opreste('maxim'), DURATA_MAXIMA_S * 1000)
    ceas = sI(() => {
      const sec = Math.min(DURATA_MAXIMA_S, Math.floor((acum() - inceput) / 1000))
      scrieMarcaj(stocare, uid, { inceput, bataie: acum() })
      if (sec !== st.secunde) set({ secunde: sec })
      if (sec >= DURATA_MAXIMA_S) opreste('maxim')
    }, 1000)
    set({ faza: 'inregistreaza' })
    // fila poate fi deja ascunsă (permisiunea a durat): se oprește imediat, cu ce s-a prins
    if (doc?.visibilityState === 'hidden') opreste('ascuns')
    return st
  }
  /** oprirea (omul / automat): rezultatul vine în faza „gata” (previzualizare); întoarce o promisiune cu starea de după oprire */
  function opreste(motiv = 'om') {
    if (st.faza !== 'inregistreaza' || !rec) return Promise.resolve(st)
    sfarsit = acum()
    set({ faza: 'opreste', oprire: motiv })
    const p = new Promise(res => asteptari.push(res))
    try { if (rec.state !== 'inactive') rec.stop(); else termina() } catch { termina() }
    // microfonul se eliberează și dacă browserul nu mai trimite „stop” (o secundă de așteptare)
    timerOprire = sT(() => { timerOprire = null; if (st.faza === 'opreste') termina() }, 1500)
    return p.then(x => x, () => st)
  }
  /** renunțarea: nimic nu se păstrează, microfonul se eliberează imediat */
  function renunta() {
    renuntat = true
    const r = rec
    rec = null
    try { if (r && r.state !== 'inactive') { r.onstop = null; r.ondataavailable = null; r.stop() } } catch { /* nimic */ }
    elibereaza()
    bucati = []
    while (asteptari.length) asteptari.shift()({ ...st, faza: 'inchis' })
    set({ faza: 'inchis', blob: null, durata_s: null, secunde: 0, motiv: null, oprire: null })
  }
  /** înregistrarea a intrat în coada de trimitere: nu mai e nimic de pierdut aici (marcajul și ceasul se opresc) */
  const incheie = () => { elibereaza() }
  return { porneste, opreste, renunta, incheie, stare: () => st }
}
