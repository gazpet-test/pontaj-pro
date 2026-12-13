// ════════════════════════════════════════════════════════════════
// ctcTabelSudori.js — logica PURĂ a generatorului „Tabel sudori autorizați” (poziție GENERALĂ a cărții CTC, fără tronson; decizia owner-ului
// 13.12.2026, A70 varianta A: tabelul se face în ERP, din datele ERP, fără semnături).
// Sursa (o singură citire, deja existentă): fn_ctc_sudori_persoane() → pe persoană (angajat SAU extern): nume, firmă, autorizațiile de sudor din HR
// (fără cele șterse; cu `inlocuita`) și poansoanele din registrul CTC. Rândurile = poansoanele ACTIVE (stare „activa”), fiecare cu persoana lui.
// Autorizațiile unui rând: implicit cele valabile (neînlocuite, neexpirate la data de azi), alese de om în fereastră; numărul + procedeul în paranteză.
// Fără nume, numere de autorizații sau coduri reale în cod / teste (repo public).
// ════════════════════════════════════════════════════════════════

export const TIP_SUDORI = 'tabel_sudori_autorizati'
export const CONFIG_SUDORI = Object.freeze({
  titlu: 'TABEL CU SUDORII AUTORIZAȚI',
  coloane: ['Nr. crt.', 'Nume și prenume', 'Autorizație', 'Poanson'],
  // capacitatea paginii în RÂNDURI DE TEXT (un rând de tabel cu nume / autorizații lungi ocupă mai multe); restul paginii: antetul, titlul, capul de
  // tabel, rubrica RTS. Estimarea e prudentă; randarea verifică oricum fiecare pagină și, dacă nu încape, reface împărțirea cu pagini mai mici.
  liniiPrimaPagina: 24,
  liniiPaginaUrmatoare: 30,
  caracterePeLinie: { nume: 30, autorizatie: 26, poanson: 12 },
  eticheta: 'Lot',
})

