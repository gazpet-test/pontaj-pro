// Logica (fără React) a ecranului Financiar → Contabilitate (importul WinMentor Expert v5.1, docs/FINANCIAR/IMPORT_EXPERT_SPEC.md §6.3, §9):
// etichete, validarea încărcării, textul „nu include” generat din efectele reale ale derogărilor, caseta de control (venit ERP vs cheltuieli Expert),
// marja din export pe proiect, explicarea codurilor RPC. Testabilă cu vitest (src/contabExpertLogica.test.js). Fără date reale.
export const CAP = Object.freeze({ propune: 'financiar.contab_propune', activeaza: 'financiar.contab_activeaza', mapare: 'financiar.contab_mapare' })
export const STARI = Object.freeze({
  procesare: { eticheta: 'în procesare', culoare: 'yellow' }, invalid: { eticheta: 'invalid', culoare: 'red' }, propus: { eticheta: 'propus — așteaptă activare', culoare: 'blue' },
  activ: { eticheta: 'activ', culoare: 'green' }, respins: { eticheta: 'respins', culoare: 'dim' }, depasit: { eticheta: 'depășit (tentativă nouă)', culoare: 'dim' }, inlocuit: { eticheta: 'înlocuit', culoare: 'dim' },
})
export const VARIANTE = Object.freeze({ intermediar: 'intermediar', final: 'final', legacy: 'legacy (iulie, importat manual)' })
export const CATEGORII = Object.freeze({
  nealocat: 'Contract nemapat (blocant)', exclus: 'Exclus (venit / salarii / diurne / alte)', finantare: 'Finanțare (rate leasing)', avans: 'Cheltuieli în avans', investitii: 'Investiții',
  de_clarificat: 'Cont de clarificat', parc_auto: 'Parc auto', centru_intern: 'Centre interne (sediu, achiziții)',
})
export const FAMILII = Object.freeze({
  venit_regim_erp: { eticheta: 'Venit în Expert (venitul vine din ERP)', tratamente: ['confirma_exclus'], implicit: 'exclus' },
  cont_64: { eticheta: 'Salarii (64x) — sunt în ERP', tratamente: ['confirma_exclus', 'trateaza_cost'], implicit: 'exclus' },
  '625_fara_partener': { eticheta: 'Diurne (625 fără partener) — sunt în ERP', tratamente: ['confirma_exclus', 'trateaza_cost'], implicit: 'exclus' },
  investitii_cont: { eticheta: 'Pe INVESTITII alt cont decât 213.x', tratamente: ['accepta_investitie', 'confirma_exclus'], implicit: 'investitie' },
  '213_alt_contract': { eticheta: '213.x pe alt contract decât INVESTITII', tratamente: ['accepta_investitie'], implicit: 'investitie' },
  cont_de_clarificat: { eticheta: 'Cont fără clasificare în matrice', tratamente: ['reclasifica'], implicit: 'de_clarificat' },
})
export const TRATAMENTE = Object.freeze({ confirma_exclus: 'confirmă excluderea', trateaza_cost: 'tratează ca cost de proiect', accepta_investitie: 'acceptă ca investiție', reclasifica: 'reclasifică (clasa nouă)' })
export const CLASE = Object.freeze(['cost', 'stoc_consumat', 'investitie', 'finantare', 'avans', 'exclus'])
export const TIPURI_DESTINATIE = Object.freeze({ proiect: 'proiect din ERP', parc_auto: 'parc auto', investitii: 'investiții', centru_intern: 'centru intern', exclus: 'exclus' })
export const CONDITII = Object.freeze({ oricare: 'oricare', cu_partener: 'cu partener', fara_partener: 'fără partener' })
export const PREFIX_PROIECT = 'proiect:'

