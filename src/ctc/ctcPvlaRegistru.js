// ctcPvlaRegistru.js — logica PURĂ a filei „📝 PVLA” (registrul PVLA, CTC S4b, migrarea 20270205a; contractul: docs/ctc/S4_PVLA.md §2.4–§2.10, §9).
// Fără React și fără Supabase direct: testată cu vitest (ctcPvlaRegistru.test.js); fluxul acțiunilor = controlerul S4a (ctcPvlaControler.js) parametrizat cu
// tabela de operații de aici (OPERATII_REG) și spațiul propriu al intențiilor (PREFIX_PVLA_REG).
//   * listele vin DOAR din BD (fn_ctc_pvla_registru_optiuni): forma minimă se verifică, nu se inventează valori (L19);
//   * ciorna PV: formularul → p_date cu EXACT cheile din campuri_ciorna (o singură formă a cererii, L05); km în forma lui parseKm (12+500 sau 12500, L17);
//     numerele cu helper-ul existent (numarOptional: refuz, nu rotunjire); sudurile = linii „<id izo_suduri> <identificator> [remediere]”;
//   * cine poate face ce: dreptul de scriere CTC + accesul la proiect (poateScrie), CTC-ul titular pentru verificare / pornirea seriei, RTE / MP pentru
//     deciziile D12 pe șabloane — flag-urile calculate de server (fn_ctc_pvla_rolurile_mele); serverul reverifică oricum.
import { numarOptional, decizieSudare } from './ctcSudare.js'
import { parseKm, kmText } from './ctcSchelet.js'
import { pasiPermisi } from './ctcPvla.js'

export const PREFIX_PVLA_REG = 'ctc_pvla_registru_intentie:'
export const MESAJ_NEACTIV_REG = 'Registrul PVLA nu e încă activ în baza de date (se activează odată cu migrarea 20270205a). Nu se scrie nimic până atunci.'

export function optiuniRegistruPvlaValide(o) {
  if (!o || typeof o !== 'object') return false
  const lista = (x) => Array.isArray(x) && x.length > 0 && x.every(v => typeof v === 'string')
  for (const k of ['stari', 'origini', 'localizari', 'participari', 'roluri_externe', 'pachet_stari', 'sablon_stari', 'sablon_pasi', 'sablon_tranzitii', 'campuri_ciorna', 'teava_chei', 'rubrici', 'operatii']) {
    if (!lista(o[k])) return false
  }
  if (!o.sablon_tranzitii.every(t => /^[a-z_]+>[a-z_]+$/.test(t))) return false
  if (!o.forme_canonice || typeof o.forme_canonice !== 'object' || !Object.keys(o.forme_canonice).length) return false
  if (!o.maxime || typeof o.maxime !== 'object') return false
  return ['motiv', 'observatii', 'nume', 'planse', 'suduri'].every(k => Number.isInteger(o.maxime[k]) && o.maxime[k] > 0)
}

export const ETICHETE_STARE_PV = { ciorna: 'ciornă', verificata: 'verificată (CTC)', tiparita: 'tipărită', abandonata: 'abandonată' }
export const CULOARE_STARE_PV = { ciorna: 'muted', verificata: 'yellow', tiparita: 'green', abandonata: 'red' }
export const ETICHETE_PARTICIPARE = { a_participat: 'a participat', absent_sondaj: 'absent (sondaj)', nu_se_aplica: 'nu se aplică', necunoscut: 'necunoscut' }
export const ETICHETE_ROL_EXTERN = { diriginte: 'diriginte de șantier', proiectant: 'proiectant', isc: 'ISC' }
export const ETICHETE_STARE_PACHET = { deschis: 'deschis', tiparit: 'tipărit', abandonat: 'abandonat' }
export const CULOARE_STARE_PACHET = { deschis: 'yellow', tiparit: 'green', abandonat: 'red' }
export const ETICHETE_ORIGINE = { emis: 'emis din ERP', restanta: 'restanță (pregătit de ERP)', import_istoric: 'import istoric' }
export const eticheta = (harta, v) => (v == null ? '—' : harta[v] || v)

const curat = (v) => String(v ?? '').replace(/^\s+|\s+$/g, '')
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/
const dataValida = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s
const textScurt = (v, max, nume) => {
  const t = curat(v)
  if (!t) return { valoare: null }
  if (t.length > max) return { eroare: `${nume}: cel mult ${max} de caractere.` }
  if (CONTROL.test(t) || /[\n\r]/.test(t)) return { eroare: `${nume}: fără caractere de control / rânduri noi.` }
  return { valoare: t }
}
const zecimalaText = (v) => (v == null ? '' : String(Number(v)).replace('.', ','))
const motivObligatoriu = (motiv, max = 500) => {
  const m = curat(motiv)
  if (!m) return { eroare: 'Motivul e obligatoriu.' }
  if (m.length > max) return { eroare: `Motivul are peste ${max} de caractere.` }
  if (CONTROL.test(m) || /[\n\r]/.test(m)) return { eroare: 'Motivul: fără caractere de control.' }
  return { valoare: m }
}

