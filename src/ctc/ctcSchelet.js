// ctcSchelet.js — logica PURĂ a ecranului „🧱 Schelet carte” (CTC S0a, migrarea 20270122a; contractul: docs/ctc/S0_SCHELET_CARTE.md).
// Fără React / Supabase, ca să se poată testa. Listele de valori NU sunt scrise aici: vin din BD (RPC fn_ctc_config_optiuni, o singură
// definiție, L19); aici stau doar etichetele românești (cu fallback pe valoarea brută) și validarea de confort din client — serverul rămâne
// singurul care decide (RPC-urile refuză cu 22023 / 23514 / 23505 / 42501).
import { generatii, clasificaEroare as clasificaEroareAutorizatii } from './ctcAutorizatiiUtil.js'

export { generatii }

// ── etichete (doar afișare) ──
export const ETICHETE_SETARI = {
  plansa_pvla: 'Planșele PVLA', forma_tabel_sudura: 'Forma tabelului de sudură', locul_probelor: 'Locul probelor în carte',
  cuplari_dupa_proba_finala: 'Cuplările după proba finală', inchidere_dupa_proba_finala: 'Piesele de închidere după proba finală',
  locul_etalonarilor: 'Certificatele de etalonare', isc_pe_fd: 'Participarea ISC la fazele determinante', informare_autoritati: 'Informarea autorităților',
  pachet_proba: 'Pachetul de probă validat', pachet_lansare: 'Pachetul de lansare validat',
}
export const ETICHETE_VALORI = {
  necunoscut: 'necunoscut (piesele dependente rămân „necunoscut”)', plansa_unitatii: 'planșa unității', plansele_traseului_dupa_km: 'planșele traseului, după km',
  grupat_pe_echipe: 'grupat pe echipe', un_rand_pe_sudura: 'un rând pe sudură', grupate: 'grupate (Partea III)', intercalate: 'intercalate după unitatea probată',
  da: 'da', nu: 'nu', langa_proba: 'lângă fiecare probă', o_data_partea_I: 'o dată, în Partea I', dupa_program_avizat: 'după programul avizat de ISC',
  fara_participare: 'fără participare', ceruta: 'cerută', neceruta: 'necerută', cerut: 'cerut', necerut: 'necerut',
  serie_pe_tip_proiect: 'serie pe tip de document × proiect', serie_comuna_proiect_volum: 'serie comună pe proiect × volum', numerotare_proprie: 'numerotare proprie (n)',
  registrul_constructorului: 'registrul constructorului', fara_numar: 'fără număr (identitate internă)', dezactivat: 'dezactivat (propunere, nu decizie)',
  conducta: 'Conductă', constructii: 'Construcții', fibra_optica: 'Fibră optică', electrice: 'Electrice',
  tronson: 'tronson', etapa_montaj: 'etapă de montaj', subtraversare: 'subtraversare', robinet: 'robinet', statie_dn: 'stație (pe DN)', obiect: 'obiect', portiune_probata: 'porțiune probată',
  interval_km: 'interval de km', fara_km: 'fără km', segmente_km: 'segmente de km', normala: 'normală', bloc_final_cuplare: 'blocul final (cuplare după proba pe tot firul)',
  extras: 'extras (neconfirmat)', confirmat: 'confirmat', respins: 'respins',
}
export const ETICHETE_TIPURI_DOC = {
  pvrc: 'PVRC', pvla: 'PVLA', pv_proba: 'PV de probă', fd_proba: 'FD de probă', pvv: 'PVV', tabel_sudura: 'Tabel de sudură', buletin_vt: 'Buletin VT', decizie: 'Decizie de numire',
}
export const ETICHETE_OBLIGATIVITATE = { cerut: 'cerut', conditionat: 'condiționat', optional: 'opțional', de_confirmat: 'de confirmat (necunoscut)' }
export const ETICHETE_TIP = { generat: 'G', atasat: 'A', comun: 'C' }
export const ETICHETE_ORDONARE = {
  profil: 'ordinea din profil', dupa_parinte: 'imediat după piesa părinte', bloc_unitate: 'în blocul unității', proba: 'după regula probelor (configurație)',
  bloc_final_as_built: 'ultima piesă a volumului',
}
export const ETICHETE_PCCVI_STARE = {
  lipsa: { text: 'PCCVI lipsă — cerințele sunt necunoscute', culoare: 'yellow' }, neconfirmat: { text: 'PCCVI neconfirmat — cerințele sunt necunoscute', culoare: 'yellow' },
  schimbat: { text: 'PCCVI schimbat după confirmare — se reconfirmă', culoare: 'orange' }, confirmat: { text: 'PCCVI confirmat', culoare: 'green' },
}
export const eticheta = (v, dict = ETICHETE_VALORI) => (v == null ? '—' : (dict[v] ?? String(v)))

