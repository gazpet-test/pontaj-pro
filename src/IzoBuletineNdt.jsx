// ═══════════════════════════════════════════════════════════════════════════
// IzoBuletineNdt.jsx — Izometrie → „🧪 Buletine NDT” (PR2b, docs/izometrie/BULETINE_NDT_SPEC.md §6, §21–§24)
// Arhiva buletinelor NDT pe tronson: listă, încărcare PDF, citire cu AI (funcția edge izo-ndt-citeste) sau
// introducere manuală, ecranul de confirmare cu verificările automate (§23), anulare, metodele obligatorii
// și sudurile eliminate prin tăiere. Scrierile în tabele trec prin fn_sud_* (20270114a), care verifică dreptul.
// Curățarea manuală Storage este protejată de RLS și de reverificarea referințelor în izoNdtOrfaniLogica.js.
// Logica buletinelor: src/izoBuletineNdtLogica.js + src/lib/izoNdt.js.
// Conținutul buletinului (scan, citire AI, text lipit) e DATE: nu declanșează nimic în afară de precompletare.
// ═══════════════════════════════════════════════════════════════════════════

import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './lib/supabase.js'
import { paginareKeyset } from './hrDeciziiUtil.js'
import { comparaCitiri, normalizeazaRezultat, etichetaRemediere, afisareCodSudura } from './lib/izoNdt.js'
import {
  BUCKET_NDT, METODE, METODE_OBLIGABILE, STARI_BULETIN, ETICHETA_STARE, CAMPURI_INDICATII, VARIANTE_ALEGERE,
  tronsonNrDinCod, codDinCheie, fmtMoment, fmtData, valideazaFisier, sha256Hex, caleFisier, valideazaIncarcare,
  mapeazaEroareRpc, mapeazaRaspunsEdge, normalizeazaCitire, randGol, randuriDinCitire, parseazaLipire, pregatesteRanduriConfirmare, completeazaDataLipsa,
  combinaCitiri, combinaSemnaleCitiri, randArhivaPentruStare, calculeazaVerificari, filtreazaBuletine, coduriDinPachete, valideazaEliminare,
  semnaturaRanduri, alegeCitiriSalvate, stocareLocala, scrieCerereNdt, stergeCerereNdt, cereriNdtPastrate, decizieCheieNdt, raspunsDeSalvat,
  clasificaSalvareCitire, reconciliazaCereriNdt, citesteDrepturi,
} from './izoBuletineNdtLogica.js'
import {
  mapeazaRaspunsImparte, gardaAntet, poateInregistra, citiriGarda, parseazaParti, valoriDinPropunere, numeParte, descrieMotiveImparte,
  cheiaDupaRaspuns, mapeazaReluareSalvare, restantaImpartire, scrieRestantaImpartire, stergeRestantaImpartire, restanteImpartire,
  PREFIX_RESTANTA_IMPARTIRE, EVENIMENT_RESTANTE, stocareScriibila,
  PREFIX_CERERE_IMPARTIRE, cerereTrimisa, scrieCerereTrimisa, stergeCerereTrimisa, cereriTrimise, decizieCerereTrimisa,
  dupaVerificare, stariImpartiri, decizieReconciliere, stergereLaImpartireNoua, COLOANE_IMPARTIRI, stergeIntrareNecunoscuta,
} from './izoNdtImparteLogica.js'
import ImportDosarPanel from './IzoNdtImportDosar.jsx'
import { previzualizeazaOrfani, stergeOrfani, sumarOrfani } from './izoNdtOrfaniLogica.js'
import { citireConfirmareDinLocala, randuriPentruTabel, descrieMotiv } from './izoNdtImportDosar.js'
import {
  citireLocalaInitiala, motivFaraPrecompletare, precompletareLocala, randuriDinCitireSalvata, cheiEliminateActive,
  evalueazaCiorneTronson, confirmaCiorneInLot, amprentaSurse, MOTIVE_MANUALE,
} from './izoNdtConfirmaToate.js'

const G = {
  bg:'#0D1117', card:'#161B22', surface:'#161B22', text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681', border:'#30363D', border2:'#21262D',
  green:'#2EA043', orange:'#F0883E', red:'#F85149', yellow:'#D29922', blue:'#58A6FF', purple:'#A371F7', gray:'#484F58',
}
const S = {
  card: { background:G.card, borderRadius:12, border:`1px solid ${G.border}`, padding:'14px 16px' },
  input: { background:G.bg, border:`1px solid ${G.border}`, borderRadius:8, padding:'8px 10px', color:G.text, fontSize:13, outline:'none', fontFamily:'inherit' },
  cell: { background:'transparent', border:`1px solid ${G.border2}`, borderRadius:4, padding:'3px 5px', color:G.text, fontSize:12, outline:'none', fontFamily:'inherit', width:'100%' },
  btnP: { padding:'8px 14px', background:G.purple, color:'#fff', border:'none', borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:600, fontFamily:'inherit' },
  btnS: { padding:'8px 14px', background:G.surface, color:G.text, border:`1px solid ${G.border}`, borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:500, fontFamily:'inherit' },
  btnR: { padding:'8px 14px', background:'transparent', color:G.red, border:`1px solid ${G.red}66`, borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:600, fontFamily:'inherit' },
  th: { padding:'7px 8px', textAlign:'left', fontSize:11, fontWeight:700, textTransform:'uppercase', letterSpacing:'.4px', color:G.muted, background:G.card, position:'sticky', top:0 },
  td: { padding:'5px 8px', fontSize:12, color:G.text, borderTop:`1px solid ${G.border2}`, verticalAlign:'top' },
  badge: { display:'inline-block', padding:'2px 8px', borderRadius:6, fontSize:11, fontWeight:600 },
}
const CULOARE_STARE = { ciorna: G.yellow, confirmat: G.green, anulat: G.gray }
const CULOARE_NIVEL = { eroare: G.red, atentie: G.yellow, info: G.blue }
const BUCATA_IDS = 200
const COLOANE_BULETIN = 'id, proiect_id, tronson_id, metoda, numar, data_buletin, firma_citita, fisier_path, fisier_nume, fisier_sha256, stare, fortat_motiv, versiune, incarcat_de, incarcat_la, confirmat_de, confirmat_la, anulat_de, anulat_la, anulat_motiv'
const ETICHETA_CAMP = { cod_raw: 'Cod sudură', rezultat: 'Rezultat', data_inspectie: 'Data', start_mm: 'Start', end_mm: 'End', lungime_mm: 'Lung.', inaltime_mm: 'Înălț.', adancime_mm: 'Adânc.', observatii: 'Observații' }

const Badge = ({ c, children }) => <span style={{ ...S.badge, background: c + '22', color: c }}>{children}</span>
const Mesaj = ({ c = G.red, children }) => children ? <div style={{ fontSize:12, color:c, marginTop:6, lineHeight:1.5 }}>{children}</div> : null

// citire paginată (L23): keyset pe id până la pagina goală; `viu()` oprește bucla când ecranul a trecut la altă entitate (L24)
const tot = (construieste, viu) => paginareKeyset((ultim, pas) => {
  viu()
  let q = construieste().order('id').limit(pas)
  if (ultim != null) q = q.gt('id', ultim)
  return q
})
async function totPeBucati(ids, construieste, viu) {
  const out = []
  for (let i = 0; i < ids.length; i += BUCATA_IDS) {
    const parte = await tot(() => construieste(ids.slice(i, i + BUCATA_IDS)), viu)
    for (const x of parte) out.push(x)
  }
  return out
}
// Sursele verificărilor automate (§23) ale unui tronson: sudurile din pachete + rândurile buletinelor confirmate (arhiva). Necitite = null +
// `eroare` (L18). O singură definiție pentru ecranul de confirmare și pentru „Confirmă buletinele curate” (L19). `viu()` aruncă la anulare
// (ecranul a trecut la altă entitate): atunci funcția aruncă și ea, nu întoarce un context parțial.
async function citesteContextVerificari(tronson, buletineTronson, viu) {
  const confirmate = buletineTronson.filter(b => b.stare === 'confirmat')
  const peId = new Map(confirmate.map(b => [b.id, b]))
  const out = { coduriPachete: null, arhiva: null, eroare: null, gata: true }
  try {
    const pachete = await tot(() => supabase.from('executie_pachete_lansare').select('id').eq('tronson_id', tronson.id), viu)
    const tevi = await totPeBucati(pachete.map(p => p.id), b => supabase.from('executie_tevi').select('id, tip_rand, sudura_cod').in('pachet_id', b), viu)
    out.coduriPachete = coduriDinPachete(tevi, tronson.cod).chei
  } catch (e) { viu(); out.eroare = `pachete: ${e?.message || e}` }
  try {
    const r = await totPeBucati(confirmate.map(b => b.id), b => supabase.from('sud_buletin_randuri').select('id, buletin_id, tronson_nr, nr, sufix, refacuta, remediere, rezultat, data_inspectie').in('buletin_id', b), viu)
    out.arhiva = r.map(x => randArhivaPentruStare(x, peId.get(x.buletin_id)))
  } catch (e) { viu(); out.eroare = [out.eroare, `arhivă: ${e?.message || e}`].filter(Boolean).join('; ') }
  viu()
  return out
}

// „Confirmă buletinele curate”: starea completă a ciornelor unui tronson, citită din BD, evaluată cu funcțiile ecranului individual.
// `buletine` / `eliminate` = cele deja citite de listă (null = se recitesc acum: pasul dinaintea fiecărei confirmări din lot).
// Orice citire picată = context incomplet = nicio ciornă eligibilă (L18), nu „fără probleme”.
// `doar` = id-ul unui singur buletin (recitirea din lot, înainte și după scriere): citirile se aduc doar pentru el (în orice stare), celelalte
// ciorne ies „necitit” (nu contează acolo), iar rezultatul are și `amprenta` surselor lui (amprentaSurse, Jakarinos r1 P1).
async function citesteEvaluareCiorne({ proiectId, tronson, buletine = null, eliminate = null, doar = null, viu }) {
  const [bul, elim] = await Promise.all([
    buletine || tot(() => supabase.from('sud_buletine').select(COLOANE_BULETIN).eq('proiect_id', proiectId).eq('tronson_id', tronson.id), viu),
    eliminate || tot(() => supabase.from('sud_suduri_eliminate').select('id, cheie, motiv, inlocuita_de, activ, creat_de, creat_la, retras_de, retras_la, retras_motiv').eq('tronson_id', tronson.id), viu),
  ])
  const ids = doar != null ? [doar] : bul.filter(b => b.stare === 'ciorna').map(b => b.id)
  const ctx = await citesteContextVerificari(tronson, bul, viu)
  const context = { ...ctx, eliminate: cheiEliminateActive(elim) }
  let citiri = null, citiriAi = null
  try {
    const rc = await totPeBucati(ids, b => supabase.from('sud_buletine').select('id, citiri').eq('proiect_id', proiectId).in('id', b), viu)
    citiri = new Map(rc.map(r => [r.id, r.citiri ?? null]))
    const ra = await totPeBucati(ids, b => supabase.from('sud_citiri').select('id, buletin_id, tip, model, stare, citire, creat_la, cheie_idempotenta, eroare_cod').in('buletin_id', b), viu)
    citiriAi = new Map()
    for (const r of ra) { if (!citiriAi.has(r.buletin_id)) citiriAi.set(r.buletin_id, []); citiriAi.get(r.buletin_id).push(r) }
  } catch (e) { viu(); context.eroare = [context.eroare, `citirile ciornelor: ${e?.message || e}`].filter(Boolean).join('; '); citiri = null; citiriAi = null }
  viu()
  const stocare = stocareLocala()
  const ev = evalueazaCiorneTronson({ buletine: bul, tronsonCod: tronson.cod, context, citiri, citiriAi, pastrate: id => cereriNdtPastrate(stocare, id) })
  return doar != null ? { ...ev, amprenta: amprentaSurse({ context, citiri, citiriAi }, doar) } : ev
}

async function corpEroareEdge(error) {
  try { return error?.context && typeof error.context.json === 'function' ? await error.context.clone().json() : null } catch { return null }
}
async function urlSemnat(path, download = null) {
  const { data, error } = await supabase.storage.from(BUCKET_NDT).createSignedUrl(path, 3600, download ? { download } : undefined)
  if (error || !data?.signedUrl) throw new Error(error?.message || 'linkul PDF nu s-a putut genera')
  return data.signedUrl
}