// ── pașii catalogului (lanț | fază | obiect) pe care se poate emite un PV: din ctc_pvla_lanturi ale versiunii de profil, fără fazele doar istorice ──
export const cheiePas = (p) => `${p.lant}|${p.faza_cod}|${p.obiect}`
export function pasiEmitibili({ lanturi, faze, volum = null }) {
  const fazaDupaCod = new Map((faze || []).map(f => [`${f.cod}|${f.volum}`, f]))
  return (lanturi || []).map(p => {
    const fz = fazaDupaCod.get(`${p.faza_cod}|${p.obiect === 'tub_protectie' ? 'conducta' : (volum || 'conducta')}`) || (faze || []).find(f => f.cod === p.faza_cod) || null
    return { ...p, cheie: cheiePas(p), faza: fz }
  }).filter(p => p.faza && !p.faza.istoric_doar).sort((a, b) => (a.lant === b.lant ? a.ordine - b.ordine : a.lant.localeCompare(b.lant)))
}

// ── ciorna PV ──
const segmentPrim = (loc) => (loc?.tip === 'interval' && Array.isArray(loc.segmente) && loc.segmente[0]) || null
const segmente = (loc) => (loc?.tip === 'interval' && Array.isArray(loc.segmente) ? loc.segmente : [])
// localizarea pe care formularul NU o reprezintă (punct / obiect / ca_in_document): se păstrează neschimbată (cheia nu se trimite) cât sectoarele rămân goale (L12)
export const localizareNereprezentata = (loc) => (loc && typeof loc === 'object' && loc.tip && loc.tip !== 'interval' ? loc : null)
// CÂMPURILE pe care formularul ciornei le gestionează = EXACT cheile trimise în p_date (la creare și la editare; serverul scrie cheia prezentă, o păstrează pe cea
// absentă). Restul cheilor din campuri_ciorna (origine, data_planificata, subtraversare_id, dispozitie_santier, anunt, corectura / importul) rămân la server
// (feliile S4c / S4d); nu se trimit, deci nu se pierd.
export const CAMPURI_FORMULAR_CIORNA = ['unitate_id', 'lant', 'faza_cod', 'obiect', 'data_inceput', 'data_sfarsit', 'localizare', 'cantitati', 'teava', 'planse',
  'proiect_nr', 'proiectant_participare', 'observatii', 'semnatari_alesi', 'suduri']
