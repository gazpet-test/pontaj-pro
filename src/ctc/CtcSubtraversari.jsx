// CtcSubtraversari.jsx — fila „🛣️ Subtraversări” din CTC (S6, migrarea 20270129a + S6+ 20270130a; contractul: docs/ctc/S6_SUBTRAVERSARI.md §8).
// S6+: codurile TA / TD / THC / TCF cu denumirile lor din BD (THC = Traversare canal hidrografic), lista de planșe {număr, fel} pe subtraversare.
// Pe carte (= proiect): lista subtraversărilor (cod, denumire, km, lungimi, tip, metodă, planșe, execuție, unitatea / tronsonul legate),
// adăugare, editare cu motiv (istoric), anulare cu motiv (fără ștergere), istoricul pe rând; la TD, numărul sudurilor din Izometrie cu traversarea în cheie
// (DOAR citire, pe dreptul Izometriei: fără drept = „fără drept”, nu „0”). Editarea doar editor / admin CTC (serverul verifică oricum, inclusiv accesul pe
// proiect al Execuției). Fără migrare aplicată fila arată „încă neactiv” și nu scrie nimic (42P01 / PGRST202 / PGRST205).
// Acțiunile trec prin controlerul FĂRĂ React ctcSubtraversariControler.js (L05: o cheie pe intenție, formular înghețat după un rezultat necunoscut; L24).
// L23: tabelele keyset pe id, până la pagina goală.
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { paginareKeyset } from '../hrDeciziiUtil.js'
import { G, inputSt, btn, btnMic, Modal, Camp, fmtData, useToast } from './ctcUi.jsx'
import { cheieNoua, creeazaRegistruIntentii, bucatiChei } from './ctcRegistru.js'
import { Chip, th, td, useCarti, AlegeCarte, useContSesiune } from './CtcWpsSudori.jsx'
import {
  PREFIX_SUBTRAVERSARI, optiuniSubtraversariValide, optiuniS6Vechi, etichetaCategorie, ETICHETE_TIP, ETICHETE_METODA, ETICHETE_EXECUTIE, ETICHETE_FEL_PLANSA, eticheta,
  categorieCod, fmtKm, fmtLungime, fmtPlansa, stareTub, payloadSubtraversare, formularDin, payloadAnulare, marcajIzometrie, sudurePeTraversare,
} from './ctcSubtraversari.js'
import { creeazaControlerSubtraversari, lacatBrowser } from './ctcSubtraversariControler.js'

const sectiune = { background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16 }
const toate = (tabel, select, filtre = (q => q)) => paginareKeyset((ultim, n) => {
  const q = filtre(supabase.from(tabel).select(select)).order('id', { ascending: true }).limit(n)
  return ultim == null ? q : q.gt('id', ultim)
})
const registruLocal = () => { try { return creeazaRegistruIntentii(window.localStorage, PREFIX_SUBTRAVERSARI) } catch (_) { return null } }
const rpcReal = async (nume, args) => { const r = await supabase.rpc(nume, args); return { data: r.data, error: r.error, status: r.status } }
const contCurent = async () => { const { data } = await supabase.auth.getSession(); return data?.session?.user?.id || null }

