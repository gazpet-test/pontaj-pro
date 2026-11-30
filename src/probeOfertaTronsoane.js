// ════════════════════════════════════════════════════════════════
// TKT-2026-0349 — Oferte probe de presiune pe MAI MULTE TRONSOANE (varianta A, decizia owner-ului 28.11.2026).
// Partea PURĂ (fără Supabase, fără DOM), testată în probeOfertaTronsoane.test.js.
//   • fiecare tronson = un calcul propriu (calcProbe) salvat ca rând în probe_calcule, legat de ofertă prin probe_oferta_tronsoane
//     (migrarea 20270118a); probe_oferte.calc_id rămâne = primul tronson (compatibilitate: lista, ecranele vechi);
//   • REGULA DE PREȚ 1: transportul, stat la dispoziție (mobilizarea) și pistonarea / uscarea / calibrarea O DATĂ pe ofertă;
//     proba propriu-zisă pe FIECARE tronson (pretPropusProba, fără prag pe tronson); pragul minim PRAG_MINIM_PROBA_LEI o singură
//     dată, pe TOTALUL probelor (la mai multe tronsoane oricare ar fi fluidul / referința); discountul ca azi (pe proba_lei, în ecran).
//   • o ofertă cu UN tronson dă exact valorile de azi (aceleași formule, aceeași rotunjire `+x.toFixed(2)`).
// ════════════════════════════════════════════════════════════════
import { pretPropusProba, PRAG_MINIM_PROBA_LEI } from './utils/probeCalc.js'
import { contactPayload } from './probeOfertaContact.js'

export const MAX_TRONSOANE = 20   // = CHECK-ul probe_oferta_tronsoane_ordine_ck (1..20) din 20270118a
export const ETICHETA_MAX = 120   // = CHECK-ul probe_oferta_tronsoane_eticheta_ck
export const RPC_SALVEAZA = 'fn_probe_oferta_salveaza'

const nr = v => parseFloat(v || 0) || 0
const rot = v => +Number(v).toFixed(2)          // rotunjirea de azi din ecran (prefill)

// Prețul unui tronson, cu formulele de azi din prefillFromCalc / prefillFromInline (Ofertare.jsx), FĂRĂ prag:
//   aer: proba = prețul de referință LMF × (1 + spor%) dacă referința se aplică, altfel durata probei × tariful orar;
//        pistonare (= uscare = calibrare) = durata pistonării × tariful orar;
//   apă: proba = volumul × tariful pe mc; fără pistonare / uscare / calibrare.
// t = { tip_fluid, v_conducta_mc, presiune_bar, durata_proba_h, durata_pistonare_h, tarif_lei_h, tarif_lei_mc, spor_pct }
export function pretTronson(t, refLMF) {
  if (t?.tip_fluid === 'aer') {
    const tarif = nr(t.tarif_lei_h)
    const pist = nr(t.durata_pistonare_h) * tarif
    const pp = pretPropusProba({ v_conducta_mc: t.v_conducta_mc, presiune_bar: t.presiune_bar, ref: refLMF, spor_pct: t.spor_pct, prag_min: 0 })
    const proba = pp.aplicabil ? pp.pret_cu_spor : nr(t.durata_proba_h) * tarif
    return { ramura: pp.aplicabil ? 'referinta' : 'durata_tarif', proba_lei: rot(proba), pistonare_lei: rot(pist),
      pret_referinta: pp.aplicabil ? pp.pret_referinta : 0 }
  }
  return { ramura: 'apa_mc', proba_lei: rot(nr(t?.v_conducta_mc) * nr(t?.tarif_lei_mc)), pistonare_lei: 0, pret_referinta: 0 }
}