// ── erori (L18: fără drept ≠ eroare ≠ neactivat ≠ listă goală) ──
export function clasificaEroare(error) {
  const cod = error?.code || ''
  if (cod === '42P01' || cod === 'PGRST202' || cod === '42883' || cod === 'PGRST205') {
    return { tip: 'neactivat', mesaj: 'Scheletul cărții nu e încă activ în baza de date (se activează odată cu migrarea 20270122a).' }
  }
  const c = clasificaEroareAutorizatii(error)
  if (c.tip === 'fara_drept') return c
  if (c.tip === 'neactivat') return { tip: 'neactivat', mesaj: 'Scheletul cărții nu e încă activ în baza de date (se activează odată cu migrarea 20270122a).' }
  return { tip: 'eroare', mesaj: 'Scheletul cărții nu a putut fi încărcat: ' + (error?.message || 'eroare necunoscută') }
}
// mesajul unui refuz al serverului la scriere (codurile din contract); altceva = textul serverului
export function mesajRefuz(error) {
  const cod = error?.code || ''
  if (cod === '42501') return 'Nu ai dreptul de scriere în modulul CTC (sau cartea nu există).'
  if (cod === '23505') return error?.message?.includes('identică') ? 'Configurația e identică cu versiunea activă: nu s-a creat o versiune nouă.' : (error?.message || 'Există deja o înregistrare activă cu aceeași cheie.')
  return error?.message || 'Serverul a refuzat scrierea.'
}
// Rezultatul unei scrieri care a dat eroare (L05): DOAR un răspuns 4xx al serverului (fără 408) e un refuz sigur. Rețea / timeout / 5xx /
// status lipsă = rezultat NECUNOSCUT (scrierea a putut reuși) → starea se recitește, draftul rămâne. 23505 / 23514 sunt refuzuri sigure, dar
// pot veni din ce a scris alt tab între timp (cod dublu, configurație deja identică, volum cu unități) → și ele recitesc starea, cu draftul deschis.
export function clasificaRefuz(error) {
  const status = Number(error?.status)
  const sigur = Number.isInteger(status) && status >= 400 && status < 500 && status !== 408
  if (!sigur) {
    return { tip: 'necunoscut', reconciliaza: true, mesaj: 'Rezultatul scrierii e necunoscut (rețea / server): starea cărții se recitește; verifică ce s-a schimbat înainte să repeți.' + (error?.message ? ' (' + error.message + ')' : '') }
  }
  const cod = error?.code || ''
  if (cod === '23505' || cod === '23514') return { tip: 'conflict', reconciliaza: true, mesaj: mesajRefuz(error) + ' Starea cărții se recitește; ce ai scris rămâne în formular.' }
  return { tip: 'refuz', reconciliaza: false, mesaj: mesajRefuz(error) }
}

// ── opțiunile din BD (fn_ctc_config_optiuni): forma minimă așteptată; lipsa oricărei liste = ecran blocat (nu inventăm valori) ──
export function optiuniValide(o) {
  if (!o || typeof o !== 'object') return false
  const s = o.setari, n = o.numerotare, u = o.unitati
  if (!s || typeof s !== 'object' || !Object.keys(s).length || !Object.values(s).every(l => Array.isArray(l) && l.length && l.every(x => typeof x === 'string'))) return false
  if (!n || !Array.isArray(n.tipuri) || !n.tipuri.length || !Array.isArray(n.politici) || !n.politici.length) return false
  if (!Array.isArray(o.volume) || !o.volume.includes('conducta')) return false
  if (!u || !Array.isArray(u.tipuri) || !Array.isArray(u.localizari) || !Array.isArray(u.pozitii)) return false
  if (!Array.isArray(o.pccvi_stari) || !o.pccvi_stari.length) return false
  return true
}