async function jurnalIntentii(chei) {
  const jurnal = []
  for (const buc of bucatiChei(chei, 50)) {
    const j = await supabase.from('ctc_subtraversari_intentii').select('cheie, operatie, rezultat_id, creat_la').in('cheie', buc)
    if (j.error) throw j.error
    if ((j.data || []).length > buc.length || (j.data || []).some(r => !buc.includes(r.cheie))) throw new Error('jurnalul intențiilor a întors altceva decât cheile cerute')
    jurnal.push(...(j.data || []))
  }
  return jurnal
}
// listele + dreptul (citire / scriere); fără drept de citire = 42501 explicit (L18), nu „gol”
async function listeSiDrept() {
  const [opt, citire, scriere] = await Promise.all([supabase.rpc('fn_ctc_subtraversari_optiuni'), supabase.rpc('fn_ctc_drept', { p_scriere: false }), supabase.rpc('fn_ctc_drept', { p_scriere: true })])
  if (opt.error) throw opt.error
  if (!optiuniSubtraversariValide(opt.data)) {
    const e = new Error('listele S6 din baza de date nu au forma așteptată')
    // listele de dinainte de 20270130a (fără lista de planșe) = migrarea neaplicată: „încă neactiv”, fără scrieri (L18: nu ghicim forma veche)
    if (optiuniS6Vechi(opt.data)) e.code = 'PGRST202'
    throw e
  }
  if (citire.error) throw citire.error
  if (citire.data !== true) { const e = new Error('fără drept de citire în CTC'); e.code = '42501'; throw e }
  return { optiuni: opt.data, poateScrie: scriere.error ? null : scriere.data === true, dreptEroare: scriere.error?.message || null }
}
// sudurile Izometriei cu o traversare în cheie (doar citire, pe dreptul Izometriei); eroarea NU oprește fila: se arată ca atare (L18: eroare ≠ 0).
// Review ecran r1 P1: RLS-ul Izometriei (fn_izo_citire pe proiect) FILTREAZĂ rândurile, nu dă eroare → un SELECT gol nu dovedește „0 suduri”. Dreptul se
// întreabă EXPLICIT întâi (RPC-ul existent fn_izo_citire, ca IzoStocTeava.jsx): fals = „fără drept”, eroare = eroare, adevărat = abia atunci se citește.
async function suduriCuTraversare(proiectId, optiuni) {
  const marcaje = Object.values(optiuni.izometrie_cheie || {})
  if (!marcaje.length) return { suduri: [], eroare: null }
  try {
    const d = await supabase.rpc('fn_izo_citire', { p_proiect: proiectId })
    if (d.error) return { suduri: null, eroare: ['PGRST202', '42883'].includes(d.error.code) ? 'Izometria nu e activă' : (d.error.code === '42501' ? 'fără drept de citire în Izometrie' : d.error.message || 'eroare') }
    if (d.data !== true) return { suduri: null, eroare: 'fără drept de citire în Izometrie pe acest proiect' }
    const rez = []
    for (const mk of marcaje) rez.push(...await toate('izo_suduri', 'id, tronson_id, nr, sufix, stare', q => q.eq('proiect_id', proiectId).like('sufix', `%${mk}%`)))
    return { suduri: [...new Map(rez.map(s => [s.id, s])).values()], eroare: null }
  } catch (e) { return { suduri: null, eroare: e?.code === '42501' ? 'fără drept de citire în Izometrie' : (e?.message || 'eroare') } }
}

function NotaFaza({ faza }) {
  if (faza !== 'lamurire') return null
  return <div style={{ fontSize: 12.5, color: G.yellow, marginBottom: 10 }}>⏳ Rezultat necunoscut: cererea se poate doar retrimite IDENTIC (aceeași cheie — serverul nu o execută a doua oară) sau lăsa „de lămurit”.</div>
}
function Butoane({ faza, eroare, onClose, onTrimite, eticheta: et = 'Salvează', culoare: c = G.ctc }) {
  const nu = faza === 'trimitere' || (faza === 'editare' && !!eroare)
  return (
    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', marginTop: 8 }}>
      {faza === 'editare' && eroare && <span style={{ fontSize: 12, color: G.red, flex: 1 }}>{eroare}</span>}
      <button onClick={onClose} style={btn(G.muted)}>{faza === 'lamurire' ? 'Închide (rămâne de lămurit)' : 'Renunță'}</button>
      <button onClick={onTrimite} disabled={nu} style={{ ...btn(c, true), opacity: nu ? 0.5 : 1 }}>{faza === 'trimitere' ? 'Se trimite…' : faza === 'lamurire' ? '↻ Retrimite identic' : et}</button>
    </div>
  )
}
function DeLamurit({ st, ctrl, poateScrie }) {
  if (!st.deLamurit.length) return null
  return (
    <div style={{ fontSize: 12.5, color: G.yellow, background: G.yellow + '14', border: `1px solid ${G.yellow}55`, borderRadius: 8, padding: '8px 12px', marginBottom: 12 }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>⏳ Acțiuni de lămurit (trimise din acest browser de contul tău, rezultat necunoscut; nu apar încă în jurnalul serverului)</div>
      {st.deLamurit.map(i => (
        <div key={i.cheie} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4, opacity: i.abandonata ? 0.6 : 1 }}>
          <span>{i.operatie === 'anuleaza' ? 'anulare' : 'salvare'} {i.payload?.cod || ''} · {fmtData(i.la)}{i.abandonata ? ' · renunțat (se verifică în continuare)' : ''}{i.terminala ? ' · rezultat aflat, urma locală nu s-a putut șterge' : ''}{i.veche && !i.abandonata ? ' · din versiunea veche a ecranului: nu se retrimite; se lămurește din jurnalul serverului (altfel n-a fost executată)' : ''}</span>
          {poateScrie && !i.abandonata && !i.terminala && !i.veche && <button onClick={() => ctrl.retrimite(i.cheie)} disabled={st.ocupat} style={btnMic(G.ctc)} title="Aceeași cheie, aceeași cerere">↻ Retrimite identic</button>}
          {!i.abandonata && !i.terminala && <button onClick={() => ctrl.renunta(i.cheie)} disabled={st.ocupat} style={btnMic(G.muted)}>✕ Renunță</button>}
        </div>
      ))}
    </div>
  )
}