export function formularCiornaDin(pv, { unitati = [], pasi = [] } = {}) {
  const pas = pv ? pasi.find(p => p.lant === pv.lant && p.faza_cod === pv.faza_cod && p.obiect === pv.obiect) : null
  return {
    unitate_id: pv?.unitate_id != null ? String(pv.unitate_id) : (unitati[0] ? String(unitati[0].id) : ''),
    pas: pas ? pas.cheie : '',
    data_inceput: pv?.data_inceput || '', data_sfarsit: pv?.data_sfarsit || '',
    // TOATE segmentele sectorului, unul pe rând („1+180 – 1+992”); un sector cu alt tip rămâne neatins (vezi localizareNereprezentata)
    sectoare: segmente(pv?.localizare).map(s => `${kmText(Number(s.de_la_m))} – ${kmText(Number(s.pana_la_m))}`).join('\n'),
    L_m: zecimalaText(pv?.cantitati?.L_m), N_suduri: pv?.cantitati?.N_suduri == null ? '' : String(pv.cantitati.N_suduri),
    dn: pv?.teava?.dn == null ? '' : String(pv.teava.dn), de_mm: zecimalaText(pv?.teava?.de_mm), dn_tub: zecimalaText(pv?.teava?.dn_tub),
    grosimi_mm: Array.isArray(pv?.teava?.grosimi_mm) ? pv.teava.grosimi_mm.map(zecimalaText).join('; ') : '', marca: pv?.teava?.marca || '',
    planse: Array.isArray(pv?.planse) ? pv.planse.join('\n') : '', proiect_nr: pv?.proiect_nr || '',
    proiectant_participare: pv?.proiectant_participare || 'necunoscut', observatii: pv?.observatii || '',
    ctc_ales: pv?.semnatari_alesi?.ctc != null ? String(pv.semnatari_alesi.ctc) : '',
    suduri: Array.isArray(pv?.suduri) ? pv.suduri.map(s => `${s.sudura_id} ${s.identificator}${Number(s.remediere) ? ' ' + s.remediere : ''}`).join('\n') : '',
  }
}
// sectoarele: un segment pe rând, „de – pana” (sau „de pana”), km în forma lui parseKm; ordonate, fără suprapuneri (regula serverului, aceeași aici)
export function parseSectoare(text) {
  const linii = String(text ?? '').split(/\r?\n/).map(x => x.trim()).filter(Boolean)
  const seg = []
  for (const l of linii) {
    const m = l.match(/^(\S+)[ \t]*(?:[–—-][ \t]*|[ \t]+)(\S+)$/)
    const de = m ? parseKm(m[1]) : null, pana = m ? parseKm(m[2]) : null
    if (de == null || pana == null) return { eroare: `Sector neînțeles: „${l}” (forma: 12+500 – 13+000, un segment pe rând).` }
    if (de >= pana) return { eroare: `Sectorul „${l}”: km-ul de început trebuie să fie înaintea celui de sfârșit.` }
    if (seg.length && de < seg[seg.length - 1].pana_la_m) return { eroare: `Sectorul „${l}” se suprapune cu cel dinainte sau nu e în ordine.` }
    seg.push({ de_la_m: de, pana_la_m: pana })
  }
  return { segmente: seg }
}
const RE_IDENT = /^[A-Za-z0-9][A-Za-z0-9._/+-]{0,39}$/
// „<id izo_suduri> <identificator> [remediere 0-9]”, o sudură pe rând; fără dubluri pe (id, remediere)
export function parseSuduri(text, max) {
  const linii = String(text ?? '').split(/\r?\n/).map(x => x.trim()).filter(Boolean)
  if (linii.length > max) return { eroare: `Cel mult ${max} suduri pe un PV.` }
  const suduri = [], vazute = new Set()
  for (const l of linii) {
    const m = l.match(/^(\d{1,12})[ \t]+(\S{1,40})(?:[ \t]+([0-9]))?$/)
    if (!m || !RE_IDENT.test(m[2])) return { eroare: `Sudură neînțeleasă: „${l}” (forma: <id sudură> <identificator> [remediere 0-9]).` }
    const k = `${Number(m[1])}:${Number(m[3] || 0)}`
    if (vazute.has(k)) return { eroare: `Sudura ${m[1]} (remedierea ${m[3] || 0}) apare de două ori.` }
    vazute.add(k)
    suduri.push({ sudura_id: Number(m[1]), remediere: Number(m[3] || 0), identificator: m[2] })
  }
  return { suduri }
}
// formularul → payload-ul intenției { carte, pvla, versiune_citita, date } (date = EXACT cheile trimise, aceleași la creare și la editare) sau { eroare }
export function payloadCiorna(f, { optiuni, carte, pv = null, pasi = [], unitati = [] }) {
  if (!optiuniRegistruPvlaValide(optiuni)) return { eroare: 'Listele registrului PVLA nu s-au încărcat.' }
  const u = unitati.find(x => String(x.id) === String(f.unitate_id))
  if (!u) return { eroare: 'Alege unitatea (tronsonul) cărții.' }
  const pas = pasi.find(p => p.cheie === f.pas)
  if (!pas) return { eroare: 'Alege faza (pasul din catalog).' }
  const di = curat(f.data_inceput), ds = curat(f.data_sfarsit)
  if ((di && !dataValida(di)) || (ds && !dataValida(ds))) return { eroare: 'Datele în forma AAAA-LL-ZZ.' }
  if (di && ds && ds < di) return { eroare: 'Data de sfârșit e înaintea celei de început.' }
  const sect = parseSectoare(f.sectoare)
  if (sect.eroare) return { eroare: sect.eroare }
  // localizarea: toate segmentele; fără segmente = NULL (ștearsă) — DOAR dacă PV-ul nu are un sector de alt tip (punct / obiect / ca în document), care se păstrează
  const localizare = sect.segmente.length ? { tip: 'interval', segmente: sect.segmente } : null
  const pastreazaLocalizarea = !sect.segmente.length && !!localizareNereprezentata(pv?.localizare)
  // cantitățile pe care formularul NU le reprezintă (nr_curbe, L_tub_m, pas_distantiere_m …, după fază) se PĂSTREAZĂ din PV (cheia `cantitati` prezentă înlocuiește
  // tot obiectul pe server, L12); la fel semnatarii aleși pe alte roluri decât CTC
  const cantitati = {}
  for (const [k, v] of Object.entries(pv?.cantitati && typeof pv.cantitati === 'object' && !Array.isArray(pv.cantitati) ? pv.cantitati : {})) if (k !== 'L_m' && k !== 'N_suduri') cantitati[k] = v
  const L = numarOptional(f.L_m, 2, 'Lungimea L (m)')
  if (L.eroare) return { eroare: L.eroare }
  if (L.valoare != null) cantitati.L_m = L.valoare
  const ns = curat(f.N_suduri)
  if (ns) { if (!/^\d{1,6}$/.test(ns)) return { eroare: 'Numărul de suduri: întreg.' }; cantitati.N_suduri = Number(ns) }
  let teava = null
  const dnT = curat(f.dn), deMm = numarOptional(f.de_mm, 2, 'Diametrul exterior (mm)'), marca = textScurt(f.marca, 40, 'Marca oțelului'), dnTub = numarOptional(f.dn_tub, 2, 'Dn-ul tubului de protecție (mm)')
  if (deMm.eroare) return { eroare: deMm.eroare }
  if (marca.eroare) return { eroare: marca.eroare }
  if (dnTub.eroare) return { eroare: dnTub.eroare }
  if (dnT && !/^\d{1,5}$/.test(dnT)) return { eroare: 'Dn: întreg (mm).' }
  const grosimi = []
  // grosimile se separă cu „;” (virgula e separatorul zecimal românesc: „7,1; 8”)
  for (const g of String(f.grosimi_mm ?? '').split(/[;\n]/).map(x => x.trim()).filter(Boolean)) {
    const n = numarOptional(g, 2, 'Grosimea (mm)')
    if (n.eroare) return { eroare: n.eroare }
    grosimi.push(n.valoare)
  }
  if (dnT || deMm.valoare != null || grosimi.length || marca.valoare || dnTub.valoare != null) {
    teava = {}
    if (dnT) teava.dn = Number(dnT)
    if (deMm.valoare != null) teava.de_mm = deMm.valoare
    if (grosimi.length) teava.grosimi_mm = grosimi
    if (marca.valoare) teava.marca = marca.valoare
    if (dnTub.valoare != null) teava.dn_tub = dnTub.valoare
  }
  const planse = String(f.planse ?? '').split(/\r?\n/).map(x => x.trim()).filter(Boolean)
  if (planse.length > optiuni.maxime.planse) return { eroare: `Cel mult ${optiuni.maxime.planse} planșe.` }
  if (planse.some(p => p.length > 120 || CONTROL.test(p))) return { eroare: 'O planșă: cel mult 120 de caractere, fără caractere de control.' }
  const pn = textScurt(f.proiect_nr, 120, 'Nr. proiectului')
  if (pn.eroare) return { eroare: pn.eroare }
  const obs = curat(f.observatii)
  if (obs.length > optiuni.maxime.observatii || CONTROL.test(obs)) return { eroare: `Observațiile: cel mult ${optiuni.maxime.observatii} de caractere.` }
  if (!optiuni.participari.includes(f.proiectant_participare)) return { eroare: 'Alege participarea proiectantului (sau „necunoscut”).' }
  const ctcAles = curat(f.ctc_ales)
  if (ctcAles && !/^\d{1,12}$/.test(ctcAles)) return { eroare: 'CTC-ul ales: id-ul angajatului (număr) sau gol.' }
  const s = parseSuduri(f.suduri, optiuni.maxime.suduri)
  if (s.eroare) return { eroare: s.eroare }
  if (s.suduri.length && !pas.obiect) return { eroare: 'Sudurile cer un pas cu obiect (conductă / tub de protecție).' }
  const date = {
    unitate_id: Number(u.id), lant: pas.lant, faza_cod: pas.faza_cod, obiect: pas.obiect,
    data_inceput: di || null, data_sfarsit: ds || null, localizare, cantitati, teava, planse: planse.length ? planse : null,
    proiect_nr: pn.valoare, proiectant_participare: f.proiectant_participare, observatii: obs || null,
    semnatari_alesi: { ...(pv?.semnatari_alesi && typeof pv.semnatari_alesi === 'object' && !Array.isArray(pv.semnatari_alesi) ? Object.fromEntries(Object.entries(pv.semnatari_alesi).filter(([k]) => k !== 'ctc')) : {}),
      ...(ctcAles ? { ctc: ctcAles } : {}) }, suduri: s.suduri,
  }
  if (pastreazaLocalizarea) delete date.localizare
  for (const k of Object.keys(date)) if (!optiuni.campuri_ciorna.includes(k) || !CAMPURI_FORMULAR_CIORNA.includes(k)) return { eroare: `Câmp necunoscut registrului: ${k}.` }
  return { payload: { carte: Number(carte), pvla: pv ? Number(pv.id) : null, versiune_citita: pv ? Number(pv.versiune) : null, date } }
}
export const payloadVerifica = (pv) => (!pv ? { eroare: 'PV-ul lipsește.' } : { payload: { pvla: Number(pv.id), versiune_citita: Number(pv.versiune) } })
export const payloadTipareste = (pv) => (!pv ? { eroare: 'PV-ul lipsește.' } : { payload: { pvla: Number(pv.id) } })
// limita motivului = maxime.motiv din listele BD (O definiție, L19); fără liste valide nu se construiește nicio cerere
const maxMotiv = (optiuni) => (optiuniRegistruPvlaValide(optiuni) ? optiuni.maxime.motiv : null)
export function payloadAbandon(pv, motiv, optiuni) {
  const max = maxMotiv(optiuni); if (max == null) return { eroare: 'Listele registrului PVLA nu s-au încărcat.' }
  const m = motivObligatoriu(motiv, max); if (m.eroare) return { eroare: m.eroare }
  return { payload: { pvla: Number(pv.id), versiune_citita: Number(pv.versiune), motiv: m.valoare } }
}
// ── pachetul zilei ──
export function payloadPachetCreeaza(f, carte, unitati) {
  const u = unitati.find(x => String(x.id) === String(f.unitate_id))
  if (!u) return { eroare: 'Alege unitatea pachetului.' }
  const d = curat(f.data)
  if (!dataValida(d)) return { eroare: 'Data pachetului (AAAA-LL-ZZ) e obligatorie.' }
  const loc = textScurt(f.localizare, 200, 'Localizarea'); if (loc.eroare) return { eroare: loc.eroare }
  return { payload: { carte: Number(carte), unitate: Number(u.id), data: d, localizare: loc.valoare } }
}
export function payloadPachetMembru(pv, pachet) {
  if (!pv) return { eroare: 'PV-ul lipsește.' }
  if (pachet && String(pachet.unitate_id) !== String(pv.unitate_id)) return { eroare: 'Pachetul e pe altă unitate decât PV-ul.' }
  return { payload: { pvla: Number(pv.id), versiune_citita: Number(pv.versiune), pachet: pachet ? Number(pachet.id) : null } }
}
export const payloadPachetTipareste = (k) => (!k ? { eroare: 'Pachetul lipsește.' } : { payload: { pachet: Number(k.id) } })
export function payloadPachetAbandon(k, motiv, optiuni) {
  const max = maxMotiv(optiuni); if (max == null) return { eroare: 'Listele registrului PVLA nu s-au încărcat.' }
  const m = motivObligatoriu(motiv, max); if (m.eroare) return { eroare: m.eroare }
  return { payload: { pachet: Number(k.id), versiune_citita: Number(k.versiune), motiv: m.valoare } }
}
// ── semnatarii externi (§2.8) ──
export function payloadSemnatarExtern(f, carte, optiuni, volume) {
  if (!optiuniRegistruPvlaValide(optiuni)) return { eroare: 'Listele registrului PVLA nu s-au încărcat.' }
  if (!optiuni.roluri_externe.includes(f.rol)) return { eroare: 'Alege rolul (diriginte / proiectant / ISC).' }
  if (!volume.includes(f.volum)) return { eroare: 'Alege volumul cărții.' }
  const nume = curat(f.nume)
  if (!nume || nume.length > optiuni.maxime.nume || CONTROL.test(nume) || /[\n\r]/.test(nume)) return { eroare: `Numele (NUME PRENUME), cel mult ${optiuni.maxime.nume} de caractere.` }
  if (!nume.includes(' ')) return { eroare: 'Numele cere și prenumele („NUME PRENUME”), altfel subsolul PVLA nu se poate completa.' }
  const deLa = curat(f.de_la), panaLa = curat(f.pana_la)
  if (!dataValida(deLa)) return { eroare: 'Data „de la” (AAAA-LL-ZZ) e obligatorie.' }
  if (panaLa && (!dataValida(panaLa) || panaLa < deLa)) return { eroare: 'Data „până la” e invalidă sau înaintea celei „de la”.' }
  const m = motivObligatoriu(f.motiv, optiuni.maxime.motiv); if (m.eroare) return { eroare: m.eroare }
  return { payload: { carte: Number(carte), rol: f.rol, volum: f.volum, nume, de_la: deLa, pana_la: panaLa || null, motiv: m.valoare } }
}
export function payloadSemnatarRetrage(s, motiv, optiuni) {
  const max = maxMotiv(optiuni); if (max == null) return { eroare: 'Listele registrului PVLA nu s-au încărcat.' }
  const m = motivObligatoriu(motiv, max); if (m.eroare) return { eroare: m.eroare }
  return { payload: { semnatar: Number(s.id), motiv: m.valoare } }
}
// ── seria „A” continuă (§2.9 b): o singură pornire, de la ultimul număr de pe hârtie, pe seria istorică confirmată ──
export function payloadSeriePornire(f, carte, optiuni, seriiIstorice) {
  if (!optiuniRegistruPvlaValide(optiuni)) return { eroare: 'Listele registrului PVLA nu s-au încărcat.' }
  const s = seriiIstorice.find(x => String(x.id) === String(f.serie_istorica))
  if (!s) return { eroare: 'Alege seria istorică (din fila Registru, confirmată).' }
  if (!Object.prototype.hasOwnProperty.call(optiuni.forme_canonice, f.forma_canonica)) return { eroare: 'Alege forma canonică a numerelor de pe hârtie.' }
  const n = curat(f.ultimul_numar)
  if (!/^[1-9]\d{0,8}$/.test(n)) return { eroare: 'Ultimul număr de pe hârtie: întreg pozitiv (ex. 720).' }
  const m = motivObligatoriu(f.motiv, optiuni.maxime.motiv); if (m.eroare) return { eroare: m.eroare }
  return { payload: { carte: Number(carte), volum: s.volum, serie_istorica: Number(s.id), ultimul_numar: Number(n), forma_canonica: f.forma_canonica, motiv: m.valoare } }
}
// ── șabloanele DOCX (D12, ca textele) ──
const RE_SHA = /^[0-9a-f]{64}$/
export function payloadSablonPropune(f, carte, optiuni) {
  if (!optiuniRegistruPvlaValide(optiuni)) return { eroare: 'Listele registrului PVLA nu s-au încărcat.' }
  const nume = curat(f.fisier)
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.docx$/.test(nume)) return { eroare: 'Numele fișierului: litere / cifre / . _ -, cu extensia .docx (cel mult 81 de caractere).' }
  const sha = curat(f.sha256).toLowerCase()
  if (!RE_SHA.test(sha)) return { eroare: 'sha256 al fișierului: 64 de caractere hexazecimale (se calculează la încărcare).' }
  const m = motivObligatoriu(f.motiv, optiuni.maxime.motiv); if (m.eroare) return { eroare: m.eroare }
  return { payload: { carte: Number(carte), cale: `sabloane/pvla/${Number(carte)}/${nume}`, sha256: sha, cu_proiectant: !!f.cu_proiectant, motiv: m.valoare } }
}
// pașii D12 pe un șablon: din tranzițiile ȘI pașii livrați de BD (sablon_tranzitii / sablon_pasi, O definiție), nu din tabelul textelor S4a; rolul care face
// pasul = regula D12 (RTE confirmă, MP aprobă, CTC / RTE pot respinge un propus, RTE / MP un confirmat), aceeași ca pe server (fn_ctc_pvla_sablon_decide)
const PAS_PE_TINTA = { aprobat_ctc_rte: 'confirma_rte', aprobat: 'aproba', respins: 'respinge' }
export function pasiSablon(s, roluri, optiuni) {
  if (!s || !roluri || !optiuniRegistruPvlaValide(optiuni) || !Array.isArray(optiuni.sablon_tranzitii)) return []
  const r = []
  for (const t of optiuni.sablon_tranzitii) {
    const [din, in_] = String(t).split('>')
    if (din !== s.stare) continue
    const pas = PAS_PE_TINTA[in_]
    if (!pas || !optiuni.sablon_pasi.includes(pas) || r.includes(pas)) continue
    const poate = pas === 'confirma_rte' ? roluri.rte === true : pas === 'aproba' ? roluri.mp === true
      : din === 'propus' ? (roluri.ctc === true || roluri.rte === true) : (roluri.rte === true || roluri.mp === true)
    if (poate) r.push(pas)
  }
  return r
}
// paritatea cu tabelul textelor S4a (aceeași regulă D12): pasiSablon pe tranzițiile livrate = pasiPermisi (testată în ctcPvlaRegistru.test.js)
export const pasiSablonVechi = (s, roluri) => pasiPermisi(s, roluri)
export function payloadSablonDecide(s, pas, motiv, optiuni) {
  const max = maxMotiv(optiuni); if (max == null) return { eroare: 'Listele registrului PVLA nu s-au încărcat.' }
  if (!optiuni.sablon_pasi.includes(pas)) return { eroare: 'Pasul de decizie nu e în lista registrului.' }
  const m = curat(motiv)
  if (pas === 'respinge' && !m) return { eroare: 'Respingerea cere motivul.' }
  if (m.length > max || CONTROL.test(m) || /[\n\r]/.test(m)) return { eroare: `Motivul are peste ${max} de caractere sau caractere de control.` }
  return { payload: { sablon: Number(s.id), stare_citita: s.stare, pas, motiv: pas === 'respinge' ? m : null } }
}

