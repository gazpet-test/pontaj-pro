// Pagina QR — câmpul TRONSON la alimentare (decizia owner-ului 08.12.2026).
// Regula: câmpul apare DOAR la șantierele al căror proiect are cel puțin 2 tronsoane (lista vine de la server, funcția edge qr-utilaj-info,
// din fn_tronsoane_santier — o singură definiție, L19); acolo e propus ultimul tronson folosit de utilaj pe acel șantier, modificabil, cu
// opțiunea „nu știu” (nu blochează trimiterea, dar în rapoarte rămâne necompletat — L18: necunoscut ≠ 0).
// Forma de la server, pe fiecare șantier: tronsoane = { stare: 'fara' } | { stare: 'lista', lista: [{ id, cod, denumire }], ultim } | { stare: 'necunoscut' }.

export const NU_STIU = 'nu_stiu'
export const MESAJ_TRONSOANE_NECUNOSCUT = 'Lista tronsoanelor nu s-a putut încărca — trimiți fără tronson.'

const idValid = x => Number.isSafeInteger(x) && x > 0

/** Lista tronsoanelor primită pentru șantier, curățată (doar elemente cu id întreg pozitiv; fără dubluri). null = nu e listă. */
function listaValida(t) {
  if (!t || t.stare !== 'lista' || !Array.isArray(t.lista)) return null
  const vazute = new Set(), out = []
  for (const x of t.lista) {
    if (!x || !idValid(x.id) || vazute.has(x.id)) continue
    vazute.add(x.id)
    out.push({ id: x.id, cod: typeof x.cod === 'string' ? x.cod : '', denumire: typeof x.denumire === 'string' ? x.denumire : '' })
  }
  return out
}

/**
 * Ce arată pagina pentru șantier: { arata, lista, nota }.
 * arata = select-ul (doar listă cu cel puțin 2 tronsoane — aceeași regulă ca serverul; o listă mai scurtă = formă neașteptată, nu se arată);
 * nota  = mesaj scurt când lista n-a putut fi citită (L18: „necunoscut” nu e „fără tronsoane”). Server vechi (fără câmp) / 'fara' = nimic.
 */
export function campTronson(santier) {
  const t = santier?.tronsoane
  if (!t || typeof t !== 'object') return { arata: false, lista: [], nota: null }
  if (t.stare === 'necunoscut') return { arata: false, lista: [], nota: MESAJ_TRONSOANE_NECUNOSCUT }
  const lista = listaValida(t)
  if (lista && lista.length >= 2) return { arata: true, lista, nota: null }
  return { arata: false, lista: [], nota: null }
}

/** Propunerea inițială a select-ului: ultimul tronson al utilajului pe șantier, doar dacă e în listă; altfel '' (omul alege). */
export function propunereTronson(santier) {
  const c = campTronson(santier)
  if (!c.arata) return ''
  const u = santier.tronsoane.ultim
  return idValid(u) && c.lista.some(x => x.id === u) ? String(u) : ''
}

/**
 * Ce se trimite pentru tronson, din alegerea curentă (valoarea select-ului: '' | 'nu_stiu' | '<id>'):
 * { ok, tronson_id, tronson_nu_stiu }. Fără câmp (șantier fără tronsoane / listă necunoscută) = ok, nimic trimis.
 * Cu câmp: alegerea goală sau un id care nu e în listă = ok:false (pagina cere o alegere, nu ghicește).
 */
export function valoriTronson(santier, ales) {
  const c = campTronson(santier)
  if (!c.arata) return { ok: true, tronson_id: null, tronson_nu_stiu: false }
  if (ales === NU_STIU) return { ok: true, tronson_id: null, tronson_nu_stiu: true }
  if (typeof ales === 'string' && /^[1-9][0-9]{0,15}$/.test(ales)) {
    const id = Number(ales)
    if (c.lista.some(x => x.id === id)) return { ok: true, tronson_id: id, tronson_nu_stiu: false }
  }
  return { ok: false, tronson_id: null, tronson_nu_stiu: false }
}

// Varianta B (decizia owner-ului 08.12.2026): la „bon comun nou” tronsonul NU se trimite din QR (serverul îl refuză: bonul și alimentarea nu se
// scriu atomic); se completează din Logistică. Celelalte moduri (doar acest utilaj, leagă de bon, rezervor) trimit tronsonul ca până acum.
export const BON_COMUN_NOU = 'creeaza_bon'
export const NOTA_TRONSON_BON_COMUN_NOU = 'La bon comun nou, tronsonul nu se trimite din QR — se completează din Logistică.'

/**
 * Ce intră în cerere pentru tronson, după modul bonului: { ok, omis, campuri }. omis = true la „bon comun nou” (campuri = {}: cererea nu conține
 * nici tronson_id, nici tronson_nu_stiu); altfel campuri = { tronson_id, tronson_nu_stiu } din valoriTronson (ok:false = alegere lipsă).
 */
export function tronsonPentruCerere(santier, ales, bonMode) {
  if (bonMode === BON_COMUN_NOU) return { ok: true, omis: true, campuri: {} }
  const v = valoriTronson(santier, ales)
  return { ok: v.ok, omis: false, campuri: { tronson_id: v.tronson_id, tronson_nu_stiu: v.tronson_nu_stiu } }
}

/** Eticheta unui tronson în select: „cod — denumire” (sau doar ce există). */
export function etichetaTronsonQr(t) {
  const cod = (t?.cod || '').trim(), den = (t?.denumire || '').trim()
  if (cod && den && cod !== den) return `${cod} — ${den}`
  return cod || den || `Tronson #${t?.id}`
}

/** Refuzul serverului „tronsonul nu (mai) aparține șantierului”: sigur nescris (4xx) → mesaj + reîncărcarea listei. */
export function eRefuzTronson(status, corp) {
  return Number.isInteger(status) && status >= 400 && status < 500 && corp?.cod === 'TRONSON_INVALID'
}
export const MESAJ_REFUZ_TRONSON = 'Tronsonul ales nu mai aparține șantierului (lista s-a schimbat). Am reîncărcat lista — alege din nou tronsonul. Nimic nu s-a înregistrat.'
