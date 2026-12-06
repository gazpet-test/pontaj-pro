// ════════════════════════════════════════════════════════════════
// CtcCarti.jsx — tab „Cărți tehnice": lista cărților + creare carte nouă.
// Schema: ctc_carti / ctc_templates / ctc_template_pozitii / ctc_documente_carte (PR #548, aplicată 30.09.2026).
// O singură carte pe proiect (Q2-B). Checklist-ul se populează din template, cu pozițiile repetabile
// clonate pe tronsoane / probe. Detaliul cărții: CtcCarteDetaliu.jsx.
// Crearea (migrarea 20270204b): prin RPC-ul fn_ctc_carte_creeaza, care deschide cartea și, pe un profil cu implicite, îi scrie ATOMIC configurația v1
// și regulile PVLA v1 din implicitele PROFILULUI (server), cu motivul „implicitele profilului <cod> v<n>” și autorul = cel care creează. Fără profil /
// profil fără implicite = carte fără configurație (ca azi). Checklist-ul din template rămâne pasul client de după creare (F1, neschimbat).
// L05: o cheie UUID pe cerere, scrisă local înaintea apelului; rezultat necunoscut = formular înghețat, doar „Retrimite identic”, lista recitită (controlerul
// ctcCarteNouaControler.js, fără React, testat). Fără migrare aplicată (RPC-ul / tabelul lipsesc) ecranul spune „încă neactiv” și NU creează nimic.
// Fără proiect în Execuție cartea se creează fără configurație / reguli chiar cu profil (serverul: proiect_id ar îngheța NULL); se aplică din „Schelet carte”.
// ════════════════════════════════════════════════════════════════
import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase.js'
import { G, inputSt, btn, btnMic, Modal, Camp, STATUS_CARTE_UI, BaraProgres, fmtData, useToast } from './ctcUi.jsx'
import { populeazaCarte } from './ctcDb.js'
import { PRESETURI_TRONSON, PRESETURI_PROBA, numeProba, etichetaTronson, esteProba } from './ctcUtil.js'
import { cheieNoua, creeazaRegistruIntentii, bucatiChei } from './ctcRegistru.js'
import { PREFIX_CARTE_NOUA, MESAJ_NEACTIV, MESAJ_IMPLICITE_NEACTIV, profilPropus, versiuniOferite, implicitePentru, rezumatImplicite, pregatesteCarteNoua } from './ctcCarteNoua.js'
import { creeazaControlerCarteNoua } from './ctcCarteNouaControler.js'
import { lacatBrowser } from './ctcPvlaControler.js'
import { toateDupa, esteTabelLipsa } from './CtcScheletCarte.jsx'
import CtcCarteDetaliu from './CtcCarteDetaliu.jsx'

const registruLocal = () => { try { return creeazaRegistruIntentii(window.localStorage, PREFIX_CARTE_NOUA) } catch (_) { return null } }
const rpcReal = async (nume, args) => { const r = await supabase.rpc(nume, args); return { data: r.data, error: r.error, status: r.status } }
const contCurent = async () => { const { data } = await supabase.auth.getSession(); return data?.session?.user?.id || null }
// rândurile proprii din jurnalul cheilor (RLS: doar ale contului), pe bucăți (L23)
async function jurnalCreari(chei) {
  const out = []
  for (const buc of bucatiChei(chei, 50)) {
    const j = await supabase.from('ctc_carte_intentii').select('cheie, rezultat').in('cheie', buc)
    if (j.error) throw j.error
    if ((j.data || []).length > buc.length || (j.data || []).some(r => !buc.includes(r.cheie))) throw new Error('jurnalul creărilor a întors altceva decât cheile cerute')
    out.push(...(j.data || []))
  }
  return out
}