// Implicitul Transgaz pentru emiterile noi (S0-1 / S0-2), DOAR cu valori care există în listele din BD; ce nu e în listă → 'necunoscut'.
const IMPLICIT_TRANSGAZ = {
  setari: { plansa_pvla: 'plansa_unitatii', forma_tabel_sudura: 'un_rand_pe_sudura', locul_probelor: 'intercalate', cuplari_dupa_proba_finala: 'da',
    inchidere_dupa_proba_finala: 'da', locul_etalonarilor: 'o_data_partea_I', isc_pe_fd: 'dupa_program_avizat', informare_autoritati: 'necunoscut',
    pachet_proba: 'necunoscut', pachet_lansare: 'necunoscut' },
  numerotare: { pvrc: 'serie_comuna_proiect_volum', pvla: 'serie_comuna_proiect_volum', pv_proba: 'serie_comuna_proiect_volum', fd_proba: 'registrul_constructorului',
    pvv: 'fara_numar', tabel_sudura: 'numerotare_proprie', buletin_vt: 'numerotare_proprie', decizie: 'dezactivat' },
}
export function configImplicita(optiuni, profilCod = 'transgaz') {
  if (!optiuniValide(optiuni)) return null
  const impl = profilCod === 'transgaz' ? IMPLICIT_TRANSGAZ : { setari: {}, numerotare: {} }
  const alege = (lista, v) => (lista.includes(v) ? v : (lista.includes('necunoscut') ? 'necunoscut' : lista[0]))
  const out = {}
  for (const [k, lista] of Object.entries(optiuni.setari)) out[k] = alege(lista, impl.setari[k])
  out.numerotare = {}
  for (const t of optiuni.numerotare.tipuri) out.numerotare[t] = alege(optiuni.numerotare.politici, impl.numerotare[t])
  out.volume = ['conducta']
  return out
}
// configurația activă din BD → payload-ul formularului (ca punct de pornire pentru o versiune nouă)
export function configDinRand(row, optiuni) {
  if (!row || !optiuniValide(optiuni)) return null
  const out = {}
  for (const k of Object.keys(optiuni.setari)) out[k] = row[k]
  out.numerotare = { ...(row.numerotare || {}) }
  out.volume = Array.isArray(row.volume) ? [...row.volume] : []
  return out
}
// validarea de confort (aceleași reguli ca fn_ctc_config_setari_valide; serverul decide): lista de probleme, goală = ok
export function valideazaSetari(setari, optiuni) {
  const p = []
  if (!optiuniValide(optiuni)) return ['listele de valori nu sunt disponibile']
  if (!setari || typeof setari !== 'object') return ['setările lipsesc']
  for (const [k, lista] of Object.entries(optiuni.setari)) {
    if (!lista.includes(setari[k])) p.push(`${ETICHETE_SETARI[k] || k}: valoare lipsă sau în afara listei`)
  }
  const n = setari.numerotare
  if (!n || typeof n !== 'object') p.push('numerotarea lipsește')
  else {
    for (const t of optiuni.numerotare.tipuri) if (!optiuni.numerotare.politici.includes(n[t])) p.push(`numerotare ${ETICHETE_TIPURI_DOC[t] || t}: politică lipsă sau în afara listei`)
    for (const t of Object.keys(n)) if (!optiuni.numerotare.tipuri.includes(t)) p.push(`numerotare: tip de document necunoscut „${t}”`)
  }
  const v = setari.volume
  if (!Array.isArray(v) || !v.length) p.push('volumele lipsesc')
  else {
    if (!v.includes('conducta')) p.push('volumul Conductă e obligatoriu')
    if (new Set(v).size !== v.length) p.push('volumele au dubluri')
    for (const x of v) if (!optiuni.volume.includes(x)) p.push(`volum necunoscut „${x}”`)
  }
  for (const k of Object.keys(setari)) if (!(k in optiuni.setari) && k !== 'numerotare' && k !== 'volume') p.push(`setare necunoscută „${k}”`)
  return p
}
// aceeași comparație ca în RPC (identică = 23505): profilul, setările, numerotarea (pe chei), volumele (în ordine)
export function configIdentica(setari, profilVersiuneId, row) {
  if (!row || Number(row.profil_versiune_id) !== Number(profilVersiuneId)) return false
  for (const k of Object.keys(setari)) {
    if (k === 'numerotare' || k === 'volume') continue
    if (row[k] !== setari[k]) return false
  }
  const a = setari.numerotare || {}, b = row.numerotare || {}
  const chei = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const k of chei) if (a[k] !== b[k]) return false
  const va = setari.volume || [], vb = row.volume || []
  return va.length === vb.length && va.every((x, i) => x === vb[i])
}
export const numarNecunoscute = (setari) => (setari ? Object.entries(setari).filter(([k, v]) => k !== 'numerotare' && k !== 'volume' && v === 'necunoscut').length
  + Object.values(setari.numerotare || {}).filter(v => v === 'necunoscut').length : 0)