// ── vederea: PV-urile cărții cu sudurile, unitatea, pasul și numărul afișat (din manifest, scris de server) ──
export const numarAfisatPv = (pv) => (pv?.stare === 'tiparita' ? (pv.manifest?.numar_afisat || '—') : pv?.stare === 'ciorna' || pv?.stare === 'verificata' ? '(fără număr încă)' : '—')
export const sectorText = (loc) => {
  const seg = segmentPrim(loc)
  if (seg) return `${kmText(Number(seg.de_la_m))} – ${kmText(Number(seg.pana_la_m))}`
  return loc?.tip ? loc.tip.replace(/_/g, ' ') : '—'
}
export function pregatestePvuri({ pvuri, suduri, unitati, faze }) {
  const uDupaId = new Map((unitati || []).map(u => [u.id, u]))
  const fDupaCod = new Map((faze || []).map(f => [f.cod, f]))
  const sDupaPv = new Map()
  for (const s of suduri || []) { if (!sDupaPv.has(s.pvla_id)) sDupaPv.set(s.pvla_id, []); sDupaPv.get(s.pvla_id).push(s) }
  const ordStare = { ciorna: 0, verificata: 1, tiparita: 2, abandonata: 3 }
  return (pvuri || []).map(p => ({ ...p, unitate: uDupaId.get(p.unitate_id) || null, faza: fDupaCod.get(p.faza_cod) || null,
    suduri: (sDupaPv.get(p.id) || []).slice().sort((a, b) => a.sudura_id - b.sudura_id || a.remediere - b.remediere), numar_afisat: numarAfisatPv(p) }))
    .sort((a, b) => (ordStare[a.stare] ?? 9) - (ordStare[b.stare] ?? 9) || String(b.data_sfarsit || '').localeCompare(String(a.data_sfarsit || '')) || b.id - a.id)
}
// seria PVLA a cărții: regula activă + seria istorică confirmată + pornirea (dacă există) → ce se poate face
export function stareaSeriei({ reguli, serii, continuari, volum = 'conducta' }) {
  const regula = (reguli || []).find(r => r.stare === 'activa') || null
  const istorice = (serii || []).filter(s => s.istorica && s.volum === volum)
  const pornire = (continuari || []).find(c => c.volum === volum) || null
  const continua = regula?.serie_pvla === 'continua_serie_istorica'
  return { regula, istorice, pornire, continua,
    poatePorni: continua && !pornire && istorice.length > 0,
    explicatie: !regula ? 'Regulile cărții nu sunt salvate (Catalog PVLA): seria PVLA e necunoscută.'
      : regula.serie_pvla === 'necunoscut' ? 'Regula „seria numerelor PV-urilor noi” e necunoscută: tipărirea PVLA refuză până la decizie.'
      : !continua ? 'Serie nouă de la 1 (regula cărții).'
      : pornire ? `Seria continuă seria istorică de pe hârtie de la ${pornire.ultimul_pe_hartie}${pornire.sufix_tiparit} (următorul: ${pornire.ultimul_pe_hartie + 1}${pornire.sufix_tiparit}).`
      : istorice.length ? 'Regula cere continuarea seriei de pe hârtie: CTC-ul titular pornește seria de la ultimul număr de pe hârtie (o singură dată).'
      : 'Regula cere continuarea seriei de pe hârtie, dar cartea nu are o serie istorică confirmată (fila Registru).' }
}