function ChipsUnitati({ valori, onChange, preseturi, prefixFn, placeholder, culoare, dezactivat }) {
  const [txt, setTxt] = useState('')
  const adauga = (eticheta) => {
    const e = String(eticheta || '').trim()
    if (!e) return
    const val = prefixFn ? prefixFn(e) : e
    if (!valori.includes(val)) onChange([...valori, val])
    setTxt('')
  }
  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
        {valori.map(v => (
          <span key={v} style={{ background: culoare + '22', color: culoare, border: `1px solid ${culoare}55`, borderRadius: 14, padding: '2px 4px 2px 10px', fontSize: 12, fontWeight: 700 }}>
            {etichetaTronson(v)}
            <button disabled={dezactivat} onClick={() => onChange(valori.filter(x => x !== v))} style={{ background: 'none', border: 'none', color: culoare, cursor: 'pointer', fontSize: 13 }}>✕</button>
          </span>
        ))}
        {!valori.length && <span style={{ fontSize: 11.5, color: G.dim }}>niciuna (pozițiile repetabile vor apărea o singură dată)</span>}
      </div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
        <input value={txt} disabled={dezactivat} onChange={e => setTxt(e.target.value)} placeholder={placeholder} style={inputSt}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); adauga(txt) } }} />
        <button type="button" disabled={dezactivat} onClick={() => adauga(txt)} style={btn(culoare)}>Adaugă</button>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
        {preseturi.filter(p => !valori.includes(prefixFn ? prefixFn(p) : p)).map(p => (
          <button key={p} type="button" disabled={dezactivat} onClick={() => adauga(p)}
            style={{ background: 'transparent', color: G.muted, border: `1px dashed ${G.border}`, borderRadius: 12, padding: '2px 9px', fontSize: 11, cursor: 'pointer' }}>+ {p}</button>
        ))}
      </div>
    </div>
  )
}

// previzualizarea implicitelor profilului ales (ce va primi cartea ca configurație v1 / reguli v1), citite de pe server. Stările citirii sunt DISTINCTE
// (L12 / L18): 'ok' (lista e adevărul), 'eroare' (nu se poate previzualiza; serverul aplică oricum ce există), 'neactivat' (vederea implicitelor active
// lipsește = migrarea 20270206a neaplicată; serverul ar aplica atunci implicitele v1 ale 20270204b, deci previzualizarea NU se afirmă); o listă goală
// înseamnă „fără implicite” doar la 'ok'.
function Implicite({ profilVersiuneId, implicite, implStare, reguliImplicite, reguliStare, optiuni, areProiect }) {
  if (!profilVersiuneId) return <div style={{ fontSize: 12, color: G.muted }}>Fără profil: cartea se creează <b>fără configurație</b> (ca azi); se configurează apoi din „Schelet carte”.</div>
  if (!areProiect) return <div style={{ fontSize: 12, color: G.yellow }}>Fără proiect în Execuție, cartea se creează <b>fără configurație și fără reguli PVLA</b> chiar cu profil (o configurație ar bloca legarea proiectului mai târziu); implicitele profilului se aplică din „Schelet carte” după legarea proiectului.</div>
  if (implStare === 'eroare') return <div style={{ fontSize: 12, color: G.red }}>Implicitele profilului nu s-au putut citi de pe server (eroare la încărcare): nu se poate previzualiza ce primește cartea. Reîncarcă pagina; dacă trimiți acum, serverul aplică implicitele care există.</div>
  if (implStare === 'neactivat') return <div style={{ fontSize: 12, color: G.yellow }}>{MESAJ_IMPLICITE_NEACTIV}</div>
  const impl = implicitePentru(implicite, profilVersiuneId)
  if (!impl) return <div style={{ fontSize: 12, color: G.yellow }}>Profilul ales nu are implicite pe server (confirmat): cartea se creează fără configurație și fără reguli (nu e eroare).</div>
  const rz = rezumatImplicite(impl, optiuni)
  const reg = reguliStare === 'ok' ? ((reguliImplicite || []).find(r => Number(r.profil_versiune_id) === Number(profilVersiuneId)) || null) : null
  return (
    <div style={{ fontSize: 12, color: G.muted, lineHeight: 1.5 }}>
      <div>Cartea primește la creare <b>configurația v1 din implicitele profilului</b> (motivul se scrie automat; autorul = tu):</div>
      {optiuni ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 14px', marginTop: 4 }}>
            {rz.numerotare.map(([e, v]) => <div key={e}>Numerotare {e}: <span style={{ color: G.text }}>{v}</span></div>)}
          </div>
          <div style={{ marginTop: 4 }}>Setări necunoscute (nedecise de owner, rămân „necunoscut” până la o decizie): <b style={{ color: rz.necunoscute ? G.yellow : G.green }}>{rz.necunoscute}</b> · Volume: {rz.volume.join(', ')}</div>
        </>
      ) : <div style={{ color: G.yellow, marginTop: 4 }}>Listele de valori nu s-au putut citi: setările nu se pot rezuma aici (serverul le aplică exact din implicite).</div>}
      {rz.sursa && <div style={{ fontSize: 11, color: G.dim }}>{rz.sursa}</div>}
      <div style={{ marginTop: 4 }}>
        {reguliStare !== 'ok' ? <span style={{ color: G.yellow }}>Implicitele de reguli PVLA nu s-au putut citi: nu se poate spune aici dacă cartea primește reguli (serverul le aplică dacă există).</span>
          : reg ? <>Și <b>regulile PVLA v1</b> din implicitele profilului (deciziile owner-ului din catalogul PVLA).</>
            : <span style={{ color: G.yellow }}>Profilul nu are implicite de reguli PVLA pe server (confirmat): regulile rămân de salvat din „Catalog PVLA”.</span>}
      </div>
    </div>
  )
}