// ── profilul: grupare pe volum → parte, ordinea din profil ──
export const ORDINE_VOLUME = ['conducta', 'constructii', 'fibra_optica', 'electrice']
export const ORDINE_PARTI = ['I', 'II', 'III']
export function grupeazaPozitii(pozitii) {
  const sortate = [...(pozitii || [])].sort((a, b) => a.ordine - b.ordine || Number(a.id) - Number(b.id))
  const grupe = []
  for (const p of sortate) {
    let g = grupe.find(x => x.volum === p.volum && x.partea === p.partea)
    if (!g) { g = { volum: p.volum, partea: p.partea, pozitii: [] }; grupe.push(g) }
    g.pozitii.push(p)
  }
  const rang = (v, l) => { const i = l.indexOf(v); return i < 0 ? l.length : i }
  return grupe.sort((a, b) => rang(a.volum, ORDINE_VOLUME) - rang(b.volum, ORDINE_VOLUME) || rang(a.partea, ORDINE_PARTI) - rang(b.partea, ORDINE_PARTI))
}
export function rezumatPozitii(pozitii) {
  const l = pozitii || []
  return {
    total: l.length,
    generate: l.filter(p => p.tip === 'generat').length,
    atasate: l.filter(p => p.tip === 'atasat').length,
    comune: l.filter(p => p.tip === 'comun').length,
    conditionate: l.filter(p => p.obligativitate === 'conditionat').length,
    deConfirmat: l.filter(p => p.obligativitate === 'de_confirmat').length,
  }
}
export function descriereObligativitate(p) {
  if (!p) return '—'
  if (p.obligativitate === 'conditionat') return `condiționat: ${p.conditie || '?'}`
  return ETICHETE_OBLIGATIVITATE[p.obligativitate] || String(p.obligativitate)
}

// ── unitățile ──
export const TIPURI_CU_KM = ['tronson', 'etapa_montaj', 'subtraversare', 'portiune_probata']
// 12500 → '12+500'; null → '—'
export const kmText = (m) => (Number.isInteger(m) && m >= 0 ? `${Math.floor(m / 1000)}+${String(m % 1000).padStart(3, '0')}` : '—')
// '12+500' | '12500' | '12,5 km'? NU: doar formele '<km>+<m>' și '<m>' (întregi); altfel null (fără ghicit, L17)
export function parseKm(text) {
  const s = String(text ?? '').trim()
  if (/^\d{1,4}\+\d{3}$/.test(s)) { const [k, m] = s.split('+'); return Number(k) * 1000 + Number(m) }
  if (/^\d{1,9}$/.test(s)) return Number(s)
  return null
}
// 'a-b; c-d' (fiecare capăt în forma lui parseKm) → [{de_la_m, pana_la_m}] sau { eroare }
export function parseSegmente(text) {
  const bucati = String(text ?? '').split(/[;\n]/).map(x => x.trim()).filter(Boolean)
  if (!bucati.length) return { eroare: 'cel puțin un segment (ex. 0+000-0+500; 0+500-0+900)' }
  const seg = []
  for (const b of bucati) {
    const m = b.match(/^(\S+)\s*-\s*(\S+)$/)
    if (!m) return { eroare: `segment neînțeles: „${b}”` }
    const de = parseKm(m[1]), pana = parseKm(m[2])
    if (de == null || pana == null) return { eroare: `km neînțeles în „${b}” (forme: 12+500 sau 12500)` }
    if (de >= pana) return { eroare: `segmentul „${b}” are capătul de început ≥ capătul de sfârșit` }
    if (seg.length && de < seg[seg.length - 1].pana_la_m) return { eroare: `segmentul „${b}” se suprapune cu cel dinainte (segmentele se dau în ordine)` }
    seg.push({ de_la_m: de, pana_la_m: pana })
  }
  return { segmente: seg }
}
// ACEEAȘI regulă ca fn_ctc_segmente_valide (BD, 20270122a; paritatea pe tabelul comun supabase/tests/20270122a_ctc_carte_schelet_cazuri.json):
// listă nevidă (≤ 200) de obiecte cu EXACT cheile de_la_m / pana_la_m, numere întregi de 1–9 cifre, de_la < pana_la, în ordine, fără suprapuneri
export function segmenteValide(p) {
  if (!Array.isArray(p) || p.length === 0 || p.length > 200) return false
  let prev = -1
  for (const e of p) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return false
    if (Object.keys(e).sort().join(',') !== 'de_la_m,pana_la_m') return false
    const de = e.de_la_m, pana = e.pana_la_m
    if (typeof de !== 'number' || typeof pana !== 'number') return false
    if (!/^[0-9]{1,9}$/.test(String(de)) || !/^[0-9]{1,9}$/.test(String(pana))) return false
    if (de >= pana || de < prev) return false
    prev = pana
  }
  return true
}
export const segmenteText = (seg) => (Array.isArray(seg) ? seg.map(s => `${kmText(s.de_la_m)}-${kmText(s.pana_la_m)}`).join('; ') : '—')
export const localizareText = (u) => (!u ? '—' : u.localizare === 'interval_km' ? `${kmText(u.km_start_m)} – ${kmText(u.km_end_m)}`
  : u.localizare === 'segmente_km' ? segmenteText(u.segmente) : 'fără km')