const txt = (v) => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim()
// local (ca în ctcGenerareSudura.js), fără import de acolo: ctcGenerareSudura.js importă acest modul (fără ciclu)
const normalizeazaDenumire = (s) => txt(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

// Poziția: „Tabel sudori autorizați” (cu / fără diacritice, „cu sudorii”, „tabelul”)
export function esteTabelSudori(denumire) {
  const n = normalizeazaDenumire(denumire)
  return /^tabel(ul)? (cu )?sudori(i)? autorizati$/.test(n)
}

export const cheiePersoana = (p) => (p?.employee_id != null ? `e${p.employee_id}` : p?.extern_id != null ? `x${p.extern_id}` : null)
const isoZi = (v) => (v ? String(v).slice(0, 10) : null)

// Starea autorizației la `azi` (YYYY-MM-DD): 'valabila' (neînlocuită și fără expirare / expirare >= azi), 'expirata', 'necunoscuta' (fără dată de expirare
// și fără bifa „fără expirare": nu se poate dovedi valabilitatea — nu se alege implicit, L18), 'inlocuita'
export function stareAutorizatie(a, azi) {
  if (!a || a.inlocuita) return 'inlocuita'
  if (a.fara_expirare) return 'valabila'
  const e = isoZi(a.data_expirare)
  if (!e) return 'necunoscuta'
  return e >= azi ? 'valabila' : 'expirata'
}
export const autorizatieValabila = (a, azi) => stareAutorizatie(a, azi) === 'valabila'
export const procedeuAutorizatie = (a) => txt(a?.domeniu?.procedeu) || txt(a?.procedeu_hr)
// „NUMĂR (procedeu)”; fără număr = rândul nu are ce tipări din ea
export function textAutorizatie(a) {
  const n = txt(a?.numar)
  if (!n) return ''
  const p = procedeuAutorizatie(a)
  return p ? `${n} (${p})` : n
}

// Toate rândurile POSIBILE (un rând = un poanson activ), cu autorizațiile candidate ale persoanei (neînlocuite; cele expirate marcate).
// Ordinea: angajații întâi, apoi externii grupați pe firmă (firma după nume); în grup, după numele persoanei, apoi codul poansonului.
export function randuriPosibile(persoane, azi) {
  const r = []
  for (const p of persoane || []) {
    const cheie = cheiePersoana(p)
    if (!cheie) continue
    const inHr = (p.autorizatii || []).filter(a => !a.inlocuita)          // existența în HR (neînlocuite), separat de ce se poate tipări
    const candidati = inHr.filter(a => txt(a.numar))
      .map(a => { const st = stareAutorizatie(a, azi); return { id: a.id, text: textAutorizatie(a), procedeu: procedeuAutorizatie(a), stare: st, valabila: st === 'valabila', expirare: isoZi(a.data_expirare) } })
      .sort((x, y) => x.procedeu.localeCompare(y.procedeu, 'ro') || x.text.localeCompare(y.text, 'ro') || (x.id > y.id ? 1 : -1))
    for (const z of p.poansoane || []) {
      if (z.stare !== 'activa') continue
      r.push({ poansonId: z.id, cheie, nume: txt(p.nume), extern: p.employee_id == null, firma: p.employee_id == null ? txt(p.firma) : '',
        poanson: txt(z.cod), deLa: isoZi(z.de_la), panaLa: isoZi(z.pana_la), candidati, inHr: inHr.length, faraNumar: inHr.length - candidati.length })
    }
  }
  return r.sort((a, b) => (a.extern - b.extern) || a.firma.localeCompare(b.firma, 'ro') || a.nume.localeCompare(b.nume, 'ro')
    || a.poanson.localeCompare(b.poanson, 'ro') || (a.poansonId > b.poansonId ? 1 : -1))
}

// Alegerea implicită a autorizațiilor unui rând: cele valabile
export const alegereImplicita = (rand) => rand.candidati.filter(c => c.valabila).map(c => c.id)

// Tabelul final, din EXACT alegerile omului. `alegeri` = { [poansonId]: [autorizatieId, …] } (lipsă = implicit); `excluse` = Set(poansonId).
export function construiesteTabel(persoane, { azi, excluse = new Set(), alegeri = {} } = {}) {
  const toate = randuriPosibile(persoane, azi)
  const randuri = [], avertismente = []
  const faraHr = new Map(), faraNumar = new Map(), randuriFaraAlegere = [], expirateAlese = [], necunoscute = [], inchise = []   // persoane DISTINCTE (cheie -> nume)
  for (const r of toate) {
    if (excluse.has(r.poansonId)) continue
    const ids = alegeri[r.poansonId] ?? alegereImplicita(r)
    const alese = r.candidati.filter(c => ids.includes(c.id))
    if (!r.inHr) faraHr.set(r.cheie, r.nume)                                     // proprietate a PERSOANEI: nimic neînlocuit în HR
    if (r.faraNumar) faraNumar.set(r.cheie, `${r.nume} (${r.faraNumar})`)        // în HR, dar fără număr: nu se poate tipări
    if (r.inHr && !alese.length) randuriFaraAlegere.push(`${r.nume} (poanson ${r.poanson})`)   // proprietate a RÂNDULUI: nimic ales pe el
    for (const c of alese) if (c.stare === 'expirata') expirateAlese.push(`${r.nume} (${c.text})`)
    for (const c of r.candidati) if (c.stare === 'necunoscuta') necunoscute.push(`${r.nume} (${c.text}${alese.includes(c) ? ', aleasă' : ', nealeasă'})`)
    if (r.panaLa) inchise.push(`${r.nume} (poanson ${r.poanson}, până la ${r.panaLa})`)
    randuri.push({ ...r, autorizatie: alese.length ? alese.map(c => c.text).join('; ') : '-' })
  }
  randuri.forEach((r, i) => { r.nr = i + 1 })
  if (faraHr.size) avertismente.push(`${faraHr.size} sudori fără autorizație în HR (în tabel apare „-”): ${[...faraHr.values()].join(', ')}.`)
  if (faraNumar.size) avertismente.push(`Autorizații în HR fără număr (nu se pot tipări): ${[...faraNumar.values()].join(', ')}.`)
  if (randuriFaraAlegere.length) avertismente.push(`Rânduri fără nicio autorizație aleasă, deși persoana are autorizații în HR (expirate / fără număr / necompletate / debifate; în tabel apare „-”): ${randuriFaraAlegere.join('; ')}.`)
  if (expirateAlese.length) avertismente.push(`Autorizații expirate la data de azi, alese totuși: ${expirateAlese.join('; ')}.`)
  if (necunoscute.length) avertismente.push(`Autorizații fără data expirării (valabilitatea nu se poate verifica; nu se aleg implicit): ${necunoscute.join('; ')}.`)
  if (inchise.length) avertismente.push(`Poansoane cu perioada închisă: ${inchise.join('; ')}.`)
  // același cod de poanson la persoane diferite (perioade diferite): în tot registrul activ, nu doar în rândurile alese
  const peCod = new Map()
  for (const r of toate) { const k = r.poanson.toLowerCase(); if (!peCod.has(k)) peCod.set(k, new Set()); peCod.get(k).add(r.cheie) }
  const dubluri = [...peCod].filter(([, s]) => s.size > 1).map(([k]) => toate.find(r => r.poanson.toLowerCase() === k).poanson)
  if (dubluri.length) avertismente.push(`Același cod de poanson la persoane diferite (perioade diferite): ${dubluri.join(', ')}.`)
  return { toate, randuri, avertismente, gol: randuri.length === 0 }
}

// Câte rânduri de text ocupă un rând de tabel (estimare prudentă după lungimea textului din fiecare celulă)
export function liniiRand(r, cfg = CONFIG_SUDORI) {
  const c = cfg.caracterePeLinie
  const n = (v, k) => Math.max(1, Math.ceil(txt(v).length / k))
  return Math.max(n(r.nume, c.nume), n(r.autorizatie, c.autorizatie), n(r.poanson, c.poanson))
}
// Paginile tabelului, după SPAȚIUL estimat (capul de tabel se repetă pe fiecare): prima cu `liniiPrimaPagina` rânduri de text, următoarele cu
// `liniiPaginaUrmatoare`; un rând care singur depășește capacitatea primește o pagină a lui (randarea verifică oricum, vezi ctcTabelSudoriPdf.js).
// `scala` (0..1] micșorează capacitatea la reîncercare.
export function impartePagini(randuri, cfg = CONFIG_SUDORI, scala = 1) {
  const cap = (prima) => Math.max(1, Math.floor((prima ? cfg.liniiPrimaPagina : cfg.liniiPaginaUrmatoare) * scala))
  const pag = [[]]
  let folosit = 0
  for (const r of randuri) {
    const l = liniiRand(r, cfg)
    if (pag[pag.length - 1].length && folosit + l > cap(pag.length === 1)) { pag.push([]); folosit = 0 }
    pag[pag.length - 1].push(r); folosit += l
  }
  return pag
}

// Amprenta datelor citite (pentru recitirea dinaintea atașării): persoanele, poansoanele și autorizațiile, în ordine stabilă
export function amprentaSudori(persoane) {
  const p = (persoane || []).map(x => [cheiePersoana(x), txt(x.nume), txt(x.firma),
    (x.poansoane || []).map(z => [z.id, txt(z.cod), isoZi(z.de_la), isoZi(z.pana_la), z.stare]).sort((a, b) => (a[0] > b[0] ? 1 : -1)),
    (x.autorizatii || []).map(a => [a.id, txt(a.numar), procedeuAutorizatie(a), isoZi(a.data_expirare), !!a.fara_expirare, !!a.inlocuita]).sort((a, b) => (a[0] > b[0] ? 1 : -1))])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
  return JSON.stringify(p)
}