function CarteNouaModal({ ctrl, st, proiecte, templates, proiecteCuCarte, profiluri, versiuni, catalogStare = 'ok', implicite, implStare, reguliImplicite, reguliStare, optiuni, poateProfil, showToast }) {
  const oferite = useMemo(() => versiuniOferite(profiluri, versiuni), [profiluri, versiuni])
  const [f, setF] = useState(() => {
    const t = templates[0] || null
    return { proiect_id: '', template_id: t ? String(t.id) : '', profil_versiune_id: poateProfil ? (profilPropus(profiluri, versiuni, t) ?? '') : '', denumire_obiectiv: '', beneficiar_nume: '', numar_contract: '', data_contract: '', localitate: '', judet: '' }
  })
  const [unitati, setUnitati] = useState([])
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))
  const tronsoane = unitati.filter(u => !esteProba(u))
  const probe = unitati.filter(esteProba)
  const faza = st.formular?.faza || 'editare'
  const b = faza !== 'editare'

  const alegeTemplate = (id) => {
    const t = templates.find(x => String(x.id) === String(id))
    setF(prev => ({ ...prev, template_id: id, profil_versiune_id: poateProfil ? (profilPropus(profiluri, versiuni, t) ?? '') : '' }))
  }
  const alegeProiect = (id) => {
    const p = proiecte.find(x => String(x.id) === String(id))
    setF(prev => ({
      ...prev, proiect_id: id,
      denumire_obiectiv: p ? (prev.denumire_obiectiv || p.nume || '') : prev.denumire_obiectiv,
      beneficiar_nume: p ? (prev.beneficiar_nume || p.beneficiar || '') : prev.beneficiar_nume,
      numar_contract: p ? (prev.numar_contract || p.nr_contract || '') : prev.numar_contract,
      data_contract: p ? (prev.data_contract || p.data_contract || '') : prev.data_contract,
    }))
    if (p?.beneficiar) {
      const t = templates.find(t => p.beneficiar.toLowerCase().includes(String(t.beneficiar_nume).toLowerCase()))
      if (t) alegeTemplate(String(t.id))
    }
  }
  const r = pregatesteCarteNoua({ ...f, tronsoane: unitati }, { proiecte, templates, versiuni })
  // „fără profil” trebuie să fie o ALEGERE, nu un necunoscut (L18): dreptul CTC neverificat (apelul a picat: poateProfil = null) sau catalogul profilurilor
  // necitit la un cont care POATE alege profil = crearea NOUĂ e oprită, cu explicație; dreptul confirmat „false” = fără profil, ca azi
  const dreptNecunoscut = poateProfil === null
  const catalogBlocat = dreptNecunoscut || (poateProfil === true && catalogStare === 'eroare')
  const motivBlocat = dreptNecunoscut ? 'Dreptul CTC nu s-a putut verifica (apelul a picat): nu creez cartea cu profilul „necunoscut” drept „fără profil”. Reîncarcă pagina.'
    : 'Catalogul profilurilor nu s-a putut citi: nu creez cartea „fără profil” din greșeală. Reîncarcă pagina.'
  const trimite = () => {
    if (faza === 'lamurire') { ctrl.trimite(null); return }
    if (catalogBlocat) { showToast(motivBlocat, 'error'); return }
    if (r.erori) { showToast(r.erori[0], 'error'); return }
    ctrl.trimite(r.args)
  }
  return (
    <Modal titlu="➕ Carte tehnică nouă" onClose={() => ctrl.inchide()} latime={680}>
      {faza === 'lamurire' && <div style={{ fontSize: 12.5, color: G.yellow, marginBottom: 10 }}>⏳ Rezultatul creării e necunoscut: cererea se poate doar retrimite IDENTIC (aceeași cheie — serverul nu creează a doua carte) sau lăsa „de lămurit” (Închide).</div>}
      <Camp label="Proiect din Execuție" hint="Completează automat beneficiarul și contractul. O singură carte pe proiect. Fără proiect: cartea nu primește configurație / reguli PVLA la creare și o pot deschide doar conturile nerestrânse.">
        <select value={f.proiect_id} disabled={b} onChange={e => alegeProiect(e.target.value)} style={inputSt}>
          <option value="">— fără proiect în Execuție —</option>
          {proiecte.map(p => {
            const are = proiecteCuCarte.has(p.id)
            return <option key={p.id} value={p.id} disabled={are}>{(p.cod_intern ? p.cod_intern + ' · ' : '') + (p.nume || '#' + p.id)}{are ? ' (are deja carte)' : ''}</option>
          })}
        </select>
      </Camp>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Camp label="Template (beneficiar)">
          <select value={f.template_id} disabled={b} onChange={e => alegeTemplate(e.target.value)} style={inputSt}>
            {!templates.length && <option value="">— niciun template activ —</option>}
            {templates.map(t => <option key={t.id} value={t.id}>{t.denumire}</option>)}
          </select>
        </Camp>
        <Camp label="Profilul cărții (configurația din implicite)" hint={dreptNecunoscut ? 'Dreptul CTC NU s-a putut verifica (apelul a picat): profilul e necunoscut, nu „fără profil”; crearea e oprită. Reîncarcă pagina.' : catalogBlocat ? 'Catalogul profilurilor NU s-a putut citi (eroare la încărcare): nu e „fără profil”, e necunoscut. Reîncarcă pagina.' : poateProfil === true && catalogStare === 'neactivat' ? 'Catalogul profilurilor nu există pe server (migrarea neaplicată).' : poateProfil ? 'Propus după beneficiarul template-ului; schimbă-l dacă nu e cel potrivit.' : 'Contul nu are dreptul de scriere pe modulul CTC: cartea se creează fără profil (ca azi).'}>
          <select value={f.profil_versiune_id} disabled={b || !poateProfil || catalogBlocat} onChange={e => set('profil_versiune_id', e.target.value ? Number(e.target.value) : '')} style={inputSt}>
            <option value="">— fără profil (fără configurație) —</option>
            {oferite.map(v => <option key={v.id} value={v.id}>{v.eticheta}</option>)}
          </select>
        </Camp>
      </div>
      <div style={{ background: G.card2, border: `1px solid ${G.border}`, borderRadius: 8, padding: '8px 12px', marginBottom: 12 }}>
        <Implicite profilVersiuneId={f.profil_versiune_id} implicite={implicite} implStare={implStare} reguliImplicite={reguliImplicite} reguliStare={reguliStare} optiuni={optiuni} areProiect={!!f.proiect_id} />
      </div>
      <Camp label="Denumire obiectiv *"><input value={f.denumire_obiectiv} disabled={b} onChange={e => set('denumire_obiectiv', e.target.value)} style={inputSt} placeholder="Punere în siguranță subtraversare râu …" /></Camp>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Camp label="Beneficiar"><input value={f.beneficiar_nume} disabled={b} onChange={e => set('beneficiar_nume', e.target.value)} style={inputSt} /></Camp>
        <Camp label="Nr. contract"><input value={f.numar_contract} disabled={b} onChange={e => set('numar_contract', e.target.value)} style={inputSt} /></Camp>
        <Camp label="Data contract"><input type="date" value={f.data_contract || ''} disabled={b} onChange={e => set('data_contract', e.target.value)} style={inputSt} /></Camp>
        <Camp label="Localitate"><input value={f.localitate} disabled={b} onChange={e => set('localitate', e.target.value)} style={inputSt} /></Camp>
        <Camp label="Județ"><input value={f.judet} disabled={b} onChange={e => set('judet', e.target.value)} style={inputSt} /></Camp>
      </div>
      <Camp label="Tronsoane de execuție" hint="Pozițiile de execuție (PVLA, suduri, buletine) se repetă pe fiecare tronson. Se pot adăuga și ulterior.">
        <ChipsUnitati valori={tronsoane} dezactivat={b} onChange={v => setUnitati([...v, ...probe])} preseturi={PRESETURI_TRONSON} placeholder="ex. FOD, Mal drept, Conductă Dn400…" culoare={G.blue} />
      </Camp>
      <Camp label="Probe de presiune" hint="Fiecare probă are PV de fază determinantă + PV probă + diagramă.">
        <ChipsUnitati valori={probe} dezactivat={b} onChange={v => setUnitati([...tronsoane, ...v])} preseturi={PRESETURI_PROBA} prefixFn={numeProba} placeholder="ex. rezistență întreg fir…" culoare={G.orange} />
      </Camp>
      {faza === 'editare' && r.erori && f.denumire_obiectiv && <div style={{ fontSize: 12, color: G.red, marginBottom: 8 }}>{r.erori.join(' · ')}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
        <button onClick={() => ctrl.inchide()} style={btn(G.muted)}>{faza === 'lamurire' ? 'Închide (rămâne de lămurit)' : 'Anulează'}</button>
        <button onClick={trimite} disabled={faza === 'trimitere' || st.stare === 'neactivat' || (catalogBlocat && faza !== 'lamurire')} title={catalogBlocat && faza !== 'lamurire' ? motivBlocat : ''} style={{ ...btn(G.ctc, true), opacity: faza === 'trimitere' || (catalogBlocat && faza !== 'lamurire') ? 0.6 : 1 }}>
          {faza === 'trimitere' ? 'Se creează…' : faza === 'lamurire' ? '↻ Retrimite identic' : 'Creează cartea'}
        </button>
      </div>
    </Modal>
  )
}