// lista de planșe a formularului: număr + fel pe rând, ordinea păstrată; „+ Planșă” până la plafonul din BD (planse_max)
function PlanseEditor({ optiuni, planse, blocat, onChange }) {
  const seteaza = (i, k, v) => onChange(planse.map((p, j) => (j === i ? { ...p, [k]: v } : p)))
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: G.muted, marginBottom: 4 }}>Planșele (număr / cod + fel; nicio planșă = necunoscute)</div>
      {!planse.length && <div style={{ fontSize: 12, color: G.yellow, marginBottom: 6 }}>Nicio planșă trecută (necunoscute).</div>}
      {planse.map((p, i) => (
        <div key={i} style={{ display: 'grid', gridTemplateColumns: '2fr 1.4fr auto', gap: 8, marginBottom: 6 }}>
          <input value={p.numar} disabled={blocat} onChange={e => seteaza(i, 'numar', e.target.value)} placeholder={`Planșa ${i + 1} (nr. desen)`} aria-label={`Numărul planșei ${i + 1}`} style={inputSt} />
          <select value={p.fel} disabled={blocat} onChange={e => seteaza(i, 'fel', e.target.value)} aria-label={`Felul planșei ${i + 1}`} style={inputSt}>
            {optiuni.planse_feluri.map(x => <option key={x} value={x}>{eticheta(ETICHETE_FEL_PLANSA, x)}</option>)}</select>
          <button onClick={() => onChange(planse.filter((_, j) => j !== i))} disabled={blocat} style={btnMic(G.red)} title="Scoate planșa din listă">✕</button>
        </div>
      ))}
      <button onClick={() => onChange([...planse, { numar: '', fel: 'necunoscut' }])} disabled={blocat || planse.length >= optiuni.planse_max} style={btnMic(G.ctc)}>+ Planșă</button>
    </div>
  )
}