// formularul unității → argumentele RPC-ului sau { erori } (validare de confort; serverul decide)
export function pregatesteUnitate(f, { volumeConfig = [], optiuni = null } = {}) {
  const erori = []
  const cod = String(f.cod ?? '').trim(), denumire = String(f.denumire ?? '').trim()
  if (!cod) erori.push('codul (eticheta scurtă) e obligatoriu')
  else if (!/^[A-Za-z0-9][A-Za-z0-9 ._/+-]{0,39}$/.test(cod)) erori.push('codul: litere, cifre, spațiu, . _ / + - (max. 40), începe cu literă sau cifră')
  if (!denumire) erori.push('denumirea e obligatorie')
  if (optiuni && !optiuni.unitati.tipuri.includes(f.tip)) erori.push('tipul unității lipsește')
  if (!volumeConfig.includes(f.volum)) erori.push('volumul trebuie să fie unul din configurația activă a cărții')
  if (TIPURI_CU_KM.includes(f.tip) && f.localizare === 'fara_km') erori.push(`o unitate de tip „${eticheta(f.tip)}” are km (interval sau segmente)`)
  let km_start_m = null, km_end_m = null, segmente = null
  if (f.localizare === 'interval_km') {
    km_start_m = parseKm(f.km_start); km_end_m = parseKm(f.km_end)
    if (km_start_m == null || km_end_m == null) erori.push('km de la / până la: forme 12+500 sau 12500')
    else if (km_start_m > km_end_m) erori.push('km de la > km până la')
  } else if (f.localizare === 'segmente_km') {
    const r = parseSegmente(f.segmente_text)
    if (r.eroare) erori.push(r.eroare)
    else if (!segmenteValide(r.segmente)) erori.push('segmentele nu respectă regula bazei de date (întregi de cel mult 9 cifre, în ordine, fără suprapuneri, cel mult 200)')
    else segmente = r.segmente
  } else if (f.localizare !== 'fara_km') erori.push('localizarea lipsește')
  const tronson_id = f.tronson_id ? Number(f.tronson_id) : null
  if (f.tronson_id && !Number.isInteger(tronson_id)) erori.push('tronsonul ales nu e valid')
  if (erori.length) return { erori }
  return { args: { p_carte: Number(f.carte_id), p_tip: f.tip, p_cod: cod, p_denumire: denumire, p_volum: f.volum, p_localizare: f.localizare,
    p_km_start_m: km_start_m, p_km_end_m: km_end_m, p_segmente: segmente, p_tronson_id: tronson_id, p_pozitie_in_carte: f.pozitie_in_carte || 'normala' } }
}
export function ordoneazaUnitati(rows) {
  const rang = { activa: 0, retrasa: 1 }
  return [...(rows || [])].sort((a, b) => (rang[a.stare] ?? 2) - (rang[b.stare] ?? 2) || a.ordine - b.ordine || Number(a.id) - Number(b.id))
}

