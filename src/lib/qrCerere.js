// Pagina QR — „Rezervor șantier” (07.12.2026): cheia cererii și citirea răspunsului (L04 / L05).
// Cheia (UUID) se generează O DATĂ pe intenție și se refolosește la retrimitere; orice schimbare în ce se trimite (utilaj, șantier, litri,
// ore / km, poza) cât nimic n-a putut fi salvat sub cheie = cheie nouă. Cheia salvată pe server (succes / CERERE_ALTA) se uită DOAR la
// decizia explicită a omului (eliberaCheia), niciodată pentru că un rezultat sau o eroare a fost afișat(ă) (r6, Jakarinos r5).

/** UUID v4 din crypto (randomUUID sau, pe browsere vechi, getRandomValues); fără crypto = eroare, nu o cheie slabă. */
export function uuidNou(c = globalThis.crypto) {
  if (c?.randomUUID) return c.randomUUID()
  if (!c?.getRandomValues) throw new Error('crypto indisponibil')
  const b = c.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/**
 * Semnătura intenției: tot ce trimite pagina și decide rândul scris (aceeași formă la fiecare apel).
 * r7 (Jakarinos r6): conține TOATE câmpurile pe care serverul le compară la aceeași cheie (fn_qr_alimentare_oscar: utilaj, șantier, litri,
 * șofer, ore, km, poza; sursa e mereu „oscar”). Șoferul = funcție doar de PIN pe server (fn_qr_lookup_pin), deci PIN-ul intră în semnătură.
 * Invariantul de care depinde rezultatIncheiat: două trimiteri cu aceeași semnătură sunt identice pentru server. Semnătura stă doar în
 * memoria paginii (useRef), nu se trimite și nu se scrie nicăieri.
 * 08.12.2026 (tronsonul): serverul compară la aceeași cheie și tronsonul ales / „nu știu” → intră și ele (la coada listei, ca pozițiile
 * de dinainte să rămână aceleași).
 * 27.12.2026 (review r63 P1): cheia există pe ORICE sursă (Rompetrol / Alte stații / bon comun), nu doar la rezervor → sursa și datele bonului
 * (modul, bonul legat, codul, totalul, poza bonului) intră și ele la coadă: aceeași cheie = aceleași date, pe orice sursă.
 */
export function semnaturaCerere({ activeId, siteId, litri, ore, km, foto, pin, tronsonId, tronsonNuStiu, sursa, bonMode, bonComunId, bonCod, totalBon, fotoBon }) {
  return JSON.stringify([activeId ?? null, siteId ?? null, litri ?? null, ore ?? null, km ?? null, foto ?? null, pin ?? null,
    tronsonId ?? null, tronsonNuStiu === true,
    sursa ?? null, bonMode ?? null, bonComunId ?? null, bonCod ?? null, totalBon ?? null, fotoBon ?? null])
}

/**
 * Starea cheii unui utilaj (ținută pe utilaj, într-un useRef) — r4 (Jakarinos r3) / r6 (Jakarinos r5):
 *   { cheie, semnatura, inZbor, nesigur, incheiata, rezultat, mesaj, trimise, alte }
 *   inZbor   = câte trimiteri cu această cheie așteaptă încă răspuns;
 *   nesigur  = ultimul răspuns a fost necunoscut (rețea / 5xx / ilizibil);
 *   incheiata = cheia e salvată pe server (succes sau CERERE_ALTA); rezultat = răspunsul de succes, pentru afișare;
 *   trimise  = { semnatura: litri } pentru fiecare set de date trimis cu cheia (cheia e un UUID ținut doar de această pagină, deci orice
 *              rând salvat sub ea vine din una dintre aceste trimiteri); alte = semnăturile la care serverul a răspuns CERERE_ALTA.
 * Cheia se schimbă singură DOAR cât nimic n-a putut fi salvat sub ea (nicio trimitere în zbor, niciun necunoscut, nicio încheiere) și
 * datele s-au schimbat. O cheie ÎNCHEIATĂ nu se schimbă niciodată aici — nici după ce omul a văzut rezultatul / eroarea: o nouă cheie
 * pentru ea vine doar din eliberaCheia(), apelată de un buton explicit („Altă alimentare” / „Înregistrez încă o alimentare”).
 */
export function cheiaCererii(stare, semnatura, gen = uuidNou) {
  if (stare?.cheie && stare.incheiata) return { cheie: stare.cheie, stare }
  if (stare?.cheie && (stare.nesigur || stare.inZbor > 0)) return { cheie: stare.cheie, stare: { ...stare, semnatura } }
  if (stare?.cheie && stare.semnatura === semnatura) return { cheie: stare.cheie, stare }
  const cheie = gen()
  return { cheie, stare: { cheie, semnatura, inZbor: 0, nesigur: false, incheiata: false, rezultat: null, mesaj: null, trimise: {}, alte: [] } }
}

/** Înainte de trimitere (înaintea primului await): trimiterea în zbor ține cheia (L04 / L05); se notează ce date pleacă sub cheie. */
export function incepeTrimiterea(stare, trimis) {
  const trimise = { ...(stare.trimise || {}) }
  if (trimis && typeof trimis.semnatura === 'string') trimise[trimis.semnatura] = trimis.litri
  return { ...stare, inZbor: (stare.inZbor || 0) + 1, trimise }
}

/**
 * După răspunsul trimiterii cu cheiaTrimisa (și datele semnaturaTrimisa). fel = clasificaRaspuns(...); codRpc = corp.cod; corp = răspunsul.
 * Răspunsul pentru altă cheie decât cea curentă (o cheie deja eliberată — posibil doar după încheiere) nu schimbă nimic.
 * succes → încheiată (cu rezultatul); CERERE_ALTA → încheiată (salvată cu ALTE date decât cele ale acestei trimiteri); necunoscut → nesigur.
 * Orice alt refuz NU ridică „nesigur”: o trimitere anterioară cu rezultat necunoscut poate fi încă pe drum spre server.
 * Pe o cheie deja încheiată: un succes sosit după CERERE_ALTA completează rezultatul (acum știm exact ce s-a salvat); CERERE_ALTA mai exclude
 * încă un set de date; nimic altceva nu o mai schimbă.
 */
export function terminaTrimiterea(stare, cheiaTrimisa, fel, codRpc, corp, semnaturaTrimisa) {
  if (!stare || stare.cheie !== cheiaTrimisa) return stare
  const s = { ...stare, inZbor: Math.max(0, (stare.inZbor || 0) - 1) }
  const cuAlta = x => (typeof semnaturaTrimisa === 'string' && !(x.alte || []).includes(semnaturaTrimisa) ? { ...x, alte: [...(x.alte || []), semnaturaTrimisa] } : x)
  if (stare.incheiata) {
    if (fel === 'ok' && !stare.rezultat) return { ...s, rezultat: corp }
    if (fel !== 'ok' && codRpc === 'CERERE_ALTA') return cuAlta(s)
    return s
  }
  if (fel === 'ok') return { ...s, incheiata: true, nesigur: false, rezultat: corp }
  if (fel === 'necunoscut') return { ...s, nesigur: true }
  if (codRpc === 'CERERE_ALTA') return cuAlta({ ...s, incheiata: true, nesigur: false, rezultat: null, mesaj: corp?.error ?? null })
  return s
}

/**
 * Cheia utilajului e încheiată pe server → ce arată pagina în loc să trimită: { rezultat, mesaj, posibile, sigur, probabil } sau null.
 * posibile = TOATE cantitățile (litri, fără dubluri) trimise sub cheie: rândul salvat vine sigur din una dintre ele (cheia e doar a paginii).
 * sigur    = cantitatea salvată, DOAR când toate trimiterile au avut aceeași cantitate (atunci e adevărat orice ar fi schimbat serverul).
 * probabil = r8 (Jakarinos r7): o singură cantitate rămasă după scoaterea trimiterilor refuzate cu CERERE_ALTA — DOAR indiciu, nu certitudine:
 *            excluderea se bazează pe semnătură, iar PIN-ul poate fi mutat de birou la alt șofer între trimiteri (aceeași semnătură, alt șofer).
 * Cantitatea sigură în orice caz poate veni doar de la server (propunere separată pentru funcția edge).
 */
export function rezultatIncheiat(stare) {
  if (!stare?.incheiata) return null
  const alte = new Set(stare.alte || [])
  const posibile = [], ramase = []
  for (const [sem, litri] of Object.entries(stare.trimise || {})) {
    if (!Number.isFinite(litri)) continue
    if (!posibile.includes(litri)) posibile.push(litri)
    if (!alte.has(sem) && !ramase.includes(litri)) ramase.push(litri)
  }
  const sigur = posibile.length === 1 ? posibile[0] : null
  const probabil = sigur == null && ramase.length === 1 ? ramase[0] : null
  return { rezultat: stare.rezultat ?? null, mesaj: stare.mesaj ?? null, posibile, sigur, probabil }
}

/**
 * Decizia EXPLICITĂ a omului pentru o intenție nouă (butonul „Altă alimentare” după succes sau „Înregistrez încă o alimentare” după
 * CERERE_ALTA): cheia încheiată se uită → următoarea trimitere primește cheie nouă. Pe o cheie neîncheiată nu face nimic (ar putea fi
 * încă salvată sub ea o trimitere nesigură). null = șterge starea utilajului.
 */
export function eliberaCheia(stare) {
  return stare?.incheiata ? null : stare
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