export const numar = v => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0 }
export const lei = v => new Intl.NumberFormat('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(numar(v))
export const lunaEticheta = luna => { const [a, l] = String(luna || '').split('-'); const L = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie']; return L[Number(l) - 1] ? `${L[Number(l) - 1]} ${a}` : String(luna || '—') }
export const ultimaZi = luna => { const [a, l] = String(luna).split('-').map(Number); return `${a}-${String(l).padStart(2, '0')}-${String(new Date(Date.UTC(a, l, 0)).getUTCDate()).padStart(2, '0')}` }
/** Ultimele n luni (prima zi), cea curentă inclusiv, descrescător. */
export function lunaOptiuni(n = 12, azi = new Date()) {
  const out = []
  for (let i = 0; i < n; i++) { const d = new Date(Date.UTC(azi.getFullYear(), azi.getMonth() - i, 1)); const v = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`; out.push({ value: v, label: lunaEticheta(v) }) }
  return out
}
export const eticheteCategorie = cat => typeof cat === 'string' && cat.startsWith(PREFIX_PROIECT) ? { tip: 'proiect', proiectId: Number(cat.slice(PREFIX_PROIECT.length)) } : { tip: cat, proiectId: null }

/** Validarea formularului de încărcare (înaintea cererii): aceleași reguli ca intern_creeaza (§7.1). */
export function validaUpload({ luna, varianta, perioada_pana, fisier }) {
  const erori = []
  if (!/^[0-9]{4}-(0[1-9]|1[0-2])-01$/.test(String(luna || ''))) erori.push('alege luna')
  if (!['intermediar', 'final'].includes(varianta)) erori.push('alege varianta (intermediar / final)')
  if (varianta === 'intermediar') {
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(perioada_pana || ''))) erori.push('intermediarul cere „date până la”')
    else if (perioada_pana < luna || perioada_pana > ultimaZi(luna)) erori.push('„date până la” trebuie să fie în luna aleasă')
  }
  if (!fisier) erori.push('alege fișierul .xlsx')
  else {
    if (!/\.xlsx$/i.test(fisier.name || '')) erori.push('fișierul trebuie să fie .xlsx (exportul WinMentor)')
    if (!(fisier.size > 0)) erori.push('fișierul e gol')
    if (fisier.size > 10 * 1024 * 1024) erori.push('fișierul depășește 10 MB')
  }
  return { ok: erori.length === 0, erori }
}
/** Cheia de intenție (L04): un UUID per formular, păstrat până la un răspuns cert (retrimiterea = aceeași cerere). */
export const cheieCerere = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)))
export function construiesteFormData({ luna, varianta, perioada_pana, cerere_id, fisier }, FD = globalThis.FormData) {
  const fd = new FD()
  fd.append('luna', luna); fd.append('varianta', varianta)
  if (varianta === 'intermediar') fd.append('perioada_pana', perioada_pana)
  fd.append('cerere_id', cerere_id); fd.append('fisier', fisier, fisier.name)
  return fd
}

/**
 * Registrul intențiilor de preluare din mail (L04 / L05; Jakarinos mail r2 P1.1, r3 P1): o intrare pe mesaj, în localStorage, cu ISTORICUL durabil al intenției:
 *   { cerere_id, la, in_zbor (cerere trimisă fără răspuns salvat), creat (vreun răspuns a dovedit că importul există: import_id), import_id, necunoscut (vreun rezultat nesigur) }
 * Regulile (funcții pure, testate pe SECVENȚE):
 *  • registruLaTrimitere: înaintea apelului intrarea e marcată `in_zbor` (persistat) — dacă browserul se închide, la remontare cererea devine `necunoscut` (registruLaMontare);
 *  • registruDupaRaspuns: `import_id` în răspuns → `creat` (dovadă durabilă, nu se mai pierde); necunoscut / rețea / 5xx → `necunoscut`; `in_zbor` = false;
 *    întoarce null (cheia IESE) DOAR la stare terminală dovedită: ok propus / existent cu starea ≠ procesare, INVALID, sau un refuz determinist 4xx ÎNAINTEA creării
 *    (fără import_id) pe o intrare care NU a fost niciodată `creat` / `necunoscut` / în zbor nesalvat. FLUX_INACTIV / DREPT_LIPSA cu import_id (după creare), 401 după
 *    un necunoscut sau după o creare dovedită → cheia RĂMÂNE: e singura cale de a continua importul rămas în procesare.
 */
// reutilizarea unei intrări ÎNCĂ în zbor (altă filă a trimis aceeași cerere și n-a primit răspuns) = incertitudine DURABILĂ (`necunoscut`): un refuz al retrimiterii
// nu dovedește nimic despre cererea paralelă, care poate să fi creat importul (Jakarinos mail r5 P1)
export const registruLaTrimitere = (intrare, cerere_id) => ({ ...(intrare || {}), cerere_id: intrare?.cerere_id || cerere_id, la: new Date().toISOString(), in_zbor: true, necunoscut: !!intrare?.necunoscut || !!intrare?.in_zbor })
export function registruDupaRaspuns(intrare, r) {
  const b = r?.body || {}, st = Number(r?.status) || 0
  const nesigur = b.cod === 'necunoscut' || st === 0 || st >= 500
  const i = { ...(intrare || {}), in_zbor: false, necunoscut: !!intrare?.necunoscut || nesigur }
  if (b.import_id != null) { i.creat = true; i.import_id = b.import_id }
  if (b.ok === true && ['propus', 'existent'].includes(b.cod) && b.stare !== 'procesare') return null
  if (b.cod === 'INVALID') return null
  if (st >= 400 && st < 500 && !nesigur && b.import_id == null && !i.creat && !i.necunoscut) return null
  return i
}
/** La montare: o cerere rămasă „în zbor” (browser închis înaintea salvării răspunsului) devine `necunoscut` — nu se mai poate șterge la un refuz ulterior. */
export const registruLaMontare = reg => Object.fromEntries(Object.entries(reg || {}).map(([k, v]) => [k, v?.in_zbor ? { ...v, in_zbor: false, necunoscut: true } : v]))
/**
 * Aplicarea unui răspuns pe REGISTRUL întreg (citit proaspăt, sub lock între file): răspunsul cererii `cerereTrimisa` modifică intrarea mesajului DOAR dacă intrarea
 * curentă e tot acea cerere (Jakarinos mail r4 P1: un răspuns întârziat al tentativei A, venit în altă filă după ce A s-a terminat și a pornit B, nu are voie să
 * atingă intrarea lui B). Întoarce { reg, aplicat }.
 */
export function registruAplicaRaspuns(reg, mesajId, cerereTrimisa, r) {
  const cur = (reg || {})[mesajId]
  if (!cur || cur.cerere_id !== cerereTrimisa) return { reg: reg || {}, aplicat: false }
  const dupa = registruDupaRaspuns(cur, r)
  const nou = { ...reg }
  if (dupa === null) delete nou[mesajId]; else nou[mesajId] = dupa
  return { reg: nou, aplicat: true }
}
/** Compatibilitate: decizia „poate ieși” pentru un răspuns izolat, pe o intrare dată. */
export const cheiePoateIesi = (r, intrare = null) => registruDupaRaspuns(typeof intrare === 'boolean' ? { necunoscut: intrare } : intrare, r) === null

/** Mesajul pentru om al unui cod de refuz (RPC / edge). Codurile necunoscute se afișează ca atare (fără „gol” tăcut, L18). */
export function explicaCod(cod, mesaj) {
  const M = {
    FLUX_INACTIV: 'Fluxul nou de import nu e încă activ (etapa 1b neaplicată).', DREPT_LIPSA: 'Nu ai dreptul pentru această acțiune.', STARE_INVALIDA: 'Importul nu mai e în starea potrivită — reîncarcă lista.',
    CONFLICT_STALE: 'Ce ai văzut nu mai e actual (derogări, confirmări sau activul lunii s-au schimbat). Reîncarcă și verifică din nou.', PERIMETRU_NECONFIRMAT: 'Perimetrul (exportul = doar Gazpet Instal, RON) nu e confirmat (D6) — Mapare → Confirmări.',
    MATRICE_NECONFIRMATA: 'Matricea conturilor (D1) nu e confirmată pe versiunea folosită de acest import — Mapare → Confirmări.', BLOCANTE: 'Importul are blocante: contracte nemapate sau reguli nederogate pe varianta finală.',
    REGRESIE_NECONFIRMATA: 'Intermediarul acoperă mai puțin decât activul: confirmă explicit regresia.', IERARHIE: 'Un intermediar nu poate înlocui un final activ.', MOTIV_REVIZIE_LIPSA: 'Un final peste un final cere motivul reviziei.',
    DEROGARE_CONFLICT: 'Altă derogare dă altă clasă pe aceleași linii — corectarea = tentativă nouă.', DEROGARE_EXISTA: 'Familia are deja o derogare.', TRATAMENT_NEPERMIS: 'Tratamentul nu e permis pentru această familie.',
    FISIER_DUPLICAT: 'Același fișier e deja în lucru sau activ pe această lună și variantă — folosește „Revizie din fișierul activ”.', CONFLICT_CERERE: 'Cererea a mai fost trimisă cu alt conținut. Reîncarcă pagina și reia.',
    INVALID: 'Fișierul a fost refuzat (format sau conținut); vezi problemele.', fisier_respins: 'Fișierul nu e un xlsx valid sau depășește limitele.', neautentificat: 'Sesiunea a expirat — reconectează-te.',
    fara_drept_propune: 'Nu ai dreptul de a propune importuri (financiar.contab_propune).', necunoscut: 'Rezultat nesigur (rețea / server). Nimic nu s-a pierdut: reîncarcă lista; dacă importul a rămas „în procesare”, retrimite cu același formular.',
    CERERE_INVALIDA: 'Cererea are câmpuri lipsă sau greșite.', FARA_PERECHI: 'Nicio linie a importului nu are această familie.',
    mesaj_nepotrivit: 'Mailul nu are forma așteptată (subiect sau atașament) — încarcă fișierul manual.', gmail_indisponibil: 'Căsuța de mail nu a răspuns; încearcă din nou.',
    gmail_neconfigurat: 'Accesul la mail nu e configurat pe server.', automat_neconfigurat: 'Contul de automatizare nu e setat (owner).', automat_fara_drept: 'Contul de automatizare nu are dreptul de a propune.',
  }
  return (M[cod] || `Refuz: ${cod || '?'}`) + (mesaj ? ` (${mesaj})` : '')
}

/** Textul „nu include” / „include” (§6.3, §9), generat din efectele reale ale derogărilor importului. */
export function textNuInclude(rezumat) {
  const der = Object.fromEntries((rezumat?.derogari || []).map(d => [d.familie, d]))
  const nu = [], da = []
  const efect = (f, implicit) => der[f] ? ({ confirma_exclus: 'exclus', trateaza_cost: 'cost', accepta_investitie: 'investitie', reclasifica: der[f].clasa_noua }[der[f].tratament] || implicit) : implicit
  if (efect('cont_64', 'exclus') === 'cost') da.push('salarii (64x) tratate ca cost — derogare owner'); else nu.push('salarii (Salarii)')
  if (efect('625_fara_partener', 'exclus') === 'cost') da.push('diurne (625 fără partener) tratate ca cost — derogare owner'); else nu.push('diurne (Diurne)')
  nu.push('costul utilajelor proprii (pontaj utilaje)', 'cheltuieli centrale (sediu, achiziții)', 'finanțare (rate leasing)')
  if (efect('investitii_cont', 'investitie') === 'exclus') nu.push('investiții (inclusiv conturile ≠ 213.x pe INVESTITII, confirmate exclus)'); else nu.push('investiții')
  if (der.cont_de_clarificat && der.cont_de_clarificat.clasa_noua === 'cost') da.push('conturi neclasificate reclasificate ca cost — derogare owner')
  return { nu, da }
}

/** Venitul ERP (facturi_emise.valoare_neta, status emisa / trimisa, data în perioadă, RON): total, fără proiect, pe proiect. */
export function venitErp(facturi, perioadaDe, perioadaPana) {
  const peProiect = new Map(); let total = 0, faraProiect = 0, nr = 0
  for (const f of facturi || []) {
    if (!['emisa', 'trimisa'].includes(f.status)) continue
    if (!f.data || f.data < perioadaDe || f.data > perioadaPana) continue
    const v = numar(f.valoare_neta); total += v; nr++
    if (f.proiect_id === null || f.proiect_id === undefined) faraProiect += v
    else peProiect.set(f.proiect_id, (peProiect.get(f.proiect_id) || 0) + v)
  }
  return { total, faraProiect, peProiect, nr, reconciliereIncompleta: Math.abs(faraProiect) > 0.004 }
}
/** Categoriile efective (din rezumat) cu etichete și numere; Σ = totalul, verificat exact pe text (4 zecimale). */
export function categorii(rezumat) {
  const tot = rezumat?.totaluri || []
  const randuri = tot.map(t => { const e = eticheteCategorie(t.categorie); return { categorie: t.categorie, tip: e.tip, proiectId: e.proiectId, eticheta: e.tip === 'proiect' ? `Proiect #${e.proiectId}` : (CATEGORII[t.categorie] || t.categorie), venit: numar(t.venit), cheltuiala: numar(t.cheltuiala), nr: t.nr, venitText: t.venit, cheltText: t.cheltuiala } })
  // Σ exact pe text (helperul strict al controalelor): o valoare nevalidă → null („indisponibil” pe ecran), nu excepție și nu 0 (L18)
  const sumaExacta = (chei) => { const { suma } = sumaExactaStricta(tot, chei); return suma === null ? null : textScalat(suma) }
  const totalChelt = sumaExacta('cheltuiala'), totalVenit = sumaExacta('venit')
  const storno = randuri.reduce((s, r) => s + (r.cheltuiala < 0 ? r.cheltuiala : 0), 0)
  // rotunjirea afișării: dacă suma valorilor rotunjite la 2 zecimale diferă de totalul rotunjit → rândul explicit
  const sumaRot = randuri.reduce((s, r) => s + Math.round(r.cheltuiala * 100), 0), totRot = totalChelt === null ? sumaRot : Math.round(numar(totalChelt) * 100)
  // identitatea „Σ categorii = total cheltuieli” = ACELAȘI control ca în cardul de integritate (o singură definiție, L19); indisponibil → null
  const idCtrl = controlSumaPeAxa(tot, 'cheltuiala', rezumat?.total_cheltuiala)
  return { randuri, totalChelt, totalVenit, storno, rotunjireAfisare: sumaRot !== totRot ? (totRot - sumaRot) / 100 : 0, identitateExacta: idCtrl.stare === 'bate' ? true : idCtrl.stare === 'nu_bate' ? false : null }
}
/** „Marjă din export” pe proiect: venit ERP − Σ cheltuieli ale categoriei proiect:<id>. */
export function marjaPeProiect(rezumat, venit) {
  const out = new Map()
  for (const r of categorii(rezumat).randuri) if (r.tip === 'proiect') out.set(r.proiectId, { cheltuiala: r.cheltuiala, venit: venit.peProiect.get(r.proiectId) || 0 })
  for (const [pid, v] of venit.peProiect) if (!out.has(pid)) out.set(pid, { cheltuiala: 0, venit: v })
  return [...out.entries()].map(([proiectId, x]) => ({ proiectId, venit: x.venit, cheltuiala: x.cheltuiala, marja: x.venit - x.cheltuiala })).sort((a, b) => b.marja - a.marja)
}
/** Ce blochează activarea, pe variantă (din rezumat): lista de texte pentru om. */
export function blocante(rezumat) {
  if (!rezumat || rezumat.legacy || !rezumat.sigilat) return []
  const out = []
  if (rezumat.nealocat > 0) out.push(`${rezumat.nealocat} linii pe contracte nemapate (nederogabil — mapează contractele, apoi „Revizie din fișier”)`)
  for (const b of rezumat.raport_validare?.blocante || []) if (b.cod !== 'contract_nemapat') out.push(b.mesaj || b.cod)
  if (!rezumat.perimetru_confirmat) out.push('perimetrul (D6) neconfirmat')
  if (rezumat.varianta === 'final') {
    if (!rezumat.clasif_confirmata) out.push('matricea conturilor (D1) neconfirmată pe hash-ul acestui import')
    if (rezumat.perechi_fara_derogare > 0) out.push(`${rezumat.perechi_fara_derogare} perechi (linie, regulă) fără derogare — doar owner-ul derogă`)
  }
  return out
}
/** Avertismentele (din raportul de validare), ca texte. */
export function avertismente(rezumat) {
  const A = { fara_total_general: 'fișierul nu are total general (sumă de control externă) — totalul se confirmă prin activare', goluri_nr_crt: 'goluri în numerotarea nr. crt.', storno: 'linii storno (sume negative)', dubluri: 'linii identice pe toate câmpurile (păstrate, nu se deduplică)', documente_in_afara_perioadei: 'documente cu data în afara perioadei declarate', sume_goale: 'linii fără venit și fără cheltuială' }
  return (rezumat?.raport_validare?.avertismente || []).map(a => `${A[a.cod] || a.cod}${a.nr ? ` (${a.nr})` : ''}${a.suma ? ` — ${lei(a.suma)} lei` : ''}`)
}
/** Confirmările cerute la activare, derivate din rezumat + variantă (regresie / motiv revizie). Aceeași relație ca eticheta de poziție (relatieVariante, L19). */
export function cereriActivare(rezumat) {
  const d = rezumat?.diff
  if (!d) return { regresie: false, motivRevizie: false, ierarhie: false }
  const r = relatieVariante({ varianta: rezumat.varianta, perioada_pana: rezumat.perioada_pana }, { varianta: d.activ_varianta, perioada_pana: d.activ_perioada_pana })
  return { regresie: r.regresie, motivRevizie: r.motivRevizie, ierarhie: r.ierarhie }
}
/** Starea unui import pentru listă (eticheta, culoarea); necunoscut = text brut. */
export const stareAfisare = s => STARI[s] || { eticheta: s || '—', culoare: 'dim' }
/** Drepturile din profil + user_module_access (aceeași regulă ca contab_expert_drept din BD, pentru afișare; BD-ul decide). */
export function drepturi(profile, module = []) {
  const owner = profile?.is_owner === true
  const are = c => owner || (module || []).some(m => m.module === c && ['admin', 'editor'].includes(m.access_level))
  return { owner, propune: are(CAP.propune), activeaza: are(CAP.activeaza), mapare: are(CAP.mapare), salarii: owner || profile?.can_access_salarii === true }
}

// ─── F2 WinMentor: „Situația lunii” + controalele de integritate (docs/FINANCIAR/WINMENTOR_IMPORT.md §3, §4, §5) ──────────────────────────────
// DOAR afișare peste datele existente (lista importurilor + contab_expert_rezumat). Nicio regulă nouă, nimic blocat: activarea o decide BD-ul (§7.3).
const RE_DATA = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/
const RE_SHA = /^[0-9a-f]{64}$/
const RE_ZEC = /^-?[0-9]{1,18}(\.[0-9]{1,4})?$/
export const STARI_CANDIDAT = Object.freeze(['procesare', 'propus'])
export const STARI_TERMINALE = Object.freeze(['invalid', 'respins', 'depasit', 'inlocuit'])
export const POZITII = Object.freeze({
  PRIMA: { eticheta: 'prima variantă', culoare: 'blue' }, ACTIV: { eticheta: 'ACTIV', culoare: 'green' }, DUPLICAT: { eticheta: 'DUPLICAT', culoare: 'red' },
  RELUARE: { eticheta: 'REVIZIE DIN FIȘIER', culoare: 'purple' }, EXTINDERE: { eticheta: 'EXTINDERE', culoare: 'blue' }, ACEEASI_PERIOADA: { eticheta: 'ACEEAȘI PERIOADĂ', culoare: 'yellow' },
  REGRESIE: { eticheta: 'REGRESIE', culoare: 'orange' }, FINALIZARE: { eticheta: 'FINALIZARE', culoare: 'green' }, REVIZIE: { eticheta: 'REVIZIE', culoare: 'yellow' },
  IERARHIE: { eticheta: 'IERARHIE', culoare: 'red' }, NECUNOSCUT: { eticheta: 'nu se poate stabili', culoare: 'dim' },
})
const FINALA = v => v === 'final' || v === 'legacy'
/**
 * Relația dintre variantele (candidat, activul lunii) — EXACT condițiile din contab_expert_activeaza (§7.3 pas 8, SQL 1a): intermediar peste final / legacy = IERARHIE;
 * final peste final / legacy = motiv de revizie; intermediar peste intermediar cu perioada_pana STRICT mai mică = regresie de confirmat. Folosită și de cereriActivare (L19).
 * Perioada egală NU cere confirmare în SQL → ACEEASI_PERIOADA (informativ; „motiv la corecție cu aceeași perioadă” = decizia D-E, neaplicată aici).
 */
export function relatieVariante(c, a) {
  const R = (cod, x = {}) => ({ cod, regresie: false, motivRevizie: false, ierarhie: false, motiv: null, ...x })
  if (!a) return R('PRIMA')
  if (!['intermediar', 'final'].includes(c?.varianta) || !['intermediar', 'final', 'legacy'].includes(a?.varianta)) return R('NECUNOSCUT', { motiv: 'varianta lipsește sau e necunoscută' })
  if (c.varianta === 'intermediar' && FINALA(a.varianta)) return R('IERARHIE', { ierarhie: true })
  if (c.varianta === 'final' && FINALA(a.varianta)) return R('REVIZIE', { motivRevizie: true })
  if (c.varianta === 'final') return R('FINALIZARE')
  if (!RE_DATA.test(String(c.perioada_pana ?? '')) || !RE_DATA.test(String(a.perioada_pana ?? ''))) return R('NECUNOSCUT', { motiv: '„date până la” lipsește' })
  if (c.perioada_pana > a.perioada_pana) return R('EXTINDERE')
  if (c.perioada_pana === a.perioada_pana) return R('ACEEASI_PERIOADA')
  return R('REGRESIE', { regresie: true })
}
/**
 * Eticheta de POZIȚIE a unui import față de activul lunii — funcția UNICĂ (L19); ecranul doar o afișează. Text informativ pentru om, nu regulă.
 * c / activ: rânduri din contab_expert_importuri { id, varianta, stare, perioada_pana, sha256_fisier, precedent_id }.
 * Întoarce null pentru stările terminale (starea spune tot); { cod, text, regresie, motivRevizie, ierarhie, amprentaNecomparabila } altfel.
 * Același sha (amprente valide pe ambele) = DUPLICAT, cu o excepție: tentativa din „Revizie din fișierul activ” (precedent_id = activul) = REVIZIE DIN FIȘIER.
 * Amprentă lipsă pe oricare (ex. activul legacy) → duplicatul NU se poate exclude: se spune explicit (L18), nu se presupune „diferit”.
 */
export function pozitieImport(c, activ, { activNeunic = false } = {}) {
  const F = (cod, text, x = {}) => ({ cod, text, regresie: false, motivRevizie: false, ierarhie: false, amprentaNecomparabila: false, ...x })
  if (!c) return F('NECUNOSCUT', 'importul lipsește')
  if (STARI_TERMINALE.includes(c.stare)) return null
  if (activNeunic) return F('NECUNOSCUT', 'luna are mai multe importuri active — poziția nu se poate stabili')
  if (c.stare === 'activ') return activ && activ.id === c.id ? F('ACTIV', 'importul activ al lunii') : F('NECUNOSCUT', 'activul lunii nu se potrivește cu acest import')
  if (!STARI_CANDIDAT.includes(c.stare)) return F('NECUNOSCUT', `stare necunoscută (${c.stare ?? '—'})`)
  const r = relatieVariante(c, activ)
  const fl = { regresie: r.regresie, motivRevizie: r.motivRevizie, ierarhie: r.ierarhie }
  if (!activ) return F('PRIMA', 'prima variantă a lunii (nu există import activ)')
  const comparabil = RE_SHA.test(String(c.sha256_fisier ?? '')) && RE_SHA.test(String(activ.sha256_fisier ?? ''))
  const laActivare = fl.motivRevizie ? ' — la activare cere motivul reviziei' : fl.regresie ? ' — la activare cere confirmarea regresiei' : fl.ierarhie ? ' — activarea îl refuză (IERARHIE)' : ''
  if (comparabil && c.sha256_fisier === activ.sha256_fisier) {
    if (c.precedent_id != null && c.precedent_id === activ.id) return F('RELUARE', `revizie din fișierul activ #${activ.id} (același fișier, configurarea curentă)${laActivare}`, fl)
    return F('DUPLICAT', `același fișier ca activul #${activ.id} (amprentă identică)${laActivare}`, fl)
  }
  const nota = comparabil ? '' : ' · amprenta fișierului lipsește pe una din părți: duplicatul nu se poate verifica'
  const fata = `activul #${activ.id} (${VARIANTE[activ.varianta] || activ.varianta}${activ.perioada_pana ? `, până la ${activ.perioada_pana}` : ''})`
  const T = {
    NECUNOSCUT: `față de ${fata}: ${r.motiv}`,
    EXTINDERE: `intermediar care acoperă mai mult decât ${fata}`,
    ACEEASI_PERIOADA: `intermediar cu aceeași perioadă ca ${fata}`,
    REGRESIE: `intermediar care acoperă mai puțin decât ${fata}`,
    FINALIZARE: `final peste ${fata}`,
    REVIZIE: `final peste ${fata}`,
    IERARHIE: `intermediar peste ${fata}`,
  }
  return F(r.cod, (T[r.cod] || r.cod) + laActivare + nota, { ...fl, amprentaNecomparabila: !comparabil })
}
/**
 * „Situația lunii”: pentru fiecare lună din lista importurilor — variantele (intermediar / final / legacy) cu stările lor, activul, poziția fiecărui import.
 * Nimic nu dispare tacit (L12): luna nevalidă se grupează sub „necunoscută”, varianta lipsă sub „—”; mai multe active = alertă, nu se alege unul.
 */
export function situatiaLunii(importuri) {
  const luni = new Map()
  for (const i of importuri || []) {
    if (!i) continue
    const luna = /^[0-9]{4}-[0-9]{2}-01$/.test(String(i.luna ?? '')) ? i.luna : 'necunoscuta'
    if (!luni.has(luna)) luni.set(luna, [])
    luni.get(luna).push(i)
  }
  const out = []
  for (const [luna, lista] of luni) {
    const randuri = [...lista].sort((a, b) => Number(b.id) - Number(a.id))
    const active = randuri.filter(i => i.stare === 'activ')
    const activ = active.length === 1 ? active[0] : null
    const variante = {}
    for (const i of randuri) {
      const v = i.varianta || '—'
      if (!variante[v]) variante[v] = { nr: 0, stari: {} }
      variante[v].nr++; variante[v].stari[i.stare || '—'] = (variante[v].stari[i.stare || '—'] || 0) + 1
    }
    out.push({
      luna, activ, nrActive: active.length, variante,
      alerta: active.length > 1 ? `${active.length} importuri active în aceeași lună (#${active.map(a => a.id).join(', #')}) — nu ar trebui să existe; verificați înainte de orice activare` : null,
      randuri: randuri.map(i => ({ ...i, pozitie: pozitieImport(i, activ, { activNeunic: active.length > 1 }) })),
    })
  }
  return out.sort((a, b) => (a.luna === 'necunoscuta') - (b.luna === 'necunoscuta') || (a.luna < b.luna ? 1 : a.luna > b.luna ? -1 : 0))
}

// ─── Controalele de integritate (§4): „bate” / „nu bate” / „indisponibil”. Lipsa datelor = indisponibil, NICIODATĂ „bate” (L12 / L18) ────────
export const STARE_CONTROL = Object.freeze({ bate: { eticheta: 'bate', culoare: 'green' }, nu_bate: { eticheta: 'nu bate', culoare: 'red' }, indisponibil: { eticheta: 'indisponibil', culoare: 'yellow' } })
/** Zecimal exact (text cu cel mult 4 zecimale) → BigInt scalat la 10^4; orice altă formă (număr JS, gol, „1,5”, 5 zecimale) → null. */
export function zecimalScalat(v) {
  if (typeof v !== 'string' || !RE_ZEC.test(v)) return null
  const neg = v.startsWith('-'); const [i, f = ''] = v.replace('-', '').split('.')
  const x = BigInt(i) * 10000n + BigInt(f.padEnd(4, '0'))
  return neg ? -x : x
}
const textScalat = x => { const neg = x < 0n; const a = neg ? -x : x; return (neg ? '-' : '') + (a / 10000n) + '.' + String(a % 10000n).padStart(4, '0') }
const intreg = v => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
/** Σ exact al câmpului `camp` pe rânduri; null dacă lipsește lista sau oricare valoare nu e zecimal exact (nu se înlocuiește cu 0). */
function sumaExactaStricta(randuri, camp) {
  if (!Array.isArray(randuri)) return { suma: null, motiv: 'rezumatul nu are lista pe axă' }
  let s = 0n
  for (let k = 0; k < randuri.length; k++) { const x = zecimalScalat(randuri[k]?.[camp]); if (x === null) return { suma: null, motiv: `valoare nevalidă pe rândul ${k + 1} (${camp})` }; s += x }
  return { suma: s, motiv: null }
}
const C = (cod, eticheta, stare, detaliu) => ({ cod, eticheta, stare, detaliu })
/** Σ pe axă = total (exact). Listă goală: „nu bate” dacă totalul e nenul, altfel indisponibil (nimic de verificat). */
export function controlSumaPeAxa(randuri, camp, totalText, { cod = 'suma', eticheta = 'Σ pe axă = total' } = {}) {
  const tot = zecimalScalat(totalText)
  if (tot === null) return C(cod, eticheta, 'indisponibil', 'totalul importului lipsește sau nu e zecimal exact')
  const { suma, motiv } = sumaExactaStricta(randuri, camp)
  if (suma === null) return C(cod, eticheta, 'indisponibil', motiv)
  if (!randuri.length) return tot === 0n ? C(cod, eticheta, 'indisponibil', 'axa nu are niciun rând') : C(cod, eticheta, 'nu_bate', `axa nu are niciun rând, totalul e ${textScalat(tot)}`)
  return suma === tot ? C(cod, eticheta, 'bate', `Σ ${textScalat(suma)} = total ${textScalat(tot)}`) : C(cod, eticheta, 'nu_bate', `Σ ${textScalat(suma)} ≠ total ${textScalat(tot)} (diferență ${textScalat(suma - tot)})`)
}
/**
 * Controalele unui import SIGILAT, doar din rezumat (contab_expert_rezumat) + manifestul de pe rândul importului (coloana `manifest`, citită de listă):
 *   linii: Σ nr pe categorii = nr_linii; nr_linii = manifest.nr_linii;
 *   categorie: Σ cheltuieli / Σ venit pe categorii = totalurile importului (separat);
 *   proiect: proiectele (categoriile proiect:<id>) + restul categoriilor = totalurile; id de proiect nevalid = „nu bate”;
 *   manifest: totalurile = suma_venit / suma_chelt din manifest; control extern = total general tipărit (lipsă → „control extern lipsă” = indisponibil);
 *   cont: rezumatul NU întoarce sume pe cont → indisponibil (fără citiri noi).
 * Departamentele, balanța și pragul de nealocat NU sunt aici: vezi controaleAmanateF4 (deciziile D-A … D-D).
 */
export function controaleIntegritate(rez, manifest) {
  const E = {
    linii_categorii: 'Σ linii pe categorii = nr. linii', linii_manifest: 'Nr. linii = manifest', cat_chelt: 'Σ cheltuieli pe categorii = total', cat_venit: 'Σ venit pe categorii = total',
    proiecte: 'Proiecte + restul categoriilor = total', manifest_sume: 'Totalul = sumele din manifest', extern: 'Control extern (total general tipărit în fișier)', cont: 'Σ pe conturi = total',
  }
  if (!rez || rez.ok !== true || rez.sigilat !== true) {
    const motiv = !rez ? 'rezumatul nu s-a citit' : rez.ok !== true ? 'rezumatul a fost refuzat' : 'importul nu e sigilat (legacy / în procesare / invalid): rezumatul nu are totaluri'
    return Object.entries(E).map(([cod, et]) => C(cod, et, 'indisponibil', motiv))
  }
  const tot = Array.isArray(rez.totaluri) ? rez.totaluri : null
  const out = []
  // linii pe categorii
  if (!intreg(rez.nr_linii)) out.push(C('linii_categorii', E.linii_categorii, 'indisponibil', 'nr. linii lipsește din rezumat'))
  else if (!tot) out.push(C('linii_categorii', E.linii_categorii, 'indisponibil', 'rezumatul nu are totalurile pe categorii'))
  else if (tot.some(t => !intreg(t?.nr))) out.push(C('linii_categorii', E.linii_categorii, 'indisponibil', 'un rând de categorie nu are numărul de linii'))
  else if (!tot.length) out.push(rez.nr_linii > 0 ? C('linii_categorii', E.linii_categorii, 'nu_bate', `nicio categorie, ${rez.nr_linii} linii`) : C('linii_categorii', E.linii_categorii, 'indisponibil', 'zero linii'))
  else { const n = tot.reduce((s, t) => s + t.nr, 0); out.push(C('linii_categorii', E.linii_categorii, n === rez.nr_linii ? 'bate' : 'nu_bate', `${n} pe categorii, ${rez.nr_linii} în import`)) }
  // linii = manifest
  const mOk = manifest && typeof manifest === 'object' && !Array.isArray(manifest)
  if (!mOk) out.push(C('linii_manifest', E.linii_manifest, 'indisponibil', 'manifestul nu e disponibil'))
  else if (!intreg(manifest.nr_linii) || !intreg(rez.nr_linii)) out.push(C('linii_manifest', E.linii_manifest, 'indisponibil', 'nr. linii lipsește din manifest sau din rezumat'))
  else if (rez.nr_linii === 0 && manifest.nr_linii === 0) out.push(C('linii_manifest', E.linii_manifest, 'indisponibil', 'zero linii în import și în manifest: nimic de verificat'))   // Jak F2 P2 (L12): două zerouri nu sunt „bate”
  else out.push(C('linii_manifest', E.linii_manifest, manifest.nr_linii === rez.nr_linii ? 'bate' : 'nu_bate', `${rez.nr_linii} în import, ${manifest.nr_linii} în manifest`))
  // categorii: cheltuială și venit separat
  out.push(controlSumaPeAxa(tot, 'cheltuiala', rez.total_cheltuiala, { cod: 'cat_chelt', eticheta: E.cat_chelt }))
  out.push(controlSumaPeAxa(tot, 'venit', rez.total_venit, { cod: 'cat_venit', eticheta: E.cat_venit }))
  // proiecte
  if (!tot) out.push(C('proiecte', E.proiecte, 'indisponibil', 'rezumatul nu are totalurile pe categorii'))
  else {
    const chei = tot.map(t => t?.categorie)
    const pr = tot.filter(t => typeof t?.categorie === 'string' && t.categorie.startsWith(PREFIX_PROIECT))
    const rest = tot.filter(t => !(typeof t?.categorie === 'string' && t.categorie.startsWith(PREFIX_PROIECT)))
    const idRau = pr.find(t => !/^[1-9][0-9]*$/.test(t.categorie.slice(PREFIX_PROIECT.length)))
    if (chei.some(k => typeof k !== 'string' || !k)) out.push(C('proiecte', E.proiecte, 'indisponibil', 'un rând nu are categoria'))
    else if (idRau) out.push(C('proiecte', E.proiecte, 'nu_bate', `categorie de proiect cu id nevalid („${idRau.categorie}”)`))
    else if (new Set(chei).size !== chei.length) out.push(C('proiecte', E.proiecte, 'nu_bate', 'categorie repetată în rezumat'))
    else {
      const pc = sumaExactaStricta(pr, 'cheltuiala'), rc = sumaExactaStricta(rest, 'cheltuiala'), pv = sumaExactaStricta(pr, 'venit'), rv = sumaExactaStricta(rest, 'venit')
      const tc = zecimalScalat(rez.total_cheltuiala), tv = zecimalScalat(rez.total_venit)
      if ([pc.suma, rc.suma, pv.suma, rv.suma, tc, tv].some(x => x === null) || !tot.length) out.push(C('proiecte', E.proiecte, 'indisponibil', 'sume lipsă sau nevalide'))
      else {
        const ok = pc.suma + rc.suma === tc && pv.suma + rv.suma === tv
        out.push(C('proiecte', E.proiecte, ok ? 'bate' : 'nu_bate', `${pr.length} proiecte: cheltuieli ${textScalat(pc.suma)} + restul ${textScalat(rc.suma)}${ok ? ' = ' : ' ≠ '}total ${textScalat(tc)}; venit ${textScalat(pv.suma)} + ${textScalat(rv.suma)} vs ${textScalat(tv)}`))
      }
    }
  }
  // manifest: sumele
  if (!mOk) out.push(C('manifest_sume', E.manifest_sume, 'indisponibil', 'manifestul nu e disponibil'))
  else {
    const mv = zecimalScalat(manifest.suma_venit), mc = zecimalScalat(manifest.suma_chelt), tv = zecimalScalat(rez.total_venit), tc = zecimalScalat(rez.total_cheltuiala)
    if ([mv, mc, tv, tc].some(x => x === null)) out.push(C('manifest_sume', E.manifest_sume, 'indisponibil', 'sumele lipsesc din manifest sau din rezumat'))
    else out.push(C('manifest_sume', E.manifest_sume, mv === tv && mc === tc ? 'bate' : 'nu_bate', `cheltuieli ${textScalat(tc)} vs manifest ${textScalat(mc)}; venit ${textScalat(tv)} vs manifest ${textScalat(mv)}`))
  }
  // control extern: totalul general tipărit (distinct de egalitățile pe axe, §4)
  if (!mOk || !('total_general' in manifest)) out.push(C('extern', E.extern, 'indisponibil', 'manifestul nu e disponibil'))
  else if (manifest.total_general === null) out.push(C('extern', E.extern, 'indisponibil', 'control extern lipsă: fișierul nu are total general'))
  else {
    const g = manifest.total_general, gv = zecimalScalat(g?.venit), gc = zecimalScalat(g?.chelt), tv = zecimalScalat(rez.total_venit), tc = zecimalScalat(rez.total_cheltuiala)
    if ([gv, gc, tv, tc].some(x => x === null)) out.push(C('extern', E.extern, 'indisponibil', 'totalul general are altă formă'))
    else out.push(C('extern', E.extern, gv === tv && gc === tc ? 'bate' : 'nu_bate', `cheltuieli ${textScalat(tc)} vs tipărit ${textScalat(gc)}; venit ${textScalat(tv)} vs tipărit ${textScalat(gv)}`))
  }
  // cont: rezumatul existent nu are axa pe cont (F2 nu adaugă citiri / SQL)
  out.push(C('cont', E.cont, 'indisponibil', 'rezumatul nu întoarce sume pe cont'))
  return out
}
/**
 * TODO F4 (schelet, NEAFIȘAT): controalele care depind de decizii încă deschise (docs/FINANCIAR/WINMENTOR_IMPORT.md §7):
 *   • Σ pe departamente (+ `nealocat` cu nr. linii și sume pe sens) = total → nomenclatorul de departamente = decizia D-A;
 *   • pragul / tratamentul `nealocat` pe final (avertisment sau blocant derogabil) → decizia D-B;
 *   • balanța de verificare vs analiză → decizia D-C (ce rapoarte) și D-D (informativ / blocant).
 * Până la decizii întoarce o listă goală (nimic afișat, nimic presupus).
 */
export function controaleAmanateF4() { return [] }