function SubtraversareModal({ optiuni, carteId, existenta, unitati, tronsoane, faza, onClose, onTrimite }) {
  const [f, setF] = useState(() => formularDin(existenta, carteId))
  const b = faza !== 'editare'
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }))
  const r = payloadSubtraversare(f, optiuni, existenta)
  const cuTub = optiuni.tipuri_cu_tub.includes(f.tip)
  const cat = categorieCod(f.cod, optiuni)
  // unitățile ACTIVE de tip subtraversare + cea legată acum (chiar retrasă: legătura rămâne cât nu se schimbă)
  const unitOpt = unitati.filter(u => u.stare === 'activa' || String(u.id) === f.unitate)
  return (
    <Modal titlu={existenta ? `🛣️ Modifică ${existenta.cod} (versiunea ${existenta.versiune} → ${existenta.versiune + 1})` : '🛣️ Subtraversare nouă'} onClose={onClose} latime={760}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>Un câmp lăsat gol înseamnă „necunoscut”. Km ca pe planșă (14+355). Lungimea tubului se dă doar la „tub de protecție” (la lest / fir curent nu se aplică). Fiecare modificare cere motiv și rămâne în istoric.</div>
      <div style={{ fontSize: 12, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>Codurile: {optiuni.categorii.map(c => `${c} = ${etichetaCategorie(c, optiuni)}`).join(' · ')}. Codul nu are literă la final (litera ține de numele drumului, ex. „DJ 607A” → codul TD4).</div>
      <NotaFaza faza={faza} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 3fr', gap: 10 }}>
        <Camp label="Codul" hint={cat ? etichetaCategorie(cat, optiuni) : `${optiuni.categorii.join(' / ')} + nr.`}><input value={f.cod} disabled={b} onChange={set('cod')} placeholder="TD14" style={inputSt} /></Camp>
        <Camp label="Denumirea (ce se traversează)"><input value={f.denumire} disabled={b} onChange={set('denumire')} style={inputSt} /></Camp>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
        <Camp label="Km de la"><input value={f.km_start} disabled={b} onChange={set('km_start')} placeholder="14+355" style={inputSt} /></Camp>
        <Camp label="Km până la"><input value={f.km_end} disabled={b} onChange={set('km_end')} placeholder="14+387" style={inputSt} /></Camp>
        <Camp label="Lungimea țevii (m)"><input value={f.lungime_teava} disabled={b} onChange={set('lungime_teava')} style={inputSt} /></Camp>
      </div>
      <PlanseEditor optiuni={optiuni} planse={f.planse} blocat={b} onChange={planse => setF(x => ({ ...x, planse }))} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
        <Camp label="Tipul"><select value={f.tip} disabled={b} onChange={e => setF(x => ({ ...x, tip: e.target.value, lungime_tub: optiuni.tipuri_cu_tub.includes(e.target.value) ? x.lungime_tub : '' }))} style={inputSt}>
          {optiuni.tipuri.map(t => <option key={t} value={t}>{eticheta(ETICHETE_TIP, t)}</option>)}</select></Camp>
        <Camp label="Lungimea tubului (m)" hint={cuTub ? 'gol = necunoscută' : 'nu se aplică la acest tip'}><input value={f.lungime_tub} disabled={b || !cuTub} onChange={set('lungime_tub')} style={inputSt} /></Camp>
        <Camp label="Metoda"><select value={f.metoda} disabled={b} onChange={set('metoda')} style={inputSt}>
          {optiuni.metode.map(t => <option key={t} value={t}>{eticheta(ETICHETE_METODA, t)}</option>)}</select></Camp>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 10 }}>
        <Camp label="Execuția"><select value={f.executie} disabled={b} onChange={e => setF(x => ({ ...x, executie: e.target.value, data_executie: e.target.value === 'executat' ? x.data_executie : '' }))} style={inputSt}>
          {optiuni.executie.map(t => <option key={t} value={t}>{eticheta(ETICHETE_EXECUTIE, t)}</option>)}</select></Camp>
        <Camp label="Data execuției" hint="gol = necunoscută"><input type="date" value={f.data_executie} disabled={b || f.executie !== 'executat'} onChange={set('data_executie')} style={inputSt} /></Camp>
        <Camp label="Unitatea cărții (opțional)"><select value={f.unitate} disabled={b} onChange={set('unitate')} style={inputSt}>
          <option value="">— nelegată —</option>{unitOpt.map(u => <option key={u.id} value={u.id}>{u.cod}{u.stare !== 'activa' ? ' (retrasă)' : ''}</option>)}</select></Camp>
        <Camp label="Tronsonul (opțional)"><select value={f.tronson} disabled={b} onChange={set('tronson')} style={inputSt}>
          <option value="">— nelegat —</option>{tronsoane.map(t => <option key={t.id} value={t.id}>{t.cod}</option>)}</select></Camp>
      </div>
      <Camp label="Observații"><input value={f.observatii} disabled={b} onChange={set('observatii')} style={inputSt} /></Camp>
      {existenta && <Camp label="Motivul modificării (obligatoriu, rămâne în istoric)"><input value={f.motiv} disabled={b} onChange={set('motiv')} style={inputSt} /></Camp>}
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} />
    </Modal>
  )
}
function AnulareModal({ s, faza, onClose, onTrimite }) {
  const [motiv, setMotiv] = useState('')
  const r = payloadAnulare(s, motiv)
  return (
    <Modal titlu={`✕ Anulează subtraversarea ${s.cod}`} onClose={onClose} latime={560}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>Subtraversarea nu se șterge: rămâne „anulată”, cu motivul și istoricul. Codul se poate folosi din nou după anulare.</div>
      <NotaFaza faza={faza} />
      <Camp label="Motivul (obligatoriu, max. 500)"><textarea value={motiv} disabled={faza !== 'editare'} onChange={e => setMotiv(e.target.value)} rows={3} style={{ ...inputSt, resize: 'vertical' }} /></Camp>
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} eticheta="Anulează" culoare={G.red} />
    </Modal>
  )
}
// „plansa” = rândurile de istoric scrise înainte de 20270130a; „planse” = lista de după
const CAMPURI_ISTORIC = ['cod', 'denumire', 'unitate_id', 'tronson_id', 'km_start_m', 'km_end_m', 'lungime_teava_m', 'tip', 'lungime_tub_m', 'metoda', 'plansa', 'planse', 'executie', 'data_executie', 'observatii', 'stare']
const valIstoric = (v) => (Array.isArray(v) ? (v.length ? v.map(fmtPlansa).join('; ') : 'nicio planșă') : String(v ?? '—'))
function IstoricModal({ s, onClose }) {
  const [r, setR] = useState({ stare: 'incarc', randuri: [] })
  useEffect(() => {
    let viu = true
    toate('ctc_subtraversari_istoric', 'id, operatie, inainte, dupa, motiv, la', q => q.eq('subtraversare_id', s.id))
      .then(randuri => { if (viu) setR({ stare: 'gata', randuri }) })
      .catch(e => { if (viu) setR({ stare: 'eroare', randuri: [], mesaj: e?.message || 'eroare' }) })
    return () => { viu = false }
  }, [s.id])
  return (
    <Modal titlu={`🕘 Istoricul ${s.cod}`} onClose={onClose} latime={760}>
      {r.stare === 'incarc' ? <div style={{ fontSize: 12.5, color: G.muted }}>Se încarcă…</div>
        : r.stare === 'eroare' ? <div style={{ fontSize: 12.5, color: G.red }}>Istoricul nu s-a putut citi: {r.mesaj}</div>
          : !r.randuri.length ? <div style={{ fontSize: 12.5, color: G.muted }}>Nicio modificare de la creare (versiunea 1, {fmtData(s.creat_la)}).</div>
            : r.randuri.map(h => (
              <div key={h.id} style={{ borderBottom: `1px solid ${G.border}`, padding: '6px 0', fontSize: 12.5 }}>
                <div><b>{h.operatie === 'anulare' ? 'anulare' : `v${h.inainte?.versiune} → v${h.dupa?.versiune}`}</b> · {fmtData(h.la)} · motiv: {h.motiv}</div>
                {CAMPURI_ISTORIC.filter(k => JSON.stringify(h.inainte?.[k]) !== JSON.stringify(h.dupa?.[k])).map(k => (
                  <div key={k} style={{ color: G.muted }}>{k}: {valIstoric(h.inainte?.[k])} → {valIstoric(h.dupa?.[k])}</div>
                ))}
              </div>
            ))}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}><button onClick={onClose} style={btn(G.muted)}>Închide</button></div>
    </Modal>
  )
}

