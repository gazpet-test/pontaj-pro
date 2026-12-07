// Pagina QR — „Rezervor șantier” (07.12.2026): cheia cererii și citirea răspunsului (L04 / L05).
// Cheia (UUID) se generează O DATĂ pe intenție și se refolosește la retrimitere; orice schimbare în ce se trimite (utilaj, șantier, litri,
// ore / km, poza) = intenție nouă = cheie nouă (serverul refuză aceeași cheie cu alte date). După succes, cheia se uită.

/** UUID v4 din crypto (randomUUID sau, pe browsere vechi, getRandomValues); fără crypto = eroare, nu o cheie slabă. */
export function uuidNou(c = globalThis.crypto) {
  if (c?.randomUUID) return c.randomUUID()
  if (!c?.getRandomValues) throw new Error('crypto indisponibil')
  const b = c.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** Semnătura intenției: tot ce trimite pagina și decide rândul scris (aceeași formă la fiecare apel). */
export function semnaturaCerere({ activeId, siteId, litri, ore, km, foto }) {
  return JSON.stringify([activeId ?? null, siteId ?? null, litri ?? null, ore ?? null, km ?? null, foto ?? null])
}

/**
 * Cheia pentru trimiterea curentă. stare = { cheie, semnatura, nesigur } | null (ținută pe utilaj, într-un useRef).
 * Aceeași semnătură = aceeași cheie (retrimitere); altă semnătură sau nicio stare = cheie nouă. Întoarce { cheie, stare }.
 * r3 (Jakarinos r2): cât timp ultima trimitere are rezultat NECUNOSCUT (nesigur = true), ORICE trimitere nouă pentru același utilaj
 * refolosește cheia ei, chiar cu alte date (ex. poza pierdută la schimbarea QR-ului): dacă prima s-a salvat, serverul răspunde „deja” (aceleași
 * date) sau CERERE_ALTA (alte date) — nicio a doua alimentare; dacă nu s-a salvat, se salvează noua trimitere sub cheia veche.
 */
export function cheiaCererii(stare, semnatura, gen = uuidNou) {
  if (stare?.cheie && stare.nesigur) return { cheie: stare.cheie, stare: { ...stare, semnatura } }
  if (stare && stare.semnatura === semnatura && stare.cheie) return { cheie: stare.cheie, stare }
  const cheie = gen()
  return { cheie, stare: { cheie, semnatura, nesigur: false } }
}

/**
 * Starea cheii după răspuns. fel = clasificaRaspuns(...); codRpc = codul refuzului RPC-ului (corp.cod), dacă există.
 * null = cheia s-a încheiat (succes, sau CERERE_ALTA: cheia e deja salvată cu alte date); { nesigur: true } = necunoscut;
 * refuz cu cod de la RPC (nimic scris pentru cheie: RPC-ul verifică întâi cheia) = cheia rămâne pentru aceleași date, dar nu mai e nesigură;
 * refuz FĂRĂ cod (PIN, limită, poză, pagina veche — înainte de RPC) nu dovedește nimic despre o trimitere nesigură anterioară: starea rămâne.
 */
export function stareDupaRaspuns(stare, fel, codRpc) {
  if (fel === 'ok') return null
  if (fel === 'necunoscut') return stare ? { ...stare, nesigur: true } : stare
  if (codRpc === 'CERERE_ALTA') return null
  if (codRpc) return stare ? { ...stare, nesigur: false } : stare
  return stare
}

/**
 * Răspunsul funcției edge la o alimentare din rezervor: 'ok' | 'refuz' (4xx: sigur nescris) | 'necunoscut' (rețea, 5xx, răspuns ilizibil).
 * La 'necunoscut' pagina păstrează cheia și cere „apasă din nou” (nu se dublează); la 'refuz' arată mesajul serverului.
 */
export function clasificaRaspuns({ status, corp, eroareRetea }) {
  if (eroareRetea) return 'necunoscut'
  if (!Number.isInteger(status) || status >= 500 || status < 200) return 'necunoscut'
  // id-ul trebuie să fie un întreg pozitiv real (Number(null) / Number('') = 0 nu dovedesc nimic — r2)
  if (status === 200) return corp && corp.success === true && Number.isSafeInteger(corp.alimentare_id) && corp.alimentare_id > 0 ? 'ok' : 'necunoscut'
  if (status >= 400 && status < 500) return 'refuz'
  return 'necunoscut'
}

export const MESAJ_NECUNOSCUT = 'Nu știm dacă alimentarea s-a salvat (problemă de conexiune). Apasă din nou «Trimite» — nu se dublează.'

/** Butonul „Rezervor șantier” al unui șantier, din rezervor_qr primit de la server (aceeași regulă ca la alimentare). */
export function butonRezervor(santier) {
  const r = santier?.rezervor_qr
  if (!r || typeof r !== 'object') return { arata: false }   // server vechi: nimic (nu ghicim)
  if (r.stare === 'unul' && typeof r.nume === 'string' && r.nume.trim()) return { arata: true, nume: r.nume.trim() }
  if (r.stare === 'mai_multe') return { arata: false, mesaj: `Șantierul are ${Number(r.numar) || 'mai multe'} rezervoare active — alimentarea din rezervor se face după ce biroul lasă unul singur.` }
  if (r.stare === 'necunoscut') return { arata: false, mesaj: 'Nu s-a putut verifica rezervorul șantierului. Reîncarcă pagina sau alege altă sursă.' }
  return { arata: false }
}