// ── PCCVI ──
// tipuri = lista din RPC fn_ctc_pccvi_tipuri (13 valori, inclusiv 'alta'); dată → tipul trebuie să fie din ea (același CHECK ca pe coloană)
export function pregatestePccvi(f, optiuni, tipuri = null) {
  const erori = []
  const identificator = String(f.identificator ?? '').trim(), descriere = String(f.descriere ?? '').trim()
  if (!identificator) erori.push('identificatorul (nr. crt. din PT) e obligatoriu')
  else if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,29}$/.test(identificator)) erori.push('identificatorul: litere, cifre, spațiu, . _ / - (max. 30)')
  if (!descriere) erori.push('descrierea e obligatorie')
  else if (descriere.length > 2000) erori.push('descrierea depășește 2000 de caractere')
  if (!f.tip_cerinta) erori.push('tipul cerinței e obligatoriu')
  else if (Array.isArray(tipuri) && !tipuri.includes(f.tip_cerinta)) erori.push('tipul cerinței nu e în lista din baza de date')
  if (optiuni && !optiuni.pccvi_stari.includes(f.stare)) erori.push('starea lipsește')
  const piesa = String(f.piesa_ceruta ?? '').trim()
  if (piesa.length > 300) erori.push('piesa cerută depășește 300 de caractere')
  if (erori.length) return { erori }
  return { args: { p_carte: Number(f.carte_id), p_identificator: identificator, p_tip_cerinta: f.tip_cerinta, p_descriere: descriere,
    p_faza_determinanta: !!f.faza_determinanta, p_piesa_ceruta: piesa || null, p_stare: f.stare } }
}
// „Confirmă toate rândurile” (04.12.2026): argumentele RPC-ului fn_ctc_pccvi_rand_salveaza pentru fiecare rând „extras”, cu starea „confirmat”
// și restul câmpurilor neschimbate. Aceeași validare ca formularul (pregatestePccvi); un singur rând nevalid = nimic trimis (erori cu identificatorul).
// Rândurile deja confirmate / respinse nu se ating. Dreptul îl verifică serverul, rând cu rând. randuri[i] = rândul văzut pentru args[i].
export function pregatesteConfirmareToate(rows, carteId, optiuni, tipuri = null) {
  const deConfirmat = (Array.isArray(rows) ? rows : []).filter(r => r?.stare === 'extras')
  const args = [], randuri = [], erori = []
  for (const r of deConfirmat) {
    const x = pregatestePccvi({ ...r, carte_id: carteId, stare: 'confirmat' }, optiuni, tipuri)
    if (x.erori) erori.push(`${r.identificator || '?'}: ${x.erori[0]}`)
    else { args.push(x.args); randuri.push(r) }
  }
  return erori.length ? { erori } : { args, randuri }
}
// rândul recitit din BD e încă cel văzut pe ecran (stare „extras” și aceleași câmpuri)? Altfel confirmarea în lot se oprește (Jakarinos r1 P1).
export const PCCVI_CAMPURI_VAZUTE = ['identificator', 'tip_cerinta', 'descriere', 'faza_determinanta', 'piesa_ceruta', 'stare']
export function randPccviNeschimbat(vazut, recitit) {
  if (!vazut || !recitit || recitit.stare !== 'extras') return false
  return PCCVI_CAMPURI_VAZUTE.every(k => (vazut[k] ?? null) === (recitit[k] ?? null))
}
// Bucla confirmării în lot, fără React / Supabase (testabilă): valid() = ecranul e încă pe aceeași carte (epoca + cartea de la pornire),
// verificat înaintea recitirii ȘI imediat înaintea scrierii (Jakarinos r2 P1: cartea se poate schimba cât durează recitirea).
// citeste(rand) → rândul din BD (sau null); scrie(args) aruncă la refuz. Rândul schimbat → eroare 409 (refuz sigur), cu numărul celor reușite.
export async function confirmaPccviInLot({ args, randuri, valid, citeste, scrie }) {
  let reusite = 0
  for (let i = 0; i < args.length; i++) {
    if (!valid()) return { reusite, oprit: 'carte_schimbata' }
    let rec
    try { rec = await citeste(randuri[i]) } catch (err) { if (err && typeof err === 'object') err.reusite = reusite; throw err }   // r3 P2
    if (!valid()) return { reusite, oprit: 'carte_schimbata' }
    if (!randPccviNeschimbat(randuri[i], rec)) {
      const e = new Error(`Rândul ${args[i].p_identificator} s-a schimbat între timp (altă stare sau alt conținut). M-am oprit după ${reusite} rânduri; datele se recitesc.`)
      e.code = 'CT409'; e.status = 409; e.reusite = reusite; e.schimbat = true; throw e
    }
    try { await scrie(args[i]) } catch (err) { if (err && typeof err === 'object') err.reusite = reusite; throw err }
    reusite++
  }
  return { reusite, oprit: null }
}
export function ordoneazaPccvi(rows) {
  // identificatorii „3.1”, „3.10”, „10” se ordonează pe bucăți numerice, apoi text
  const bucati = s => String(s || '').split(/[.\s/-]+/).map(x => (/^\d+$/.test(x) ? Number(x) : x))
  return [...(rows || [])].sort((a, b) => {
    const A = bucati(a.identificator), B = bucati(b.identificator)
    for (let i = 0; i < Math.max(A.length, B.length); i++) {
      if (A[i] === undefined) return -1
      if (B[i] === undefined) return 1
      if (A[i] === B[i]) continue
      if (typeof A[i] === 'number' && typeof B[i] === 'number') return A[i] - B[i]
      return String(A[i]).localeCompare(String(B[i]), 'ro')
    }
    return Number(a.id) - Number(b.id)
  })
}
// stările FINALE ale unui rând PCCVI (lista albă, L18): confirmarea listei se poate cere doar când TOATE rândurile sunt într-una din ele.
// Aceeași regulă ca fn_ctc_pccvi_confirma (≥ 1 rând, niciun 'extras'; CHECK-ul coloanei nu lasă alte stări), scrisă ca listă albă, nu ca
// „≠ extras”: o stare necunoscută pe ecran (date vechi / altă versiune a listei) NU trece drept finală. Paritatea cu fn_ctc_config_optiuni
// (pccvi_stari fără 'extras') e verificată textual în test.
export const STARI_PCCVI_FINALE = ['confirmat', 'respins']
export const poateConfirmaPccvi = (rows) => Array.isArray(rows) && rows.length > 0 && rows.every(r => STARI_PCCVI_FINALE.includes(r?.stare))
export const stareaPccvi = (view) => ETICHETE_PCCVI_STARE[view?.pccvi_stare] || { text: 'stare PCCVI necunoscută', culoare: 'yellow' }