// Agregarea pe ofertă (regula 1). tronsoane = lista de mai sus + categorie_transport; transportPeCategorie(cat) = lei (calcTransport de azi).
// Întoarce câmpurile de pre-completare (aceleași chei ca azi) + explicațiile pentru ecran / export.
export function agregaTronsoane(tronsoane, { refLMF = null, transportPeCategorie = () => 0 } = {}) {
  const randuri = (tronsoane || []).map(t => pretTronson(t, refLMF))
  const suma_probe = rot(randuri.reduce((s, r) => s + r.proba_lei, 0))
  // pragul (r2, review TKT-2026-0349 P1): o dată, pe TOTALUL probelor.
  //   • MAI MULTE tronsoane: se aplică ÎNTOTDEAUNA, oricare ar fi ramura tronsoanelor (apă, durată × tarif, referință) și chiar fără referința
  //     LMF (regula de preț 1: „pragul minim pe totalul probelor”);
  //   • UN tronson: exact ca azi — pragul ține de prețul propus pe referință (pretPropusProba); un tronson pe apă sau pe durată × tarif nu avea
  //     prag nici înainte (testul cu exportul înghețat din origin/main).
  const are_referinta = randuri.some(r => r.ramura === 'referinta')
  const prag_aplicat = (randuri.length > 1 || are_referinta) && suma_probe < PRAG_MINIM_PROBA_LEI
  const proba_lei = prag_aplicat ? PRAG_MINIM_PROBA_LEI : suma_probe
  // pistonare / uscare / calibrare: o dată pe ofertă = cea a tronsonului (pe aer) cu valoarea cea mai mare; un singur tronson = ca azi
  const pistonare_lei = randuri.reduce((m, r) => Math.max(m, r.pistonare_lei), 0)
  // transportul: o dată pe ofertă = categoria (V1 / V2 …) cea mai scumpă pentru distanța ofertei, dintre categoriile tronsoanelor
  let transport_lei = 0, categorie_transport = null
  for (const cat of [...new Set((tronsoane || []).map(t => t?.categorie_transport).filter(Boolean))]) {
    const v = rot(transportPeCategorie(cat) || 0)
    if (categorie_transport === null || v > transport_lei) { transport_lei = v; categorie_transport = cat }
  }
  return {
    proba_lei, pistonare_lei, uscare_lei: pistonare_lei, calibrare_lei: pistonare_lei, transport_lei,
    randuri, suma_probe, prag_aplicat, are_referinta, categorie_transport,
  }
}

// Defalcarea probei pe tronsoane pentru PDF / Excel: DOAR dacă se potrivește la ban cu proba salvată pe ofertă (altfel null → un singur rând
// „Probă presiune”, fără cifre care nu se adună — L12). Pragul apare ca rând separat „ajustare la prag minim”.
export function defalcareProba(agregat, probaSalvata) {
  if (!agregat || !agregat.randuri?.length) return null
  const salvat = rot(nr(probaSalvata))
  if (salvat === agregat.suma_probe) return { randuri: agregat.randuri.map(r => r.proba_lei), ajustare_prag: 0 }
  if (agregat.prag_aplicat && salvat === PRAG_MINIM_PROBA_LEI) {
    return { randuri: agregat.randuri.map(r => r.proba_lei), ajustare_prag: rot(PRAG_MINIM_PROBA_LEI - agregat.suma_probe) }
  }
  return null
}

// Tronsoanele unei oferte la redeschidere. randuri = probe_oferta_tronsoane (oferta_id, calc_id, ordine, eticheta, probe_calcule(...)).
// Fără rânduri (oferta din ecranul vechi / înainte de migrare) = un singur tronson, calc_id-ul ofertei — exact ca azi.
// Întoarce { tronsoane, problema } — problema != null = nu se salvează / exportă (L18: neconcordanța nu se ascunde).
export function tronsoaneLaDeschidere(oferta, randuri) {
  const lista = [...(randuri || [])].sort((a, b) => a.ordine - b.ordine)
  if (!lista.length) {
    return { tronsoane: oferta?.calc_id ? [{ calc_id: Number(oferta.calc_id), eticheta: '', calc: null }] : [], problema: null, vechi: true }
  }
  const ordineOk = lista.every((r, i) => Number(r.ordine) === i + 1)
  if (!ordineOk) return { tronsoane: [], problema: 'Tronsoanele ofertei au o numerotare neașteptată (lipsesc poziții). Oferta nu se poate salva din acest ecran.' }
  if (Number(lista[0].calc_id) !== Number(oferta?.calc_id)) {
    return { tronsoane: [], problema: 'Primul tronson nu corespunde calculului ofertei (date neconcordante). Oferta nu se poate salva din acest ecran.' }
  }
  if (lista.some(r => !r.probe_calcule)) {
    return { tronsoane: [], problema: 'Unul dintre calculele tronsoanelor nu se poate citi (lipsă sau fără drept). Oferta nu se poate salva din acest ecran.' }
  }
  return { tronsoane: lista.map(r => ({ calc_id: Number(r.calc_id), eticheta: r.eticheta || '', calc: r.probe_calcule })), problema: null, vechi: false }
}

// Eroare „tabelul / funcția nu există încă” (migrarea 20270118a neaplicată): 42P01 / PGRST205 la tabel, 42883 / PGRST202 la funcție —
// doar dacă numește obiectele noastre. 4xx determinist: nimic scris (L05), deci calea de azi e sigură pentru UN tronson.
export function lipsaMigrareTronsoane(error) {
  if (!error) return false
  const cod = String(error.code || '')
  const text = [error.message, error.details, error.hint].filter(Boolean).join(' ')
  return ['42P01', 'PGRST205', '42883', 'PGRST202'].includes(cod) && /\b(probe_oferta_tronsoane|fn_probe_oferta_salveaza)\b/.test(text)
}

// Eroare de rețea / server = rezultat NECUNOSCUT (L05): oferta poate fi salvată. Doar 4xx determinist (cod PostgreSQL / PostgREST) = eșec cert.
export function rezultatNecunoscut(error) {
  if (!error) return false
  const cod = String(error.code || '')
  if (/^PGRST/.test(cod) || /^[0-9A-Z]{5}$/.test(cod)) return false
  return true
}

