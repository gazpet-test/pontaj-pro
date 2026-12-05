// ctcCarteNoua.js — logica PURĂ a formularului „➕ Carte tehnică nouă” (CTC, migrarea 20270204b; contractul: docs/ctc/S0_SCHELET_CARTE.md §6).
// Fără React / Supabase, ca să se poată testa. Cartea se creează prin RPC-ul fn_ctc_carte_creeaza, care aplică ATOMIC implicitele profilului
// (configurația v1 + regulile PVLA v1); ecranul nu mai scrie valori implicite din client (L19: implicitele stau pe server, în ctc_config_implicite).
// Serverul decide (42501 / 22023 / 23505 / CT409); aici doar validarea de confort, forma UNICĂ a cererii (aceeași la retrimitere, L05) și textele.
import { decizieIntentie, COD_CONFLICT_CHEIE } from './ctcRegistru.js'
import { ETICHETE_SETARI, ETICHETE_TIPURI_DOC, eticheta } from './ctcSchelet.js'

export const PREFIX_CARTE_NOUA = 'ctc_carte_noua_intentie:'
export const OPERATIE_CREARE = 'carte_creeaza'
export const RPC_CREARE = 'fn_ctc_carte_creeaza'
export const MESAJ_NEACTIV = 'Crearea cărților pe profil nu e încă activă în baza de date (se activează odată cu migrarea 20270204b). Până atunci nu se creează nimic de aici.'
// implicitele ACTIVE (vederea 20270206a) nu se pot citi: previzualizarea nu se afirmă; crearea rămâne posibilă (serverul aplică ce are), dar fără promisiuni în ecran
export const MESAJ_IMPLICITE_NEACTIV = 'Implicitele active ale profilului nu se pot citi încă (vederea lor se activează odată cu migrarea 20270206a): nu se poate previzualiza ce primește cartea; serverul aplică implicitele pe care le are.'
export const MESAJ_GENERIC_42501 = 'Nu ai dreptul să creezi cartea (accesul la modulul CTC, la proiectul ei sau, cu profil, dreptul de scriere CTC).'

// profilul PROPUS pentru template-ul ales: versiunea activă a profilului activ al cărui cod apare în numele beneficiarului template-ului (ex. „Transgaz” →
// 'transgaz'); altfel null (fără profil = carte fără configurație, ca azi). Propunere, nu decizie: utilizatorul poate alege altceva.
export function profilPropus(profiluri, versiuni, template) {
  const ben = String(template?.beneficiar_nume || '').toLowerCase()
  if (!ben) return null
  const p = (profiluri || []).find(x => x.activ !== false && ben.includes(String(x.cod || '').toLowerCase()))
  if (!p) return null
  const v = (versiuni || []).filter(x => x.profil_id === p.id && x.stare === 'activa').sort((a, b) => b.versiune - a.versiune)[0]
  return v ? v.id : null
}
// versiunile de profil oferite în formular: active, ale profilurilor active, cu etichetă
export function versiuniOferite(profiluri, versiuni) {
  return (versiuni || []).filter(v => v.stare === 'activa' && (profiluri || []).find(p => p.id === v.profil_id)?.activ !== false)
    .map(v => { const p = profiluri.find(x => x.id === v.profil_id); return { id: v.id, cod: p?.cod, eticheta: `${p?.denumire || p?.cod} — v${v.versiune}`, versiune: v.versiune } })
    .sort((a, b) => String(a.eticheta).localeCompare(String(b.eticheta), 'ro'))
}
export const implicitePentru = (implicite, profilVersiuneId) => (implicite || []).find(i => Number(i.profil_versiune_id) === Number(profilVersiuneId)) || null