// creările rămase „de lămurit” (trimise din acest browser de contul tău, rezultat necunoscut; nu apar încă în jurnalul serverului)
function DeLamurit({ st, ctrl }) {
  if (!st.deLamurit.length) return null
  return (
    <div style={{ fontSize: 12.5, color: G.yellow, background: G.yellow + '14', border: `1px solid ${G.yellow}55`, borderRadius: 8, padding: '8px 12px', marginBottom: 12 }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>⏳ Creări de lămurit (rezultat necunoscut; nu apar încă în jurnalul serverului)</div>
      {st.deLamurit.map(i => (
        <div key={i.cheie} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4, opacity: i.abandonata ? 0.6 : 1 }}>
          <span>„{i.payload?.p_denumire_obiectiv || 'carte'}” · {fmtData(i.la)}{i.abandonata ? ' · renunțat (se verifică în continuare)' : ''}{i.terminala ? ' · rezultat aflat, urma locală nu s-a putut șterge' : ''}</span>
          {!i.abandonata && !i.terminala && <button onClick={() => ctrl.retrimite(i.cheie)} disabled={st.ocupat} style={btnMic(G.ctc)} title="Aceeași cheie, aceeași cerere">↻ Retrimite identic</button>}
          {!i.abandonata && !i.terminala && <button onClick={() => ctrl.renunta(i.cheie)} disabled={st.ocupat} style={btnMic(G.muted)}>✕ Renunță</button>}
        </div>
      ))}
    </div>
  )
}