// ── argumentele RPC-urilor: O SINGURĂ formă pe operație, folosită și la retrimitere (aceeași cerere pe aceeași cheie) ──
// valid(data, payload): forma răspunsului cerută de contract (rândul întors de RPC / manifestul jsonb), verificată cu hasOwn pe câmpurile obligatorii, cu starea
// din lista PERMISĂ pentru operație (nu orice string) și, unde cererea o determină (pasul D12), cu rezultatul AȘTEPTAT pentru cererea trimisă; un răspuns fără
// eroare care NU trece = rezultat necunoscut (controlerul păstrează cheia), nu succes (L05 / L18)
const are = (o, k) => o != null && typeof o === 'object' && !Array.isArray(o) && Object.prototype.hasOwnProperty.call(o, k)
const obiect = (o) => o != null && typeof o === 'object' && !Array.isArray(o)
const intreg = (v) => Number.isInteger(v)
const rand = (d, stari) => are(d, 'id') && intreg(d.id) && are(d, 'stare') && typeof d.stare === 'string' && (Array.isArray(stari) ? stari : [stari]).includes(d.stare)
const randVersionat = (d, stari) => rand(d, stari) && are(d, 'versiune') && intreg(d.versiune)
const manifestPv = (m) => are(m, 'pvla_id') && intreg(m.pvla_id) && are(m, 'document_id') && intreg(m.document_id) && are(m, 'numar_afisat') && (m.numar_afisat === null || typeof m.numar_afisat === 'string')
  && are(m, 'campuri') && obiect(m.campuri) && are(m, 'semnatari') && obiect(m.semnatari)