const curat = v => { const s = String(v ?? '').trim(); return s ? s : null }

// Antetul ofertei = payload-ul de azi din ecran (fără calc_id / created_by, pe care le pune serverul în RPC; calea veche le adaugă ea).
// Cheile = lista albă v_antet din fn_probe_oferta_salveaza (20270118a) + contactul (doar cu 20261215b aplicată) — test de paritate.
export function antetOferta(f, nr, contactStare) {
  return {
    nr_oferta: nr, data_oferta: f.data_oferta,
    client: f.client.trim()||null, localitate: f.localitate.trim()||null,
    distanta_km: f.distanta_km?Number(f.distanta_km):null,
    transport_lei: Number(f.transport_lei)||0, pistonare_lei: Number(f.pistonare_lei)||0,
    uscare_lei: Number(f.uscare_lei)||0, calibrare_lei: Number(f.calibrare_lei)||0,
    proba_lei: Number(f.proba_lei)||0, stat_dispozitie_lei: Number(f.stat_dispozitie_lei)||0,
    extra_lei: Number(f.extra_lei)||0,
    discount_pct: Number(f.discount_pct)||0,
    inc_pistonare: !!f.inc_pistonare, inc_uscare: !!f.inc_uscare, inc_calibrare: !!f.inc_calibrare,
    status: f.status, observatii: f.observatii.trim()||null,
    // TKT-2026-0374: doar dacă migrarea e aplicată (altfel payload-ul e exact cel de azi)
    ...contactPayload(f, contactStare),
  }
}

// Parametrii RPC-ului fn_probe_oferta_salveaza (20270118a) pentru lista din ecran. Fiecare tronson: { calc_id } (calcul existent) SAU
// { calc_nou: {...} } (calculul din fereastră, ca INSERT-ul de azi în probe_calcule), + eticheta. Ordinea listei = ordinea tronsoanelor.
export function tronsoanePentruRpc(lista) {
  return lista.map(t => {
    const eticheta = curat(t.eticheta)
    if (t.calc_id) return { calc_id: Number(t.calc_id), eticheta }
    const r = t.rez, ci = t.ci
    return {
      calc_nou: {
        tip_fluid: ci.tipFluid, dn_id: Number(ci.dnId), lungime_m: Number(ci.lungime), presiune_bar: Number(ci.presiune), config_id: Number(ci.configId),
        v_conducta_mc: r.v_conducta_mc, v_la_presiune_mc: r.v_la_presiune_mc,
        durata_proba_h: r.durata_proba_h, durata_pistonare_h: r.durata_pistonare_h,
        durata_total_h: r.durata_total_h, consum_motorina_l: r.consum_motorina_l,
        timp_umplere_h: r.timp_umplere_h || null, timp_presurizare_h: r.timp_presurizare_h || null,
        valoare_lei: r.valoare_lei || null,
      },
      eticheta,
    }
  })
}

// Conflict de versiune (r2, review TKT-2026-0349 P1): oferta s-a schimbat de când a fost deschisă fereastra (altă fereastră / alt coleg /
// ecranul vechi); serverul n-a scris nimic (40001 = CAS pe probe_oferte.versiune, 20270118a). Ecranul nu reîncearcă: reîncarcă oferta.
export const conflictVersiune = error => String(error?.code || '') === '40001'
export const MESAJ_CONFLICT = 'Oferta a fost modificată între timp (altă fereastră sau alt coleg). Modificările din această fereastră NU s-au salvat. '
  + 'Apăsați „Reîncarcă oferta” ca să vedeți varianta actuală, apoi refaceți modificările.'

// Parametrii RPC-ului (20270118a, r2): versiunea citită la deschidere (CAS) — obligatorie la editare; ofertă nouă = null.
// Versiune lipsă la editare (lista citită înainte de migrare) = null → ecranul cere redeschiderea, nu trimite (L18: necunoscut ≠ 0).
export function versiuneCitita(oferta) {
  if (!oferta?.id) return null
  const v = oferta.versiune
  return Number.isSafeInteger(v) && v >= 1 ? v : null
}

// Mesajul pentru erorile RPC-ului (codurile din 20270118a)
export function mesajEroareSalvare(error) {
  const cod = String(error?.code || '')
  if (cod === '40001') return MESAJ_CONFLICT
  if (cod === '55P03') return 'Un calcul scos din ofertă e folosit chiar acum în altă parte (de ex. pornit în teren). Oferta NU s-a salvat: încercați din nou peste câteva secunde.'
  if (cod === '42501') return 'Nu aveți drept să salvați această ofertă (modulul Ofertare) sau calculul ales nu vă este accesibil.'
  return 'Eroare: ' + (error?.message || 'necunoscută')
}
