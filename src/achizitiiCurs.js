// Comenzile în altă monedă decât leul: cursul îl scrie cine emite comanda (decizia owner-ului 27.12.2026; migrarea 20270325a).
// Aici stau regulile din ECRAN (aceleași cu cele de pe server, care rămâne autoritatea): ce e „lei”, cum arată un curs valid,
// totalul în lei pentru pragul de aprobare, prețul în lei al unei intrări în stoc (o singură rotunjire, 4 zecimale, ca în fn_cf_intra_stoc).
// Fără curs ghicit: o comandă în valută fără curs nu are total în lei (null), deci nu poate fi declarată „sub prag” și nu se emite.

// Decizie Razvan 12.06.2026: comandă formală cu aprobare DOAR de la 2500 lei în sus; sub prag → direct emisă. Pragul e în LEI.
export const PRAG_APROBARE_LEI = 2500
// Limitele CHECK-ului comenzi_furnizor_curs_ron_check (20270325a): > 0, < 1000, cel mult 4 zecimale
export const CURS_MAX = 1000
export const CURS_ZECIMALE = 4

export const esteLei = moneda => ['RON', 'LEI'].includes(String(moneda ?? '').trim().toUpperCase())

// cursul scris de om: „5,05” sau „5.05”; întoarce { ok, valoare, gol, eroare }
export function cursValid(text) {
  const s = String(text ?? '').trim().replace(',', '.')
  if (!s) return { ok: false, gol: true, valoare: null, eroare: 'Completează cursul (lei pentru 1 unitate de monedă).' }
  if (!/^\d+(\.\d+)?$/.test(s)) return { ok: false, gol: false, valoare: null, eroare: 'Cursul trebuie să fie un număr, ex. 5,05.' }
  const zec = (s.split('.')[1] || '').length
  if (zec > CURS_ZECIMALE) return { ok: false, gol: false, valoare: null, eroare: `Cursul are cel mult ${CURS_ZECIMALE} zecimale.` }
  const v = Number(s)
  if (!(v > 0)) return { ok: false, gol: false, valoare: null, eroare: 'Cursul trebuie să fie mai mare decât 0.' }
  if (!(v < CURS_MAX)) return { ok: false, gol: false, valoare: null, eroare: `Cursul trebuie să fie sub ${CURS_MAX}.` }
  return { ok: true, gol: false, valoare: v, eroare: null }
}

// cursul de pe o comandă citită din BD (numeric vine ca text prin PostgREST)
export const cursComenzii = c => (c?.curs_ron == null || c.curs_ron === '') ? null : Number(c.curs_ron)
// comandă în altă monedă decât leul, fără curs: nu se emite, nu intră în stoc, nu are total în lei
export const lipsesteCursul = c => !!c && !esteLei(c.moneda) && cursComenzii(c) == null

// totalul în lei: lei → totalul; valută cu curs → total × curs; valută fără curs → null (necunoscut, nu 0 și nu „în valută”)
export function totalInLei(total, moneda, curs) {
  const t = Number(total) || 0
  if (esteLei(moneda)) return t
  if (!(Number(curs) > 0)) return null
  return t * Number(curs)
}
// r4 (P2, review r63 #1541): totalul în lei se calculează pe ZECIMALE exacte, ca serverul (numeric), nu în virgulă mobilă:
// 2,5 × 897,81 + 255,47 = 2.499,995 exact → 2.500,00 la bani (serverul refuză emiterea directă), dar în float iese 2.499,9949999999994 → 2.499,99.
// Fiecare valoare se ia pe cifrele ei zecimale (textul din bază sau forma zecimală cea mai scurtă a numărului — ca rotunjesteLei din
// productieLot.js), produsele și suma se fac pe întregi (BigInt), iar rotunjirea la ban e o singură dată, la final (jumătatea în sus, ca round()).
const zecimalExact = v => {
  if (v == null || v === '') return { m: 0n, s: 0 }
  let t = typeof v === 'string' ? v.trim() : ''
  if (!/^-?\d+(\.\d+)?$/.test(t)) {
    const x = Number(v)
    if (!Number.isFinite(x)) return { m: 0n, s: 0 }   // ca Number(x) || 0 de până acum (valoare nenumerică = 0)
    const [mant, exp] = x.toExponential().split('e')
    const cifre = mant.replace(/[-.]/g, '')
    const s = cifre.length - 1 - Number(exp)
    const m = BigInt(cifre) * (s < 0 ? 10n ** BigInt(-s) : 1n)
    return { m: x < 0 ? -m : m, s: Math.max(s, 0) }
  }
  const [i, z = ''] = t.split('.')
  return { m: BigInt(i + z), s: z.length }
}
const laScala = (a, s) => a.m * 10n ** BigInt(s - a.s)
export function totalLeiExact(linii, moneda, curs) {
  let suma = { m: 0n, s: 0 }
  for (const l of linii || []) {
    const c = zecimalExact(l?.cantitate), p = zecimalExact(l?.pret_unitar)
    const prod = { m: c.m * p.m, s: c.s + p.s }
    const s = Math.max(suma.s, prod.s)
    suma = { m: laScala(suma, s) + laScala(prod, s), s }
  }
  if (!esteLei(moneda)) {
    if (!(Number(curs) > 0)) return null
    const k = zecimalExact(curs)
    suma = { m: suma.m * k.m, s: suma.s + k.s }
  }
  if (suma.s <= 2) return Number(laScala(suma, 2)) / 100
  const d = 10n ** BigInt(suma.s - 2), neg = suma.m < 0n, abs = neg ? -suma.m : suma.m
  const bani = abs / d + ((abs % d) * 2n >= d ? 1n : 0n)
  return Number(neg ? -bani : bani) / 100
}
export const totalComenziiInLei = c => totalLeiExact(c?.linii, c?.moneda, cursComenzii(c))