// rezumatul implicitelor unui profil (ce va primi cartea ca configurație v1): rândurile [eticheta, valoare], numărul setărilor necunoscute, volumele
export function rezumatImplicite(impl, optiuni) {
  if (!impl) return null
  const setari = Object.keys(optiuni?.setari || {}).map(k => [ETICHETE_SETARI[k] || k, impl[k] ?? 'necunoscut'])
  const numerotare = (optiuni?.numerotare?.tipuri || []).map(t => [ETICHETE_TIPURI_DOC[t] || t, impl.numerotare?.[t] ?? 'necunoscut'])
  const necunoscute = setari.filter(([, v]) => v === 'necunoscut').length + numerotare.filter(([, v]) => v === 'necunoscut').length
  return { setari: setari.map(([e, v]) => [e, eticheta(v)]), numerotare: numerotare.map(([e, v]) => [e, eticheta(v)]), necunoscute, volume: (impl.volume || []).map(v => eticheta(v)), sursa: impl.sursa || '' }
}

const curat = (s) => String(s ?? '').replace(/^\s+|\s+$/g, '')
// formularul → argumentele RPC-ului (o singură formă, aceeași la retrimitere) sau { erori } (validare de confort; serverul decide)
export function pregatesteCarteNoua(f, { proiecte = [], templates = [], versiuni = [] } = {}) {
  const erori = []
  const den = curat(f?.denumire_obiectiv)
  if (!den) erori.push('denumirea obiectivului e obligatorie')
  else if (den.length > 300) erori.push('denumirea obiectivului depășește 300 de caractere')
  const template = templates.find(t => String(t.id) === String(f?.template_id))
  if (!f?.template_id || !template) erori.push('alege un template (beneficiar) activ')
  let proiect = null
  if (f?.proiect_id) {
    proiect = proiecte.find(p => String(p.id) === String(f.proiect_id))
    if (!proiect) erori.push('proiectul ales nu mai e în listă')
  }
  let profilVersiuneId = null
  if (f?.profil_versiune_id) {
    const v = versiuni.find(x => String(x.id) === String(f.profil_versiune_id))
    if (!v || v.stare !== 'activa') erori.push('versiunea de profil aleasă nu e activă')
    else profilVersiuneId = Number(v.id)
  }
  for (const [k, max, et] of [['beneficiar_nume', 200, 'beneficiarul'], ['numar_contract', 100, 'numărul contractului'], ['localitate', 100, 'localitatea'], ['judet', 100, 'județul']]) {
    if (curat(f?.[k]).length > max) erori.push(`${et} depășește ${max} de caractere`)
  }
  const tronsoane = (Array.isArray(f?.tronsoane) ? f.tronsoane : []).map(curat).filter(Boolean)
  if (new Set(tronsoane).size !== tronsoane.length) erori.push('tronsoanele / probele au dubluri')
  if (tronsoane.length > 200) erori.push('cel mult 200 de tronsoane / probe')
  if (tronsoane.some(t => t.length > 100)) erori.push('o etichetă de tronson / probă depășește 100 de caractere')
  if (f?.data_contract && !/^\d{4}-\d{2}-\d{2}$/.test(f.data_contract)) erori.push('data contractului are forma AAAA-LL-ZZ')
  if (erori.length) return { erori }
  return { args: {
    p_profil_versiune_id: profilVersiuneId, p_proiect_id: proiect ? Number(proiect.id) : null, p_contract_id: proiect?.contract_id ?? null, p_template_id: Number(template.id),
    p_denumire_obiectiv: den, p_beneficiar_nume: curat(f.beneficiar_nume) || null, p_numar_contract: curat(f.numar_contract) || null, p_data_contract: f.data_contract || null,
    p_localitate: curat(f.localitate) || null, p_judet: curat(f.judet) || null, p_tronsoane: tronsoane,
  } }
}
// argumentele RPC-ului dintr-o intenție păstrată (cheia + payload-ul deja validat): aceeași cerere la retrimitere
export const argumenteCreare = (i) => ({ p_cheie: i.cheie, ...i.payload })