// starea în care ajunge șablonul după pasul cerut (D12; aceeași hartă ca sablon_tranzitii: propus → aprobat_ctc_rte / respins, aprobat_ctc_rte → aprobat / respins)
export const STARE_DUPA_PAS = { confirma_rte: 'aprobat_ctc_rte', aproba: 'aprobat', respinge: 'respins' }
export const OPERATII_REG = {
  ciorna_salveaza: { rpc: 'fn_ctc_pvla_ciorna_salveaza', args: (i, p) => ({ p_cheie: i.cheie, p_carte: p.carte, p_pvla: p.pvla, p_versiune_citita: p.versiune_citita, p_date: p.date }),
    valid: (d, p) => randVersionat(d, 'ciorna') && (p?.pvla == null || d.id === Number(p.pvla)) && (p?.versiune_citita == null || d.versiune > Number(p.versiune_citita)),
    succes: (d) => `✓ Ciorna PV a fost salvată (v${d?.versiune ?? '?'}); urmează verificarea CTC.`, eticheta: (p) => (p?.pvla ? `ciorna PV #${p.pvla}` : 'ciornă PV nouă') },
  ciorna_abandoneaza: { rpc: 'fn_ctc_pvla_ciorna_abandoneaza', args: (i, p) => ({ p_cheie: i.cheie, p_pvla: p.pvla, p_versiune_citita: p.versiune_citita, p_motiv: p.motiv }),
    valid: (d, p) => randVersionat(d, 'abandonata') && d.id === Number(p?.pvla),
    succes: () => '✓ Ciorna a fost abandonată (rămâne în istoric).', eticheta: (p) => `abandonul PV #${p?.pvla}` },
  verifica: { rpc: 'fn_ctc_pvla_verifica', args: (i, p) => ({ p_cheie: i.cheie, p_pvla: p.pvla, p_versiune_citita: p.versiune_citita }),
    valid: (d, p) => randVersionat(d, 'verificata') && d.id === Number(p?.pvla) && are(d, 'amprenta') && typeof d.amprenta === 'string' && /^[0-9a-f]{32}$/.test(d.amprenta),
    succes: (d) => `✓ PV-ul e verificat de CTC (v${d?.versiune ?? '?'}): semnatarii și textul sunt fixate; se poate tipări.`, eticheta: (p) => `verificarea PV #${p?.pvla}` },
  tipareste: { rpc: 'fn_ctc_pvla_tipareste', args: (i, p) => ({ p_cheie: i.cheie, p_pvla: p.pvla }),
    valid: (d, p) => manifestPv(d) && d.pvla_id === Number(p?.pvla),
    succes: (d) => `✓ PV-ul a fost tipărit: nr. ${d?.numar_afisat ?? '(fără număr)'} (documentul #${d?.document_id ?? '?'}).`, eticheta: (p) => `tipărirea PV #${p?.pvla}` },
  pachet_creeaza: { rpc: 'fn_ctc_pvla_pachet_creeaza', args: (i, p) => ({ p_cheie: i.cheie, p_carte: p.carte, p_unitate: p.unitate, p_data: p.data, p_localizare: p.localizare }),
    valid: (d) => randVersionat(d, 'deschis'),
    succes: (d) => `✓ Pachetul zilei #${d?.id ?? '?'} e deschis.`, eticheta: (p) => `pachetul zilei ${p?.data || ''}` },
  pachet_membru: { rpc: 'fn_ctc_pvla_pachet_membru', args: (i, p) => ({ p_cheie: i.cheie, p_pvla: p.pvla, p_versiune_citita: p.versiune_citita, p_pachet: p.pachet }),
    valid: (d, p) => randVersionat(d, ['ciorna', 'verificata']) && d.id === Number(p?.pvla) && are(d, 'pachet_id') && (p?.pachet == null ? d.pachet_id === null : d.pachet_id === Number(p.pachet)),
    succes: (d) => (d?.pachet_id ? `✓ PV-ul e în pachetul #${d.pachet_id}.` : '✓ PV-ul a ieșit din pachet.'), eticheta: (p) => `PV #${p?.pvla} ${p?.pachet ? 'în pachetul #' + p.pachet : 'scos din pachet'}` },
  pachet_tipareste: { rpc: 'fn_ctc_pvla_pachet_tipareste', args: (i, p) => ({ p_cheie: i.cheie, p_pachet: p.pachet }),
    valid: (d, p) => are(d, 'pachet_id') && intreg(d.pachet_id) && d.pachet_id === Number(p?.pachet) && Array.isArray(d.pvuri) && d.pvuri.length > 0 && d.pvuri.every(manifestPv),
    succes: (d) => `✓ Pachetul a fost tipărit: ${(d?.pvuri || []).map(x => x.numar_afisat ?? '(fără număr)').join(', ') || '?'}.`, eticheta: (p) => `tipărirea pachetului #${p?.pachet}` },
  pachet_abandoneaza: { rpc: 'fn_ctc_pvla_pachet_abandoneaza', args: (i, p) => ({ p_cheie: i.cheie, p_pachet: p.pachet, p_versiune_citita: p.versiune_citita, p_motiv: p.motiv }),
    valid: (d, p) => randVersionat(d, 'abandonat') && d.id === Number(p?.pachet),
    succes: () => '✓ Pachetul a fost abandonat; PV-urile lui rămân ciorne libere.', eticheta: (p) => `abandonul pachetului #${p?.pachet}` },
  semnatar_extern_adauga: { rpc: 'fn_ctc_pvla_semnatar_extern_adauga', args: (i, p) => ({ p_cheie: i.cheie, p_carte: p.carte, p_rol: p.rol, p_volum: p.volum, p_nume: p.nume, p_de_la: p.de_la, p_pana_la: p.pana_la, p_motiv: p.motiv }),
    valid: (d) => rand(d, 'activa'),
    succes: () => '✓ Semnatarul extern a fost adăugat.', eticheta: (p) => `semnatar extern (${p?.rol || ''})` },
  semnatar_extern_retrage: { rpc: 'fn_ctc_pvla_semnatar_extern_retrage', args: (i, p) => ({ p_cheie: i.cheie, p_semnatar: p.semnatar, p_motiv: p.motiv }),
    valid: (d, p) => rand(d, 'retrasa') && d.id === Number(p?.semnatar),
    succes: () => '✓ Semnatarul extern a fost retras.', eticheta: (p) => `retragerea semnatarului #${p?.semnatar}` },
  sablon_propune: { rpc: 'fn_ctc_pvla_sablon_propune', args: (i, p) => ({ p_cheie: i.cheie, p_carte: p.carte, p_cale: p.cale, p_sha256: p.sha256, p_cu_proiectant: p.cu_proiectant, p_motiv: p.motiv }),
    valid: (d) => randVersionat(d, 'propus'),
    succes: (d) => `✓ Șablonul a fost propus (v${d?.versiune ?? '?'}); urmează confirmarea RTE.`, eticheta: (p) => `șablon ${p?.cu_proiectant ? 'cu' : 'fără'} proiectant` },
  sablon_decide: { rpc: 'fn_ctc_pvla_sablon_decide', args: (i, p) => ({ p_cheie: i.cheie, p_sablon: p.sablon, p_stare_citita: p.stare_citita, p_pas: p.pas, p_motiv: p.motiv }),
    valid: (d, p) => randVersionat(d, STARE_DUPA_PAS[p?.pas] || []) && d.id === Number(p?.sablon),
    succes: (d) => `✓ Șablonul e acum: ${d?.stare ?? '?'}.`, eticheta: (p) => `decizie pe șablon (${p?.pas || ''})` },
  serie_pornire: { rpc: 'fn_ctc_pvla_serie_pornire', args: (i, p) => ({ p_cheie: i.cheie, p_carte: p.carte, p_volum: p.volum, p_serie_istorica: p.serie_istorica, p_ultimul_numar: p.ultimul_numar, p_forma_canonica: p.forma_canonica, p_motiv: p.motiv }),
    valid: (d, p) => are(d, 'id') && intreg(d.id) && are(d, 'ultimul_pe_hartie') && intreg(d.ultimul_pe_hartie) && d.ultimul_pe_hartie === Number(p?.ultimul_numar) && are(d, 'sufix_tiparit') && typeof d.sufix_tiparit === 'string',
    succes: (d) => `✓ Seria pornește de la ${d?.ultimul_pe_hartie ?? '?'}${d?.sufix_tiparit ?? ''}: următorul PV primește ${(d?.ultimul_pe_hartie ?? 0) + 1}${d?.sufix_tiparit ?? ''}.`, eticheta: (p) => `pornirea seriei de la ${p?.ultimul_numar}` },
}
export const argumenteOperatieReg = (i) => OPERATII_REG[i.operatie].args(i, i.payload)
// cine retrimite IDENTIC o intenție rămasă de lămurit: dreptul ACELEI operații (rolurile calculate de server). Verificarea și pornirea seriei = CTC titular;
// deciziile D12 pe șablon = RTE / MP / CTC; restul cer scrierea CTC. Serverul reverifică oricum (L19).
export function poateRetrimiteReg(operatie, { poateScrie, roluri, cont } = {}) {
  if (!cont || !OPERATII_REG[operatie] || roluri?.proiect !== true) return false
  if (operatie === 'verifica' || operatie === 'serie_pornire') return roluri.ctc === true && poateScrie === true
  if (operatie === 'sablon_decide') return roluri.rte === true || roluri.mp === true || roluri.ctc === true
  return poateScrie === true
}
export const decizieReg = decizieSudare
// jurnalul serverului (ctc_pvla_registru_intentii): o intenție e „înregistrată” DOAR cu rezultatul scris de RPC (fn_ctc_pvla_reg_rezultat scrie mereu „id”);
// rezultat NULL / {} / fără id = necunoscut încă (nu închide intenția locală)
export const jurnalNormalizatReg = (randuri) => (randuri || []).map(r => ({ cheie: r.cheie, operatie: r.operatie, creat_la: r.creat_la,
  rezultat_id: r.rezultat != null && typeof r.rezultat === 'object' && Number.isInteger(r.rezultat.id) ? r.rezultat.id : null }))
export function mesajRefuzReg(error) {
  const cod = String(error?.code || '')
  if (cod === '42501') return error?.message?.includes('S2b') || error?.message?.includes('D12') ? error.message : 'Nu ai dreptul pentru această acțiune (modulul CTC, proiectul cărții sau rolul cerut: CTC titular / RTE / MP).'
  if (cod === '40001') return 'Datele s-au schimbat între timp (alt utilizator sau o sursă a PV-ului): formularul s-a închis și registrul s-a recitit; reia acțiunea pe starea nouă, dacă mai e cazul.'
  if (cod === '23505') return error?.message || 'Există deja o înregistrare la fel.'
  return error?.message || 'Serverul a refuzat scrierea.'
}