// prețul în lei al unei intrări în stoc, exact ca pe server: 0 rămâne 0, lipsa rămâne lipsă, lei → prețul, valută → round(preț × curs, 4)
export function pretInLei(pret, moneda, curs) {
  if (pret == null || pret === '') return null
  const p = Number(pret)
  if (p === 0) return 0
  if (esteLei(moneda)) return p
  if (!(Number(curs) > 0)) return null
  return Math.round(p * Number(curs) * 10000) / 10000
}

// 20270326a: pragul se compară pe totalul în lei ROTUNJIT la ban, exact ca pe server (round(total, 2) >= 2500): (15 × 32,80 + 8) × 5 = 2.500,00
// → aprobare, iar 2.499,996 lei e tot 2.500 (nu „sub prag” în ecran și refuzat pe server)
export const leiRotunjiti = lei => (lei == null ? null : Math.round(Number(lei) * 100) / 100)
export const subPragLei = lei => lei != null && leiRotunjiti(lei) < PRAG_APROBARE_LEI

// ce se întâmplă la „Trimite”: 'gol' (fără repere cu preț), 'fara_moneda', 'fara_curs', 'direct' (sub prag), 'aprobare'
export function pragAprobare({ total, moneda, curs, monedeAcceptate }) {
  const t = Number(total) || 0
  if (!(t > 0)) return 'gol'
  if (!monedeAcceptate.includes(moneda)) return 'fara_moneda'
  const lei = totalInLei(t, moneda, curs)
  if (lei == null) return 'fara_curs'
  return subPragLei(lei) ? 'direct' : 'aprobare'
}

// statusurile în care comanda e EMISĂ (aceeași listă cu regula serverului, fn_cf_curs_regula_intern)
export const STATUSURI_EMISE = ['emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc']
// aprobarea e completă când există aprobatori și toți au aprobat (ca în decideAprobare / emiteRetry)
export const aprobataComplet = c => (c?.aprobari || []).length > 0 && c.aprobari.every(a => a.status === 'aprobat')
// review r5 (P1.1): după emitere, schimbarea cursului nu poate trece comanda peste pragul de aprobare fără aprobare — regula o impune
// serverul (CF_PRAG_APROBARE); aici doar se spune înainte de trimitere. Întoarce null (nimic de spus) sau mesajul refuzului.
// Comenzile „fără formular” (telefonice) nu trec prin aprobare (decizia existentă) și nu sunt oprite; completarea unui curs LIPSĂ nu e oprită.
// Ca pe server (a doua rundă a review-ului): doar CREȘTEREA valorii în lei e oprită; coborârea cursului nu cere aprobare, chiar dacă totalul
// rămâne peste prag (comanda era deja acolo).
export function pragLaSchimbareaCursului(c, cursNou) {
  if (!c || !STATUSURI_EMISE.includes(c.status) || c.fara_formular || esteLei(c.moneda)) return null
  const cursVechi = cursComenzii(c)
  if (cursVechi == null) return null
  if (aprobataComplet(c)) return null
  const v = Number(cursNou)
  if (!(v > 0)) return null
  const lei = totalLeiExact(c.linii, c.moneda, v), leiVechi = totalLeiExact(c.linii, c.moneda, cursVechi)
  if (lei == null || subPragLei(lei)) return null
  if (leiVechi != null && lei <= leiVechi) return null
  return `Cu cursul ${cursNou} comanda ${c.numar_comanda || ''} ajunge la ${leiRotunjiti(lei).toLocaleString('ro-RO', { maximumFractionDigits: 2 })} lei, la / peste pragul de ${PRAG_APROBARE_LEI} lei, fără aprobare. Retrage comanda în draft sau trimite-o la aprobare; cursul nu se schimbă pe comanda emisă.`
}

// aproximația din ecran a „primei recepții” de pe server (fn_cf_dovada_receptie_intern + statusul + jurnalul, care nu e în ecran):
// după ea cursul existent și moneda nu se mai schimbă; completarea unui curs LIPSĂ rămâne permisă oricând. Serverul decide (CF_CURS_INGHETAT).
// Marcajul curs_inghetat_la (scris doar de server la prima dovadă) e definitiv: rămâne și dacă statusul comenzii se întoarce la „emisă”.
export function poateSchimbaCursul(c) {
  if (!c) return false
  if (['anulata', 'respinsa'].includes(c.status)) return false
  if (cursComenzii(c) == null) return true
  if (c.curs_inghetat_la) return false
  if (c.receptie_mp_la || c.receptie_achizitii_la) return false
  if (['receptionata', 'in_stoc'].includes(c.status)) return false
  return !(c.linii || []).some(l => l.cantitate_primita != null || Number(l.cantitate_intrata_stoc) > 0)
}