// rezultatul RPC-ului → ce s-a întâmplat, pe înțelesul CTC-ului (L18: lipsa configurației / regulilor e explicată, nu tăcută). ok = false = răspunsul
// nu dovedește cartea (fără carte_id numeric): pentru controler e un rezultat NECUNOSCUT (cheia se păstrează), nu un succes.
// un identificator de carte VALID = întreg pozitiv (număr sau text de cifre, cum vine din jsonb / PostgREST); tipul se verifică ÎNAINTEA conversiei
// (Number(true) = 1, Number([9]) = 9 ar „valida” răspunsuri neconforme). Aceeași regulă la rezultatul RPC-ului și la reconcilierea cu jurnalul (L19).
export function carteIdValid(x) {
  if (typeof x === 'number') return Number.isInteger(x) && x > 0
  if (typeof x === 'string') return /^[1-9][0-9]{0,15}$/.test(x)
  return false
}
export function descriereRezultat(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r) || !carteIdValid(r.carte_id)) return { ok: false, text: 'răspuns neașteptat de la server (fără cartea creată)' }
  const id = Number(r.carte_id)
  const p = r.profil ? `${r.profil.cod} v${r.profil.versiune}` : null
  const parti = []
  if (r.configuratie_id != null) parti.push(`configurația v${r.configuratie_versiune} din implicitele profilului ${p}`)
  else if (r.configuratie_lipsa === 'fara_profil') parti.push('fără configurație (nu s-a ales un profil; se configurează din „Schelet carte”)')
  else if (r.configuratie_lipsa === 'carte_fara_proiect') parti.push(`fără configurație și fără reguli PVLA (cartea nu are proiect în Execuție; profilul ${p} se aplică din „Schelet carte” după legarea proiectului)`)
  else if (r.configuratie_lipsa === 'profil_fara_implicite') parti.push(`fără configurație (profilul ${p} nu are implicite; se configurează din „Schelet carte”)`)
  else parti.push('fără configurație (motiv necomunicat de server)')
  if (r.reguli_id != null) parti.push(`regulile PVLA v${r.reguli_versiune} din implicitele profilului`)
  else if (r.configuratie_id != null && r.reguli_lipsa === 'profil_fara_implicite') parti.push('fără reguli PVLA (profilul nu are implicite de reguli)')
  else if (r.configuratie_id != null) parti.push(`fără reguli PVLA (${r.reguli_lipsa || 'motiv necomunicat de server'})`)
  return { ok: true, text: `Carte creată: ${parti.join('; ')}.`, carteId: id, carte: r.carte || null, cuConfiguratie: r.configuratie_id != null }
}
// decizia după un răspuns (L05): aceeași regulă ca restul CTC — doar 4xx determinist = refuz dovedit; 42501 doar la prima trimitere; CT409 / rețea / 5xx = păstrează.
// În plus: RPC-ul / tabelul lipsesc (PGRST202 / 42883 cu 4xx = migrarea neaplicată, cererea n-a ajuns la funcție) = refuz dovedit DOAR la prima trimitere;
// la o retrimitere dovedește doar că încercarea CURENTĂ n-a executat nimic (prima a putut fi comisă, iar funcția lipsește din cache-ul de schemă) → păstrează.
export function decizieCreare(error, { trimisaAnterior = false } = {}) {
  const status = Number(error?.status)
  if (error && esteNeactivat(error) && Number.isInteger(status) && status >= 400 && status < 500 && status !== 408) {
    return trimisaAnterior ? { actiune: 'pastreaza', tip: 'necunoscut' } : { actiune: 'scoate', tip: 'refuz' }
  }
  return decizieIntentie(error, { trimisaAnterior })
}
export function mesajRefuzCreare(error) {
  const cod = String(error?.code || '')
  if (cod === '42501') return MESAJ_GENERIC_42501
  if (cod === COD_CONFLICT_CHEIE) return 'Cheia acestei creări există deja pe server pentru altă cerere: nimic executat acum.'
  if (cod === '23505') return error?.message?.includes('deja o carte') ? 'Proiectul are deja o carte tehnică (o singură carte pe proiect).' : (error?.message || 'Există deja o înregistrare la fel.')
  if (cod === 'PGRST202' || cod === '42883') return MESAJ_NEACTIV
  return error?.message || 'Serverul a refuzat crearea.'
}
// „neactivat” = RPC-ul / tabelul lipsesc (migrarea neaplicată): ecranul nu creează nimic (nu cade pe inserarea directă)
export const esteNeactivat = (error) => ['PGRST202', '42883', 'PGRST205', '42P01'].includes(String(error?.code || ''))