// citirea unei liste de pe server, cu starea ei ('ok' | 'eroare' | 'neactivat'), nu doar cu lista (eroarea ≠ listă goală, L18); starea vine din citirea
// EFECTIVĂ (toateDupa propagă eroarea oricărei pagini, cu codul ei: 42P01 / PGRST205 = tabelul lipsește = migrarea neaplicată)
async function citireCuStare(fn) {
  try { return { date: await fn(), stare: 'ok', eroare: null } } catch (e) { return { date: [], stare: esteTabelLipsa(e) ? 'neactivat' : 'eroare', eroare: e?.message || 'eroare' } }
}

export default function CtcCarti({ profile }) {
  const { showToast, ToastEl } = useToast()
  const cont = profile?.id || null
  const [carti, setCarti] = useState([])
  const [prog, setProg] = useState({})
  const [proiecte, setProiecte] = useState([])
  const [templates, setTemplates] = useState([])
  const [profil, setProfil] = useState({ profiluri: [], versiuni: [], catalogStare: 'ok', implicite: [], implStare: 'ok', reguliImplicite: [], reguliStare: 'ok', optiuni: null, poateProfil: null })
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [deschisa, setDeschisaRaw] = useState(null)
  const [ctrlSt, setCtrlSt] = useState(null)
  const [avertCarte, setAvertCarte] = useState(null)   // { carteId, mesaj }: cartea s-a creat, dar checklist-ul nu (rămâne vizibil până la deschidere / închidere)
  const dupaCreare = useRef(null)
  const recitire = useRef(null)
  const gen = useRef(0)   // L24: generația încărcării; rezultatele vechi nu se mai aplică
  const nav = useRef(0)   // L24: generația NAVIGĂRII (listă ↔ detaliu): o continuare pornită înaintea unei navigări nu mai schimbă ecranul
  const navLaTrimitere = useRef(0)   // generația navigării la PORNIREA cererii (nu la răspuns): deschiderea automată a cărții create cere aceeași navigare
  const setDeschisa = (id) => { nav.current++; setDeschisaRaw(id) }
  // controlerul e al CONTULUI sesiunii: la schimbarea contului (fără remontare) se demontează cel vechi și se face altul (L08 / L24)
  const ctrl = useMemo(() => creeazaControlerCarteNoua({
    cont, registru: registruLocal(), rpc: rpcReal, citesteJurnal: jurnalCreari, cheieNoua, contCurent, blocheaza: lacatBrowser,
    peToast: (m, t) => showToast(m, t), peSchimbare: setCtrlSt, peCreata: (d) => dupaCreare.current?.(d), peRecitire: () => recitire.current?.(),
  }), [cont])   // showToast stabil (useCallback [])
  // la schimbarea contului se resetează și ce ține de contul precedent: cartea deschisă, avertismentul checklist-ului, navigarea
  useEffect(() => { setCtrlSt(null); setAvertCarte(null); nav.current++; setDeschisaRaw(null); return () => { ctrl.demonteaza() } }, [ctrl])
  const st = ctrlSt || ctrl.stare()
  // controlerul văzut de ecran: trimiterea / retrimiterea rețin generația navigării din momentul PORNIRII cererii (L24)
  const ctrlUi = useMemo(() => ({ ...ctrl,
    trimite: (args) => { navLaTrimitere.current = nav.current; return ctrl.trimite(args) },
    retrimite: (cheie) => { navLaTrimitere.current = nav.current; return ctrl.retrimite(cheie) },
  }), [ctrl])

  const incarca = useCallback(async () => {
    const g = ++gen.current
    setLoading(true)
    const [rC, rG, rP, rT, rD, rO, pr, vs, impl, reg] = await Promise.all([
      supabase.from('ctc_carti').select('*').order('updated_at', { ascending: false }),
      supabase.from('v_ctc_carti_progres').select('*'),
      supabase.from('executie_proiecte').select('id, nume, cod_intern, beneficiar, nr_contract, data_contract, contract_id, activ').order('nume'),
      supabase.from('ctc_templates').select('*').eq('activ', true).order('beneficiar_nume'),
      supabase.rpc('fn_ctc_drept', { p_scriere: true }),
      supabase.rpc('fn_ctc_config_optiuni'),
      // profilurile și implicitele (server, pe pagini până la pagina goală, L23): un cont fără modulul CTC nu le vede (RLS) și creează fără profil, ca azi;
      // tabelul implicitelor lipsă = migrarea neaplicată ('neactivat'); eroare = 'eroare' (NU „fără implicite”)
      citireCuStare(() => toateDupa(supabase, 'ctc_profiluri', '*', 'id')),
      citireCuStare(() => toateDupa(supabase, 'ctc_profil_versiuni', '*', 'id')),
      citireCuStare(() => toateDupa(supabase, 'v_ctc_config_implicite_active', '*', 'profil_versiune_id')),   // implicitele ACTIVE (ultima versiune; 20270206a)
      citireCuStare(() => toateDupa(supabase, 'ctc_pvla_reguli_implicite', 'profil_versiune_id, sursa', 'profil_versiune_id')),
    ])
    if (g !== gen.current) return
    const err = rC.error || rG.error || rP.error || rT.error
    if (err) showToast('Eroare la încărcare: ' + err.message, 'error')
    if (impl.stare === 'eroare') showToast('Implicitele profilului nu s-au putut citi: ' + impl.eroare, 'error')
    setCarti(rC.data || [])
    setProg(Object.fromEntries((rG.data || []).map(g => [g.carte_id, g])))
    setProiecte(rP.data || [])
    setTemplates(rT.data || [])
    // catalogul profilurilor (profiluri + versiuni): eroarea la citire NU e „fără profil” — formularul o spune și nu lasă crearea „fără profil” din greșeală
    const catalogStare = pr.stare === 'ok' && vs.stare === 'ok' ? 'ok' : (pr.stare === 'neactivat' || vs.stare === 'neactivat') ? 'neactivat' : 'eroare'
    if (catalogStare === 'eroare') showToast('Catalogul profilurilor nu s-a putut citi: ' + (pr.eroare || vs.eroare), 'error')
    setProfil({ profiluri: pr.date, versiuni: vs.date, catalogStare, implicite: impl.date, implStare: impl.stare, reguliImplicite: reg.date, reguliStare: reg.stare,
      optiuni: rO.error ? null : rO.data, poateProfil: rD.error ? null : rD.data === true })
    setLoading(false)
    await ctrl.reconciliaza()
  }, [ctrl])   // showToast e stabil (useCallback []); nu-l punem în deps ca să nu buclăm
  useEffect(() => { incarca() }, [incarca])
  // recitirea cerută de controler după un rezultat necunoscut / conflict: lista cărților de pe server (cartea poate exista), apoi reconcilierea cheilor
  recitire.current = async () => {
    const g = gen.current
    const [rC, rG] = await Promise.all([supabase.from('ctc_carti').select('*').order('updated_at', { ascending: false }), supabase.from('v_ctc_carti_progres').select('*')])
    if (g !== gen.current) return
    if (!rC.error) setCarti(rC.data || [])
    if (!rG.error) setProg(Object.fromEntries((rG.data || []).map(x => [x.carte_id, x])))
    await ctrl.reconciliaza()
  }
  // după o creare reușită: checklist-ul din template (pasul client, ca azi; idempotent), apoi detaliul cărții. Eșecul checklist-ului = cartea EXISTĂ:
  // avertismentul rămâne vizibil în listă (nu se pierde la schimbarea ecranului), cu deschiderea cărții la cerere; din detaliu se completează din template
  dupaCreare.current = async (d) => {
    const g = gen.current, n = navLaTrimitere.current   // navigarea de la PORNIREA cererii, nu de la răspuns
    if (!d?.carte) { await incarca(); return }
    let eroare = null
    try { await populeazaCarte(d.carte) } catch (e) { eroare = e?.message || 'eroare' }
    if (g !== gen.current) return
    if (eroare) {
      setAvertCarte({ carteId: d.carteId, mesaj: `Cartea #${d.carteId} s-a creat, dar checklist-ul din template nu s-a populat (${eroare}). Deschide cartea și apasă „Completează din template”.` })
      await recitire.current?.()
      return
    }
    // utilizatorul a navigat între timp (a deschis altă carte): nu-i înlocuim ecranul; cartea nouă e în listă
    if (n !== nav.current) { await recitire.current?.(); return }
    setDeschisa(d.carteId)
  }

  const pjMap = useMemo(() => Object.fromEntries(proiecte.map(p => [p.id, p])), [proiecte])
  const proiecteCuCarte = useMemo(() => new Set(carti.filter(c => c.proiect_id).map(c => c.proiect_id)), [carti])
  const filtrate = useMemo(() => {
    const s = search.trim().toLowerCase()
    if (!s) return carti
    return carti.filter(c => [c.denumire_obiectiv, c.beneficiar_nume, c.numar_contract, c.localitate, pjMap[c.proiect_id]?.cod_intern, pjMap[c.proiect_id]?.nume]
      .some(v => String(v || '').toLowerCase().includes(s)))
  }, [carti, search, pjMap])

  const kpi = useMemo(() => ({
    total: carti.length,
    inLucru: carti.filter(c => c.status === 'in_lucru').length,
    predate: carti.filter(c => c.status === 'predata').length,
    docs: Object.values(prog).reduce((s, g) => s + (g.pozitii_incarcate || 0), 0),
  }), [carti, prog])

  if (deschisa) {
    return <CtcCarteDetaliu carteId={deschisa} profile={profile} onBack={() => { setDeschisa(null); incarca() }} />
  }

  return (
    <div style={{ padding: '24px 28px', maxWidth: 1300, margin: '0 auto' }}>
      {ToastEl}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 12, marginBottom: 20 }}>
        {[['📑', 'Cărți tehnice', kpi.total, G.ctc], ['🛠', 'În lucru', kpi.inLucru, G.yellow], ['📦', 'Predate', kpi.predate, G.green], ['📄', 'Documente încărcate', kpi.docs, G.blue]].map(([em, lbl, val, col]) => (
          <div key={lbl} style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: '14px 16px' }}>
            <div style={{ fontSize: 11, color: G.muted, fontWeight: 700, marginBottom: 6 }}>{em} {lbl.toUpperCase()}</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: col }}>{val}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
        <button onClick={() => ctrl.deschide()} disabled={st.stare === 'neactivat' || st.ocupat} style={{ ...btn(G.ctc, true), opacity: st.stare === 'neactivat' ? 0.5 : 1 }} title={st.stare === 'neactivat' ? MESAJ_NEACTIV : ''}>➕ Carte nouă</button>
        <div style={{ flex: 1 }} />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="🔍 Caută carte / beneficiar / proiect / contract…"
          style={{ ...inputSt, width: 320 }} />
      </div>
      {st.stare === 'neactivat' && <div style={{ fontSize: 12.5, color: G.yellow, marginBottom: 12 }}>{st.mesaj}</div>}
      {st.mesaj && st.stare !== 'neactivat' && <div style={{ fontSize: 12.5, color: G.yellow, marginBottom: 12 }}>⚠ {st.mesaj}</div>}
      {avertCarte && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12.5, color: G.yellow, background: G.yellow + '14', border: `1px solid ${G.yellow}55`, borderRadius: 8, padding: '8px 12px', marginBottom: 12 }}>
          <span style={{ flex: 1 }}>⚠ {avertCarte.mesaj}</span>
          <button onClick={() => { const id = avertCarte.carteId; setAvertCarte(null); setDeschisa(id) }} style={btnMic(G.ctc)}>Deschide cartea</button>
          <button onClick={() => setAvertCarte(null)} style={btnMic(G.muted)}>✕</button>
        </div>
      )}
      <DeLamurit st={st} ctrl={ctrlUi} />

      {loading && <div style={{ padding: 40, textAlign: 'center', color: G.muted }}>Se încarcă…</div>}

      {!loading && !filtrate.length && (
        <div style={{ padding: 50, textAlign: 'center', background: G.surface, borderRadius: 12, border: `1px dashed ${G.border}` }}>
          <div style={{ fontSize: 36, marginBottom: 10 }}>📑</div>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>{search ? 'Nicio carte pe căutarea curentă.' : 'Nicio carte tehnică încă.'}</div>
          {!search && <div style={{ fontSize: 12, color: G.muted }}>Apasă „➕ Carte nouă": alegi proiectul, template-ul beneficiarului, profilul (configurația din implicite) și tronsoanele, iar checklist-ul se populează singur.</div>}
        </div>
      )}

      {!loading && filtrate.map(c => {
        const g = prog[c.id] || {}
        const stC = STATUS_CARTE_UI[c.status] || STATUS_CARTE_UI.in_lucru
        const p = pjMap[c.proiect_id]
        return (
          <div key={c.id} onClick={() => setDeschisa(c.id)} style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: '14px 18px', marginBottom: 12, cursor: 'pointer' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <span style={{ fontSize: 18 }}>📑</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.denumire_obiectiv}</div>
                <div style={{ fontSize: 11.5, color: G.muted, marginTop: 2 }}>
                  {[c.beneficiar_nume, p && (p.cod_intern || p.nume), c.numar_contract && 'contract ' + c.numar_contract, [c.localitate, c.judet].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}
                </div>
              </div>
              <span style={{ background: stC.color + '22', color: stC.color, border: `1px solid ${stC.color}55`, borderRadius: 12, padding: '2px 11px', fontSize: 11, fontWeight: 800 }}>{stC.label}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 12 }}>
              <div style={{ flex: 1 }}><BaraProgres valoare={g.pozitii_incarcate || 0} total={g.pozitii_aplicabile || 0} color={g.obligatorii_lipsa ? G.blue : G.green} /></div>
              <span style={{ fontWeight: 800, minWidth: 90 }}>{g.pozitii_incarcate || 0}/{g.pozitii_aplicabile || 0} documente</span>
              <span style={{ color: g.obligatorii_lipsa ? G.orange : G.green, minWidth: 130 }}>{g.obligatorii_lipsa ? `⚠ ${g.obligatorii_lipsa} obligatorii lipsă` : '✓ obligatorii complete'}</span>
              <span style={{ color: G.muted, minWidth: 70 }}>{g.total_pagini || 0} pag.</span>
              <span style={{ color: G.dim, minWidth: 80 }}>{fmtData(c.updated_at)}</span>
            </div>
          </div>
        )
      })}

      {st.formular && (
        <CarteNouaModal key={st.formular.sesiune} ctrl={ctrlUi} st={st} proiecte={proiecte} templates={templates} proiecteCuCarte={proiecteCuCarte}
          profiluri={profil.profiluri} versiuni={profil.versiuni} catalogStare={profil.catalogStare} implicite={profil.implicite} implStare={profil.implStare} reguliImplicite={profil.reguliImplicite} reguliStare={profil.reguliStare}
          optiuni={profil.optiuni} poateProfil={profil.poateProfil} showToast={showToast} />
      )}
    </div>
  )
}
