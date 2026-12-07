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
 * Starea cheii unui utilaj (ținută pe utilaj, într-un useRef) — r4 (Jakarinos r3):
 *   { cheie, semnatura, inZbor, nesigur, incheiata, rezultat }
 *   inZbor   = câte trimiteri cu această cheie așteaptă încă răspuns;
 *   nesigur  = ultimul răspuns a fost necunoscut (rețea / 5xx / ilizibil);
 *   incheiata = cheia e salvată pe server (succes sau CERERE_ALTA); rezultat = răspunsul de succes, pentru afișare.
 * Cheia se schimbă DOAR când nu mai poate exista nimic nesigur sub ea: nicio trimitere în zbor, niciun răspuns necunoscut. Altfel ORICE
 * trimitere nouă a utilajului (chiar cu alte date) folosește aceeași cheie: serverul răspunde „deja” / CERERE_ALTA sau salvează una singură.
 */
export function cheiaCererii(stare, semnatura, gen = uuidNou) {
  // r5 (Jakarinos r4): cheia încheiată în FUNDAL (succesul / CERERE_ALTA a sosit cât pagina era pe alt QR sau după un 500 afișat) rămâne
  // cheia utilajului până când omul a VĂZUT rezultatul (vazuta): o apăsare pe „Trimite din nou” nu poate porni o intenție nouă pe ascuns
  if (stare?.cheie && stare.incheiata && !stare.vazuta) return { cheie: stare.cheie, stare: { ...stare, semnatura } }
  if (stare?.cheie && !stare.incheiata && (stare.nesigur || stare.inZbor > 0)) return { cheie: stare.cheie, stare: { ...stare, semnatura } }
  if (stare?.cheie && !stare.incheiata && stare.semnatura === semnatura) return { cheie: stare.cheie, stare }
  const cheie = gen()
  return { cheie, stare: { cheie, semnatura, inZbor: 0, nesigur: false, incheiata: false, rezultat: null } }
}

/** Înainte de trimitere (înaintea primului await): trimiterea în zbor ține cheia (L04 / L05). */
export function incepeTrimiterea(stare) {
  return { ...stare, inZbor: (stare.inZbor || 0) + 1 }
}

/**
 * După răspunsul trimiterii cu cheiaTrimisa. fel = clasificaRaspuns(...); codRpc = corp.cod (refuz al RPC-ului), corp = răspunsul.
 * Răspunsul pentru altă cheie decât cea curentă (o cheie deja înlocuită — posibil doar după încheiere) nu schimbă nimic.
 * succes → încheiată (cu rezultatul); CERERE_ALTA → încheiată (salvată cu alte date); necunoscut → nesigur. Orice alt refuz NU ridică
 * „nesigur”: o trimitere anterioară cu rezultat necunoscut poate fi încă pe drum spre server (prudent: cheia rămâne până la succes /
 * CERERE_ALTA; costul = aceeași cheie și pentru date schimbate, pe care serverul le tratează corect).
 */
export function terminaTrimiterea(stare, cheiaTrimisa, fel, codRpc, corp) {
  if (!stare || stare.cheie !== cheiaTrimisa) return stare
  const s = { ...stare, inZbor: Math.max(0, (stare.inZbor || 0) - 1) }
  if (stare.incheiata) return s
  if (fel === 'ok') return { ...s, incheiata: true, vazuta: false, nesigur: false, rezultat: corp }
  if (fel === 'necunoscut') return { ...s, nesigur: true }
  if (codRpc === 'CERERE_ALTA') return { ...s, incheiata: true, vazuta: false, nesigur: false, rezultat: null, mesaj: corp?.error ?? null }
  return s
}

/** Rezultatul încheiat al utilajului pe care omul nu l-a văzut încă (succesul sau „alte date”), sau null. */
export function rezultatNevazut(stare) {
  return stare?.incheiata && !stare.vazuta ? { rezultat: stare.rezultat, mesaj: stare.mesaj ?? null } : null
}

/** După afișarea rezultatului încheiat: abia de acum o trimitere nouă = intenție nouă = cheie nouă. */
export function marcheazaVazuta(stare) {
  return stare?.incheiata ? { ...stare, vazuta: true } : stare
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