// controlerul cărții: creat o dată pe (carte, cont); demontat la ieșire
function useControler({ carteId, cont, citeste, showToast }) {
  const [s, setS] = useState(null)
  const ref = useRef(null)
  if (!ref.current) ref.current = creeazaControlerSubtraversari({ domeniu: carteId, cont, registru: registruLocal(), rpc: rpcReal, citeste, cheieNoua, contCurent, blocheaza: lacatBrowser,
    peToast: (m, t) => showToast(m, t), peSchimbare: setS })
  const ctrl = ref.current
  useEffect(() => { ctrl.incarca(); return () => ctrl.demonteaza() }, [ctrl])
  return { ctrl, st: s || ctrl.stare() }
}

function SubtraversariCarte({ cont, showToast, carte }) {
  const citeste = async (_domeniu, chei) => {
    const baza = await listeSiDrept()
    const [subtraversari, unitati, tronsoane, configuratii] = await Promise.all([
      toate('ctc_subtraversari', '*', q => q.eq('carte_id', carte.id)),
      toate('ctc_carte_unitati', 'id, cod, denumire, tip, stare, km_start_m, km_end_m, tronson_id', q => q.eq('carte_id', carte.id).eq('tip', 'subtraversare')),
      toate('executie_tronsoane', 'id, cod', q => q.eq('proiect_id', carte.proiect_id)),
      toate('ctc_carte_configuratii', 'id, versiune, stare', q => q.eq('carte_id', carte.id).eq('stare', 'activa')),
    ])
    const izo = await suduriCuTraversare(carte.proiect_id, baza.optiuni)
    return { ...baza, subtraversari, unitati, tronsoane, areConfiguratie: configuratii.length > 0, izo, jurnal: await jurnalIntentii(chei) }
  }
  const { ctrl, st } = useControler({ carteId: carte.id, cont, citeste, showToast })
  const [tronson, setTronson] = useState('')
  const [cuAnulate, setCuAnulate] = useState(false)
  const [istoric, setIstoric] = useState(null)
  const d = st.date
  const lista = useMemo(() => (d?.subtraversari || [])
    .filter(s => (cuAnulate || s.stare === 'activa') && (!tronson || String(s.tronson_id) === tronson))
    .sort((a, b) => (a.km_start_m ?? Infinity) - (b.km_start_m ?? Infinity) || a.cod.localeCompare(b.cod) || a.id - b.id), [d, cuAnulate, tronson])
  if (st.stare === 'incarc') return <section style={{ ...sectiune, color: G.muted, fontSize: 12.5 }}>Se încarcă subtraversările cărții…</section>
  if (st.stare !== 'gata') return <section style={{ ...sectiune, color: st.stare === 'eroare' ? G.red : G.yellow, fontSize: 12.5 }}>🛣️ {st.mesaj}</section>
  const o = d.optiuni
  const poateScrie = d.poateScrie === true && !!cont && d.areConfiguratie
  const unit = new Map(d.unitati.map(u => [u.id, u])), tr = new Map(d.tronsoane.map(t => [t.id, t]))
  const m = st.modal
  const nrSuduri = (s) => {
    if (!marcajIzometrie(s.cod, o)) return <span style={{ color: G.muted }} title="Izometria nu ține încă această categorie în cheia sudurii">—</span>
    if (d.izo.eroare) return <span style={{ color: G.yellow }} title={d.izo.eroare}>?</span>
    const x = sudurePeTraversare(d.izo.suduri, s.cod, o)
    return <span title={`suduri cu ${marcajIzometrie(s.cod, o)} în cheie (anulatele numărate separat)`}>{x.filter(z => z.stare !== 'anulata').length}{x.some(z => z.stare === 'anulata') ? ` (+${x.filter(z => z.stare === 'anulata').length} anul.)` : ''}</span>
  }
  return (
    <section style={sectiune}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
        <h4 style={{ margin: 0 }}>🛣️ Subtraversările cărții</h4>
        <div style={{ flex: 1 }} />
        <select value={tronson} onChange={e => setTronson(e.target.value)} style={{ ...inputSt, width: 180, padding: '6px 8px' }}>
          <option value="">toate tronsoanele</option>{d.tronsoane.map(x => <option key={x.id} value={x.id}>{x.cod}</option>)}
        </select>
        <label style={{ fontSize: 12, color: G.muted }}><input type="checkbox" checked={cuAnulate} onChange={e => setCuAnulate(e.target.checked)} /> și anulatele</label>
        <button onClick={ctrl.incarca} disabled={st.ocupat} style={btnMic(G.muted)}>↻ Recitește</button>
        {poateScrie && <button onClick={() => ctrl.deschide('salveaza', null)} disabled={st.ocupat || !!m} style={btn(G.ctc, true)}>+ Subtraversare</button>}
      </div>
      {d.poateScrie === false && <div style={{ fontSize: 12, color: G.muted, marginBottom: 8 }}>Contul are doar citire în CTC: acțiunile sunt ascunse.</div>}
      {d.poateScrie === null && <div style={{ fontSize: 12, color: G.yellow, marginBottom: 8 }}>Dreptul de scriere nu s-a putut verifica ({d.dreptEroare}): acțiunile sunt ascunse până la recitire.</div>}
      {d.poateScrie === true && !d.areConfiguratie && <div style={{ fontSize: 12, color: G.yellow, marginBottom: 8 }}>Cartea nu are încă o configurație activă (fila „Schelet carte”): subtraversările se adaugă după configurare.</div>}
      {d.izo.eroare && <div style={{ fontSize: 12, color: G.yellow, marginBottom: 8 }}>Sudurile din Izometrie nu s-au putut citi ({d.izo.eroare}): coloana „suduri” arată „?”, nu „0”.</div>}
      {st.avertisment && <div style={{ fontSize: 12, color: G.red, marginBottom: 10 }}>⚠ {st.avertisment}</div>}
      <DeLamurit st={st} ctrl={ctrl} poateScrie={poateScrie} />
      <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <Chip text={`${d.subtraversari.filter(s => s.stare === 'activa').length} active`} c="muted" />
        {d.subtraversari.some(s => s.stare === 'anulata') && <Chip text={`${d.subtraversari.filter(s => s.stare === 'anulata').length} anulate`} c="muted" />}
        {d.subtraversari.some(s => s.stare === 'activa' && (s.km_start_m == null || s.tip === 'necunoscut' || s.lungime_teava_m == null)) && <Chip text="date necunoscute la unele (km / tip / lungime)" c="yellow" />}
      </div>
      {!lista.length ? <div style={{ fontSize: 12.5, color: G.muted }}>Nicio subtraversare{tronson ? ' pe tronsonul ales' : ''}.</div> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['Cod', 'Denumire', 'Km', 'Țeavă', 'Tip', 'Tub', 'Metoda', 'Planșe', 'Execuția', 'Unitatea', 'Tronson', 'Suduri (Izometrie)', 'Ver.', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {lista.map(s => {
                const u = s.unitate_id ? unit.get(s.unitate_id) : null, t = s.tronson_id ? tr.get(s.tronson_id) : null, tb = stareTub(s, o)
                return (
                  <tr key={s.id} style={{ opacity: s.stare === 'anulata' ? 0.55 : 1 }}>
                    <td style={td}><b>{s.cod}</b><div style={{ fontSize: 11, color: G.muted }}>{etichetaCategorie(s.categorie, o)}</div></td>
                    <td style={td}>{s.denumire}{s.stare === 'anulata' && <div style={{ fontSize: 11, color: G.red }} title={s.motiv_anulare}>anulată · {s.motiv_anulare}</div>}</td>
                    <td style={td}>{s.km_start_m == null ? <span style={{ color: G.yellow }}>necunoscut</span> : `${fmtKm(s.km_start_m)} – ${fmtKm(s.km_end_m)}`}</td>
                    <td style={td}>{fmtLungime(s.lungime_teava_m) || <span style={{ color: G.yellow }}>necunoscută</span>}</td>
                    <td style={td}><span style={{ color: s.tip === 'necunoscut' ? G.yellow : G.text }}>{eticheta(ETICHETE_TIP, s.tip)}</span></td>
                    <td style={td}><Chip text={tb.text} c={tb.c} /></td>
                    <td style={td}>{eticheta(ETICHETE_METODA, s.metoda)}</td>
                    <td style={td}>{Array.isArray(s.planse) && s.planse.length
                      ? s.planse.map((p, i) => <div key={i} style={{ whiteSpace: 'nowrap' }}>{p.numar}<span style={{ fontSize: 11, color: p.fel === 'necunoscut' ? G.yellow : G.muted }}> · {eticheta(ETICHETE_FEL_PLANSA, p.fel)}</span></div>)
                      : <span style={{ color: G.yellow }}>necunoscute</span>}</td>
                    <td style={td}>{eticheta(ETICHETE_EXECUTIE, s.executie)}{s.executie === 'executat' && <div style={{ fontSize: 11, color: s.data_executie ? G.muted : G.yellow }}>{s.data_executie ? fmtData(s.data_executie) : 'data necunoscută'}</div>}</td>
                    <td style={td}>{!s.unitate_id ? '—' : !u ? <span style={{ color: G.red }}>negăsită</span> : <>{u.cod}{u.stare !== 'activa' && <div style={{ fontSize: 11, color: G.yellow }}>retrasă</div>}</>}</td>
                    <td style={td}>{!s.tronson_id ? '—' : t ? t.cod : <span style={{ color: G.red }}>negăsit</span>}</td>
                    <td style={td}>{nrSuduri(s)}</td>
                    <td style={td}>v{s.versiune}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      <button onClick={() => setIstoric(s)} style={btnMic(G.muted)} title="Istoricul modificărilor">🕘</button>
                      {poateScrie && s.stare === 'activa' && <>
                        <button onClick={() => ctrl.deschide('salveaza', s)} disabled={st.ocupat || !!m} style={{ ...btnMic(G.ctc), marginLeft: 4 }}>✎ Modifică</button>
                        <button onClick={() => ctrl.deschide('anuleaza', s)} disabled={st.ocupat || !!m} style={{ ...btnMic(G.red), marginLeft: 4 }}>✕ Anulează</button>
                      </>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {m?.tip === 'salveaza' && <SubtraversareModal key={m.sesiune} optiuni={o} carteId={carte.id} existenta={m.context} unitati={d.unitati} tronsoane={d.tronsoane} faza={m.faza}
        onClose={ctrl.inchideModal} onTrimite={(p) => ctrl.trimite(p)} />}
      {m?.tip === 'anuleaza' && <AnulareModal key={m.sesiune} s={m.context} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={(p) => ctrl.trimite(p)} />}
      {istoric && <IstoricModal s={istoric} onClose={() => setIstoric(null)} />}
    </section>
  )
}

function Subtraversari({ cont, showToast }) {
  const carti = useCarti(cont)
  const [carteId, setCarteId] = useState(null)
  const carte = carti.carti.find(c => c.id === carteId) || null
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <AlegeCarte carti={carti.carti} valoare={carteId} onChange={setCarteId} />
        {carti.stare === 'eroare' && <span style={{ fontSize: 12, color: G.red }}>Cărțile nu s-au putut citi: {carti.mesaj}</span>}
      </div>
      {carte ? <SubtraversariCarte key={`${cont || '-'}:${carte.id}`} cont={cont} showToast={showToast} carte={carte} />
        : <div style={{ fontSize: 12.5, color: G.muted }}>{carti.stare === 'incarc' ? 'Se încarcă cărțile…' : 'Alege cartea tehnică a proiectului.'}</div>}
    </div>
  )
}

export default function CtcSubtraversari() {
  const { showToast, ToastEl } = useToast()
  const cont = useContSesiune()
  return (
    <div style={{ padding: '18px 28px' }}>
      {cont === undefined ? <section style={{ ...sectiune, color: G.muted, fontSize: 12.5 }}>Se încarcă…</section>
        : <Subtraversari key={cont || '-'} cont={cont} showToast={showToast} />}
      {ToastEl}
    </div>
  )
}