function OrfaniPanel({ proiectId, tronsonId, onInchide }) {
  const [fisiere, setFisiere] = useState(null)
  const [ocupat, setOcupat] = useState(false)
  const [eroare, setEroare] = useState(null)
  const [rezultat, setRezultat] = useState(null)
  const generatie = useRef(0)
  const blocat = useRef(false)
  useEffect(() => { generatie.current++; blocat.current = false; return () => { generatie.current++; blocat.current = false } }, [proiectId, tronsonId])

  const executa = async (sterge = false) => {
    if (blocat.current) return
    if (sterge && (!fisiere?.length || !window.confirm(`Lista are ${fisiere.length} fișiere neînregistrate ale tronsonului. Se șterg definitiv DOAR cele încărcate de tine (cele ale altor utilizatori rămân și apar în raport). Continui?`))) return
    blocat.current = true
    const g = ++generatie.current
    const viu = () => { if (g !== generatie.current) throw new Error('operație anulată') }
    setOcupat(true); setEroare(null); setRezultat(null)
    let raport = null
    let mesaj = null
    try {
      if (sterge) raport = await stergeOrfani(supabase, proiectId, tronsonId, fisiere, { viu })
    } catch (e) { mesaj = e?.message || 'Curățarea nu s-a putut verifica. Reîncarcă previzualizarea.' }
    // Inclusiv după o eroare de remove: lista trebuie recitită, fără să pretindem succes.
    try {
      viu()
      const lista = await previzualizeazaOrfani(supabase, proiectId, tronsonId, { viu })
      viu(); setFisiere(lista)
    } catch (e) {
      if (g === generatie.current) { setFisiere(null); mesaj = [mesaj, e?.message || 'Previzualizarea nu s-a putut citi.'].filter(Boolean).join(' ') }
    } finally {
      if (g === generatie.current) {
        setEroare(mesaj)
        setRezultat(!mesaj && raport ? `Șterse ${raport.sterse}, rămase ${raport.ramase} (încărcate de alt utilizator sau înregistrate între timp). Sursele de împărțire protejate sunt păstrate.` : null)
        setOcupat(false); blocat.current = false
      }
    }
  }
  // Preview doar la cererea omului (butonul din bara de acțiuni deschide panoul).
  useEffect(() => { executa() }, [proiectId, tronsonId])
  const sumar = fisiere && sumarOrfani(fisiere)
  const dimensiune = n => `${n.toLocaleString('ro-RO')} B`
  return <div style={S.card} aria-label="Fișiere NDT neînregistrate">
    <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
      <b>Fișiere neînregistrate — previzualizare</b>
      <button style={S.btnS} disabled={ocupat} onClick={() => executa()}>Reîncarcă previzualizarea</button>
      <button style={S.btnR} disabled={ocupat || !fisiere?.length} onClick={() => executa(true)}>Confirmă curățarea</button>
      <button style={S.btnS} onClick={onInchide}>Închide</button>
    </div>
    <p style={{ color:G.muted, fontSize:12 }}>Poți șterge doar fișierele încărcate de tine. Lista poate include și încărcările altor utilizatori. Sunt excluse fișierele mai noi de două ore, buletinele înregistrate și sursele împărțirilor rezervate sau create în ultimele 24 de ore.</p>
    {ocupat && <div role="status">Se verifică fișierele…</div>}
    {eroare && <div role="alert" style={{ color:G.red }}>{eroare}</div>}
    {rezultat && <div role="status" style={{ color:G.green }}>{rezultat}</div>}
    {sumar && <>
      <p>{sumar.numar} fișiere · Total: {dimensiune(sumar.octeti)} · Cel mai vechi: {sumar.ceaMaiVeche ? fmtMoment(sumar.ceaMaiVeche) : '—'}</p>
      <div style={{ maxHeight:'35vh', overflow:'auto' }}>
        <table style={{ width:'100%', borderCollapse:'collapse' }}><thead><tr>{['Nume', 'Data încărcării', 'Dimensiune'].map(h => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
          <tbody>{fisiere.map(f => <tr key={f.path}><td style={S.td}>{f.name}</td><td style={S.td}>{fmtMoment(f.created_at)}</td><td style={S.td}>{dimensiune(f.size)}</td></tr>)}</tbody>
        </table>
      </div>
    </>}
  </div>
}

export default function IzoBuletineNdt({ proiectId, tronsoane, initialTronsonId, onGarda }) {
  const [tronsonId, setTronsonId] = useState(initialTronsonId || tronsoane?.[0]?.id || null)
  const [date, setDate] = useState(null)          // { tronsonId, buletine, eliminate, metode (null = necitite), eroareMetode }
  const [eroare, setEroare] = useState(null)
  const [loading, setLoading] = useState(false)
  // buletine = încarcă / importă / confirmă (owner, MP, responsabilul CTC din rubrica firmei — 20270121a, CTC → Responsabili CTC); scriere = anulare, metode, eliminări (owner, MP)
  const [drept, setDrept] = useState({ buletine: false, scriere: false, eroare: null })
  const [nume, setNume] = useState({})
  const [filtre, setFiltre] = useState({ metoda: '', stare: '' })
  const [deschis, setDeschis] = useState(null)    // id-ul buletinului deschis
  const [incarcare, setIncarcare] = useState(false)
  const [importDosar, setImportDosar] = useState(false)   // panoul „Import în masă din dosar” (CTC S2)
  const [curatare, setCuratare] = useState(null)
  const [localeMemorie, setLocaleMemorie] = useState({})  // buletin id → citirea locală din JSON-ul importului (ciornele încărcate fără ea)
  const [reloadKey, setReloadKey] = useState(0)
  const [lot, setLot] = useState(false)           // „Confirmă buletinele curate” în curs: tronsonul, panourile și detaliul stau pe loc
  const [rezLot, setRezLot] = useState(null)      // rezultatul ultimului lot { proiectId, tronsonId, c, t }: independent de recitirea listei
  const [toast, setToast] = useState(null)
  const gen = useRef(0)
  const deschideDupa = useRef(null)               // buletinul de deschis după trecerea pe tronsonul lui (dublura de pe alt tronson)
  const nesalvat = useRef(false)                  // confirmarea are o citire / rânduri nesalvate (se pierd la închidere)
  // panoul de încărcare: rezultatul plătit al citirii antetelor care s-ar pierde la demontare (salvare restantă pe care browserul n-a păstrat-o,
  // cerere în drum fără stocare) → mesajul confirmării sau null; panoul își pune funcția la montare și o scoate la demontare (review #1255 r3 P1)
  const riscIncarcare = useRef(null)
  const tronson = useMemo(() => (tronsoane || []).find(t => t.id === tronsonId) || null, [tronsoane, tronsonId])
  const reincarca = () => setReloadKey(k => k + 1)
  const anunta = (msg, c = G.green) => { setToast({ msg, c }); setTimeout(() => setToast(null), 4000) }
  const poateLasaIncarcarea = () => { const m = riscIncarcare.current ? riscIncarcare.current() : null; return !m || window.confirm(m) }
  // Citirea AI se păstrează pe server (sud_citiri, migrarea 20270115b; PR #1218 r1 P1 :291/:523) și se reîncarcă la deschidere.
  // Ce rămâne doar în ecran până la confirmare: corecturile manuale (și o citire pe care serverul n-a confirmat-o) → avertisment + confirmare.
  // Orice ieșire care demontează panoul de încărcare (alt tronson, alt panou, alt tab din Izometrie) trece întâi prin garda lui.
  const poatePleca = () => poateLasaIncarcarea()
    && (!nesalvat.current || window.confirm('Rândurile din tabel (corecturile tale) nu sunt salvate: se salvează doar la confirmare. Dacă închizi, se pierd. Închizi oricum?'))
  // navigarea internă (alt tab din Izometrie) trece prin aceeași confirmare (Jak r2 P1); la demontare garda se scoate
  useEffect(() => { if (!onGarda) return; onGarda(poatePleca); return () => onGarda(null) }, [onGarda])
  useEffect(() => {
    const laIesire = e => { if (nesalvat.current || (riscIncarcare.current && riscIncarcare.current({ pagina: true }))) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', laIesire)
    return () => window.removeEventListener('beforeunload', laIesire)
  }, [])

  useEffect(() => { if (!tronsonId && tronsoane?.length) setTronsonId(tronsoane[0].id) }, [tronsoane, tronsonId])
  // alt tronson: se închid panourile (rezultatele vechi nu se aplică pe tronsonul nou, L24); excepție: buletinul cerut explicit
  useEffect(() => { setDeschis(deschideDupa.current); deschideDupa.current = null; setIncarcare(false); setImportDosar(false); setCuratare(null); setLocaleMemorie({}) }, [tronsonId, proiectId])

  // deschide un buletin oriunde ar fi pe proiect: pe tronsonul curent direct; pe alt tronson, trece pe el și îl deschide acolo
  const deschideBuletin = async (id, tIdCunoscut = null) => {
    let tId = tIdCunoscut
    if (tId == null) {
      if (date?.tronsonId === tronsonId && date.buletine.some(b => b.id === id)) tId = tronsonId
      else {
        const { data, error } = await supabase.from('sud_buletine').select('id, tronson_id').eq('proiect_id', proiectId).eq('id', id).maybeSingle()
        if (error || !data) { anunta(`Buletinul #${id} nu s-a putut găsi${error ? `: ${error.message}` : ''}.`, G.red); return }
        tId = data.tronson_id
      }
    }
    setIncarcare(false)
    if (tId === tronsonId) { setDeschis(id); reincarca(); return }
    if (!(tronsoane || []).some(t => t.id === tId)) { anunta(`Buletinul #${id} e pe un tronson care nu e în lista acestui proiect.`, G.red); return }
    deschideDupa.current = id
    setTronsonId(tId)
  }
  const codTronson = id => (tronsoane || []).find(t => t.id === id)?.cod || `#${id}`

  // drepturile (owner / MP / responsabilul CTC): aceleași funcții ca serverul (R9, citesteDrepturi); eroare ≠ „n-ai drept” (L18)
  useEffect(() => {
    if (!proiectId) return
    let viu = true
    setDrept({ buletine: false, scriere: false, eroare: null })
    citesteDrepturi(supabase, proiectId).then(d => { if (viu) setDrept(d) })
    return () => { viu = false }
  }, [proiectId])

  useEffect(() => {
    if (!proiectId || !tronsonId) return
    const g = ++gen.current
    const viu = () => { if (g !== gen.current) throw new Error('citire anulată') }
    setLoading(true); setEroare(null)
    ;(async () => {
      try {
        const [buletine, eliminate, met] = await Promise.all([
          tot(() => supabase.from('sud_buletine').select(COLOANE_BULETIN).eq('proiect_id', proiectId).eq('tronson_id', tronsonId), viu),
          tot(() => supabase.from('sud_suduri_eliminate').select('id, cheie, motiv, inlocuita_de, activ, creat_de, creat_la, retras_de, retras_la, retras_motiv').eq('tronson_id', tronsonId), viu),
          supabase.from('sud_metode_proiect').select('metode, actualizat_la').eq('proiect_id', proiectId).maybeSingle(),
        ])
        if (g !== gen.current) return
        setDate({ tronsonId, buletine, eliminate, metode: met.error ? null : (met.data?.metode || []), eroareMetode: met.error?.message || null })
        // numele oamenilor (doar afișare; dacă nu se pot citi, se spune, nu se ascunde)
        const ids = [...new Set([...buletine.flatMap(b => [b.incarcat_de, b.confirmat_de, b.anulat_de]), ...eliminate.flatMap(e => [e.creat_de, e.retras_de])].filter(Boolean))]
        if (ids.length) {
          const pr = await totPeBucati(ids, b => supabase.from('profiles').select('id, name').in('id', b), viu).catch(() => null)
          if (g === gen.current) setNume(pr ? Object.fromEntries(pr.map(p => [p.id, p.name])) : { _eroare: true })
        }
      } catch (e) {
        if (g !== gen.current) return
        setDate(null); setEroare(mapeazaEroareRpc(e)?.mesaj || e?.message || String(e))
      } finally {
        if (g === gen.current) setLoading(false)
      }
    })()
    return () => { gen.current++ }
  }, [proiectId, tronsonId, reloadKey])

  const dateTronson = date && date.tronsonId === tronsonId ? date : null
  const lista = useMemo(() => filtreazaBuletine(dateTronson?.buletine, filtre), [dateTronson, filtre])
  const numeOm = id => !id ? '—' : nume[id] || (nume._eroare ? 'nume indisponibil' : '…')
  const buletinDeschis = dateTronson?.buletine.find(b => b.id === deschis) || null

  if (!tronsoane?.length) return <div style={S.card}>Proiectul nu are tronsoane.</div>

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
      {toast && <div style={{ position:'fixed', bottom:24, right:24, padding:'12px 18px', background:G.card, border:`1px solid ${toast.c}`, borderRadius:10, color:G.text, fontSize:13, zIndex:9999, maxWidth:420 }}>{toast.msg}</div>}
      <div style={{ ...S.card, display:'flex', flexWrap:'wrap', gap:12, alignItems:'center' }}>
        <div style={{ fontSize:18, fontWeight:700 }}>🧪 Buletine NDT</div>
        <select value={tronsonId || ''} onChange={e => { if (!lot && poatePleca()) setTronsonId(Number(e.target.value)) }} style={S.input} aria-label="Tronson" disabled={lot}>
          {tronsoane.map(t => <option key={t.id} value={t.id}>{t.cod}</option>)}
        </select>
        <select value={filtre.metoda} onChange={e => setFiltre(f => ({ ...f, metoda: e.target.value }))} style={S.input} aria-label="Filtru metodă">
          <option value="">toate metodele</option>
          {METODE.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
        <select value={filtre.stare} onChange={e => setFiltre(f => ({ ...f, stare: e.target.value }))} style={S.input} aria-label="Filtru stare">
          <option value="">toate stările</option>
          {STARI_BULETIN.map(s => <option key={s} value={s}>{ETICHETA_STARE[s]}</option>)}
        </select>
        {drept.buletine
          ? <>
              <button style={S.btnP} onClick={() => { if (lot || incarcare || !poatePleca()) return; setIncarcare(true); setDeschis(null) }} disabled={!tronson || lot}>⬆ Încarcă buletin</button>
              <button style={S.btnS} onClick={() => { if (lot || !poatePleca()) return; setImportDosar(true); setIncarcare(false); setDeschis(null) }} disabled={!tronson || importDosar || lot}>📁 Import în masă din dosar</button>
            </>
          : <span style={{ fontSize:12, color: drept.eroare ? G.red : G.muted }}>{drept.eroare ? `Dreptul nu s-a putut verifica: ${drept.eroare}` : 'Doar citire (încarcă managerul de proiect, responsabilul CTC sau owner-ul).'}</span>}
        {drept.buletine && drept.eroare && <span style={{ fontSize:12, color:G.yellow }}>Dreptul buletinelor nu s-a putut verifica complet: {drept.eroare}</span>}
        <button style={S.btnS} disabled={!proiectId || !tronson} onClick={() => setCuratare({ proiectId, tronsonId })}>Curăță fișierele neînregistrate</button>
      </div>

      {curatare?.proiectId === proiectId && curatare?.tronsonId === tronsonId && tronson && (
        <OrfaniPanel key={`${proiectId}/${tronsonId}`} proiectId={proiectId} tronsonId={tronsonId} onInchide={() => setCuratare(null)} />
      )}

      {loading && <div style={S.card}>Se încarcă…</div>}
      {eroare && <div style={{ ...S.card, borderColor:G.red, color:G.red }}>Nu s-au putut citi buletinele: {eroare}</div>}
      {rezLot && rezLot.proiectId === proiectId && rezLot.tronsonId === tronsonId && (
        <div style={{ ...S.card, borderColor: rezLot.c + '88', display:'flex', gap:10, alignItems:'flex-start' }} role="status" aria-label="Rezultatul confirmării în lot">
          <div style={{ flex:1, fontSize:12, color: rezLot.c, lineHeight:1.5 }}>✔ Confirmarea buletinelor curate: {rezLot.t}</div>
          <button style={{ ...S.btnS, padding:'2px 8px', fontSize:12 }} onClick={() => setRezLot(null)} aria-label="Închide rezultatul confirmării în lot">✕</button>
        </div>
      )}

      {incarcare && tronson && drept.buletine && (
        <IncarcarePanel key={`inc-${tronson.id}`} proiectId={proiectId} tronson={tronson} codTronson={codTronson} poateDebloca={drept.scriere}
          onInchide={() => setIncarcare(false)} onDeschide={(id, tId) => { if (poateLasaIncarcarea()) deschideBuletin(id, tId) }}
          onGarda={fn => { riscIncarcare.current = fn }} onReincarca={reincarca} />
      )}

      {importDosar && tronson && drept.buletine && (
        <ImportDosarPanel key={`imp-${tronson.id}`} proiectId={proiectId} tronson={tronson} buletineTronson={dateTronson ? dateTronson.buletine : null}
          onInchide={() => { setImportDosar(false); setLocaleMemorie({}) }}
          onDeschide={(id, tId) => { if (deschis === id || !poatePleca()) return; deschideBuletin(id, tId) }}
          onReincarca={reincarca} onLocale={setLocaleMemorie} />
      )}

      {buletinDeschis && tronson && (
        <BuletinDetaliu key={`b-${buletinDeschis.id}`} buletin={buletinDeschis} tronson={tronson} poateScrie={drept.scriere} poateConfirma={drept.buletine}
          citireLocalaMemorie={localeMemorie[buletinDeschis.id] || null}
          buletineTronson={dateTronson.buletine} eliminate={dateTronson.eliminate} numeOm={numeOm}
          onNesalvat={v => { nesalvat.current = v }}
          onInchide={() => { if (poatePleca()) setDeschis(null) }} onSchimbat={(msg, c) => { if (msg) anunta(msg, c); reincarca() }} />
      )}

      {dateTronson && tronson && drept.buletine && (
        <ConfirmaCurate key={`cc-${proiectId}/${tronson.id}`} proiectId={proiectId} tronson={tronson} buletine={dateTronson.buletine} eliminate={dateTronson.eliminate}
          blocat={incarcare ? 'Închide întâi panoul de încărcare.' : importDosar ? 'Închide întâi panoul de import din dosar.' : null}
          onInainte={() => { if (!poatePleca()) return false; setDeschis(null); return true }}
          onLot={setLot} onRezultat={setRezLot} onGata={(msg, c) => { if (msg) anunta(msg, c); reincarca() }} />
      )}

      {dateTronson && (
        <div style={{ ...S.card, padding:0, overflow:'auto', maxHeight:'55vh' }}>
          <table style={{ width:'100%', borderCollapse:'collapse' }}>
            <thead><tr>{['Metodă', 'Număr', 'Data', 'Stare', 'Rânduri', 'PDF', 'Încărcat', 'Confirmat / anulat'].map(h => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
            <tbody>
              {!lista.length && <tr><td style={S.td} colSpan={8}>{dateTronson.buletine.length ? 'Niciun buletin cu filtrele alese.' : `Niciun buletin pe tronsonul ${tronson?.cod || ''}.`}</td></tr>}
              {lista.map(b => (
                <tr key={b.id} onClick={() => { if (lot || deschis === b.id || !poatePleca()) return; setDeschis(b.id); setIncarcare(false) }} style={{ cursor:'pointer', background: deschis === b.id ? G.purple + '18' : 'transparent' }}>
                  <td style={S.td}><b>{b.metoda}</b></td>
                  <td style={S.td}>{b.numar}{b.fortat_motiv && <span title={`Încărcat forțat: ${b.fortat_motiv}`} style={{ color:G.orange }}> ⚑</span>}</td>
                  <td style={S.td}>{fmtData(b.data_buletin)}</td>
                  <td style={S.td}><Badge c={CULOARE_STARE[b.stare] || G.muted}>{ETICHETA_STARE[b.stare] || b.stare}</Badge></td>
                  <td style={S.td}><NrRanduri buletin={b} /></td>
                  <td style={S.td} onClick={e => e.stopPropagation()}><LinkPdf buletin={b} /></td>
                  <td style={S.td}>{numeOm(b.incarcat_de)}<div style={{ color:G.muted }}>{fmtMoment(b.incarcat_la)}</div></td>
                  <td style={S.td}>{b.stare === 'confirmat' ? <>{numeOm(b.confirmat_de)}<div style={{ color:G.muted }}>{fmtMoment(b.confirmat_la)}</div></>
                    : b.stare === 'anulat' ? <>{numeOm(b.anulat_de)}<div style={{ color:G.muted }}>{fmtMoment(b.anulat_la)} · {b.anulat_motiv}</div></> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {dateTronson && (
        <div style={{ display:'flex', flexWrap:'wrap', gap:12, alignItems:'flex-start' }}>
          <MetodeObligatorii proiectId={proiectId} metode={dateTronson.metode} eroareMetode={dateTronson.eroareMetode} poateScrie={drept.scriere}
            onSchimbat={(msg) => { anunta(msg); reincarca() }} />
          <SuduriEliminate tronson={tronson} lista={dateTronson.eliminate} poateScrie={drept.scriere} numeOm={numeOm}
            onSchimbat={(msg) => { anunta(msg); reincarca() }} />
        </div>
      )}
    </div>
  )
}

// ── „✔ Confirmă buletinele curate” (07.12.2026, acord owner): pe tronsonul ales ─────────────────────────────────────────────
// Pe tronson, nu pe proiect: verificările (pachetele, arhiva, sudurile eliminate) sunt ale tronsonului, ca în ecranul individual, iar
// lista pe care omul o vede e a tronsonului. Curată = rândurile restaurate exact ca în detaliu, 0 erori de format, 0 avertismente
// (izoNdtConfirmaToate.js). Restul rămân pentru detaliu, numărate pe motive. Fiecare buletin se confirmă separat (fn_sud_buletin_confirma,
// versiunea citită), după o recitire completă a stării lui; la prima problemă bucla se oprește, iar lista se recitește.
function ConfirmaCurate({ proiectId, tronson, buletine, eliminate, blocat, onInainte, onLot, onRezultat, onGata }) {
  const [ev, setEv] = useState(null)              // { tronsonId, rez } | { tronsonId, eroare }
  const [lucru, setLucru] = useState(false)
  const [mesaj, setMesaj] = useState(null)
  const gen = useRef(0)                           // evaluarea afișată (o recitire a listei o înlocuiește)
  const genLot = useRef(0)                        // lotul în curs: se oprește doar la demontare (alt tronson / alt ecran — cheia = tronsonul)
  const blocare = useRef(false)
  const onLotRef = useRef(onLot)
  onLotRef.current = onLot
  const nrCiorne = (buletine || []).filter(b => b.stare === 'ciorna').length
  // demontare (alt tronson / alt proiect / alt ecran): lotul se oprește la următorul pas, iar părintele se deblochează ACUM; răspunsurile
  // lotului vechi nu mai ating nimic (Jakarinos r1 P2: un lot nou poate porni între timp în componenta nouă)
  useEffect(() => () => { gen.current++; genLot.current++; if (blocare.current) { blocare.current = false; onLotRef.current(false) } }, [])
  useEffect(() => {
    setEv(null)
    if (!nrCiorne || !tronson) return
    const g = ++gen.current
    const viu = () => { if (g !== gen.current) throw new Error('citire anulată') }
    citesteEvaluareCiorne({ proiectId, tronson, buletine, eliminate, viu })
      .then(rez => { if (g === gen.current) setEv({ tronsonId: tronson.id, rez }) },
        e => { if (g === gen.current) setEv({ tronsonId: tronson.id, eroare: e?.message || String(e) }) })
  }, [proiectId, tronson?.id, tronson?.cod, buletine, eliminate]) // eslint-disable-line react-hooks/exhaustive-deps

  // rezultatul lotului îl ține și îl arată părintele (onRezultat): rămâne și când recitirea nu mai are ciorne sau pică (Jakarinos r2 + r3 P1)
  if (!tronson || !nrCiorne) return null
  const cur = nrCiorne > 0 && ev && ev.tronsonId === tronson.id ? ev : null
  const rez = cur?.rez || null
  const n = rez ? rez.eligibile.length : 0
  const manuale = rez ? Object.keys(MOTIVE_MANUALE).filter(k => rez.manuale[k]?.length).map(k => `${rez.manuale[k].length} ${MOTIVE_MANUALE[k]}`) : []

  const confirma = async () => {
    if (blocare.current || !rez || !n) return
    if (blocat) { setMesaj({ c: G.yellow, t: blocat }); return }
    if (!onInainte()) return
    const lista = rez.eligibile
    const linii = lista.slice(0, 15).map(x => `• ${x.buletin.metoda} ${x.buletin.numar} din ${fmtData(x.buletin.data_buletin)} — ${x.args.p_randuri.length} rânduri`)
    if (!window.confirm(`Confirmi ${lista.length} ${lista.length === 1 ? 'buletin curat' : 'buletine curate'} de pe tronsonul ${tronson.cod}?\n\n${linii.join('\n')}${lista.length > 15 ? `\n… și încă ${lista.length - 15}` : ''}\n\nFiecare se confirmă separat, cu rândurile și verificările din detaliul lui (fără erori, fără avertismente). La prima problemă mă opresc; ce s-a confirmat rămâne. Rândurile confirmate nu se mai modifică (corectura = anulare + reîncărcare).`)) return
    blocare.current = true
    const g = ++genLot.current
    const valid = () => g === genLot.current
    const viu = () => { if (!valid()) throw new Error('operație anulată') }
    setLucru(true); setMesaj(null); onRezultat(null); onLot(true)
    let r
    try {
      r = await confirmaCiorneInLot({
        lista, valid,
        reevalueaza: async id => {
          const e = await citesteEvaluareCiorne({ proiectId, tronson, doar: id, viu })
          const x = e.eligibile.find(y => y.buletin.id === id)
          if (x) return { eligibil: true, args: x.args, amprenta: e.amprenta }
          const motiv = Object.keys(e.manuale).find(k => e.manuale[k].some(b => b.id === id)) || 'nu_e_ciorna'
          return { eligibil: false, motiv }
        },
        scrie: args => supabase.rpc('fn_sud_buletin_confirma', args),
        // după scriere: aceleași surse, recitite (pachete, eliminate, arhiva altor buletine, citirile lui) → amprenta de comparat
        verificaDupa: async id => (await citesteEvaluareCiorne({ proiectId, tronson, doar: id, viu })).amprenta,
      })
    } catch (e) { r = { reusite: 0, oprit: 'recitire', mesaj: e?.message || String(e) } }
    if (!valid()) return   // lot vechi (componenta demontată): nu mai atinge nimic; deblocarea a făcut-o demontarea
    blocare.current = false
    onLot(false)
    setLucru(false)
    const fel = b => (b ? `${b.metoda} ${b.numar}` : '')
    const t = r.oprit === null ? null
      : r.oprit === 'schimbat' ? `M-am oprit la ${fel(r.buletin)}: s-a schimbat între timp (${MOTIVE_MANUALE[r.motiv] || 'nu mai e ciornă sau are alte rânduri / altă versiune'}). Lista se recitește.`
      : r.oprit === 'recitire' ? `M-am oprit${r.buletin ? ` la ${fel(r.buletin)}` : ''}: starea nu s-a putut reciti (${r.mesaj}). Nimic trimis pentru el.`
      : r.oprit === 'sursa_schimbata' ? `ATENȚIE: ${fel(r.buletin)} a fost confirmat, dar în timpul confirmării s-a schimbat ceva din ce s-a verificat (o citire nouă, pachetele, sudurile eliminate sau alt buletin confirmat). Deschide-l și verifică-l; dacă e greșit: anulare + reîncărcare. M-am oprit.`
      : r.oprit === 'dupa' ? `ATENȚIE: ${fel(r.buletin)} a fost confirmat, dar verificarea de după nu s-a putut face (${r.mesaj}). Deschide-l și verifică-l. M-am oprit.`
      : `M-am oprit la ${fel(r.buletin)}: ${r.mesaj}`
    // rezultatul îl ține părintele, ÎNAINTEA recitirii listei: rămâne și dacă recitirea pică sau nu mai sunt ciorne (r3 P1)
    onRezultat({ proiectId, tronsonId: tronson.id, c: r.oprit === null ? G.green : r.tip === 'necunoscut' || r.tip === 'versiune' || r.oprit === 'schimbat' || r.oprit === 'sursa_schimbata' || r.oprit === 'dupa' ? G.yellow : G.red,
      t: `Confirmate ${r.reusite} din ${lista.length}.${t ? ` ${t}` : ''}` })
    onGata(r.oprit === null ? `Confirmate ${r.reusite} buletine curate pe tronsonul ${tronson.cod}.` : null, G.green)
  }

  return (
    <div style={{ ...S.card, display:'flex', flexDirection:'column', gap:6 }} aria-label="Confirmarea buletinelor curate">
      <div style={{ display:'flex', flexWrap:'wrap', gap:10, alignItems:'center' }}>
        <b style={{ fontSize:13 }}>Ciorne pe tronsonul {tronson.cod}: {nrCiorne}</b>
        {!cur && nrCiorne > 0 && <span style={{ fontSize:12, color:G.muted }}>Se verifică ciornele…</span>}
        {rez && rez.contextComplet && <span style={{ fontSize:12, color: n ? G.green : G.muted }}>{n} curate (fără erori și fără avertismente)</span>}
        {rez && n > 0 && (
          <button style={{ ...S.btnP, background:G.green }} onClick={confirma} disabled={lucru || !!blocat} title={blocat || 'Confirmă, unul câte unul, buletinele fără erori și fără avertismente'}>
            {lucru ? 'Se confirmă…' : `✔ Confirmă buletinele curate (${n})`}
          </button>
        )}
        {rez && n > 0 && blocat && <span style={{ fontSize:12, color:G.muted }}>{blocat}</span>}
      </div>
      {cur?.eroare && <div style={{ fontSize:12, color:G.red }}>Ciornele nu s-au putut verifica: {cur.eroare}. Nimic nu se confirmă în lot.</div>}
      {rez && !rez.contextComplet && <div style={{ fontSize:12, color:G.red }}>Verificările nu s-au putut face complet: nimic nu se confirmă în lot (confirmarea din detaliu rămâne).</div>}
      {manuale.length > 0 && <div style={{ fontSize:12, color:G.muted }}>De confirmat din detaliu: {manuale.join(' · ')}.</div>}
      {mesaj && <Mesaj c={mesaj.c}>{mesaj.t}</Mesaj>}
    </div>
  )
}

// numărul de rânduri ale unui buletin confirmat (count exact, fără să le aducă)
function NrRanduri({ buletin }) {
  const [n, setN] = useState(null)
  useEffect(() => {
    if (buletin.stare === 'ciorna') return
    let viu = true
    supabase.from('sud_buletin_randuri').select('id', { count: 'exact', head: true }).eq('buletin_id', buletin.id)
      .then(({ count, error }) => { if (viu) setN(error ? 'eroare' : count) })
    return () => { viu = false }
  }, [buletin.id, buletin.stare])
  if (buletin.stare === 'ciorna') return <span style={{ color:G.muted }}>—</span>
  return n === null ? '…' : n === 'eroare' ? <span style={{ color:G.red }}>?</span> : n
}

function LinkPdf({ buletin }) {
  const [er, setEr] = useState(null)
  if (!buletin.fisier_path) return <span style={{ color:G.red }}>lipsă</span>
  const deschide = async () => {
    setEr(null)
    try { window.open(await urlSemnat(buletin.fisier_path, buletin.fisier_nume || `buletin_${buletin.metoda}_${buletin.numar}.pdf`), '_blank', 'noopener') }
    catch (e) { setEr(e.message) }
  }
  return <><button style={{ ...S.btnS, padding:'3px 8px', fontSize:12 }} onClick={deschide}>⬇ PDF</button>{er && <div style={{ color:G.red, fontSize:11 }}>{er}</div>}</>
}

// ── încărcarea ──────────────────────────────────────────────────────────
// Fluxul (02.12.2026, cererea lui Răzvan): alegi PDF-ul → „Citește antetul” (sau direct „Încarcă”) urcă PDF-ul și cere funcției edge
// izo-ndt-citeste (modul „imparte”) antetele / granițele. Un buletin = formularul de mai jos, cu garda metodă ↔ număr; mai multe buletine
// (de regulă PA-UT + PM în același PDF) = câte o fișă pe buletin, fiecare PDF-parte înregistrat separat, cu amprenta lui.
// Garda: metoda / numărul diferite de antet = blocaj (deblocare doar MP / owner, cu motiv); antet necitit = avertisment (bifa „am verificat”).
// Funcția edge nepublicată = încărcarea de până acum (fără gardă, p_citiri null) — ordinea livrării.
const MESAJ_RESTANTA = 'Rezultatul citirii antetului nu e salvat: apasă întâi „Reia salvarea” (nu se plătește din nou).'
const MESAJ_STOCARE = 'Salvările restante din acest browser nu s-au putut citi: o citire nouă a antetelor poate plăti din nou una deja făcută. Reîncearcă citirea sau confirmă explicit că pornești o citire nouă.'
const MESAJ_PIERDE_RESTANTA = 'Rezultatul citirii antetelor NU e salvat, iar browserul nu l-a putut păstra: dacă mergi mai departe fără «Reia salvarea», o citire nouă se plătește din nou. Continui?'
const MESAJ_PIERDE_IN_DRUM = 'O citire a antetelor (plătită) e în curs. Dacă pleci acum, răspunsul ei se poate pierde (browserul nu îl poate păstra) și o citire nouă se plătește din nou. Pleci oricum?'
// r6 P1-1: cheia unei cereri care poate costa nu s-a putut păstra în browser → nu pleacă fără „știu că pot plăti din nou”; închiderea întreabă
const MESAJ_TRIMITE_NEPASTRAT = 'Browserul nu poate păstra această cerere înainte de trimitere: dacă răspunsul se pierde sau închizi panoul, nu se mai poate afla dacă s-a plătit, iar o citire nouă a antetelor se plătește din nou. Știu că pot plăti din nou: trimit cererea?'
const MESAJ_NETRIMIS = 'Cererea nu a plecat: browserul nu o poate păstra (stocare plină sau blocată). Eliberează spațiu / permite stocarea și reîncearcă, sau confirmă că știi că poți plăti din nou.'
const MESAJ_PIERDE_CHEIE = 'Cererea de citire a antetelor (posibil plătită) nu e păstrată în acest browser: dacă închizi acum, nu se mai poate afla ce s-a plătit, iar o citire nouă se plătește din nou. Închizi oricum?'
const MESAJ_IN_LUCRU = 'Împărțirea anterioară e încă în lucru (sau poate fi încă în drum spre server): așteaptă câteva minute și apasă «Verifică din nou» (nu costă). Nu pornesc o cerere nouă: s-ar putea plăti de două ori.'
// r7 P1-2: o intrare a registrelor împărțirii pe care ecranul nu o recunoaște (formă veche / stricată) = nu se știe a cărui PDF e, nici dacă
// pe ea s-a plătit → nicio cheie NOUĂ până la renunțarea explicită a omului (reluarea pe o cheie existentă nu poate plăti din nou)
const MESAJ_NECUNOSCUT = 'Registru local necunoscut: în acest browser există cereri de citire a antetelor într-o formă pe care ecranul nu o recunoaște (poate una deja plătită). Nu pornesc o cerere nouă: apasă „Renunță la ele” dacă știi că poți plăti din nou.'
// r7 P1-1: preluarea automată a rezultatului `gata` s-a oprit — cheia sau rândul ei s-au schimbat după verificare
const MESAJ_PRELUARE_OPRITA = 'cererea anterioară s-a schimbat după verificare (alt tab / altă fereastră); nimic nu s-a trimis singur'
// cererile de împărțire în drum în ACEST tab, pe cheie (supraviețuiesc închiderii panoului): o cheie absentă pe server, cu o trimitere în drum,
// nu e „absentă cert” (trimiterea poate încă rezerva)
const CHEI_IN_DRUM = new Map()
const inDrumCheie = k => (CHEI_IN_DRUM.get(k) || 0) > 0
// starea cheilor din sud_impartiri (SELECT prin RLS, gratuit, fără funcția edge); excepția = eroare (L18: necunoscut, nu „absent”)
async function citesteStariImpartiri(intrari) {
  try {
    const { data, error } = await supabase.from('sud_impartiri').select(COLOANE_IMPARTIRI).in('cheie_idempotenta', intrari.map(x => x.cheie))
    return stariImpartiri({ data, error }, intrari)
  } catch (e) { return { eroare: e?.message || String(e), stari: null } }
}
const FISA_GOALA = p => ({ p, f: valoriDinPropunere(p), erori: {}, verificat: false, debl: { bifat: false, motiv: '' }, cuForteaza: false, rez: null, id: null, previz: null })
function IncarcarePanel({ proiectId, tronson, codTronson, poateDebloca = false, onInchide, onDeschide, onReincarca, onGarda }) {
  const [fisier, setFisier] = useState(null)
  const [sha, setSha] = useState(null)
  const [eroareFisier, setEroareFisier] = useState(null)
  const [dublura, setDublura] = useState(null)       // buletin existent cu aceeași amprentă (verificat înainte de urcare)
  const [f, setF] = useState({ metoda: '', numar: '', data: '', firma: '', forteazaMotiv: '' })
  const [cuForteaza, setCuForteaza] = useState(false)
  const [erori, setErori] = useState({})
  const [urcat, setUrcat] = useState(null)           // { path, sha } — fișierul deja urcat, refolosit la reîncercare (fereastra de o oră)
  const [rez, setRez] = useState(null)               // eroarea mapată a ultimei încercări
  const [lucru, setLucru] = useState(false)
  const [multi, setMulti] = useState(false)          // „PDF cu mai multe buletine” (bifat de om sau găsit de împărțire)
  const [imp, setImp] = useState(null)               // { sha, path, rez } — rezultatul citirii antetului / împărțirii pentru fișierul ales
  const [verificat, setVerificat] = useState(false)  // avertisment: „am verificat singur pe PDF”
  const [debl, setDebl] = useState({ bifat: false, motiv: '' })   // blocaj: deblocarea MP / owner
  const [fise, setFise] = useState([])               // mai multe buletine: o fișă pe propunere
  const [partiText, setPartiText] = useState('')
  const [eroareParti, setEroareParti] = useState(null)
  // { sha, cheie, stare, atinsa, path, ai, parti, creat_la, trimis_la, pastrata } — cheia cererii de împărțire, refolosită la reluare (L05); `path` =
  // fișierul urcat legat de cheie (serverul refuză aceeași cheie pe altă cale), `ai` = vreo trimitere pe cheie a cerut AI, `pastrata` = intrarea
  // „trimisa” a ultimei trimiteri e în browser. Copia durabilă: registrul „trimisa” din browser.
  // r8 P1: `stare` EXPLICITĂ — 'trimisa' = cel puțin o cerere a plecat cu ea (sau e preluată din registru / dintr-o salvare restantă);
  // 'alocata' = abia generată, nimic trimis: trăiește doar în citesteAntet, până la trimitere, și NU ajunge în panou (refuzul trimiterii /
  // orice blocaj o aruncă: nu a costat nimic). Excepția de reluare de la gărzi se aplică DOAR cheilor 'trimisa' (cheieTrimisa).
  const cerere = useRef(null)
  const cheieTrimisa = h => !!h && !!cerere.current && cerere.current.sha === h && cerere.current.stare === 'trimisa'
  const nepastrate = useRef(0)                       // cereri în drum a căror intrare „trimisa” browserul n-a putut-o scrie
  const cheiInchise = useRef(new Set())              // chei cu rezultat cert a căror intrare n-a putut fi ștearsă: nu se mai preiau în acest panou
  // reconcilierea cererii trimise anterior pe acest PDF (r6): { sha, tip: verific | in_lucru | gata | necunoscuta | absent | esuat | necitit,
  // cheie, rand, mesaj } — starea citită GRATUIT din sud_impartiri; nimic nu se repetă singur, în afară de preluarea `gata` (fără plată)
  const [recon, setReconS] = useState(null)
  const reconRef = useRef(null)
  const puneRecon = v => { reconRef.current = v; setReconS(v) }
  const [reconcilie, setReconcilie] = useState(null) // { sha, cheie, path } citite `gata`: rezultatul se preia DOAR pe această cheie (serverul: fără plată)
  // salvarea restantă (503 „rezultat_nesalvat”): { x: intrarea (cheie, sha, cale, datele reluării), pastrata: e și în browser } — SEPARAT de
  // rezultatul afișat (imp), ca niciun răspuns ulterior să n-o poată înlocui (review PR #1255 r2 P1); ref-ul = valoarea curentă pentru gărzi
  const [restanta, setRestantaS] = useState(null)
  const restantaRef = useRef(null)
  const puneRestanta = v => { restantaRef.current = v; setRestantaS(v) }
  const areRestanta = () => !!restantaRef.current && restantaRef.current.x.sha === sha
  // registrul din browser nu s-a putut citi pentru PDF-ul ales (L18: eroare ≠ „nimic restant”): { sha, mesaj, acceptata } — cât nu e acceptată
  // explicit de om („știu că pot plăti din nou”), nicio cheie NOUĂ nu pleacă pe această sursă (reluarea pe o cheie existentă nu costă)
  const [stocareEr, setStocareErS] = useState(null)
  const stocareErRef = useRef(null)
  const puneStocareEr = v => { stocareErRef.current = v; setStocareErS(v) }
  // r7 P1-2: intrările registrelor împărțirii nerecunoscute (cheile lor din stocare), la ultima recitire: { sha, chei } — blochează o cheie
  // NOUĂ; `necAcceptate` = cele la care omul a renunțat explicit în acest panou (și dacă ștergerea lor din browser n-a mers)
  const [necunoscute, setNecunoscuteS] = useState(null)
  const necunoscuteRef = useRef(null)
  const puneNecunoscute = v => { necunoscuteRef.current = v; setNecunoscuteS(v) }
  const necAcceptate = useRef(new Set())
  const blocheazaNecunoscute = h => !!necunoscuteRef.current && necunoscuteRef.current.sha === h && necunoscuteRef.current.chei.length > 0
  const shaRef = useRef(null)                        // amprenta PDF-ului ales, pentru ascultătorii de evenimente
  const inDrum = useRef(0)                           // cereri de împărțire (plătite) încă fără răspuns, pornite din acest panou
  const tok = useRef(0)
  // panoul închis / înlocuit de o încărcare nouă: răspunsurile vechi nu mai închid panoul nou și nu schimbă selecția (L24)
  useEffect(() => () => { tok.current++ }, [])

  // Ce s-ar pierde dacă panoul dispare acum (null = nimic): salvarea restantă pe care browserul n-a putut-o păstra; o cerere plătită încă în
  // drum a cărei cheie browserul n-a putut-o scrie înaintea trimiterii, sau al cărei răspuns n-ar avea unde ajunge (stocarea nescriibilă acum;
  // închiderea paginii). Citește doar ref-uri: aceeași funcție o folosește și garda părintelui (alt tronson / alt panou / alt tab) — review
  // PR #1255 r3 + r4 P1. Cu cheia păstrată („trimisa”), închiderea panoului nu pierde nimic: redeschis, starea ei se citește din sud_impartiri.
  // r6 P1-1: o cheie cu AI, deja trimisă, pe care browserul n-a putut-o păstra (omul a confirmat trimiterea) = se pierde la închidere → întreabă.
  const riscPierdere = ({ pagina = false } = {}) => {
    if (restantaRef.current && !restantaRef.current.pastrata) return MESAJ_PIERDE_RESTANTA
    if (inDrum.current > 0 && (pagina || nepastrate.current > 0 || !stocareScriibila(stocareLocala()))) return MESAJ_PIERDE_IN_DRUM
    const c = cerere.current
    if (c && c.stare === 'trimisa' && c.ai === true && c.atinsa === true && c.pastrata === false) return MESAJ_PIERDE_CHEIE
    return null
  }
  const poatePiardeRestanta = () => { const m = riscPierdere(); return !m || window.confirm(m) }
  useEffect(() => { if (!onGarda) return; onGarda(riscPierdere); return () => onGarda(null) }, [])

  // Recitește registrul din browser pentru PDF-ul h și preia o salvare restantă apărută între timp (răspuns întârziat al unui panou închis,
  // alt tab) → 'restanta' | 'eroare' (registrul nu s-a putut citi) | 'trimisa' | 'ok'. `ignora` = cheia tocmai salvată de «Reia salvarea»
  // (dacă ștergerea ei din browser a eșuat, intrarea veche nu mai blochează reluarea pe aceeași cheie).
  // 'trimisa' (review r4 P1): o cerere trimisă pe acest PDF, fără rezultat cert → cheia ei (cu calea și corpul ei) devine cheia panoului,
  // deci următoarea cerere APĂSATĂ de om pleacă pe ACEEAȘI cheie (r6: nimic nu se repetă singur); cheia deja ținută de panou rămâne dacă e și
  // ea în registru sau dacă e o cheie trimisă pe care browserul n-a putut-o păstra (altfel s-ar pierde din memorie).
  const sincronizeaza = (h, ignora = null) => {
    if (!h) return 'ok'
    const rs = restanteImpartire(stocareLocala(), { proiectId, tronsonId: tronson.id, sha: h })
    const rt = rs.eroare ? null : cereriTrimise(stocareLocala(), { proiectId, tronsonId: tronson.id, sha: h })
    const eroare = rs.eroare || rt.eroare
    if (eroare) {
      const v = stocareErRef.current
      puneStocareEr({ sha: h, mesaj: eroare, acceptata: !!(v && v.sha === h && v.acceptata) })
      return 'eroare'
    }
    if (stocareErRef.current) puneStocareEr(null)
    // r7 P1-2: intrările nerecunoscute (oricare PDF: forma lor nu spune a cui sunt) → blocaj pentru o cheie nouă, nu ignorare tăcută
    const nec = [...rs.necunoscute, ...rt.necunoscute].filter(k => !necAcceptate.current.has(k))
    const vn = necunoscuteRef.current
    if (nec.length) { if (!(vn && vn.sha === h && vn.chei.join('\n') === nec.join('\n'))) puneNecunoscute({ sha: h, chei: nec }) }
    else if (vn) puneNecunoscute(null)
    const intrari = rs.intrari.filter(x => x.cheie !== ignora)
    if (!intrari.length) {
      const trimise = rt.intrari.filter(x => !cheiInchise.current.has(x.cheie))
      if (!trimise.length) return 'ok'
      const c = cerere.current
      if (!(cheieTrimisa(h) && (trimise.some(x => x.cheie === c.cheie) || (c.atinsa && c.ai === true && c.pastrata === false)))) {
        const x = trimise[0]
        cerere.current = { sha: h, cheie: x.cheie, stare: 'trimisa', atinsa: true, path: x.path, ai: x.ai, parti: x.parti, creat_la: x.creat_la, trimis_la: x.trimis_la, pastrata: true }
        setUrcat({ path: x.path, sha: h })
      }
      return 'trimisa'
    }
    const cur = restantaRef.current
    // o restanță nepăstrată (doar în memorie) a aceluiași PDF rămâne: e tot o cheie plătită; cea păstrată se înlocuiește doar dacă a dispărut
    if (!cur || cur.x.sha !== h || (cur.pastrata && !intrari.some(x => x.cheie === cur.x.cheie))) {
      const x = intrari[0]
      puneRestanta({ x, pastrata: true })
      cerere.current = { sha: h, cheie: x.cheie, stare: 'trimisa', atinsa: true, path: x.path, ai: true, parti: null, creat_la: x.creat_la, trimis_la: null, pastrata: true }
      setUrcat({ path: x.path, sha: h })
    }
    return 'restanta'
  }
  const sincRef = useRef(sincronizeaza)
  sincRef.current = sincronizeaza
  // scrierile din alte taburi (evenimentul „storage”) și din acest tab (EVENIMENT_RESTANTE, scris și de un panou deja închis) → recitire
  useEffect(() => {
    const laSchimbare = e => {
      if (e.type === 'storage' && e.key != null && !e.key.startsWith(PREFIX_RESTANTA_IMPARTIRE) && !e.key.startsWith(PREFIX_CERERE_IMPARTIRE)) return
      if (shaRef.current) sincRef.current(shaRef.current)
    }
    window.addEventListener('storage', laSchimbare)
    window.addEventListener(EVENIMENT_RESTANTE, laSchimbare)
    return () => { window.removeEventListener('storage', laSchimbare); window.removeEventListener(EVENIMENT_RESTANTE, laSchimbare) }
  }, [])
  // „Știu că pot plăti din nou”: alegerea explicită a omului când registrul nu se poate citi (doar pentru PDF-ul ales)
  const acceptaStocare = () => {
    const v = stocareErRef.current
    if (!v || v.sha !== sha || lucru) return
    if (!window.confirm('Salvările restante din acest browser nu se pot citi, deci nu se știe dacă acest PDF are deja o citire a antetelor plătită și nesalvată. Pornești totuși o citire nouă (se poate plăti din nou)?')) return
    puneStocareEr({ ...v, acceptata: true })
    setRez(null)
  }
  // „Renunță la ele” (r7 P1-2): alegerea explicită a omului pentru intrările nerecunoscute — ies din browser (doar cele cu prefixele
  // împărțirii); cele care nu se pot șterge rămân acceptate în acest panou. Abia apoi o cheie nouă poate pleca.
  const renuntaNecunoscute = () => {
    const v = necunoscuteRef.current
    if (!v || v.sha !== sha || lucru) return
    if (!window.confirm(`Renunți la ${v.chei.length === 1 ? 'cererea nerecunoscută' : `cele ${v.chei.length} cereri nerecunoscute`} din acest browser? Dacă una dintre ele era deja plătită, o citire nouă a antetelor se plătește din nou.`)) return
    for (const k of v.chei) { stergeIntrareNecunoscuta(stocareLocala(), k); necAcceptate.current.add(k) }
    puneNecunoscute(null)
    setRez(null)
    sincronizeaza(sha)
  }

  // intrarea durabilă a unei chei ținute doar în memorie (forma registrului, pentru citirea stării și deciziile comune)
  const intrareDin = c => ({ cheie: c.cheie, proiect_id: proiectId, tronson_id: tronson.id, sha: c.sha, path: c.path, ai: c.ai === true,
    parti: c.parti ?? null, creat_la: c.creat_la || null, trimis_la: c.trimis_la || null })
  const scoateIntrarea = k => { if (!stergeCerereTrimisa(stocareLocala(), k)) cheiInchise.current.add(k) }
  // Reconcilierea GRATUITĂ a cererilor trimise anterior pe PDF-ul h (r6 P1-4): starea fiecărei chei se citește din sud_impartiri (SELECT, fără
  // funcția edge, fără cost). gata → rezultatul se preia pe aceeași cheie (serverul răspunde `gata` fără plată); rezervat → „în lucru,
  // așteaptă”; absent → NIMIC automat (omul apasă explicit: aceeași cheie, cel mult o plată); esuat → o împărțire nouă e permisă; citirea
  // picată = necunoscut = blocaj pentru o cheie nouă (L05 / L18). Rulează la alegerea fișierului și la «Verifică din nou».
  const reconciliaza = async (h, t) => {
    if (sincronizeaza(h) !== 'trimisa') { puneRecon(null); return }
    const rt = cereriTrimise(stocareLocala(), { proiectId, tronsonId: tronson.id, sha: h })
    if (rt.eroare) { puneRecon({ sha: h, tip: 'necitit', mesaj: rt.eroare }); return }
    const intrari = rt.intrari.filter(x => !cheiInchise.current.has(x.cheie))
    if (!intrari.length) { puneRecon(null); return }
    puneRecon({ sha: h, tip: 'verific', cheie: cerere.current?.cheie ?? null })
    const s = await citesteStariImpartiri(intrari)
    if (t !== tok.current) return
    if (s.eroare) { puneRecon({ sha: h, tip: 'necitit', cheie: cerere.current?.cheie ?? null, mesaj: s.eroare }); return }
    // fără AI pe cheie și fără rând: pe ea nu se putea plăti nimic → iese (cert), dacă nu e chiar acum în drum
    const ramase = []
    for (const x of intrari) {
      if (x.ai !== true && s.stari.get(x.cheie)?.stare === 'absent' && !inDrumCheie(x.cheie)) {
        scoateIntrarea(x.cheie)
        if (cerere.current && cerere.current.cheie === x.cheie) cerere.current = null
      } else ramase.push(x)
    }
    const d = decizieReconciliere(ramase, s.stari, { acum: Date.now() })
    if (!d) { puneRecon(null); return }
    const x = d.intrare
    if (!cheieTrimisa(h) || cerere.current.cheie !== x.cheie) {
      cerere.current = { sha: h, cheie: x.cheie, stare: 'trimisa', atinsa: true, path: x.path, ai: x.ai, parti: x.parti, creat_la: x.creat_la, trimis_la: x.trimis_la, pastrata: true }
      setUrcat({ path: x.path, sha: h })
    }
    puneRecon({ sha: h, tip: d.tip, cheie: x.cheie, rand: d.rand })
    // r7 P1-1: preluarea automată poartă cheia citită `gata` ÎN ACEASTĂ verificare (și sursa rândului), nu starea de mai târziu a panoului
    if (d.tip === 'gata') setReconcilie({ sha: h, cheie: x.cheie, path: d.rand.fisier_path })
  }

  const alege = async (file) => {
    if (!poatePiardeRestanta()) return
    const t = ++tok.current
    setFisier(null); setSha(null); setDublura(null); setRez(null); setEroareFisier(null); setCuForteaza(false)
    setImp(null); setFise([]); setVerificat(false); setDebl({ bifat: false, motiv: '' }); setPartiText(''); setEroareParti(null); cerere.current = null
    puneRestanta(null); puneStocareEr(null); puneNecunoscute(null); shaRef.current = null; puneRecon(null); setReconcilie(null)
    if (!file) return
    const e1 = valideazaFisier(file)
    if (e1) { setEroareFisier(e1); return }
    try {
      const octeti = await file.arrayBuffer()
      const e2 = valideazaFisier(file, new Uint8Array(octeti, 0, Math.min(5, octeti.byteLength)))
      if (e2) { if (t === tok.current) setEroareFisier(e2); return }
      if (file.name.length > 300) { if (t === tok.current) setEroareFisier('Numele fișierului are peste 300 de caractere: redenumește-l.'); return }
      const h = await sha256Hex(octeti)
      if (t !== tok.current) return
      setFisier(file); setSha(h); shaRef.current = h
      // o salvare restantă păstrată în browser pentru ACEST PDF (panoul închis / pagina reîncărcată): revine cu cheia și calea ei, ca
      // «Reia salvarea» să salveze rezultatul deja plătit și să reia cererea pe aceeași cheie și același fișier urcat (fără o nouă plată).
      // Registrul se recitește și înaintea FIECĂREI cereri și la fiecare scriere (răspuns întârziat, alt tab); eroarea de citire blochează.
      // O cerere TRIMISĂ pe acest PDF fără rezultat cert (panoul închis / pagina reîncărcată cât era în drum) se preia și se reconciliază
      // GRATUIT: starea cheii se citește din sud_impartiri (r6 P1-4: alegerea fișierului nu mai trimite nicio cerere care poate costa).
      // până la citirea stării: „se verifică”, butoanele de cerere blocate (gardaCerere)
      if (sincronizeaza(h) === 'trimisa') puneRecon({ sha: h, tip: 'verific', cheie: cerere.current?.cheie ?? null })
      // dublura pe amprentă, ÎNAINTE de orice urcare sau cost (§6 pct. 2); serverul o verifică oricum la înregistrare
      const { data, error } = await supabase.from('sud_buletine').select('id, tronson_id, metoda, numar, data_buletin, stare')
        .eq('proiect_id', proiectId).eq('fisier_sha256', h).neq('stare', 'anulat').limit(1)
      if (t !== tok.current) return
      if (error) setDublura({ eroare: error.message })
      else if (data?.length) setDublura(data[0])
      await reconciliaza(h, t)
    } catch (e) {
      if (t !== tok.current) return
      setEroareFisier(e?.message || String(e))
      // starea cererii anterioare a rămas nedovedită: necunoscut (L18), nu „nimic de reconciliat”
      if (reconRef.current?.tip === 'verific') puneRecon({ ...reconRef.current, tip: 'necitit', mesaj: e?.message || String(e) })
    }
  }

  // urcarea PDF-ului ales (o dată; refolosit în fereastra de o oră) → calea, sau null cu eroarea afișată
  const urcaSursa = async (t, nou = false) => {
    if (!nou && urcat && urcat.sha === sha) return urcat.path
    const path = caleFisier(proiectId, tronson.id, crypto.randomUUID())
    const up = await supabase.storage.from(BUCKET_NDT).upload(path, fisier, { contentType: 'application/pdf', upsert: false })
    if (t !== tok.current) return null
    if (up.error) { setRez({ tip: 'urcare', mesaj: `Fișierul nu s-a putut urca: ${up.error.message}` }); return null }
    setUrcat({ path, sha })
    return path
  }

  // citirea antetului / împărțirea (funcția edge): cheia cererii se păstrează după ORICE răspuns care poate urma unei plăți (L05, review
  // PR #1255 r1 P1); se șterge doar la rezultat cert „nimic consumat” pe ea (cheiaDupaRaspuns), sau explicit de om („împărțire nouă”)
  // Garda dinaintea ORICĂREI cereri (review PR #1255 r2 + r3 P1): (1) o salvare restantă cunoscută a acestui PDF → nimic, întâi «Reia
  // salvarea»; (2) registrul din browser se RECITEȘTE chiar acum (un răspuns întârziat al unui panou închis sau alt tab l-a putut scrie după
  // alegerea fișierului) și o restanță găsită e preluată; (3) registrul necitibil (L18) → o cheie NOUĂ nu pleacă până nu confirmă omul
  // (reluarea pe cheia deja trimisă nu poate plăti a doua oară). `reluata` = cheia salvată chiar acum de «Reia salvarea».
  // (4, r6) reconcilierea în curs sau o împărțire anterioară încă în lucru pe server → nicio cerere (se așteaptă, «Verifică din nou»).
  const gardaCerere = (reluata = null) => {
    if (areRestanta()) { setRez({ tip: 'garda', mesaj: MESAJ_RESTANTA }); return false }
    const rc = reconRef.current
    if (rc && rc.sha === sha && (rc.tip === 'verific' || rc.tip === 'in_lucru')) { setRez({ tip: 'garda', mesaj: MESAJ_IN_LUCRU }); return false }
    const s = sincronizeaza(sha, reluata)
    if (s === 'restanta') { setRez({ tip: 'garda', mesaj: MESAJ_RESTANTA }); return false }
    // r8 P1: „reluare” = DOAR o cheie trimisă; o cheie alocată (nimic trimis) e tot o cheie nouă și se oprește la blocajele de mai jos
    const cheieNoua = !cheieTrimisa(sha)
    if (s === 'eroare' && cheieNoua && !(stocareErRef.current && stocareErRef.current.sha === sha && stocareErRef.current.acceptata)) {
      setRez({ tip: 'garda', mesaj: MESAJ_STOCARE }); return false
    }
    // (5, r7 P1-2) registrul are intrări nerecunoscute → o cheie NOUĂ nu pleacă până la renunțarea explicită a omului
    if (cheieNoua && blocheazaNecunoscute(sha)) { setRez({ tip: 'garda', mesaj: MESAJ_NECUNOSCUT }); return false }
    return true
  }
  // `reconciliere` = repetarea unei cereri preluate din browser: corpul ei (ai, granițe), nu cel al butonului
  // `urcaNou` = „Pornește o împărțire nouă”: fișierul legat de cheia veche poate fi chiar cauza erorii (ex. nu mai e accesibil) → copie nouă
  // `verificata` (r7 P1-1) = preluarea AUTOMATĂ a rezultatului `gata`: { sha, cheie, path } citite `gata` în reconciliere. Cererea pleacă DOAR
  // pe acea cheie: gărzile pot înlocui cheia panoului (registrul recitit: alt tab a scos-o) → orice diferență = abandon, nimic trimis, nimic
  // urcat; chiar înaintea trimiterii rândul cheii se RECITEȘTE (gratuit) și trebuie să fie tot `gata`, pe aceeași sursă.
  const citesteAntet = async (t, { parti = null, precompleteaza = false, reluata = null, reconciliere = false, urcaNou = false, verificata = null } = {}) => {
    const aceeasiCheie = () => !verificata || (verificata.sha === sha && cheieTrimisa(sha)
      && cerere.current.cheie === verificata.cheie && cerere.current.path === verificata.path && cerere.current.ai === true)
    const opreste = () => { if (t === tok.current) { setRez({ tip: 'garda', mesaj: `Preluarea rezultatului s-a oprit: ${MESAJ_PRELUARE_OPRITA}.` }); puneRecon({ sha, tip: 'necitit', cheie: verificata.cheie, mesaj: MESAJ_PRELUARE_OPRITA }) } return null }
    if (!aceeasiCheie()) return opreste()
    if (!gardaCerere(reluata)) return null
    if (!aceeasiCheie()) return opreste()
    // cheia preluată (din browser / salvarea restantă) are fișierul ei urcat: nicio urcare nouă
    const legata = () => (cheieTrimisa(sha) && cerere.current.path ? cerere.current.path : null)
    const urcata = legata() || (verificata ? null : await urcaSursa(t, urcaNou))
    if (!urcata) return verificata ? opreste() : null
    // între urcare și cerere: încă o recitire (urcarea durează; un răspuns întârziat poate fi ajuns între timp)
    if (!gardaCerere(reluata)) return null
    if (!aceeasiCheie()) return opreste()
    if (verificata) {
      // rândul cheii recitit chiar acum: tot `gata`, aceeași cheie, aceeași sursă (proiect, tronson, cale, amprentă — stariImpartiri);
      // citirea picată / altă stare = abandon (L18: necunoscut ≠ gata)
      const s = await citesteStariImpartiri([intrareDin(cerere.current)])
      if (t !== tok.current) return null
      const r0 = s.eroare ? null : s.stari.get(verificata.cheie)
      if (!r0 || r0.stare !== 'gata' || !r0.rand || r0.rand.fisier_path !== verificata.path || r0.rand.fisier_sha256 !== verificata.sha
        || String(r0.rand.cheie_idempotenta).toLowerCase() !== String(verificata.cheie).toLowerCase()) return opreste()
      // în timpul recitirii registrul se poate fi schimbat din nou (eveniment din alt tab)
      if (!aceeasiCheie()) return opreste()
    }
    // calea se ia DUPĂ a doua recitire: dacă între timp s-a preluat o cerere trimisă, pleacă pe cheia ȘI pe fișierul ei
    const path = legata() || urcata
    // r8 P1: cheia panoului se refolosește DOAR dacă e trimisă; altfel una nouă, `alocata`, ținută LOCAL (nu în panou) până pleacă cererea
    const baza = cheieTrimisa(sha) ? cerere.current : { sha, cheie: crypto.randomUUID(), stare: 'alocata', atinsa: false, path, ai: false, parti: null }
    const cuAi = reconciliere ? baza.ai === true : (!parti || imp?.rez?.tip === 'ok')   // granițe date de om după o citire picată: fără o nouă citire plătită
    const partiTrimise = reconciliere ? baza.parti : parti
    const acum = new Date().toISOString()
    const cer = { ...baza, path, ai: baza.ai === true || cuAi, parti: partiTrimise, creat_la: baza.creat_la || acum, trimis_la: acum }
    // faza „trimisa” (review r4 P1): cheia + sursa + corpul + momentul ajung în browser ÎNAINTEA trimiterii. r6 P1-1: nescrisă / nerecitită =
    // o cerere care poate costa (cu AI) NU pleacă fără confirmarea explicită a omului („știu că pot plăti din nou”); refuz = nimic trimis.
    const intrare = cerereTrimisa({ cheie: cer.cheie, proiectId, tronsonId: tronson.id, sha, path, ai: cer.ai, parti: partiTrimise, creatLa: cer.creat_la, trimisLa: acum })
    const pastrata = !!intrare && scrieCerereTrimisa(stocareLocala(), intrare)
    // r8 P1: o cheie ALOCATĂ care nu pleacă se aruncă — și din browser (intrarea ei poate fi scrisă chiar dacă recitirea a picat), altfel ar
    // reapărea la recitire ca „cerere trimisă” și ar ocoli gărzile; dacă ștergerea nu merge, panoul n-o mai preia (cheiInchise)
    const aruncaAlocata = () => { if (cer.stare === 'alocata') scoateIntrarea(cer.cheie) }
    if (!pastrata && cuAi && !window.confirm(MESAJ_TRIMITE_NEPASTRAT)) { aruncaAlocata(); setRez({ tip: 'garda', mesaj: MESAJ_NETRIMIS }); return null }
    // r7 P1-1: ultima comparație, chiar înaintea trimiterii (de aici până la apel nu mai e niciun await): preluarea automată pleacă doar pe
    // cheia și fișierul verificate `gata`, cu corpul ei (AI pe cheie = rezultatul salvat, fără plată)
    if (verificata && (cer.stare !== 'trimisa' || cer.cheie !== verificata.cheie || path !== verificata.path || cer.ai !== true || !aceeasiCheie())) { aruncaAlocata(); return opreste() }
    // de aici cererea pleacă (fără niciun await până la apel): abia acum cheia devine `trimisa` și intră în panou
    cer.pastrata = pastrata
    cer.stare = 'trimisa'
    cerere.current = cer
    let r
    inDrum.current++
    if (!pastrata) nepastrate.current++
    CHEI_IN_DRUM.set(cer.cheie, (CHEI_IN_DRUM.get(cer.cheie) || 0) + 1)
    try {
      const { data, error } = await supabase.functions.invoke('izo-ndt-citeste', {
        body: { mod: 'imparte', fisier_path: path, sha256: sha, cerere: cer.cheie, ai: cuAi, ...(partiTrimise ? { parti: partiTrimise } : {}) },
      })
      r = mapeazaRaspunsImparte({ data, error, corp: error ? await corpEroareEdge(error) : null }, path, cer.cheie)
    } catch (e) {
      r = mapeazaRaspunsImparte({ error: { name: 'FunctionsFetchError', message: e?.message || String(e) } }, path, cer.cheie)
    } finally {
      inDrum.current--
      if (!pastrata) nepastrate.current--
      const n = (CHEI_IN_DRUM.get(cer.cheie) || 1) - 1
      if (n > 0) CHEI_IN_DRUM.set(cer.cheie, n); else CHEI_IN_DRUM.delete(cer.cheie)
    }
    // intrarea „trimisa” (decizia ÎNAINTEA verificării tokenului, deci și după închiderea panoului): r6 P1-2 — rezultatul `ok` NU o scoate
    // (iese la înregistrarea buletinelor sau la renunțarea omului); un răspuns care dovedește că trimiterea n-a consumat nimic se verifică pe
    // server (rândul cheii: absent la prima trimitere / eșuat = iese; citirea picată sau altă stare = rămâne, L18).
    let dec = decizieCerereTrimisa(cer, r)
    if (dec === 'verifica') {
      const s = await citesteStariImpartiri([intrareDin(cer)])
      dec = s.eroare ? 'pastreaza' : dupaVerificare(s.stari.get(cer.cheie)?.stare, { primaTrimitere: cer.atinsa !== true })
    }
    if (dec === 'sterge') scoateIntrarea(cer.cheie)
    const urmatoarea = dec === 'sterge' ? (cer.ai === true ? null : cheiaDupaRaspuns(cer, r)) : { ...cer, atinsa: true }
    // rezultatul plătit nesalvat: datele reluării ajung în browser ÎNAINTEA verificării tokenului, iar scrierea se anunță (EVENIMENT_RESTANTE):
    // un panou redeschis cât răspunsul era în drum o preia imediat, nu doar la alegerea fișierului (review r3 P1)
    let rest = null
    if (r.tip === 'nesalvat') {
      const x = restantaImpartire({ cheie: cer.cheie, proiectId, tronsonId: tronson.id, sha, path, reluare: r.reluare })
        || { v: 1, cheie: cer.cheie, sha, path, reluare: r.reluare }
      rest = { x, pastrata: scrieRestantaImpartire(stocareLocala(), x) }
      if (rest.pastrata) { try { window.dispatchEvent(new window.Event(EVENIMENT_RESTANTE)) } catch { /* anunțul e doar grăbire; garda recitește oricum */ } }
    }
    if (t !== tok.current) return null
    if (cerere.current === cer) cerere.current = urmatoarea
    // răspunsul serverului pe cheie înlocuiește starea de reconciliere afișată (mesajul lui e cel de mai jos)
    if (reconRef.current && reconRef.current.sha === sha) puneRecon(null)
    if (rest) puneRestanta(rest)
    setImp({ sha, path, rez: r })
    setVerificat(false); setDebl({ bifat: false, motiv: '' })
    if (r.tip === 'ok' && r.propuneri.length > 1) { setFise(r.propuneri.map(FISA_GOALA)); setMulti(true) }
    else setFise([])
    if (precompleteaza && r.tip === 'ok' && r.propuneri.length === 1) {
      const v = valoriDinPropunere(r.propuneri[0])
      setF(x => ({ ...x, metoda: x.metoda || v.metoda, numar: x.numar || v.numar, data: x.data || v.data }))
    }
    return { r, path }
  }

  const actiune = async (fn) => {
    if (!fisier || !sha || lucru) return
    const t = ++tok.current
    setLucru(true); setRez(null)
    try { await fn(t) } catch (e) { if (t === tok.current) setRez({ tip: 'eroare', mesaj: e?.message || String(e) }) } finally { if (t === tok.current) setLucru(false) }
  }
  const citeste = () => actiune(t => citesteAntet(t, { precompleteaza: !multi }))
  // preluarea rezultatului `gata` (r6): DOAR când rândul cheii a fost citit `gata` în sud_impartiri — funcția edge răspunde pe aceeași cheie
  // cu rezultatul salvat, fără apel AI și fără plafon (20270128a: rezervarea întoarce `gata`); corpul cererii = cel păstrat. Nicio altă stare
  // nu trimite singură nimic (r5 P1-4). Rulează după randare, cu starea nouă. r7 P1-1: cheia verificată `gata` merge ca PARAMETRU până la
  // trimitere (citesteAntet `verificata`); dacă între timp cheia panoului e alta, nimic nu pleacă.
  useEffect(() => {
    const v = reconcilie
    if (!v || v.sha !== sha || !fisier || lucru) return
    setReconcilie(null)
    const c = cerere.current, rc = reconRef.current
    if (!cheieTrimisa(sha) || !rc || rc.sha !== sha || rc.tip !== 'gata' || rc.cheie !== v.cheie || c.cheie !== v.cheie || c.ai !== true) {
      // cheia s-a schimbat înainte de preluare: mesajul „se preia” nu mai e adevărat → starea se reverifică la cererea omului (gratuit)
      if (rc && rc.sha === sha && rc.tip === 'gata') puneRecon({ sha, tip: 'necitit', cheie: v.cheie, mesaj: MESAJ_PRELUARE_OPRITA })
      return
    }
    actiune(t => citesteAntet(t, { precompleteaza: !multi, reconciliere: true, verificata: { sha: v.sha, cheie: v.cheie, path: v.path } }))
  }, [reconcilie, sha, fisier, lucru])
  // «Verifică din nou»: recitirea GRATUITĂ a stării (sud_impartiri), fără nicio cerere către funcția edge (în afară de preluarea `gata`)
  const verificaDinNou = () => actiune(t => reconciliaza(sha, t))
  // «Trimite din nou aceeași cerere» (rândul cheii absent pe server): apăsarea EXPLICITĂ a omului, pe aceeași cheie și cu corpul ei —
  // dacă prima trimitere n-a ajuns, se plătește o singură dată (L04: aceeași cheie nu plătește de două ori)
  const trimiteAceeasi = () => actiune(t => citesteAntet(t, { precompleteaza: !multi, reconciliere: true }))
  // „Pornește o împărțire nouă”: intenție NOUĂ a omului, avertizat că citirea antetelor se plătește din nou. r6 P1-3: cheile vechi ale PDF-ului
  // ies DOAR după ce starea lor e citită pe server: eșuat / absent cert (stergereLaImpartireNoua) — ies; gata neînregistrat sau rezervat vechi
  // (cost necunoscut) — doar cu renunțarea explicită a omului; rezervat proaspăt / absent care poate fi încă în drum / citirea picată (L18) —
  // NU: „Împărțirea anterioară e încă în lucru”, nimic șters, nimic trimis. Cu o salvare restantă NU (cheia ei ar dispărea).
  const imparteNou = () => actiune(async t => {
    if (areRestanta()) { setRez({ tip: 'garda', mesaj: MESAJ_RESTANTA }); return }
    const rt = cereriTrimise(stocareLocala(), { proiectId, tronsonId: tronson.id, sha })
    if (rt.eroare) { setRez({ tip: 'garda', mesaj: `Cererile anterioare din acest browser nu s-au putut citi (${rt.eroare}): nu pornesc o împărțire nouă (s-ar putea plăti de două ori).` }); return }
    // r7 P1-2: intrări nerecunoscute → nimic șters, nimic trimis, până la renunțarea explicită a omului
    const nec = [...(restanteImpartire(stocareLocala(), { proiectId, tronsonId: tronson.id, sha }).necunoscute || []), ...rt.necunoscute].filter(k => !necAcceptate.current.has(k))
    if (nec.length) { puneNecunoscute({ sha, chei: nec }); setRez({ tip: 'garda', mesaj: MESAJ_NECUNOSCUT }); return }
    const intrari = rt.intrari.slice()
    const c = cerere.current
    if (cheieTrimisa(sha) && !intrari.some(x => x.cheie === c.cheie)) intrari.push(intrareDin(c))
    if (intrari.length) {
      const s = await citesteStariImpartiri(intrari)
      if (t !== tok.current) return
      if (s.eroare) { setRez({ tip: 'garda', mesaj: `Starea împărțirii anterioare nu s-a putut verifica pe server (${s.eroare}): nu pornesc una nouă (s-ar putea plăti de două ori). Reîncearcă.` }); return }
      const acum = Date.now()
      const dec = intrari.map(x => ({ x, d: stergereLaImpartireNoua(x, s.stari.get(x.cheie), { acum, inDrum: inDrumCheie(x.cheie) }) }))
      if (dec.some(o => o.d === 'in_lucru' || o.d === 'poate_in_drum')) {
        setRez({ tip: 'garda', mesaj: MESAJ_IN_LUCRU })
        const o = dec.find(y => y.d === 'in_lucru')
        if (o) puneRecon({ sha, tip: 'in_lucru', cheie: o.x.cheie, rand: s.stari.get(o.x.cheie).rand })
        return
      }
      const mesaje = []
      if (dec.some(o => o.d === 'confirma_gata')) mesaje.push('Împărțirea anterioară a acestui PDF e gata (plătită), dar buletinele ei nu sunt înregistrate.')
      if (dec.some(o => o.d === 'confirma_necunoscuta')) mesaje.push('Împărțirea anterioară nu s-a încheiat pe server (costul ei e necunoscut).')
      if (mesaje.length && !window.confirm(`${mesaje.join(' ')} Renunți la ea și pornești una nouă? Citirea antetelor se plătește din nou.`)) return
      for (const o of dec) scoateIntrarea(o.x.cheie)
    }
    cerere.current = null; puneRecon(null)
    await citesteAntet(t, { precompleteaza: !multi, urcaNou: true })
  })
  // înregistrarea a reușit pentru toate buletinele rezultate din cererea panoului (r6, regula de ieșire a): cheia ei iese din browser
  const inchideCheiaInregistrata = () => {
    const c = cerere.current
    if (!cheieTrimisa(sha)) return
    scoateIntrarea(c.cheie)
    cerere.current = null
  }
  // „Reia salvarea” (rezultatul plătit nu s-a salvat): DOAR salvarea, cu aceeași cheie și datele primite (fn_sud_impartire_salveaza e
  // idempotentă), apoi cererea cu aceeași cheie → rezultatul salvat (gata), fără plată nouă. Salvarea restantă iese doar la un rezultat
  // dovedit (salvată / refuz cert); necunoscutul (rețea, 5xx, 42501) o păstrează (L05).
  const reiaSalvarea = () => actiune(async t => {
    const rs = restantaRef.current
    if (!rs || rs.x.sha !== sha) return
    if (!cheieTrimisa(sha) || cerere.current.cheie !== rs.x.cheie) cerere.current = { sha, cheie: rs.x.cheie, stare: 'trimisa', atinsa: true, path: rs.x.path, ai: true, parti: null }
    let m
    try { m = mapeazaReluareSalvare(await supabase.rpc('fn_sud_impartire_salveaza', rs.x.reluare)) }
    catch { m = mapeazaReluareSalvare({ error: { code: 'retea' } }) }
    if (m.tip !== 'necunoscut') stergeRestantaImpartire(stocareLocala(), rs.x.cheie)
    if (t !== tok.current) return
    if (m.tip === 'necunoscut') { setRez({ tip: 'necunoscut', mesaj: m.mesaj }); return }
    puneRestanta(null)
    if (m.tip === 'refuz') { setImp({ sha, path: rs.x.path, rez: { tip: 'esuata', mesaj: m.mesaj, cod: null, consum: 'posibil' } }); return }
    await citesteAntet(t, { precompleteaza: !multi, reluata: rs.x.cheie })
  })
  // „Renunță la el”: alegerea explicită a omului (ex. salvarea refuzată mereu); cheia rămâne, o împărțire nouă se plătește din nou
  const renuntaRestanta = () => {
    const rs = restantaRef.current
    if (!rs || lucru) return
    if (!window.confirm('Renunți la rezultatul nesalvat al citirii antetelor? O împărțire nouă se plătește din nou.')) return
    stergeRestantaImpartire(stocareLocala(), rs.x.cheie)
    puneRestanta(null)
    setImp({ sha: rs.x.sha, path: rs.x.path, rez: { tip: 'esuata', mesaj: 'Ai renunțat la rezultatul nesalvat.', cod: null, consum: 'posibil' } })
  }
  const imparteManual = () => {
    const p = parseazaParti(partiText, imp?.rez?.tip === 'ok' ? imp.rez.pagini : undefined)
    setEroareParti(p.eroare || null)
    if (p.parti) actiune(t => citesteAntet(t, { parti: p.parti }))
  }
  const rezImp = imp && imp.sha === sha ? imp.rez : null
  const restantaAici = restanta && restanta.x.sha === sha ? restanta : null
  const stocareAici = stocareEr && stocareEr.sha === sha ? stocareEr : null
  // butoanele care pornesc o cerere: dezactivate doar când cererea ar purta o cheie NOUĂ (reluarea pe cheia trimisă nu poate plăti din nou);
  // garda din cod (gardaCerere) e cea care decide, butonul doar o arată
  const necAici = necunoscute && necunoscute.sha === sha && necunoscute.chei.length ? necunoscute : null
  const cheieNouaBlocata = ((!!stocareAici && !stocareAici.acceptata) || !!necAici) && !cheieTrimisa(sha)
  const reconAici = recon && recon.sha === sha ? recon : null
  // starea serverului încă necitită sau împărțirea anterioară încă în lucru: nicio cerere (gardaCerere decide, butoanele doar o arată)
  const asteaptaServer = !!reconAici && (reconAici.tip === 'verific' || reconAici.tip === 'in_lucru')
  const blocatCerere = !!restantaAici || cheieNouaBlocata || asteaptaServer
  const titluBlocat = restantaAici ? MESAJ_RESTANTA : cheieNouaBlocata ? (stocareAici && !stocareAici.acceptata ? MESAJ_STOCARE : MESAJ_NECUNOSCUT) : asteaptaServer ? MESAJ_IN_LUCRU : undefined
  const unic = rezImp?.tip === 'ok' && rezImp.propuneri.length === 1 ? rezImp.propuneri[0] : null
  // garda formularului (un buletin): calculată din ce e scris acum; null = funcția nepublicată (încărcarea de până acum)
  const gardaUnic = rezImp && rezImp.tip !== 'nepublicat' ? gardaAntet(valideazaIncarcare({ ...f, cuForteaza }).valori, unic) : null

  const trimite = async () => {
    const v = valideazaIncarcare({ ...f, cuForteaza })
    setErori(v.erori); setRez(null)
    if (!v.ok || !fisier || !sha || lucru) return
    const t = ++tok.current
    setLucru(true)
    try {
      // 1. antetul: o singură citire pe fișier (reluarea refolosește rezultatul; „Citește din nou” o repetă la cerere)
      let r = rezImp, path = imp && imp.sha === sha ? imp.path : null
      if (!r) {
        const c = await citesteAntet(t)
        if (!c) return
        r = c.r; path = c.path
      }
      // citirea plătită nesalvată: întâi reluarea salvării (altfel garda ar lucra fără antetul deja plătit)
      if (r.tip === 'nesalvat') { setRez({ tip: 'garda', mesaj: 'Rezultatul citirii antetului nu e salvat: apasă întâi „Reia salvarea”.' }); return }
      // 2. mai multe buletine: se confirmă pe fișe, formularul nu se înregistrează
      if (r.tip === 'ok' && r.propuneri.length > 1) { setRez({ tip: 'impartit', mesaj: `PDF-ul are ${r.propuneri.length} buletine: confirmă fiecare fișă de mai jos.` }); return }
      // 3. garda (metodă / număr față de antet)
      const prop = r.tip === 'ok' ? r.propuneri[0] : null
      const garda = r.tip === 'nepublicat' ? null : gardaAntet(v.valori, prop)
      if (garda) {
        const ok = poateInregistra(garda, { poateDebloca, deblocat: debl.bifat, motiv: debl.motiv, verificat })
        if (!ok.ok) { setRez({ tip: 'garda', mesaj: ok.eroare }); return }
      }
      if (!path) { path = await urcaSursa(t); if (!path) return }
      const { data, error, status } = await supabase.rpc('fn_sud_buletin_incarca', {
        p_tronson: tronson.id, p_metoda: v.valori.metoda, p_numar: v.valori.numar, p_data: v.valori.data, p_firma: v.valori.firma,
        p_fisier_path: path, p_fisier_nume: fisier.name, p_sha256: sha,
        p_citiri: citiriGarda({ propunere: prop, garda, valori: v.valori, deblocare: debl, verificat, citire: r.tip === 'ok' ? r.citire : null }),
        p_forteaza_motiv: v.valori.forteazaMotiv,
      })
      if (t !== tok.current) return
      if (!error && data != null) { inchideCheiaInregistrata(); onDeschide(Number(data), tronson.id); return }
      const m = mapeazaEroareRpc(error || { message: 'răspuns gol' }, status)
      if (m.tip === 'necunoscut') {
        // L05: nu se știe dacă înregistrarea a trecut → se recitește din bază după amprentă, nu se reîncearcă orbește
        const rr = await supabase.from('sud_buletine').select('id, tronson_id').eq('proiect_id', proiectId).eq('fisier_sha256', sha).neq('stare', 'anulat').limit(1)
        if (t !== tok.current) return
        if (!rr.error && rr.data?.length) { inchideCheiaInregistrata(); onDeschide(rr.data[0].id, rr.data[0].tronson_id); return }
        m.mesaj += rr.error ? ' Nici recitirea nu a mers: verifică lista înainte să reîncerci.' : ' Buletinul nu apare în bază: poți reîncerca.'
      }
      // fișierul urcat a ieșit din fereastra înregistrării: rezultatul cheii (legat de cale) nu se mai poate folosi, dar cheia NU iese singură
      // (r6: doar înregistrarea sau renunțarea omului) → «Pornește o împărțire nouă» verifică starea ei și cere renunțarea explicită
      if (m.tip === 'fisier_expirat') {
        setUrcat(null)
        if (cheieTrimisa(sha)) {
          setImp({ sha, path, rez: { tip: 'eroare', mesaj: 'Fișierul urcat a depășit ora în care se poate înregistra: pornește o împărțire nouă.', cod: null, consum: 'posibil' } })
        } else setImp(null)
      }
      if (m.tip === 'buletin_dublura') setCuForteaza(true)
      setRez(m)
      onReincarca()
    } catch (e) {
      if (t === tok.current) setRez({ tip: 'eroare', mesaj: e?.message || String(e) })
    } finally {
      if (t === tok.current) setLucru(false)
    }
  }

  // ── fișele (mai multe buletine) ──
  const schimbaFisa = (i, o) => setFise(xs => xs.map((x, k) => (k === i ? { ...x, ...(typeof o === 'function' ? o(x) : o) } : x)))
  const inregistreazaFisa = async (i) => {
    const fisa = fise[i]
    if (!fisa || fisa.id || lucru) return
    const v = valideazaIncarcare({ ...fisa.f, cuForteaza: fisa.cuForteaza })
    schimbaFisa(i, { erori: v.erori, rez: null })
    if (!v.ok) return
    const garda = gardaAntet(v.valori, fisa.p)
    const ok = poateInregistra(garda, { poateDebloca, deblocat: fisa.debl.bifat, motiv: fisa.debl.motiv, verificat: fisa.verificat })
    if (!ok.ok) { schimbaFisa(i, { rez: { tip: 'garda', mesaj: ok.eroare } }); return }
    const t = tok.current
    setLucru(true)
    try {
      const { data, error, status } = await supabase.rpc('fn_sud_buletin_incarca', {
        p_tronson: tronson.id, p_metoda: v.valori.metoda, p_numar: v.valori.numar, p_data: v.valori.data, p_firma: v.valori.firma,
        p_fisier_path: fisa.p.fisier_path, p_fisier_nume: numeParte(fisier.name, fisa.p.pagini), p_sha256: fisa.p.sha256,
        p_citiri: citiriGarda({ propunere: fisa.p, garda, valori: v.valori, deblocare: fisa.debl, verificat: fisa.verificat, sursa: { sha256: sha, nume: fisier.name }, citire: rezImp?.citire ?? null }),
        p_forteaza_motiv: v.valori.forteazaMotiv,
      })
      if (t !== tok.current) return
      // toate fișele înregistrate (cu aceasta) = buletinele cererii sunt în bază → cheia ei iese din browser (r6, regula de ieșire a)
      const gataToate = () => { if (fise.every((x, k) => k === i || !!x.id)) inchideCheiaInregistrata() }
      if (!error && data != null) { schimbaFisa(i, { id: Number(data), rez: null }); gataToate(); onReincarca(); return }
      const m = mapeazaEroareRpc(error || { message: 'răspuns gol' }, status)
      if (m.tip === 'necunoscut') {
        const rr = await supabase.from('sud_buletine').select('id').eq('proiect_id', proiectId).eq('fisier_sha256', fisa.p.sha256).neq('stare', 'anulat').limit(1)
        if (t !== tok.current) return
        if (!rr.error && rr.data?.length) { schimbaFisa(i, { id: rr.data[0].id, rez: null }); gataToate(); onReincarca(); return }
        m.mesaj += rr.error ? ' Nici recitirea nu a mers: verifică lista înainte să reîncerci.' : ' Buletinul nu apare în bază: poți reîncerca.'
      }
      if (m.tip === 'fisier_expirat') m.mesaj = 'Partea împărțită a depășit ora în care se poate înregistra: alege din nou fișierul și împarte-l din nou.'
      schimbaFisa(i, x => ({ rez: m, cuForteaza: m.tip === 'buletin_dublura' ? true : x.cuForteaza }))
      onReincarca()
    } catch (e) {
      if (t === tok.current) schimbaFisa(i, { rez: { tip: 'eroare', mesaj: e?.message || String(e) } })
    } finally {
      if (t === tok.current) setLucru(false)
    }
  }
  const previzualizeaza = async (i) => {
    const fisa = fise[i]
    if (fisa.previz) { schimbaFisa(i, { previz: null }); return }
    try { const url = await urlSemnat(fisa.p.fisier_path); schimbaFisa(i, { previz: url }) } catch (e) { schimbaFisa(i, { rez: { tip: 'eroare', mesaj: e?.message || String(e) } }) }
  }

  const campIn = (val, setVal, k, eticheta, eroare, props = {}) => (
    <label style={{ display:'flex', flexDirection:'column', gap:4, fontSize:12, color:G.muted }}>
      {eticheta}
      <input style={S.input} value={val[k]} onChange={e => setVal(k, e.target.value)} {...props} />
      {eroare && <span style={{ color:G.red }}>{eroare}</span>}
    </label>
  )
  const camp = (k, eticheta, props = {}) => campIn(f, (kk, v) => setF(x => ({ ...x, [kk]: v })), k, eticheta, erori[k], props)
  const orfan = urcat && rez && rez.tip !== 'necunoscut' && rez.tip !== 'garda' && rez.tip !== 'impartit'
  const etichetaIncredere = { text: 'din textul PDF-ului', ai: 'citit cu AI — verifică pe previzualizare', scazuta: 'încredere scăzută — PDF-ul se contrazice', necitit: 'antet necitit' }
  // garda afișată (un buletin sau o fișă), cu deblocarea / bifa — funcție de randare, nu componentă (altfel câmpul motivului s-ar remonta la fiecare tastă)
  const panouGarda = (garda, d, sd, ver, sv) => {
    if (!garda || garda.nivel === 'ok') return garda?.mesaje?.length ? <Mesaj c={G.muted}>{garda.mesaje.join(' ')}</Mesaj> : null
    const c = garda.nivel === 'blocaj' ? G.red : G.yellow
    return (
      <div style={{ marginTop:8, padding:10, border:`1px solid ${c}66`, borderRadius:8 }}>
        <div style={{ fontSize:12, color:c, lineHeight:1.5 }}>{garda.nivel === 'blocaj' ? '⛔ ' : '⚠ '}{garda.mesaje.join(' ')}</div>
        {garda.nivel === 'avertisment' && (
          <label style={{ fontSize:12, color:G.text, display:'flex', gap:6, marginTop:6 }}>
            <input type="checkbox" checked={ver} onChange={e => sv(e.target.checked)} /> Am verificat singur pe PDF metoda și numărul.
          </label>
        )}
        {garda.nivel === 'blocaj' && (poateDebloca
          ? <div style={{ marginTop:6 }}>
              <label style={{ fontSize:12, color:G.text, display:'flex', gap:6 }}>
                <input type="checkbox" checked={d.bifat} onChange={e => sd({ ...d, bifat: e.target.checked })} /> Încarc oricum (managerul de proiect / owner), cu motiv:
              </label>
              {d.bifat && <input style={{ ...S.input, width:'100%', marginTop:4 }} aria-label="Motivul deblocării" maxLength={500} value={d.motiv} onChange={e => sd({ ...d, motiv: e.target.value })} />}
            </div>
          : <div style={{ fontSize:12, color:G.muted, marginTop:4 }}>Corectează metoda / numărul; doar managerul de proiect sau owner-ul pot încărca oricum.</div>)}
      </div>
    )
  }
  const unaInregistrata = fise.some(x => x.id)
  return (
    <div style={{ ...S.card, borderColor:G.purple + '88' }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:10 }}>
        <b>⬆ Buletin nou pe {tronson.cod}</b>
        <button style={S.btnS} onClick={() => { if (poatePiardeRestanta()) onInchide() }}>Închide</button>
      </div>
      <div style={{ display:'flex', flexWrap:'wrap', gap:12, alignItems:'flex-start' }}>
        <label style={{ display:'flex', flexDirection:'column', gap:4, fontSize:12, color:G.muted }}>
          PDF (max. 50 MB)
          <input type="file" accept="application/pdf,.pdf" onChange={e => alege(e.target.files?.[0] || null)} disabled={lucru} />
          {eroareFisier && <span style={{ color:G.red }}>{eroareFisier}</span>}
          {sha && <span title={sha}>amprentă {sha.slice(0, 12)}…</span>}
        </label>
        <label style={{ display:'flex', gap:6, fontSize:12, color:G.text, alignSelf:'center' }}>
          <input type="checkbox" checked={multi} disabled={lucru || unaInregistrata} onChange={e => setMulti(e.target.checked)} /> PDF cu mai multe buletine (ex. PA-UT + PM)
        </label>
        {!multi && <>
          <label style={{ display:'flex', flexDirection:'column', gap:4, fontSize:12, color:G.muted }}>
            Metoda
            <select style={S.input} value={f.metoda} onChange={e => setF(x => ({ ...x, metoda: e.target.value }))}>
              <option value="">alege…</option>
              {METODE.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
            {erori.metoda && <span style={{ color:G.red }}>{erori.metoda}</span>}
          </label>
          {camp('numar', 'Număr buletin', { maxLength: 60 })}
          {camp('data', 'Data buletinului (ZZ.LL.AAAA)', { placeholder: 'ZZ.LL.AAAA' })}
          {camp('firma', 'Laborator (informativ)', { maxLength: 200 })}
        </>}
      </div>
      {dublura && (dublura.eroare
        ? <Mesaj c={G.yellow}>Verificarea dublurii nu s-a putut face ({dublura.eroare}); serverul o face oricum la înregistrare.</Mesaj>
        : <Mesaj c={G.yellow}>Fișierul e deja încărcat: <a href="#" style={{ color:G.blue }} onClick={e => { e.preventDefault(); onDeschide(dublura.id, dublura.tronson_id) }}>buletinul {dublura.metoda} {dublura.numar} din {fmtData(dublura.data_buletin)} ({ETICHETA_STARE[dublura.stare]}){dublura.tronson_id !== tronson.id ? `, pe tronsonul ${codTronson(dublura.tronson_id)}` : ''}</a>. Nu e nevoie să-l încarci din nou.</Mesaj>)}
      {restantaAici && (
        <Mesaj c={G.yellow}>
          ⚠ Rezultat nesalvat: antetele au fost citite (și plătite), dar serverul nu a confirmat salvarea.{' '}
          {restantaAici.pastrata
            ? 'Datele sunt păstrate în acest browser.'
            : 'ATENȚIE: browserul nu le-a putut păstra: apasă «Reia salvarea» înainte să închizi panoul sau să alegi alt fișier.'}{' '}
          <button style={{ ...S.btnS, padding:'2px 8px', fontSize:12 }} onClick={reiaSalvarea} disabled={lucru}>{lucru ? 'Se salvează…' : 'Reia salvarea'}</button>{' '}
          <a href="#" style={{ color:G.muted, fontSize:12 }} onClick={e => { e.preventDefault(); renuntaRestanta() }}>Renunță la el</a>
        </Mesaj>
      )}
      {reconAici && !restantaAici && (() => {
        const btn = (et, fn) => <button style={{ ...S.btnS, padding:'2px 8px', fontSize:12 }} onClick={fn} disabled={lucru}>{et}</button>
        const nou = <a href="#" style={{ color:G.blue }} onClick={e => { e.preventDefault(); if (!lucru) imparteNou() }}>Pornește o împărțire nouă</a>
        const pornita = reconAici.rand?.creat_la ? ` (pornită ${fmtMoment(reconAici.rand.creat_la)})` : ''
        const t = reconAici.tip
        return (
          <Mesaj c={t === 'necitit' ? G.red : t === 'gata' || t === 'verific' ? G.muted : G.yellow}>
            {t === 'verific' && '↻ Pentru acest PDF există o citire a antetelor trimisă anterior: se verifică starea ei pe server (nu costă)…'}
            {t === 'in_lucru' && <>⏳ Împărțirea anterioară a acestui PDF e încă în lucru pe server{pornita}. Așteaptă, apoi {btn('Verifică din nou', verificaDinNou)} (nu costă). Nu se pornește nicio cerere nouă.</>}
            {t === 'gata' && '↻ Împărțirea anterioară a acestui PDF e gata pe server: rezultatul se preia pe aceeași cerere, fără plată.'}
            {t === 'necunoscuta' && <>⚠ Împărțirea anterioară nu s-a încheiat pe server{pornita}; costul ei e necunoscut și nu se repetă singură. {btn('Verifică din nou', verificaDinNou)} {nou} (se plătește din nou citirea antetelor).</>}
            {t === 'absent' && <>↻ Pentru acest PDF există o citire a antetelor trimisă anterior care nu apare pe server (n-a ajuns, sau e încă în drum). Nu se repetă singură: {btn('Trimite din nou aceeași cerere', trimiteAceeasi)} (dacă n-a ajuns, se plătește o singură dată) sau {btn('Verifică din nou', verificaDinNou)} (nu costă).</>}
            {t === 'esuat' && <>Împărțirea anterioară a acestui PDF s-a încheiat cu eroare{reconAici.rand?.eroare_cod ? ` (${reconAici.rand.eroare_cod})` : ''}. {nou} (se plătește din nou citirea antetelor).</>}
            {t === 'necitit' && <>⛔ Starea citirii anterioare a antetelor nu s-a putut verifica pe server ({reconAici.mesaj}): nu se poate porni o împărțire nouă până nu se verifică (o apăsare pe „Citește” trimite aceeași cerere). {btn('Verifică din nou', verificaDinNou)}</>}
          </Mesaj>
        )
      })()}
      {stocareAici && (
        <Mesaj c={stocareAici.acceptata ? G.yellow : G.red}>
          {stocareAici.acceptata
            ? `Salvările restante din acest browser nu se pot citi (${stocareAici.mesaj}); ai ales să pornești totuși o citire nouă a antetelor.`
            : <>⛔ Salvările restante din acest browser nu s-au putut citi ({stocareAici.mesaj}). Poate exista o citire a antetelor deja plătită și nesalvată pentru acest PDF: o citire nouă se poate plăti din nou.{' '}
                <button style={{ ...S.btnS, padding:'2px 8px', fontSize:12 }} onClick={() => { if (!lucru && sha) { setRez(null); sincronizeaza(sha) } }} disabled={lucru}>Reîncearcă citirea</button>{' '}
                <a href="#" style={{ color:G.muted, fontSize:12 }} onClick={e => { e.preventDefault(); acceptaStocare() }}>Știu că pot plăti din nou</a></>}
        </Mesaj>
      )}
      {necAici && (
        <Mesaj c={G.red}>
          ⛔ {MESAJ_NECUNOSCUT} ({necAici.chei.length === 1 ? 'o intrare' : `${necAici.chei.length} intrări`}){' '}
          <button style={{ ...S.btnS, padding:'2px 8px', fontSize:12 }} onClick={() => { if (!lucru && sha) { setRez(null); sincronizeaza(sha) } }} disabled={lucru}>Reîncearcă citirea</button>{' '}
          <a href="#" style={{ color:G.muted, fontSize:12 }} onClick={e => { e.preventDefault(); renuntaNecunoscute() }}>Renunță la ele</a>
        </Mesaj>
      )}
      {rezImp && rezImp.tip !== 'ok' && rezImp.tip !== 'nepublicat' && rezImp.tip !== 'nesalvat' && (
        <Mesaj c={G.yellow}>Antetul nu s-a putut citi: {rezImp.mesaj}{!restantaAici && (['in_curs', 'necunoscuta', 'esuata'].includes(rezImp.tip)
          // cheia păstrată (și în browser) cu o eroare care se repetă pe ea (ex. fișierul urcat nu mai e accesibil): ieșirea e tot a omului
          || (['eroare', 'invalid'].includes(rezImp.tip) && cheieTrimisa(sha))) && <> <a href="#" style={{ color:G.blue }} onClick={e => { e.preventDefault(); if (!lucru) imparteNou() }}>Pornește o împărțire nouă</a> (se plătește din nou citirea antetelor).</>}</Mesaj>
      )}
      {rezImp?.tip === 'ok' && unic && !multi && (
        <Mesaj c={G.muted}>Antet: {unic.metoda_citita || '?'} {unic.numar_citit || '?'}{unic.data_citita ? ` din ${fmtData(unic.data_citita)}` : ''} ({etichetaIncredere[unic.incredere]}){unic.motive.length ? ` · ${descrieMotiveImparte(unic.motive).join('; ')}` : ''}.</Mesaj>
      )}
      {!multi && panouGarda(gardaUnic, debl, setDebl, verificat, setVerificat)}
      {!multi && cuForteaza && (
        <div style={{ marginTop:10, padding:10, border:`1px solid ${G.orange}66`, borderRadius:8 }}>
          <div style={{ fontSize:12, color:G.orange, marginBottom:6 }}>E alt laborator, cu același număr și aceeași dată? Poți încărca oricum, cu motiv (se înregistrează).</div>
          {camp('forteazaMotiv', 'Motivul (obligatoriu)', { maxLength: 500 })}
        </div>
      )}
      {rez && (
        <Mesaj c={rez.tip === 'necunoscut' || rez.tip === 'impartit' ? G.yellow : G.red}>
          {rez.mesaj}
          {(rez.tip === 'fisier_dublura' || rez.tip === 'buletin_dublura') && rez.id && <> <a href="#" style={{ color:G.blue }} onClick={e => { e.preventDefault(); onDeschide(rez.id, rez.tip === 'buletin_dublura' ? tronson.id : null) }}>Deschide buletinul #{rez.id}</a></>}
        </Mesaj>
      )}
      {orfan && rez.tip !== 'buletin_dublura' && <Mesaj c={G.muted}>Fișierul urcat rămâne în arhivă neînregistrat și se curăță automat (nu se poate șterge în primele 2 ore).</Mesaj>}
      {!multi && (
        <div style={{ display:'flex', gap:8, marginTop:12, flexWrap:'wrap' }}>
          <button style={S.btnS} onClick={citeste} disabled={lucru || !fisier || !sha || blocatCerere} title={titluBlocat}>{rezImp || restantaAici ? '🔍 Citește din nou antetul' : '🔍 Citește antetul'}</button>
          <button style={S.btnP} onClick={trimite} disabled={lucru || !fisier || !sha}>{lucru ? 'Se încarcă…' : cuForteaza ? 'Încarcă oricum' : 'Încarcă'}</button>
          <span style={{ fontSize:12, color:G.muted, alignSelf:'center' }}>După încărcare buletinul e ciornă: citești rândurile (AI sau manual) și confirmi.</span>
        </div>
      )}
      {multi && (
        <div style={{ marginTop:12 }}>
          {!fise.length && (
            <div style={{ display:'flex', gap:8, flexWrap:'wrap', alignItems:'center' }}>
              <button style={S.btnP} onClick={citeste} disabled={lucru || !fisier || !sha || blocatCerere} title={titluBlocat}>{lucru ? 'Se împarte…' : '✂ Împarte PDF-ul pe buletine'}</button>
              {rezImp?.tip === 'ok' && rezImp.propuneri.length === 1 && <span style={{ fontSize:12, color:G.yellow }}>S-a găsit un singur buletin în PDF. Dacă sunt mai multe, scrie paginile fiecăruia mai jos; altfel debifează „mai multe buletine”.</span>}
              {rezImp?.tip === 'nepublicat' && <span style={{ fontSize:12, color:G.yellow }}>Împărțirea nu e încă publicată pe server: încarcă buletinele ca fișiere separate.</span>}
            </div>
          )}
          {fise.length > 0 && <div style={{ fontSize:12, color:G.muted, marginBottom:8 }}>{fise.length} buletine găsite în PDF ({rezImp?.citire === 'ai' ? 'antete citite cu AI' : rezImp?.citire === 'text' ? 'antete din textul PDF-ului' : 'antete necitite'}). Verifică fiecare pe previzualizare, corectează dacă e cazul și înregistrează-l.</div>}
          {fise.map((x, i) => {
            const vf = valideazaIncarcare({ ...x.f, cuForteaza: x.cuForteaza })
            const gf = gardaAntet(vf.valori, x.p)
            const setCamp = (k, v) => schimbaFisa(i, y => ({ f: { ...y.f, [k]: v } }))
            const pg = x.p.pagini.length > 1 ? `paginile ${x.p.pagini[0]}–${x.p.pagini[x.p.pagini.length - 1]}` : `pagina ${x.p.pagini[0]}`
            return (
              <div key={x.p.fisier_path} style={{ border:`1px solid ${x.id ? G.green + '88' : G.border}`, borderRadius:8, padding:10, marginBottom:8 }} data-fisa={i + 1}>
                <div style={{ display:'flex', justifyContent:'space-between', gap:8, flexWrap:'wrap', fontSize:13 }}>
                  <b>Buletinul {i + 1}: {pg}</b>
                  <span style={{ fontSize:12, color:G.muted }}>Antet: {x.p.metoda_citita || '?'} {x.p.numar_citit || '?'}{x.p.data_citita ? ` din ${fmtData(x.p.data_citita)}` : ''} ({etichetaIncredere[x.p.incredere]})</span>
                </div>
                {x.p.motive.length > 0 && <Mesaj c={G.yellow}>De verificat: {descrieMotiveImparte(x.p.motive).join('; ')}.</Mesaj>}
                {x.id
                  ? <Mesaj c={G.green}>Înregistrat ca ciornă. <a href="#" style={{ color:G.blue }} onClick={e => { e.preventDefault(); onDeschide(x.id, tronson.id) }}>Deschide buletinul #{x.id}</a></Mesaj>
                  : <>
                      <div style={{ display:'flex', flexWrap:'wrap', gap:12, alignItems:'flex-start', marginTop:6 }}>
                        <label style={{ display:'flex', flexDirection:'column', gap:4, fontSize:12, color:G.muted }}>
                          Metoda
                          <select style={S.input} value={x.f.metoda} aria-label={`Metoda buletinului ${i + 1}`} onChange={e => setCamp('metoda', e.target.value)}>
                            <option value="">alege…</option>
                            {METODE.map(m => <option key={m} value={m}>{m}</option>)}
                          </select>
                          {x.erori.metoda && <span style={{ color:G.red }}>{x.erori.metoda}</span>}
                        </label>
                        {campIn(x.f, setCamp, 'numar', 'Număr buletin', x.erori.numar, { maxLength: 60, 'aria-label': `Numărul buletinului ${i + 1}` })}
                        {campIn(x.f, setCamp, 'data', 'Data (ZZ.LL.AAAA)', x.erori.data, { placeholder: 'ZZ.LL.AAAA', 'aria-label': `Data buletinului ${i + 1}` })}
                        {campIn(x.f, setCamp, 'firma', 'Laborator (informativ)', x.erori.firma, { maxLength: 200 })}
                      </div>
                      {panouGarda(gf, x.debl, d => schimbaFisa(i, { debl: d }), x.verificat, v => schimbaFisa(i, { verificat: v }))}
                      {x.cuForteaza && (
                        <div style={{ marginTop:8 }}>
                          <div style={{ fontSize:12, color:G.orange, marginBottom:4 }}>E alt laborator, cu același număr și aceeași dată? Poți încărca oricum, cu motiv.</div>
                          {campIn(x.f, setCamp, 'forteazaMotiv', 'Motivul (obligatoriu)', x.erori.forteazaMotiv, { maxLength: 500 })}
                        </div>
                      )}
                      {x.rez && <Mesaj c={x.rez.tip === 'necunoscut' ? G.yellow : G.red}>{x.rez.mesaj}{(x.rez.tip === 'fisier_dublura' || x.rez.tip === 'buletin_dublura') && x.rez.id && <> <a href="#" style={{ color:G.blue }} onClick={e => { e.preventDefault(); onDeschide(x.rez.id, x.rez.tip === 'buletin_dublura' ? tronson.id : null) }}>Deschide buletinul #{x.rez.id}</a></>}</Mesaj>}
                      <div style={{ display:'flex', gap:8, marginTop:8 }}>
                        <button style={S.btnS} onClick={() => previzualizeaza(i)}>{x.previz ? 'Ascunde PDF-ul' : '👁 Previzualizare'}</button>
                        <button style={S.btnP} onClick={() => inregistreazaFisa(i)} disabled={lucru}>{x.cuForteaza ? 'Înregistrează oricum' : `Înregistrează buletinul ${i + 1}`}</button>
                      </div>
                    </>}
                {x.previz && <iframe title={`Previzualizare buletin ${i + 1}`} src={x.previz} style={{ width:'100%', height:420, border:`1px solid ${G.border}`, borderRadius:6, marginTop:8, background:'#fff' }} />}
              </div>
            )
          })}
          {rezImp && rezImp.tip !== 'nepublicat' && !unaInregistrata && (
            <div style={{ display:'flex', gap:8, alignItems:'flex-end', flexWrap:'wrap', marginTop:6 }}>
              <label style={{ display:'flex', flexDirection:'column', gap:4, fontSize:12, color:G.muted }}>
                Granițele greșite? Paginile fiecărui buletin
                <input style={S.input} aria-label="Paginile fiecărui buletin" placeholder="ex. 1-3, 4-6" value={partiText} onChange={e => setPartiText(e.target.value)} />
                {eroareParti && <span style={{ color:G.red }}>{eroareParti}</span>}
              </label>
              <button style={S.btnS} onClick={imparteManual} disabled={lucru || !partiText.trim() || blocatCerere}>Împarte pe aceste pagini</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── detaliul unui buletin: PDF alături + rânduri (confirmare sau citire) ─
// poateConfirma = dreptul buletinelor (owner / MP / responsabilul CTC: confirmarea ciornei, citirea AI); poateScrie = anularea (owner / MP)
function BuletinDetaliu({ buletin, tronson, poateScrie, poateConfirma = poateScrie, buletineTronson, eliminate, numeOm, onNesalvat, onInchide, onSchimbat, citireLocalaMemorie = null }) {
  const [url, setUrl] = useState(null)
  const [eroareUrl, setEroareUrl] = useState(null)
  const [motivAnulare, setMotivAnulare] = useState('')
  const [lucru, setLucru] = useState(false)
  const [mesaj, setMesaj] = useState(null)
  // citirea locală din dosar (import în masă, CTC S2): păstrată la buletin (sud_buletine.citiri) sau, pentru o ciornă încărcată fără ea,
  // ținută în memorie de import. Se citește ÎNAINTEA montării confirmării (rândurile se precompletează o singură dată, la deschidere).
  const areConfirmare = buletin.stare === 'ciorna' && poateConfirma
  // `faraPrecompletare`: există deja o citire AI a buletinului (pe server, în orice stare, sau o cerere păstrată în browser) ori ea nu s-a
  // putut verifica → rândurile locale NU se pun automat (ar ascunde citirea AI, iar „Citește cu AI” ar porni o cerere nouă; Jakarinos r1 P1);
  // încărcătorul existent al confirmării restaurează citirea AI, iar citirea locală rămâne disponibilă la cerere.
  const [loc, setLoc] = useState({ gata: !areConfirmare, citire: null, dinServer: false, eroare: null, faraPrecompletare: null })
  useEffect(() => {
    if (!areConfirmare) return
    let viu = true
    const pastrate = cereriNdtPastrate(stocareLocala(), buletin.id)
    Promise.all([
      supabase.from('sud_buletine').select('citiri').eq('id', buletin.id).maybeSingle(),
      supabase.from('sud_citiri').select('id').eq('buletin_id', buletin.id).limit(1),
    ]).then(([b, c]) => {
      if (!viu) return
      // aceleași funcții ca „Confirmă buletinele curate” (izoNdtConfirmaToate.js, L19)
      const faraPrecompletare = motivFaraPrecompletare({ eroareCitiriAi: c.error ? String(c.error.message) : null, nrCitiriAi: c.data?.length || 0, pastrate })
      const l = citireLocalaInitiala({ buletin, citiri: b.data?.citiri, eroare: b.error ? String(b.error.message) : null, memorie: citireLocalaMemorie })
      setLoc({ gata: true, ...l, faraPrecompletare })
    }, e => { if (viu) setLoc({ gata: true, citire: null, dinServer: false, faraPrecompletare: 'eroare la citire', eroare: e?.message || String(e) }) })
    return () => { viu = false }
  }, [buletin.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let viu = true
    setUrl(null); setEroareUrl(null)
    if (buletin.fisier_path) urlSemnat(buletin.fisier_path).then(u => viu && setUrl(u), e => viu && setEroareUrl(e.message))
    return () => { viu = false }
  }, [buletin.id, buletin.fisier_path])

  const anuleaza = async () => {
    if (motivAnulare.trim().length < 3 || lucru) { setMesaj({ c: G.red, t: 'Motivul anulării e obligatoriu (cel puțin 3 caractere).' }); return }
    setLucru(true); setMesaj(null)
    const { error, status } = await supabase.rpc('fn_sud_buletin_anuleaza', { p_id: buletin.id, p_motiv: motivAnulare.trim() })
    setLucru(false)
    if (!error) { onSchimbat(`Buletinul ${buletin.metoda} ${buletin.numar} a fost anulat.`); return }
    const m = mapeazaEroareRpc(error, status)
    setMesaj({ c: m.tip === 'necunoscut' ? G.yellow : G.red, t: m.mesaj })
    onSchimbat()
  }

  return (
    <div style={{ ...S.card, borderColor: (CULOARE_STARE[buletin.stare] || G.border) + '88' }}>
      <div style={{ display:'flex', flexWrap:'wrap', justifyContent:'space-between', gap:8, alignItems:'center', marginBottom:10 }}>
        <div>
          <b>{buletin.metoda} {buletin.numar}</b> din {fmtData(buletin.data_buletin)} · <Badge c={CULOARE_STARE[buletin.stare]}>{ETICHETA_STARE[buletin.stare]}</Badge>
          {buletin.firma_citita && <span style={{ color:G.muted, fontSize:12 }}> · {buletin.firma_citita}</span>}
          <div style={{ color:G.muted, fontSize:12 }}>Încărcat de {numeOm(buletin.incarcat_de)}, {fmtMoment(buletin.incarcat_la)}{buletin.fortat_motiv && <span style={{ color:G.orange }}> · forțat: {buletin.fortat_motiv}</span>}</div>
        </div>
        <button style={S.btnS} onClick={onInchide}>Închide</button>
      </div>
      <div style={{ display:'flex', flexWrap:'wrap', gap:12, alignItems:'flex-start' }}>
        <div style={{ flex:'1 1 420px', minWidth:320 }}>
          {eroareUrl ? <div style={{ color:G.red, fontSize:12 }}>PDF-ul nu s-a putut deschide: {eroareUrl}</div>
            : url ? <iframe title={`PDF ${buletin.numar}`} src={url} style={{ width:'100%', height:'78vh', border:`1px solid ${G.border}`, borderRadius:8, background:'#fff' }} />
            : <div style={{ color:G.muted, fontSize:12 }}>Se deschide PDF-ul…</div>}
        </div>
        <div style={{ flex:'1 1 520px', minWidth:360 }}>
          {loc.eroare && <Mesaj c={G.red}>{loc.eroare}</Mesaj>}
          {areConfirmare
            ? (loc.gata
              ? <Confirmare key={buletin.id} buletin={buletin} tronson={tronson} buletineTronson={buletineTronson} eliminate={eliminate} onSchimbat={onSchimbat} onNesalvat={onNesalvat}
                  citireLocala={loc.citire} citireLocalaPeServer={loc.dinServer} faraPrecompletare={loc.faraPrecompletare} />
              : <div style={{ fontSize:12, color:G.muted }}>Se încarcă ciorna…</div>)
            : <RanduriConfirmate buletin={buletin} />}
          {buletin.stare === 'ciorna' && !poateConfirma && <Mesaj c={G.muted}>Ciornă: rândurile le confirmă managerul de proiect sau responsabilul CTC.</Mesaj>}
          {poateScrie && buletin.stare !== 'anulat' && (
            <div style={{ marginTop:14, paddingTop:10, borderTop:`1px solid ${G.border2}`, display:'flex', gap:8, flexWrap:'wrap', alignItems:'center' }}>
              <input style={{ ...S.input, flex:'1 1 240px' }} placeholder="Motivul anulării (corectura = anulare + reîncărcare)" value={motivAnulare} onChange={e => setMotivAnulare(e.target.value)} maxLength={500} />
              <button style={S.btnR} onClick={anuleaza} disabled={lucru}>Anulează buletinul</button>
            </div>
          )}
          {mesaj && <Mesaj c={mesaj.c}>{mesaj.t}</Mesaj>}
        </div>
      </div>
    </div>
  )
}

function RanduriConfirmate({ buletin }) {
  const [randuri, setRanduri] = useState(null)
  const [eroare, setEroare] = useState(null)
  useEffect(() => {
    let g = true
    const viu = () => { if (!g) throw new Error('citire anulată') }
    setRanduri(null); setEroare(null)
    if (buletin.stare === 'ciorna') return
    tot(() => supabase.from('sud_buletin_randuri').select('id, ordine, cod_raw, stare_cod, motiv_cod, cheie, refacuta, remediere, rezultat, data_inspectie, ind_start, ind_end, ind_lungime, ind_inaltime, ind_adancime, observatii').eq('buletin_id', buletin.id), viu)
      .then(r => g && setRanduri(r.sort((a, b) => a.ordine - b.ordine)), e => g && setEroare(e?.message || String(e)))
    return () => { g = false }
  }, [buletin.id, buletin.stare])
  if (buletin.stare === 'ciorna') return <div style={{ fontSize:12, color:G.muted }}>Ciornă fără rânduri confirmate.</div>
  if (eroare) return <div style={{ color:G.red, fontSize:12 }}>Rândurile nu s-au putut citi: {eroare}</div>
  if (!randuri) return <div style={{ fontSize:12, color:G.muted }}>Se încarcă rândurile…</div>
  return (
    <div style={{ overflow:'auto', maxHeight:'70vh' }}>
      <table style={{ width:'100%', borderCollapse:'collapse' }}>
        <thead><tr>{['#', 'Cod din buletin', 'Sudura ERP', 'Rezultat', 'Data', 'Indicații (mm)', 'Observații'].map(h => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
        <tbody>{randuri.map(r => (
          <tr key={r.id}>
            <td style={S.td}>{r.ordine}</td>
            <td style={S.td}>{r.cod_raw}</td>
            <td style={S.td}>{r.stare_cod === 'ok' ? <>{afisareCodSudura(r.cheie)}{r.refacuta && <Badge c={G.blue}>{etichetaRemediere(r.remediere) || 'R'}</Badge>}</> : <Badge c={G.yellow}>nepotrivit · {r.motiv_cod}</Badge>}</td>
            <td style={S.td}><Badge c={r.rezultat === 'acceptat' ? G.green : G.red}>{r.rezultat}</Badge></td>
            <td style={S.td}>{fmtData(r.data_inspectie)}</td>
            <td style={S.td}>{[r.ind_start, r.ind_end, r.ind_lungime, r.ind_inaltime, r.ind_adancime].some(x => x != null) ? [r.ind_start, r.ind_end, r.ind_lungime, r.ind_inaltime, r.ind_adancime].map(x => x ?? '—').join(' / ') : ''}</td>
            <td style={S.td}>{r.observatii}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

// ── confirmarea: citire AI / manuală, verificări, alegeri, confirmare ───
function Confirmare({ buletin, tronson, buletineTronson, eliminate, onSchimbat, onNesalvat, citireLocala = null, citireLocalaPeServer = false, faraPrecompletare = null }) {
  // citirea locală din dosar (CTC S2): „local_sigur” = rândurile se precompletează la deschidere (marcate „L”); „ai_necesar” = doar la cerere,
  // cu avertismentele ei. Precompletarea e o singură dată, la montare, înaintea citirilor AI salvate (care nu suprascriu un tabel cu rânduri).
  const loc = citireLocala && !citireLocala.eroare ? citireLocala : null
  const [init] = useState(() => precompletareLocala(loc, { faraPrecompletare, peServer: citireLocalaPeServer }))
  const [randuri, setRanduri] = useState(() => init?.randuri || [])
  const [citire, setCitire] = useState(() => init?.citire || null)          // prima citire AI (normalizată) sau citirea locală (_locala)
  const [citire2, setCitire2] = useState(null)        // a doua citire, în comparația deschisă
  const [citire2Aplicata, setCitire2Aplicata] = useState(null)   // a doua citire din care s-au aplicat alegerile (semnalele ei rămân, L12)
  const [comparatie, setComparatie] = useState(null)  // comparaCitiri(prima, a doua)
  const [alegeri, setAlegeri] = useState({})
  const [ctx, setCtx] = useState({ coduriPachete: null, arhiva: null, eroare: null, gata: false })
  const [lipire, setLipire] = useState(null)          // textul lipit (null = panoul închis)
  const [mesaj, setMesaj] = useState(null)
  const [dataCompleta, setDataCompleta] = useState(null) // null = panoul închis
  const [lucru, setLucru] = useState(null)            // 'citire' | 'citire2' | 'confirmare'
  const [verificat, setVerificat] = useState(false)
  // citirea principală e salvată pe server (sud_citiri) și semnătura rândurilor ei: rândurile egale cu ea = nimic nesalvat (20270115b)
  const [bazaSalvata, setBazaSalvata] = useState(() => init?.semn ?? null)   // semnaturaRanduri(...) a citirii salvate; null = nicio citire salvată în tabel
  const [salvate, setSalvate] = useState({ gata: false, eroare: null, info: null })   // încărcarea citirilor salvate la deschidere
  // cheia cererii (UUID) pe tip de citire: una pe intenție, păstrată după un răspuns necunoscut (rețea / 5xx / în lucru) sau o salvare
  // neconfirmată, ca o apăsare nouă să reia aceeași cerere fără a doua plată (L04 / L05); un rezultat cert o scoate. Cheia stă și în
  // stocarea locală a browserului (o intrare pe cheie, scrisă ÎNAINTEA trimiterii), deci supraviețuiește închiderii panoului / paginii.
  const chei = useRef({})
  // citirile primite de la edge, dar nesalvate pe server (salvata: false), pe tip: { cerere, raspuns: {citire brută, cost} } → „Reia salvarea”
  const [deSalvat, setDeSalvat] = useState({})
  // citirea principală din tabel: cheia ei (dacă e nesalvată) și semnătura rândurilor ei, ca după salvarea reluată corecturile să se vadă corect
  const afisat = useRef(null)
  const tok = useRef(0)
  const tNr = tronsonNrDinCod(tronson.cod)
  useEffect(() => () => { tok.current++ }, [])
  // munca nesalvată se anunță părintelui: închiderea panoului cere confirmare. Citirea salvată pe server nu mai e „nesalvată”;
  // rămân corecturile manuale (rânduri diferite de citirea salvată) și o citire pe care serverul n-a confirmat-o.
  const corecturi = bazaSalvata !== null && semnaturaRanduri(randuri) !== bazaSalvata
  const areNesalvat = bazaSalvata !== null ? corecturi : (!!citire || randuri.length > 0)
  useEffect(() => { onNesalvat?.(areNesalvat) }, [areNesalvat]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { onNesalvat?.(false) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // pe durata unei cereri (citire / confirmare) tabelul e blocat: ce se trimite = ce se vede (L24, Jakarinos #1218 r1)
  const blocat = !!lucru
  const randuriRef = useRef(randuri)
  randuriRef.current = randuri

  // la deschiderea ciornei: cheile păstrate în browser (sincron, înaintea oricărei apăsări) + TOATE cererile de citire ale buletinului de pe
  // server (gata / in_curs / esuat, nu doar „gata”): o cheie păstrată iese doar la un rezultat dovedit (gata / esuat), altfel se refolosește.
  // În tabel intră cea mai nouă citire principală: salvată pe server sau primită și nesalvată (păstrată aici) (+ alternativa mai nouă,
  // pentru comparație). Se aplică doar dacă între timp nu s-a pornit nimic (token) și tabelul e încă gol (L24); eroarea de citire se arată,
  // nu înseamnă „nicio citire” (L18).
  useEffect(() => {
    let g = true
    const t0 = tok.current
    const viu = () => { if (!g) throw new Error('citire anulată') }
    const stocare = stocareLocala()
    const pastrate = cereriNdtPastrate(stocare, buletin.id)
    const ds = {}
    for (const x of pastrate.intrari) {   // cele mai noi întâi: pe fiecare tip se refolosește cea mai nouă cheie
      if (!chei.current[x.tip]) chei.current[x.tip] = x.cerere
      if (x.faza === 'nesalvata' && x.raspuns && !ds[x.tip] && chei.current[x.tip] === x.cerere) ds[x.tip] = x
    }
    setDeSalvat(ds)
    const avertLocal = [pastrate.eroare && `cererile păstrate în browser nu s-au putut citi (${pastrate.eroare})`,
      pastrate.invalide && `${pastrate.invalide} cereri păstrate în browser au alt format și au fost ignorate`].filter(Boolean)
    ;(async () => {
      try {
        const lista = await tot(() => supabase.from('sud_citiri').select('id, tip, model, stare, citire, creat_la, cheie_idempotenta, eroare_cod').eq('buletin_id', buletin.id), viu)
        if (!g) return
        const rec = reconciliazaCereriNdt(pastrate.intrari, lista)
        const sterse = new Set()
        const note = [...avertLocal]
        for (const x of rec) {
          if (x.actiune !== 'sterge') continue
          stergeCerereNdt(stocare, x.cerere); sterse.add(x.cerere)
          if (chei.current[x.intrare.tip] === x.cerere) delete chei.current[x.intrare.tip]
          if (x.motiv === 'esuata') note.push(`o citire pornită anterior s-a încheiat pe server cu eroare (${x.rand.eroare_cod || '—'})`)
        }
        if (rec.some(x => x.actiune === 'pastreaza' && x.motiv === 'in_lucru')) {
          note.push('o citire pornită anterior nu are încă rezultat pe server; „Citește cu AI” reia aceeași cerere (fără o nouă plată)')
        }
        const dsFinal = Object.fromEntries(Object.entries(ds).filter(([, x]) => !sterse.has(x.cerere)))
        setDeSalvat(cur => Object.fromEntries(Object.entries(cur).filter(([, x]) => !sterse.has(x?.cerere))))
        // candidații: rândurile „gata” + citirile nesalvate păstrate aici (cu id-ul rândului lor in_curs; fără rând = cea mai nouă)
        const idRand = new Map(rec.filter(x => x.rand).map(x => [x.cerere, Number(x.rand.id)]))
        const locale = Object.values(dsFinal).map(x => ({ id: idRand.get(x.cerere) ?? Number.MAX_SAFE_INTEGER, tip: x.tip, stare: 'gata',
          citire: x.raspuns.citire, model: x.raspuns.model || '?', creat_la: x.creat_la, _nesalvata: x.cerere }))
        const { principal: p, alternativ: a } = alegeCitiriSalvate([...lista, ...locale])
        const infoNote = note.length ? ` Notă: ${note.join('; ')}.` : ''
        if (!p) { setSalvate({ gata: true, eroare: null, info: infoNote.trim() || null }); return }
        if (t0 !== tok.current || randuriRef.current.length) {
          setSalvate({ gata: true, eroare: null, info: `Există o citire AI ${p._nesalvata ? 'nesalvată, păstrată în acest browser' : 'salvată'} (${p.model}, ${fmtMoment(p.creat_la)}); tabelul are deja rânduri, deci nu a fost încărcată.${infoNote}` })
          return
        }
        const np = randuriDinCitireSalvata(p)   // aceeași funcție ca „Confirmă buletinele curate” (L19)
        if (!np.ok) { setSalvate({ gata: true, eroare: `citirea ${p._nesalvata ? 'păstrată în browser' : `salvată #${p.id}`} are alt format: ${np.mesaj}`, info: infoNote.trim() || null }); return }
        const rows = np.randuri
        const semn = semnaturaRanduri(rows)
        afisat.current = { cerere: p._nesalvata || null, semnatura: semn }
        setCitire(np.citire); setRanduri(rows); setBazaSalvata(p._nesalvata ? null : semn); setVerificat(false)
        let info = p._nesalvata
          ? `Citirea AI (${p.model}, ${fmtMoment(p.creat_la)}) NU e salvată pe server: e păstrată în acest browser și încărcată în tabel. Apasă «Reia salvarea» (fără o nouă citire, fără o nouă plată).`
          : `Citirea AI salvată (${p.model}, ${fmtMoment(p.creat_la)}) e încărcată în tabel.`
        if (a) {
          const na = normalizeazaCitire({ citire: a.citire, model: a.model })
          const cmp = na.ok ? comparaCitiri(np.citire, na.citire, { tronson: tNr }) : null
          const fel = a._nesalvata ? 'A doua citire (nesalvată, păstrată în browser)' : 'A doua citire salvată'
          if (cmp?.ok) { setComparatie(cmp); setCitire2(na.citire); setAlegeri({}); info += ` ${fel} e deschisă pentru comparație.` }
          else info += ` ${fel} nu se poate compara (${na.ok ? cmp.erori.join(', ') : na.mesaj}).`
        }
        setSalvate({ gata: true, eroare: null, info: info + infoNote })
      } catch (e) {
        // citirea de pe server a picat: cheile păstrate rămân neatinse (nimic dovedit), „Reia salvarea” rămâne disponibilă
        if (g) setSalvate({ gata: true, eroare: [mapeazaEroareRpc(e)?.mesaj || e?.message || String(e), ...avertLocal].join('; '), info: null })
      }
    })()
    return () => { g = false }
  }, [buletin.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // sursele verificărilor: sudurile din pachetele tronsonului + rândurile buletinelor confirmate (necitite = null, L18)
  const idsConfirmate = useMemo(() => buletineTronson.filter(b => b.stare === 'confirmat').map(b => b.id).join(','), [buletineTronson])
  useEffect(() => {
    let g = true
    const viu = () => { if (!g) throw new Error('citire anulată') }
    citesteContextVerificari(tronson, buletineTronson, viu).then(out => { if (g) setCtx(out) }, () => {})
    return () => { g = false }
  }, [tronson.id, tronson.cod, idsConfirmate]) // eslint-disable-line react-hooks/exhaustive-deps

  const cheiEliminate = useMemo(() => cheiEliminateActive(eliminate), [eliminate])
  const citireVerificata = useMemo(() => combinaSemnaleCitiri(citire, citire2Aplicata), [citire, citire2Aplicata])
  const verificari = useMemo(() => calculeazaVerificari({
    randuri, citire: citireVerificata, buletin, tronsonCod: tronson.cod, coduriPachete: ctx.gata ? ctx.coduriPachete : null, eliminate: cheiEliminate, arhiva: ctx.gata ? ctx.arhiva : null,
  }), [randuri, citireVerificata, buletin, tronson.cod, ctx, cheiEliminate])
  const pregatit = useMemo(() => pregatesteRanduriConfirmare(randuri), [randuri])
  const eroriPeRand = useMemo(() => {
    const m = {}
    for (const e of pregatit.erori) if (e.index !== null) (m[e.index] ||= []).push(e)
    return m
  }, [pregatit])

  const citeste = async (model) => {
    if (lucru) return
    // o citire primită și nesalvată pe acest tip: se reia DOAR salvarea (aceeași cheie, fără apel AI); o citire nouă ar plăti din nou
    if (deSalvat[model]) {
      setMesaj({ c: G.yellow, t: 'Există o citire AI primită, dar nesalvată pe server: apasă «Reia salvarea» (fără o nouă citire și fără o nouă plată) sau «Renunță la ea».' })
      return
    }
    if (model === 'principal' && randuri.length && !window.confirm('Tabelul are deja rânduri. Citirea cu AI le înlocuiește. Continui?')) return
    // cheia intenției: nouă la o apăsare nouă, aceeași după un răspuns necunoscut (reluarea întoarce citirea salvată, fără a doua plată).
    // L05: cheia se scrie în browser și se verifică ÎNAINTEA trimiterii; dacă nu se poate păstra, citirea plătită nu pornește.
    const stocare = stocareLocala()
    const cheie = chei.current[model] || crypto.randomUUID()
    const intrare = { v: 1, cerere: cheie, buletin_id: buletin.id, tip: model, faza: 'trimisa', creat_la: new Date().toISOString() }
    if (!scrieCerereNdt(stocare, intrare)) {
      setMesaj({ c: G.red, t: 'Browserul nu permite păstrarea cererii (stocare locală indisponibilă sau plină). Citirea cu AI nu pornește, ca o întrerupere să nu ducă la o a doua plată; introdu rândurile manual sau folosește alt browser.' })
      return
    }
    chei.current[model] = cheie
    const t = ++tok.current
    setLucru(model === 'principal' ? 'citire' : 'citire2'); setMesaj(null)
    try {
      const { data, error } = await supabase.functions.invoke('izo-ndt-citeste', { body: { buletin_id: buletin.id, model, cerere: cheie } })
      const corp = error ? await corpEroareEdge(error) : null
      const r = mapeazaRaspunsEdge({ data, error, corp })
      // Cheia se decide ÎNAINTEA verificării tokenului: și dacă panoul s-a închis între timp, stocarea afla rezultatul (L05).
      // rezultat cert = intenția s-a încheiat; necunoscut / în lucru = cheia rămâne; citire nesalvată = cheia + citirea rămân pentru reluarea salvării
      const decizie = decizieCheieNdt(r)
      const rs = decizie === 'nesalvata' ? raspunsDeSalvat(data) : null
      let pastrata = false
      if (decizie === 'sterge') { stergeCerereNdt(stocare, cheie); if (chei.current[model] === cheie) delete chei.current[model] }
      if (rs) {
        const intrN = { ...intrare, faza: 'nesalvata', raspuns: rs }
        pastrata = scrieCerereNdt(stocare, intrN)
        setDeSalvat(d => ({ ...d, [model]: intrN }))
      }
      if (t !== tok.current) return
      if (r.tip !== 'ok') {
        const reluare = r.tip === 'necunoscut' ? ' Apasă din nou mai târziu: se reia ACEEAȘI cerere (nu se plătește de două ori).' : ''
        setMesaj({ c: ['necunoscut', 'nepublicat', 'in_curs', 'necunoscuta'].includes(r.tip) ? G.yellow : G.red, t: r.mesaj + reluare })
        return
      }
      const nesalv = r.salvata ? ''
        : rs && pastrata ? ' ATENȚIE: serverul NU a confirmat salvarea citirii. E păstrată în acest browser: apasă «Reia salvarea» (fără o nouă citire, fără o nouă plată).'
        : rs ? ' ATENȚIE: serverul NU a confirmat salvarea, iar browserul nu a putut păstra citirea: apasă «Reia salvarea» înainte să închizi panoul.'
        : ' ATENȚIE: serverul NU a confirmat salvarea citirii. Cererea rămâne păstrată: apasă din nou „Citește” peste câteva secunde (aceeași cerere, fără o nouă plată).'
      if (model === 'principal') {
        const rows = randuriDinCitire(r.citire)
        const semn = semnaturaRanduri(rows)
        afisat.current = { cerere: r.salvata ? null : cheie, semnatura: semn }
        setCitire(r.citire); setRanduri(rows); setComparatie(null); setCitire2(null); setCitire2Aplicata(null); setAlegeri({}); setVerificat(false)
        setBazaSalvata(r.salvata ? semn : null)
        // buletin din import: citirea AI se compară cu citirea locală (verificare încrucișată, fără cost; alegerea rămâne a omului)
        let fataDeLocal = ''
        if (loc) {
          const cmp = comparaCitiri(citireConfirmareDinLocala(loc), r.citire, { tronson: tNr })
          if (cmp.ok) fataDeLocal = ` Față de citirea locală: ${cmp.rezumat.potrivit} rânduri identice, ${cmp.randuri.length - cmp.rezumat.potrivit} diferite${cmp.randuri.length - cmp.rezumat.potrivit ? ' (verifică-le pe PDF)' : ''}.`
        }
        setMesaj({ c: r.salvata ? G.green : G.yellow, t: `Citite ${r.citire.randuri.length} rânduri${r.citire.model ? ` (${r.citire.model})` : ''}${r.idempotent ? ' (citirea salvată deja, fără o nouă plată)' : ''}. Verifică-le pe PDF înainte de confirmare.${fataDeLocal}${nesalv}` })
      } else {
        const cmp = comparaCitiri(citire, r.citire, { tronson: tNr })
        if (!cmp.ok) { setMesaj({ c: G.red, t: `Citirile nu se pot compara: ${cmp.erori.join(', ')}` }); return }
        setComparatie(cmp); setCitire2(r.citire); setAlegeri({})
        setMesaj({ c: r.salvata ? G.blue : G.yellow, t: `A doua citire: ${cmp.rezumat.potrivit} rânduri potrivite, ${cmp.randuri.length - cmp.rezumat.potrivit} de ales.${nesalv}` })
      }
    } catch (e) {
      if (t === tok.current) setMesaj({ c: G.red, t: e?.message || String(e) })
    } finally {
      if (t === tok.current) setLucru(null)
    }
  }

  // Reluarea salvării unei citiri primite și nesalvate: fn_sud_citire_salveaza cu ACEEAȘI cheie, citirea brută și costul primite de la edge
  // (idempotentă: dacă salvarea a trecut de fapt, întoarce același id). Fără apel AI, fără rezervare de plafon. Doar un rezultat dovedit
  // scoate cheia (salvată / cerere încheiată altfel / refuz de formă); 42501, rețeaua, 5xx = necunoscut, cheia și citirea rămân (L05).
  const reiaSalvarea = async (tip) => {
    const x = deSalvat[tip]
    if (!x || lucru) return
    const t = ++tok.current
    setLucru('salvare'); setMesaj(null)
    let res
    try {
      res = await supabase.rpc('fn_sud_citire_salveaza', { p_cheie: x.cerere, p_citire: x.raspuns.citire, p_cost_usd: x.raspuns.cost_usd, p_cost_cunoscut: x.raspuns.cost_cunoscut, p_eroare: null })
    } catch (e) { res = { data: null, error: { message: e?.message || String(e) } } }
    const s = clasificaSalvareCitire(res || {})
    if (s.tip !== 'necunoscut') { stergeCerereNdt(stocareLocala(), x.cerere); if (chei.current[tip] === x.cerere) delete chei.current[tip] }
    if (t !== tok.current) return
    setLucru(null)
    if (s.tip !== 'necunoscut') setDeSalvat(d => { const n = { ...d }; if (n[tip]?.cerere === x.cerere) delete n[tip]; return n })
    if (s.tip === 'salvata') {
      if (tip === 'principal' && afisat.current?.cerere === x.cerere) { setBazaSalvata(afisat.current.semnatura); afisat.current = { ...afisat.current, cerere: null } }
      setMesaj({ c: G.green, t: `Citirea AI e salvată pe server (#${s.id}), fără o nouă citire și fără o nouă plată.` })
    } else setMesaj({ c: s.tip === 'necunoscut' ? G.yellow : G.red, t: s.mesaj })
  }
  // Renunțarea e alegerea explicită a omului: cheia iese, deci o citire nouă pornește o cerere nouă (care se plătește din nou)
  const renuntaLaNesalvata = (tip) => {
    const x = deSalvat[tip]
    if (!x || lucru) return
    if (!window.confirm('Renunți la citirea AI nesalvată? Rândurile rămân în tabel până închizi panoul; o citire nouă cu AI se plătește din nou.')) return
    stergeCerereNdt(stocareLocala(), x.cerere)
    if (chei.current[tip] === x.cerere) delete chei.current[tip]
    setDeSalvat(d => { const n = { ...d }; if (n[tip]?.cerere === x.cerere) delete n[tip]; return n })
    setMesaj({ c: G.muted, t: 'Citirea nesalvată a fost scoasă din browser.' })
  }

  // precompletarea la cerere din citirea locală NESIGURĂ (buletin „ai_necesar”, ex. plafonul AI atins): motivele rămân avertismente
  const precompleteazaLocal = () => {
    if (blocat || !loc) return
    if (randuri.length && !window.confirm('Tabelul are deja rânduri. Le înlocuiești cu cele din citirea locală?')) return
    const r = randuriPentruTabel(loc.randuri)
    setRanduri(r); setCitire(citireConfirmareDinLocala(loc, { cuAvertisment: loc.stare !== 'local_sigur' }))
    setComparatie(null); setCitire2(null); setCitire2Aplicata(null); setAlegeri({}); setVerificat(false)
    setBazaSalvata(citireLocalaPeServer ? semnaturaRanduri(r) : null)
    afisat.current = null
    setMesaj({ c: G.yellow, t: `Precompletate ${r.length} rânduri din citirea locală${loc.stare !== 'local_sigur' ? ' NESIGURĂ' : ''}: verifică fiecare rând pe PDF.` })
  }

  const aplicaAlegerile = () => {
    if (blocat) return
    const r = combinaCitiri(comparatie, alegeri)
    if (r.nealese.length) { setMesaj({ c: G.red, t: `Mai ai de ales pe ${r.nealese.length} rânduri.` }); return }
    // semnalele (parțial, pagini necitite, incerte, antet) ale AMBELOR citiri rămân până la confirmare
    setRanduri(r.randuri); setCitire2Aplicata(citire2); setComparatie(null); setCitire2(null); setVerificat(false)
    setMesaj({ c: G.green, t: `Tabelul are acum ${r.randuri.length} rânduri, din alegerile tale.` })
  }

  const adaugaLipite = () => {
    if (blocat) return
    const r = parseazaLipire(lipire)
    if (r.erori.length) { setMesaj({ c: G.red, t: r.erori.join(' ') }); return }
    setRanduri(x => [...x, ...r.randuri]); setLipire(null); setVerificat(false)
    const extra = [r.antetSarit && 'rândul de antet a fost sărit', r.deVerificat && `${r.deVerificat} cu codul fără cifre, marcate de verificat`].filter(Boolean)
    setMesaj({ c: r.deVerificat ? G.yellow : G.green, t: `Adăugate ${r.randuri.length} rânduri${extra.length ? ` (${extra.join('; ')})` : ''}.` })
  }

  const aplicaData = () => {
    if (blocat) return
    const r = completeazaDataLipsa(randuri, dataCompleta)
    if (r.eroare) { setMesaj({ c: G.red, t: r.eroare }); return }
    setRanduri(r.randuri); setVerificat(false)
    setMesaj({ c: G.green, t: `Data a fost completată pe ${r.completate} rânduri.` })
  }

  const stergeToate = () => {
    if (blocat || !randuri.length) return
    if (!window.confirm(`Sigur ștergi cele ${randuri.length} rânduri din ecran? Nu se salvează nimic până la Confirmă.`)) return
    setRanduri([]); setVerificat(false)
  }

  const confirma = async () => {
    if (lucru || !pregatit.ok) return
    if (verificari.rezumat.atentie && !verificat) { setMesaj({ c: G.red, t: 'Bifează că ai verificat avertismentele pe PDF.' }); return }
    const t = ++tok.current
    setLucru('confirmare'); setMesaj(null)
    const { data, error, status } = await supabase.rpc('fn_sud_buletin_confirma', { p_id: buletin.id, p_versiune: buletin.versiune, p_randuri: pregatit.randuri })
    if (t !== tok.current) return
    setLucru(null)
    if (!error) { onSchimbat(`Buletinul ${buletin.metoda} ${buletin.numar} a fost confirmat (${data} rânduri).`); return }
    const m = mapeazaEroareRpc(error, status)
    // 40001 (versiune veche) / 55000 (nu mai e ciornă) / necunoscut: se reîncarcă buletinul; rândurile din tabel rămân pentru o nouă confirmare
    setMesaj({ c: m.tip === 'necunoscut' || m.tip === 'versiune' ? G.yellow : G.red, t: m.mesaj })
    if (['versiune', 'stare', 'necunoscut'].includes(m.tip)) onSchimbat()
  }

  // marcajul „de verificat” al lipirii rămâne cât timp codul n-are nicio cifră (corectat de om = scos)
  const schimba = (i, k, v) => {
    if (blocat) return
    // (marcajul unui rând din citirea locală rămâne până la confirmare: motivul lui nu ține de cifrele codului)
    setRanduri(x => x.map((r, j) => (j !== i ? r : k === 'cod_raw' && r._verifica && !r._local && /\d/.test(v) ? { ...r, [k]: v, _verifica: undefined } : { ...r, [k]: v }))); setVerificat(false)
  }
  const stergeRand = i => { if (blocat) return; setRanduri(x => x.filter((_, j) => j !== i)); setVerificat(false) }
  const globale = verificari.probleme.filter(p => p.index === null)
  const ordine = { eroare: 0, atentie: 1, info: 2 }
  const numeCitire = citire?._locala ? 'Citirea locală' : 'Citirea AI'
  return (
    <div>
      {citireLocala?.eroare && <Mesaj c={G.red}>{citireLocala.eroare}</Mesaj>}
      {loc && (
        <div style={{ margin:'0 0 10px', padding:'8px 10px', border:`1px solid ${(loc.stare === 'local_sigur' ? G.blue : G.orange)}88`, borderRadius:8, fontSize:12, lineHeight:1.5 }} aria-label="Citire locală">
          <b style={{ color: loc.stare === 'local_sigur' ? G.blue : G.orange }}>📁 Citire locală din dosar</b>{loc.fisierSursa && <span style={{ color:G.muted }}> · {loc.fisierSursa}</span>}
          {loc.stare === 'local_sigur'
            ? <div>Cei doi cititori locali (LightOn și MinerU) au dat aceleași rânduri; {citire?._locala ? <>rândurile sunt precompletate (marcate <b style={{ color:G.blue }}>L</b>).</> : 'rândurile ei nu sunt acum în tabel.'} Verifică-le pe PDF înainte de confirmare.</div>
            : <div style={{ color:G.orange }}>Citirea locală NU e sigură: {loc.motive.slice(0, 4).map(descrieMotiv).join('; ')}{loc.motive.length > 4 ? ` și încă ${loc.motive.length - 4}` : ''}.
                {' '}Citește buletinul cu AI („🤖 Citește cu AI”){(() => {
                  // paginile nesigure în numerotarea PDF-ului încărcat (cel împărțit), nu a celui din dosar
                  const nes = loc.paginiStare.filter(p => p.stare !== 'local_sigur').map(p => loc.pdfPagini.indexOf(p.pagina) + 1).filter(n => n > 0)
                  return loc.pdfPagini.length ? `: citirea ia tot buletinul (${loc.pdfPagini.length} pagini), deși nesigure sunt doar ${nes.length ? `paginile ${nes.join(', ')} din PDF` : 'verificările de buletin'}` : ''
                })()}.</div>}
          {faraPrecompletare && !citire?._locala && <div style={{ color:G.muted }}>Rândurile locale nu au fost puse automat: {faraPrecompletare}.</div>}
          {loc.info.length > 0 && <div style={{ color:G.muted }}>Note: {loc.info.slice(0, 4).map(descrieMotiv).join('; ')}{loc.info.length > 4 ? ` și încă ${loc.info.length - 4}` : ''}.</div>}
          {!(citire?._locala) && (
            <button style={{ ...S.btnS, padding:'4px 10px', fontSize:12, marginTop:6 }} onClick={precompleteazaLocal} disabled={!!lucru}>
              {loc.stare === 'local_sigur' ? 'Precompletează din citirea locală' : 'Precompletează totuși din citirea locală (de verificat rând cu rând)'}
            </button>
          )}
        </div>
      )}
      <div style={{ display:'flex', flexWrap:'wrap', gap:8, marginBottom:10 }}>
        <button style={S.btnP} onClick={() => citeste('principal')} disabled={!!lucru}>{lucru === 'citire' ? 'Se citește…' : '🤖 Citește cu AI'}</button>
        {citire && !citire._locala && <button style={S.btnS} onClick={() => citeste('alternativ')} disabled={!!lucru}>{lucru === 'citire2' ? 'Se citește…' : 'Citește din nou cu alt model'}</button>}
        <button style={S.btnS} onClick={() => { setRanduri(x => [...x, randGol()]); setVerificat(false) }} disabled={!!lucru}>+ Rând</button>
        <button style={S.btnS} onClick={() => setLipire(lipire === null ? '' : null)} disabled={!!lucru}>📋 Lipește din Excel</button>
        <button style={S.btnS} onClick={() => setDataCompleta(dataCompleta === null ? (citire?.antet?.data ? (fmtData(citire.antet.data) === '—' ? citire.antet.data : fmtData(citire.antet.data)) : '') : null)} disabled={blocat}>Pune data la rândurile fără dată</button>
        <button style={S.btnS} onClick={stergeToate} disabled={blocat || !randuri.length}>Șterge toate rândurile</button>
      </div>
      {dataCompleta !== null && <div style={{ display:'flex', alignItems:'center', flexWrap:'wrap', gap:8, marginBottom:10 }}>
        <label htmlFor="data-examinare-completa">Data examinării (ZZ.LL.AAAA):</label>
        <input id="data-examinare-completa" style={S.input} value={dataCompleta} onChange={e => setDataCompleta(e.target.value)} placeholder="ZZ.LL.AAAA" disabled={blocat} />
        <button style={S.btnS} onClick={aplicaData} disabled={blocat}>Aplică</button>
        <span style={{ fontSize:12, color:G.yellow }}>Verifică data pe buletin înainte de aplicare.</span>
      </div>}
      {mesaj && <Mesaj c={mesaj.c}>{mesaj.t}</Mesaj>}
      {['principal', 'alternativ'].filter(k => deSalvat[k]).map(k => (
        <div key={k} style={{ margin:'6px 0', padding:'6px 8px', border:`1px solid ${G.yellow}`, borderRadius:6, fontSize:12, color:G.yellow, display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
          <span>⚠ Citire nesalvată{k === 'alternativ' ? ' (a doua citire)' : ''}: serverul nu a confirmat salvarea ({deSalvat[k].raspuns?.model || 'AI'}, {fmtMoment(deSalvat[k].creat_la)}). E păstrată în acest browser.</span>
          <button style={S.btnS} onClick={() => reiaSalvarea(k)} disabled={!!lucru}>{lucru === 'salvare' ? 'Se salvează…' : '↻ Reia salvarea'}</button>
          <button style={S.btnS} onClick={() => renuntaLaNesalvata(k)} disabled={!!lucru}>Renunță la ea</button>
        </div>
      ))}
      {salvate.eroare && <Mesaj c={G.red}>Citirile AI salvate nu s-au putut citi: {salvate.eroare}</Mesaj>}
      {salvate.info && <Mesaj c={G.muted}>{salvate.info}</Mesaj>}
      {areNesalvat && (bazaSalvata !== null
        ? <Mesaj c={G.yellow}>⚠ Corecturile tale din tabel nu sunt salvate: se salvează doar la confirmare. {numeCitire} rămâne salvată pe server; dacă închizi panoul, se pierd doar corecturile.</Mesaj>
        : <Mesaj c={G.yellow}>⚠ {citire ? `${numeCitire} și rândurile` : 'Rândurile'} din tabel nu sunt salvate: se salvează doar la confirmare. Dacă închizi panoul înainte, se pierd{citire?._locala ? ' (citirea locală vine din JSON-ul ales la import, nu e păstrată la buletin)' : citire ? ' (citirea nu a fost confirmată ca salvată pe server)' : ''}.</Mesaj>)}
      {!areNesalvat && bazaSalvata !== null && <Mesaj c={G.green}>✓ {numeCitire} e salvată pe server; nicio corectură nesalvată.</Mesaj>}
      {lipire !== null && (
        <div style={{ margin:'8px 0' }}>
          <div style={{ fontSize:12, color:G.muted }}>Coloanele, în ordine: cod, rezultat, dată, start, end, lungime, înălțime, adâncime, observații.</div>
          <textarea value={lipire} onChange={e => setLipire(e.target.value)} rows={5} style={{ ...S.input, width:'100%', fontFamily:'monospace' }} disabled={blocat} />
          <button style={S.btnS} onClick={adaugaLipite} disabled={blocat}>Adaugă rândurile</button>
        </div>
      )}
      {comparatie && <AlegeriComparatie comparatie={comparatie} alegeri={alegeri} setAlegeri={setAlegeri} blocat={blocat} onAplica={aplicaAlegerile} onRenunta={() => { if (!blocat) { setComparatie(null); setCitire2(null) } }} />}

      <div style={{ margin:'10px 0', display:'flex', flexDirection:'column', gap:4 }}>
        <div style={{ fontSize:12, fontWeight:700 }}>Verificări automate · <span style={{ color:G.yellow }}>{verificari.rezumat.atentie} avertismente</span> · <span style={{ color:G.blue }}>{verificari.rezumat.info} informații</span>{!ctx.gata && <span style={{ color:G.muted }}> · se citesc pachetele și arhiva…</span>}</div>
        {ctx.eroare && <div style={{ fontSize:12, color:G.red }}>Nu s-a putut citi: {ctx.eroare}</div>}
        {globale.sort((a, b) => ordine[a.nivel] - ordine[b.nivel]).map((p, i) => <div key={i} style={{ fontSize:12, color:CULOARE_NIVEL[p.nivel] }}>• {p.mesaj}</div>)}
      </div>

      <div style={{ overflow:'auto', maxHeight:'52vh', border:`1px solid ${G.border2}`, borderRadius:8 }}>
        <table style={{ width:'100%', borderCollapse:'collapse' }}>
          <thead><tr><th style={S.th}>#</th>{Object.keys(ETICHETA_CAMP).map(k => <th key={k} style={S.th}>{ETICHETA_CAMP[k]}</th>)}<th style={S.th} /></tr></thead>
          <tbody>
            {!randuri.length && <tr><td style={S.td} colSpan={11}>Niciun rând: citește cu AI, adaugă manual sau lipește din Excel.</td></tr>}
            {randuri.flatMap((r, i) => {
              // problemele rândului: erorile de format (blochează) + verificările (§23), colorate pe rând și scrise sub el
              const pr = [...(eroriPeRand[i] || []).map(e => ({ nivel: 'eroare', mesaj: e.mesaj, camp: e.camp })), ...(verificari.peRand[i] || [])]
              const nivel = pr.reduce((n, p) => ((ordine[p.nivel] ?? 9) < (ordine[n] ?? 9) ? p.nivel : n), 'nimic')
              const fond = nivel === 'eroare' ? G.red + '22' : nivel === 'atentie' ? G.yellow + '18' : 'transparent'
              const rez = normalizeazaRezultat(r.rezultat)
              const rand = (
                <tr key={r._id} style={{ background: fond }}>
                  <td style={S.td}>{i + 1}{r._local && <span title="Rând din citirea locală (LightOn + MinerU)" style={{ color:G.blue, fontWeight:700 }}> L</span>}</td>
                  {Object.keys(ETICHETA_CAMP).map(k => (
                    <td key={k} style={{ ...S.td, minWidth: k === 'cod_raw' ? 130 : k === 'observatii' ? 140 : CAMPURI_INDICATII.includes(k) ? 54 : 84 }}>
                      <input style={{ ...S.cell, borderColor: pr.some(p => p.camp === k) ? G.red : G.border2, color: k === 'rezultat' ? (rez === 'acceptat' ? G.green : rez === 'respins' ? G.red : G.text) : G.text }}
                        value={r[k] ?? ''} onChange={e => schimba(i, k, e.target.value)} disabled={blocat} aria-label={`${ETICHETA_CAMP[k]} rând ${i + 1}`} />
                    </td>
                  ))}
                  <td style={S.td}><button style={{ ...S.btnS, padding:'2px 6px', fontSize:11 }} onClick={() => stergeRand(i)} disabled={blocat} title="Șterge rândul" aria-label={`Șterge rândul ${i + 1}`}>✕</button></td>
                </tr>
              )
              return pr.length ? [rand, <tr key={`p-${r._id}`} style={{ background: fond }}><td /><td colSpan={10} style={{ padding:'0 8px 6px', fontSize:11 }}>{pr.map((p, j) => <div key={j} style={{ color:CULOARE_NIVEL[p.nivel] }}>{p.mesaj}</div>)}</td></tr>] : [rand]
            })}
          </tbody>
        </table>
      </div>

      <div style={{ display:'flex', flexWrap:'wrap', gap:10, alignItems:'center', marginTop:12 }}>
        {verificari.rezumat.atentie > 0 && (
          <label style={{ fontSize:12, color:G.yellow, display:'flex', gap:6, alignItems:'center' }}>
            <input type="checkbox" checked={verificat} onChange={e => setVerificat(e.target.checked)} disabled={blocat} /> Am verificat avertismentele pe PDF
          </label>
        )}
        <button style={S.btnP} onClick={confirma} disabled={!!lucru || !pregatit.ok || !!comparatie}>{lucru === 'confirmare' ? 'Se confirmă…' : `✔ Confirmă ${randuri.length} rânduri`}</button>
        {!pregatit.ok && randuri.length > 0 && <span style={{ fontSize:12, color:G.red }}>{pregatit.erori.length} erori de format de corectat.</span>}
        {comparatie && <span style={{ fontSize:12, color:G.muted }}>Aplică sau renunță la a doua citire înainte de confirmare.</span>}
      </div>
      <Mesaj c={G.muted}>Rândurile se scriu o singură dată, la confirmare, și nu se mai modifică. O greșeală se corectează prin anulare și reîncărcare.</Mesaj>
    </div>
  )
}

const ETICHETA_COMPARATIE = { diferit: 'diferit', incert: 'incert', dublat: 'de două ori', doar_in_A: 'doar în prima', doar_in_B: 'doar în a doua' }
const ETICHETA_VARIANTA = { a: 'prima', b: 'a doua', pastreaza: 'păstrează', scoate: 'scoate' }
const rezumatRand = r => !r ? '—' : [r.cod_raw, r.rezultat, r.data_inspectie, ...CAMPURI_INDICATII.map(k => r[k]).filter(x => x != null && x !== ''), r.observatii].filter(x => x != null && x !== '').join(' · ')
function AlegeriComparatie({ comparatie, alegeri, setAlegeri, blocat, onAplica, onRenunta }) {
  const deAles = comparatie.randuri.filter(x => VARIANTE_ALEGERE[x.stare])
  return (
    <div style={{ margin:'10px 0', padding:10, border:`1px solid ${G.blue}66`, borderRadius:8 }}>
      <div style={{ fontSize:12, fontWeight:700, marginBottom:6 }}>A doua citire: alege varianta corectă pe fiecare rând diferit ({deAles.length})</div>
      {!comparatie.complet && <div style={{ fontSize:12, color:G.yellow }}>Cel puțin o citire e incompletă: {[...comparatie.incomplet.a.map(x => `prima ${x}`), ...comparatie.incomplet.b.map(x => `a doua ${x}`)].join(', ')}.</div>}
      {!comparatie.antet.numar.egal && <div style={{ fontSize:12, color:G.yellow }}>Numărul citit diferă: „{comparatie.antet.numar.a ?? '—'}” / „{comparatie.antet.numar.b ?? '—'}”.</div>}
      <div style={{ maxHeight:'32vh', overflow:'auto' }}>
        {deAles.map(x => (
          <div key={x.cheie} style={{ display:'flex', gap:8, alignItems:'flex-start', padding:'4px 0', borderTop:`1px solid ${G.border2}`, fontSize:12 }}>
            <div style={{ minWidth:110 }}><b>{afisareCodSudura(x.cod) || codDinCheie(x.cheie.split('|').slice(0, 3).join('|'))}</b>{x.refacuta && ` ${etichetaRemediere(x.remediere) || 'R'}`}<div style={{ color:G.yellow }}>{ETICHETA_COMPARATIE[x.stare]}{x.campuri?.length ? `: ${x.campuri.join(', ')}` : ''}</div></div>
            <div style={{ flex:1 }}>
              {VARIANTE_ALEGERE[x.stare].map(v => (
                <label key={v} style={{ display:'flex', gap:6, alignItems:'flex-start', cursor:'pointer' }}>
                  <input type="radio" name={`al-${x.cheie}`} checked={alegeri[x.cheie] === v} disabled={blocat} onChange={() => setAlegeri(a => ({ ...a, [x.cheie]: v }))} />
                  <span><b>{ETICHETA_VARIANTA[v]}</b>{v === 'a' || v === 'b' ? `: ${x.stare === 'dublat' ? (x[v] || []).map(rezumatRand).join(' | ') : rezumatRand(x[v])}` : ''}</span>
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div style={{ display:'flex', gap:8, marginTop:8 }}>
        <button style={S.btnP} onClick={onAplica} disabled={blocat}>Aplică alegerile</button>
        <button style={S.btnS} onClick={onRenunta} disabled={blocat}>Renunță (rămâne prima citire)</button>
      </div>
    </div>
  )
}

// ── metodele obligatorii pe proiect (D10) ───────────────────────────────
function MetodeObligatorii({ proiectId, metode, eroareMetode, poateScrie, onSchimbat }) {
  const [sel, setSel] = useState(metode || [])
  const [lucru, setLucru] = useState(false)
  const [mesaj, setMesaj] = useState(null)
  useEffect(() => { setSel(metode || []) }, [metode])
  const schimbat = metode !== null && (sel.length !== metode.length || sel.some(m => !metode.includes(m)))
  const salveaza = async () => {
    if (lucru || metode === null) return
    setLucru(true); setMesaj(null)
    const { error, status } = await supabase.rpc('fn_sud_metode_seteaza', { p_proiect: proiectId, p_metode: METODE_OBLIGABILE.filter(m => sel.includes(m)) })
    setLucru(false)
    if (!error) { onSchimbat('Metodele obligatorii au fost salvate.'); return }
    setMesaj(mapeazaEroareRpc(error, status).mesaj)
  }
  return (
    <div style={{ ...S.card, flex:'1 1 280px' }}>
      <div style={{ fontWeight:700, marginBottom:6 }}>Metode obligatorii pe proiect</div>
      {metode === null
        ? <div style={{ color:G.red, fontSize:12 }}>Setarea nu s-a putut citi{eroareMetode ? `: ${eroareMetode}` : ''}. Nu se poate modifica până nu se citește.</div>
        : <div style={{ display:'flex', gap:14, flexWrap:'wrap' }}>
            {METODE_OBLIGABILE.map(m => (
              <label key={m} style={{ fontSize:13, display:'flex', gap:6, alignItems:'center', cursor: poateScrie ? 'pointer' : 'default' }}>
                <input type="checkbox" checked={sel.includes(m)} disabled={!poateScrie || lucru} onChange={e => setSel(s => e.target.checked ? [...s, m] : s.filter(x => x !== m))} /> {m}
              </label>
            ))}
            {!metode.length && <span style={{ fontSize:12, color:G.muted }}>(nicio metodă obligatorie setată)</span>}
          </div>}
      {poateScrie && schimbat && <button style={{ ...S.btnP, marginTop:8 }} onClick={salveaza} disabled={lucru}>{lucru ? 'Se salvează…' : 'Salvează'}</button>}
      <Mesaj>{mesaj}</Mesaj>
    </div>
  )
}

// ── sudurile eliminate prin tăiere (cupon, R4) ──────────────────────────
function SuduriEliminate({ tronson, lista, poateScrie, numeOm, onSchimbat }) {
  const [f, setF] = useState({ cod: '', motiv: '', inlocuitaDe: '' })
  const [erori, setErori] = useState({})
  const [retrage, setRetrage] = useState({})    // id → motiv
  const [lucru, setLucru] = useState(false)
  const [mesaj, setMesaj] = useState(null)
  const active = (lista || []).filter(e => e.activ), retrase = (lista || []).filter(e => !e.activ)
  const marcheaza = async () => {
    const v = valideazaEliminare(f, tronson?.cod)
    setErori(v.erori); setMesaj(null)
    if (!v.ok || lucru) return
    setLucru(true)
    const { error, status } = await supabase.rpc('fn_sud_sudura_elimina', { p_tronson: tronson.id, p_cod: v.valori.cod, p_motiv: v.valori.motiv, p_inlocuita_de: v.valori.inlocuitaDe })
    setLucru(false)
    if (!error) { setF({ cod: '', motiv: '', inlocuitaDe: '' }); onSchimbat(`Sudura ${v.valori.cod} a fost marcată eliminată.`); return }
    setMesaj(mapeazaEroareRpc(error, status).mesaj)
  }
  const retrageMarcaj = async (e) => {
    const motiv = (retrage[e.id] || '').trim()
    if (motiv.length < 3) { setMesaj('Motivul retragerii e obligatoriu (cel puțin 3 caractere).'); return }
    if (lucru) return
    setLucru(true); setMesaj(null)
    const { error, status } = await supabase.rpc('fn_sud_sudura_eliminare_retrage', { p_id: e.id, p_motiv: motiv })
    setLucru(false)
    if (!error) { onSchimbat(`Marcajul pe ${e.cheie} a fost retras.`); return }
    setMesaj(mapeazaEroareRpc(error, status).mesaj)
  }
  return (
    <div style={{ ...S.card, flex:'2 1 420px' }}>
      <div style={{ fontWeight:700, marginBottom:6 }}>Suduri eliminate prin tăiere (cupon) · {tronson?.cod}</div>
      {!active.length && <div style={{ fontSize:12, color:G.muted }}>Nicio sudură eliminată pe tronson.</div>}
      {active.map(e => (
        <div key={e.id} style={{ display:'flex', flexWrap:'wrap', gap:8, alignItems:'center', padding:'5px 0', borderTop:`1px solid ${G.border2}`, fontSize:12 }}>
          <b>{e.cheie}</b><span>{e.motiv}</span>
          {e.inlocuita_de?.length > 0 && <span style={{ color:G.muted }}>→ {e.inlocuita_de.join(', ')}</span>}
          <span style={{ color:G.muted }}>{numeOm(e.creat_de)}, {fmtMoment(e.creat_la)}</span>
          {poateScrie && <>
            <input style={{ ...S.input, padding:'4px 8px', fontSize:12 }} placeholder="motivul retragerii" value={retrage[e.id] || ''} onChange={x => setRetrage(r => ({ ...r, [e.id]: x.target.value }))} />
            <button style={{ ...S.btnS, padding:'4px 8px', fontSize:12 }} onClick={() => retrageMarcaj(e)} disabled={lucru}>Retrage</button>
          </>}
        </div>
      ))}
      {retrase.length > 0 && <details style={{ marginTop:6, fontSize:12, color:G.muted }}><summary>Marcaje retrase ({retrase.length})</summary>
        {retrase.map(e => <div key={e.id}>{e.cheie} · {e.motiv} · retras de {numeOm(e.retras_de)}, {fmtMoment(e.retras_la)}: {e.retras_motiv}</div>)}</details>}
      {poateScrie && (
        <div style={{ display:'flex', flexWrap:'wrap', gap:8, marginTop:10, alignItems:'flex-start' }}>
          {[['cod', 'Cod sudură (fără R)'], ['motiv', 'Motiv'], ['inlocuitaDe', 'Sudurile noi (opțional, ex. T12S126A T12S126B)']].map(([k, l]) => (
            <label key={k} style={{ display:'flex', flexDirection:'column', gap:3, fontSize:12, color:G.muted, flex: k === 'motiv' ? '2 1 200px' : '1 1 150px' }}>
              {l}<input style={S.input} value={f[k]} onChange={e => setF(x => ({ ...x, [k]: e.target.value }))} />
              {erori[k] && <span style={{ color:G.red }}>{erori[k]}</span>}
            </label>
          ))}
          <button style={{ ...S.btnS, alignSelf:'flex-end' }} onClick={marcheaza} disabled={lucru}>Marchează eliminată</button>
        </div>
      )}
      <Mesaj>{mesaj}</Mesaj>
    </div>
  )
}