// ── lista cărților din selector: DOAR cele pe care contul le poate CITI (migrarea 20270201a) ──
// Regula e a serverului (L19): fn_ctc_carte_citire(carte) = dreptul CTC de citire pe carte ȘI accesul la proiectul cărții în Execuție — aceeași funcție
// ca politicile de citire S0a / S0b și vederea scheletului. O carte pe care contul n-o poate citi nu apare deloc (altfel ecranul ar arăta o carte „goală”
// și ar oferi acțiuni pe care serverul le refuză). rpc(nume, args) → { data, error } (clientul Supabase). Fără funcția pe server (migrarea neaplicată:
// PGRST202 / 42883) lista rămâne cea de azi; ORICE altă eroare = eroare (L18: nu „nicio carte”); un răspuns care nu e boolean = eroare (nu „nu”).
// continua() (opțional): verificată înaintea fiecărei întrebări; false = încărcarea a fost depășită / ecranul demontat → nicio întrebare în plus,
// se întoarce null (apelantul aruncă rezultatul: controlerul verifică generația după citire).
export const RPC_CITIRE_LIPSA = ['PGRST202', '42883']
export async function cartiCitibile (carti, rpc, continua = () => true) {
  const lista = [...(carti || [])]
  const out = []
  for (const c of lista) {
    if (!continua()) return null
    const r = await rpc('fn_ctc_carte_citire', { p_carte: c.id })
    if (r?.error) {
      if (RPC_CITIRE_LIPSA.includes(r.error.code)) return lista
      throw r.error
    }
    if (typeof r?.data !== 'boolean') throw new Error('verificarea citirii cărții a întors un răspuns neașteptat')
    if (r.data) out.push(c)
  }
  return out
}
