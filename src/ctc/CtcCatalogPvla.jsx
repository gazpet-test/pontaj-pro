// CtcCatalogPvla.jsx — fila „📑 Catalog PVLA” din CTC (S4a, migrarea 20270131a; contractul: docs/ctc/S4_PVLA.md §1, §2.1–§2.3, §4).
// Pe carte (= proiect): (1) regulile PVLA ale cărții (deciziile owner-ului ca parametri, versionate; implicitele profilului propuse); (2) catalogul fazelor pe
// lanțuri (faza, obiectul, obligativitatea, formularul + BM, „P sondaj”, rândurile PCCVI propuse și legăturile confirmate, textul fix al cărții: aprobat /
// în lucru / versiunile) cu fluxul D12 — propune CTC-ul titular, confirmă RTE-ul titular, aprobă MP-ul / owner-ul (butoanele după rolurile CALCULATE de server,
// fn_ctc_pvla_rolurile_mele); (3) programul de control pe coloane (preluarea modelului, coloanele fiecărui rând). Fără migrare aplicată fila arată „încă
// neactiv” și nu scrie nimic (42P01 / PGRST202 / PGRST205). Acțiunile trec prin controlerul FĂRĂ React ctcPvlaControler.js (L05: o cheie pe intenție,
// formular înghețat după un rezultat necunoscut; L24). L23: tabelele keyset pe cheia lor, până la pagina goală.
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { paginareKeyset } from '../hrDeciziiUtil.js'
import { G, inputSt, btn, btnMic, Modal, Camp, fmtData, useToast } from './ctcUi.jsx'
import { cheieNoua, creeazaRegistruIntentii, bucatiChei } from './ctcRegistru.js'
import { Chip, th, td, useCarti, AlegeCarte, useContSesiune } from './CtcWpsSudori.jsx'
import {
  PREFIX_PVLA, optiuniPvlaValide, ETICHETE_LANT, ETICHETE_OBIECT, ETICHETE_FORMULAR, ETICHETE_OBLIG, ETICHETE_CONDITIE, ETICHETE_STARE_TEXT, CULOARE_STARE_TEXT,
  ETICHETE_REGULI, ETICHETE_DA_NU, ETICHETE_ISC, eticheta, payloadText, formularTextDin, pasiPermisi, payloadDecizie, formularReguliDin, payloadReguli, reguliIdentice,
  formularColoaneDin, payloadColoane, propuneriPccvi, payloadLegatura, payloadRetragere, grupeazaCatalog, jurnalNormalizat, OPERATII, poateRetrimite,
} from './ctcPvla.js'
import { creeazaControlerPvla, lacatBrowser } from './ctcPvlaControler.js'

const sectiune = { background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16 }
// keyset pe id (helper-ul comun), până la pagina goală
const toate = (tabel, select, filtre = (q => q)) => paginareKeyset((ultim, n) => {
  const q = filtre(supabase.from(tabel).select(select)).order('id', { ascending: true }).limit(n)
  return ultim == null ? q : q.gt('id', ultim)
})
// keyset pe altă coloană unică (tabelele fără id: coloanele PCCVI pe rand_id, implicitele pe profil_versiune_id), aceeași regulă: până la pagina goală,
// cheia lipsă / neordonată = eroare (L23)
async function toateDupa(tabel, select, filtre, col) {
  const tot = []
  for (let ultim = null; ;) {
    let q = filtre(supabase.from(tabel).select(select)).order(col, { ascending: true }).limit(1000)
    if (ultim != null) q = q.gt(col, ultim)
    const { data, error } = await q
    if (error) throw error
    if (!data || !data.length) return tot
    tot.push(...data)
    const u = data[data.length - 1][col]
    if (u == null || (ultim != null && !(u > ultim))) throw new Error(`paginare ${tabel}: cheia lipsă sau neordonată`)
    ultim = u
  }
}
const registruLocal = () => { try { return creeazaRegistruIntentii(window.localStorage, PREFIX_PVLA) } catch (_) { return null } }
const rpcReal = async (nume, args) => { const r = await supabase.rpc(nume, args); return { data: r.data, error: r.error, status: r.status } }
const contCurent = async () => { const { data } = await supabase.auth.getSession(); return data?.session?.user?.id || null }

async function jurnalIntentii(chei) {
  const jurnal = []
  for (const buc of bucatiChei(chei, 50)) {
    const j = await supabase.from('ctc_pvla_intentii').select('cheie, operatie, rezultat, creat_la').in('cheie', buc)
    if (j.error) throw j.error
    if ((j.data || []).length > buc.length || (j.data || []).some(r => !buc.includes(r.cheie))) throw new Error('jurnalul intențiilor a întors altceva decât cheile cerute')
    jurnal.push(...jurnalNormalizat(j.data))
  }
  return jurnal
}
// listele + dreptul + rolurile contului pe carte (flag-uri calculate de server); fără drept de citire = 42501 explicit (L18), nu „gol”
async function listeDreptRoluri(carteId) {
  const [opt, citire, scriere] = await Promise.all([supabase.rpc('fn_ctc_pvla_optiuni'), supabase.rpc('fn_ctc_drept', { p_scriere: false }), supabase.rpc('fn_ctc_drept', { p_scriere: true })])
  if (opt.error) throw opt.error
  if (!optiuniPvlaValide(opt.data)) throw new Error('listele PVLA din baza de date nu au forma așteptată')
  if (citire.error) throw citire.error
  if (citire.data !== true) { const e = new Error('fără drept de citire în CTC'); e.code = '42501'; throw e }
  const roluri = await supabase.rpc('fn_ctc_pvla_rolurile_mele', { p_carte: carteId })
  if (roluri.error) throw roluri.error
  return { optiuni: opt.data, poateScrie: scriere.error ? null : scriere.data === true, dreptEroare: scriere.error?.message || null, roluri: roluri.data || {} }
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
// poate(operatie) = dreptul ACELEI operații (deciziile D12 pe rolurile calculate de server, restul pe scrierea CTC): un RTE / MP fără scriere CTC își
// retrimite identic decizia rămasă de lămurit (review r1 P2)
function DeLamurit({ st, ctrl, poate }) {
  if (!st.deLamurit.length) return null
  return (
    <div style={{ fontSize: 12.5, color: G.yellow, background: G.yellow + '14', border: `1px solid ${G.yellow}55`, borderRadius: 8, padding: '8px 12px', marginBottom: 12 }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>⏳ Acțiuni de lămurit (trimise din acest browser de contul tău, rezultat necunoscut; nu apar încă în jurnalul serverului)</div>
      {st.deLamurit.map(i => (
        <div key={i.cheie} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4, opacity: i.abandonata ? 0.6 : 1 }}>
          <span>{OPERATII[i.operatie]?.eticheta(i.payload) || i.operatie} · {fmtData(i.la)}{i.abandonata ? ' · renunțat (se verifică în continuare)' : ''}{i.terminala ? ' · rezultat aflat, urma locală nu s-a putut șterge' : ''}</span>
          {poate(i.operatie) && !i.abandonata && !i.terminala && <button onClick={() => ctrl.retrimite(i.cheie)} disabled={st.ocupat} style={btnMic(G.ctc)} title="Aceeași cheie, aceeași cerere">↻ Retrimite identic</button>}
          {!i.abandonata && !i.terminala && <button onClick={() => ctrl.renunta(i.cheie)} disabled={st.ocupat} style={btnMic(G.muted)}>✕ Renunță</button>}
        </div>
      ))}
    </div>
  )
}

// ── modalele ──
function ReguliModal({ optiuni, carteId, activa, implicite, faza, onClose, onTrimite }) {
  const [f, setF] = useState(() => ({ ...formularReguliDin(activa || implicite), motiv: activa ? '' : 'Deciziile owner-ului (implicitele profilului)' }))
  const b = faza !== 'editare'
  const r = payloadReguli(f, optiuni, activa, carteId)
  const identica = r.payload && reguliIdentice(r.payload, activa)
  return (
    <Modal titlu={activa ? `⚖️ Regulile cărții (versiunea ${activa.versiune} → ${activa.versiune + 1})` : '⚖️ Regulile cărții (prima versiune)'} onClose={onClose} latime={720}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>Fiecare setare are „necunoscut” explicit (necunoscut ≠ „nu se aplică”). O schimbare = versiune nouă cu motiv; versiunea veche rămâne în istoric. Nicio setare nu dă acoperire fără dovadă.</div>
      <NotaFaza faza={faza} />
      {Object.keys(optiuni.reguli).map(k => (
        <Camp key={k} label={ETICHETE_REGULI[k]?.titlu || k}>
          <select value={f[k]} disabled={b} onChange={e => setF(x => ({ ...x, [k]: e.target.value, ...(k === 'montaj_echivalat_lansare' && e.target.value !== 'permis_pana_la' ? { montaj_echivalat_pana_la: '' } : {}) }))} style={inputSt}>
            {optiuni.reguli[k].map(v => <option key={v} value={v}>{eticheta(ETICHETE_REGULI[k]?.valori || {}, v)}</option>)}
          </select>
        </Camp>
      ))}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Camp label="Data limită a echivalării montaj → lansare" hint="doar la „permis până la”"><input type="date" value={f.montaj_echivalat_pana_la} disabled={b || f.montaj_echivalat_lansare !== 'permis_pana_la'}
          onChange={e => setF(x => ({ ...x, montaj_echivalat_pana_la: e.target.value }))} style={inputSt} /></Camp>
        <Camp label="Toleranța de lungime (%)" hint="L față de intervalul de km">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input value={f.toleranta} disabled={b || f.toleranta_necunoscuta} onChange={e => setF(x => ({ ...x, toleranta: e.target.value }))} style={inputSt} />
            <label style={{ fontSize: 12, color: G.muted, whiteSpace: 'nowrap' }}><input type="checkbox" checked={f.toleranta_necunoscuta} disabled={b} onChange={e => setF(x => ({ ...x, toleranta_necunoscuta: e.target.checked }))} /> necunoscută</label>
          </div>
        </Camp>
      </div>
      <Camp label="Motivul (obligatoriu, rămâne în istoric)"><input value={f.motiv} disabled={b} onChange={e => setF(x => ({ ...x, motiv: e.target.value }))} style={inputSt} /></Camp>
      {identica && <div style={{ fontSize: 12, color: G.yellow }}>Setările sunt identice cu versiunea activă: serverul nu creează o versiune nouă.</div>}
      <Butoane faza={faza} eroare={r.eroare || (identica ? 'identice cu versiunea activă' : null)} onClose={onClose} onTrimite={() => onTrimite(r.payload)} />
    </Modal>
  )
}
function TextModal({ optiuni, carteId, pas, faza, onClose, onTrimite }) {
  const [f, setF] = useState(() => formularTextDin(pas, pas.aprobat))
  const b = faza !== 'editare'
  const r = payloadText(f, pas, pas.faza, optiuni, carteId)
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }))
  const permise = [...(optiuni.campuri_comune || []), ...(pas.faza?.cantitati || [])]
  return (
    <Modal titlu={`✎ Text propus — ${pas.faza?.denumire || pas.faza_cod} (${eticheta(ETICHETE_LANT, pas.lant)}, ${eticheta(ETICHETE_OBIECT, pas.obiect)})`} onClose={onClose} latime={820}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>
        Textul fix al fazei, cu câmpuri între acolade completate la emitere. Câmpuri permise: {permise.map(x => `{${x}}`).join(', ')}. Versiunea nouă trece prin confirmarea RTE și aprobarea MP; se folosește doar la emiterile următoare.
      </div>
      <NotaFaza faza={faza} />
      <Camp label="Titlul (faza din lucrare supusă verificării)"><input value={f.titlu} disabled={b} onChange={set('titlu')} style={inputSt} /></Camp>
      <Camp label="Concluzii"><textarea value={f.concluzie} disabled={b} onChange={set('concluzie')} rows={4} style={{ ...inputSt, resize: 'vertical' }} /></Camp>
      <div style={{ display: 'grid', gridTemplateColumns: '3fr 1fr', gap: 10, alignItems: 'end' }}>
        <Camp label="Se poate trece la"><input value={f.se_poate} disabled={b || f.fara_se_poate} onChange={set('se_poate')} style={inputSt} /></Camp>
        <label style={{ fontSize: 12, color: G.muted, marginBottom: 14 }}><input type="checkbox" checked={f.fara_se_poate} disabled={b} onChange={e => setF(x => ({ ...x, fara_se_poate: e.target.checked }))} /> fără acest rând (cerut de CTC)</label>
      </div>
      <Camp label="Motivul propunerii (obligatoriu)"><input value={f.motiv} disabled={b} onChange={set('motiv')} style={inputSt} /></Camp>
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} eticheta="Propune" />
    </Modal>
  )
}
function DecizieModal({ text, roluri, faza, onClose, onTrimite }) {
  const pasi = pasiPermisi(text, roluri)
  const [pas, setPas] = useState(pasi[0] || '')
  const [motiv, setMotiv] = useState('')
  const r = pas ? payloadDecizie(text, pas, motiv) : { eroare: 'Contul nu are un pas de decizie pe acest text.' }
  const ET = { confirma_rte: '✓ Confirm ca RTE', aproba: '✓ Aprob (MP)', respinge: '✕ Resping' }
  return (
    <Modal titlu={`⚖️ Decizie pe text — versiunea ${text.versiune} (${eticheta(ETICHETE_STARE_TEXT, text.stare)})`} onClose={onClose} latime={760}>
      <TextCitit t={text} />
      <NotaFaza faza={faza} />
      <div style={{ display: 'flex', gap: 8, margin: '10px 0' }}>
        {pasi.map(p => <button key={p} onClick={() => setPas(p)} disabled={faza !== 'editare'} style={{ ...btn(p === 'respinge' ? G.red : G.green, pas === p) }}>{ET[p]}</button>)}
      </div>
      {pas === 'respinge' && <Camp label="Motivul respingerii (obligatoriu)"><input value={motiv} disabled={faza !== 'editare'} onChange={e => setMotiv(e.target.value)} style={inputSt} /></Camp>}
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} eticheta={ET[pas] || 'Trimite'} culoare={pas === 'respinge' ? G.red : G.green} />
    </Modal>
  )
}
function TextCitit({ t }) {
  return (
    <div style={{ fontSize: 12.5, lineHeight: 1.5, background: G.bg, border: `1px solid ${G.border}`, borderRadius: 8, padding: 10 }}>
      <div><b>Faza:</b> {t.titlu}</div>
      <div style={{ whiteSpace: 'pre-wrap' }}><b>Concluzii:</b> {t.concluzie}</div>
      <div><b>Se poate trece la:</b> {t.se_poate_trece_la ?? <i style={{ color: G.muted }}>(fără, cerut de CTC)</i>}</div>
      <div style={{ color: G.muted, marginTop: 4 }}>motiv: {t.motiv} · propus {fmtData(t.propus_la)}{t.rte_la ? ` · confirmat RTE ${fmtData(t.rte_la)}` : ''}{t.aprobat_la ? ` · aprobat ${fmtData(t.aprobat_la)}` : ''}{t.motiv_respingere ? ` · respins: ${t.motiv_respingere}` : ''}</div>
    </div>
  )
}
function VersiuniModal({ pas, onClose }) {
  return (
    <Modal titlu={`🕘 Versiunile textului — ${pas.faza?.denumire || pas.faza_cod}`} onClose={onClose} latime={760}>
      {!pas.versiuni.length ? <div style={{ fontSize: 12.5, color: G.muted }}>Niciun text propus încă pentru această carte. Modelul catalogului:</div> : null}
      {!pas.versiuni.length && <TextCitit t={{ titlu: pas.titlu_model, concluzie: pas.concluzie_model, se_poate_trece_la: pas.se_poate_model, motiv: 'model (propunere de catalog, neaprobată)' }} />}
      {pas.versiuni.map(t => (
        <div key={t.id} style={{ marginBottom: 10 }}>
          <div style={{ marginBottom: 4 }}><b>v{t.versiune}</b> <Chip text={eticheta(ETICHETE_STARE_TEXT, t.stare)} c={CULOARE_STARE_TEXT[t.stare] || 'muted'} /></div>
          <TextCitit t={t} />
        </div>
      ))}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}><button onClick={onClose} style={btn(G.muted)}>Închide</button></div>
    </Modal>
  )
}
function LegaturaModal({ carteId, pas, randuri, legaturi, faza, onClose, onTrimite }) {
  const propuse = propuneriPccvi(pas, randuri, legaturi)
  const [rand, setRand] = useState(() => (propuse[0] ? String(propuse[0].id) : ''))
  const r = payloadLegatura(carteId, pas, randuri.find(x => String(x.id) === rand))
  return (
    <Modal titlu={`🔗 Leagă ${pas.faza?.denumire || pas.faza_cod} de un rând PCCVI`} onClose={onClose} latime={640}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10 }}>Catalogul propune {pas.pccvi_ref?.length ? pas.pccvi_ref.join(', ') : 'niciun rând'}; numerele diferă între programe, deci legătura o confirmă CTC.</div>
      <NotaFaza faza={faza} />
      <Camp label="Rândul PCCVI al cărții"><select value={rand} disabled={faza !== 'editare'} onChange={e => setRand(e.target.value)} style={inputSt}>
        <option value="">— alege —</option>{randuri.map(x => <option key={x.id} value={x.id}>{x.identificator} · {x.descriere.slice(0, 70)}{propuse.some(p => p.id === x.id) ? ' (propus)' : ''}</option>)}</select></Camp>
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} eticheta="Confirmă legătura" />
    </Modal>
  )
}
function RetragereModal({ legatura, rand, faza, onClose, onTrimite }) {
  const [motiv, setMotiv] = useState('')
  const r = payloadRetragere(legatura, motiv)
  return (
    <Modal titlu={`✕ Retrage legătura cu ${rand?.identificator || 'rândul PCCVI'}`} onClose={onClose} latime={520}>
      <NotaFaza faza={faza} />
      <Camp label="Motivul (obligatoriu)"><input value={motiv} disabled={faza !== 'editare'} onChange={e => setMotiv(e.target.value)} style={inputSt} /></Camp>
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} eticheta="Retrage" culoare={G.red} />
    </Modal>
  )
}
function ListaBife({ valori, lista, eticheta: et, dezactivat, onChange }) {
  const necunoscut = valori == null
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 12 }}>
      <label style={{ color: G.yellow }}><input type="checkbox" checked={necunoscut} disabled={dezactivat} onChange={e => onChange(e.target.checked ? null : [])} /> necunoscut</label>
      {lista.map(v => <label key={v} style={{ opacity: necunoscut ? 0.4 : 1 }}><input type="checkbox" disabled={dezactivat || necunoscut} checked={!necunoscut && valori.includes(v)}
        onChange={e => onChange(e.target.checked ? [...valori, v] : valori.filter(x => x !== v))} /> {et ? et(v) : v}</label>)}
    </div>
  )
}
function ColoaneModal({ optiuni, rand, coloane, faza, onClose, onTrimite }) {
  const [f, setF] = useState(() => formularColoaneDin(coloane))
  const b = faza !== 'editare'
  const r = payloadColoane(f, rand, coloane, optiuni)
  return (
    <Modal titlu={`📋 Programul de control — rândul ${rand.identificator}`} onClose={onClose} latime={720}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10 }}>{rand.descriere}. Coloanele intră în amprenta confirmării PCCVI: după salvare, lista PCCVI a cărții se reconfirmă din „Schelet carte”.</div>
      <NotaFaza faza={faza} />
      <Camp label="Formularul cerut"><ListaBife valori={f.formular} lista={optiuni.pccvi_formulare} et={v => v.toUpperCase()} dezactivat={b} onChange={v => setF(x => ({ ...x, formular: v }))} /></Camp>
      <Camp label="Semnează (B beneficiar, E executant, P proiectant, PS, I ISC)"><ListaBife valori={f.semnatari} lista={optiuni.pccvi_semnatari} dezactivat={b} onChange={v => setF(x => ({ ...x, semnatari: v }))} /></Camp>
      <Camp label="Buletinele de măsurare cerute"><ListaBife valori={f.bm_cerute} lista={optiuni.bm} dezactivat={b} onChange={v => setF(x => ({ ...x, bm_cerute: v }))} /></Camp>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
        <Camp label="Proiectantul prin sondaj"><select value={f.sondaj_proiectant} disabled={b} onChange={e => setF(x => ({ ...x, sondaj_proiectant: e.target.value }))} style={inputSt}>
          {optiuni.pccvi_da_nu.map(v => <option key={v} value={v}>{eticheta(ETICHETE_DA_NU, v)}</option>)}</select></Camp>
        <Camp label="ISC participă"><select value={f.isc_participa} disabled={b} onChange={e => setF(x => ({ ...x, isc_participa: e.target.value }))} style={inputSt}>
          {optiuni.pccvi_isc.map(v => <option key={v} value={v}>{eticheta(ETICHETE_ISC, v)}</option>)}</select></Camp>
        <Camp label="Granularitatea"><select value={f.granularitate} disabled={b} onChange={e => setF(x => ({ ...x, granularitate: e.target.value }))} style={inputSt}>
          {optiuni.pccvi_granularitati.map(v => <option key={v} value={v}>{v.replace(/_/g, ' ')}</option>)}</select></Camp>
      </div>
      <Butoane faza={faza} eroare={r.eroare} onClose={onClose} onTrimite={() => onTrimite(r.payload)} />
    </Modal>
  )
}
function PreiaModelModal({ carteId, faza, onClose, onTrimite }) {
  return (
    <Modal titlu="📥 Preia modelul programului de control" onClose={onClose} latime={560}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>Rândurile modelului (programul Lotului 1, pe coloane) intră în PCCVI-ul cărții ca „extrase”, de confirmat de CTC în „Schelet carte”. Rândurile cu același identificator deja existente NU se ating.</div>
      <NotaFaza faza={faza} />
      <Butoane faza={faza} eroare={null} onClose={onClose} onTrimite={() => onTrimite({ carte: Number(carteId) })} eticheta="Preia modelul" />
    </Modal>
  )
}
const listaText = (v) => (v == null ? <span style={{ color: G.yellow }}>necunoscut</span> : v.length ? v.join(', ') : '—')

// controlerul cărții: creat o dată pe (carte, cont); demontat la ieșire
function useControler({ carteId, cont, citeste, showToast }) {
  const [s, setS] = useState(null)
  const ref = useRef(null)
  if (!ref.current) ref.current = creeazaControlerPvla({ domeniu: carteId, cont, registru: registruLocal(), rpc: rpcReal, citeste, cheieNoua, contCurent, blocheaza: lacatBrowser,
    peToast: (m, t) => showToast(m, t), peSchimbare: setS })
  const ctrl = ref.current
  useEffect(() => { ctrl.incarca(); return () => ctrl.demonteaza() }, [ctrl])
  return { ctrl, st: s || ctrl.stare() }
}

function CatalogCarte({ cont, showToast, carte }) {
  const citeste = async (_domeniu, chei) => {
    const baza = await listeDreptRoluri(carte.id)
    const cfg = await toate('ctc_carte_configuratii', 'id, versiune, stare, profil_versiune_id', q => q.eq('carte_id', carte.id).eq('stare', 'activa'))
    const pv = cfg[0]?.profil_versiune_id ?? null
    const [faze, lanturi, implicite, texte, reguli, legaturi, randuri, coloane] = await Promise.all([
      pv == null ? [] : toate('ctc_pvla_faze', '*', q => q.eq('profil_versiune_id', pv)),
      pv == null ? [] : toate('ctc_pvla_lanturi', '*', q => q.eq('profil_versiune_id', pv)),
      pv == null ? [] : toateDupa('ctc_pvla_reguli_implicite', '*', q => q.eq('profil_versiune_id', pv), 'profil_versiune_id'),
      toate('ctc_pvla_texte', '*', q => q.eq('carte_id', carte.id)),
      toate('ctc_pvla_reguli', '*', q => q.eq('carte_id', carte.id)),
      toate('ctc_pvla_pccvi', '*', q => q.eq('carte_id', carte.id)),
      toate('ctc_pccvi_randuri', 'id, identificator, tip_cerinta, descriere, faza_determinanta, stare, sursa', q => q.eq('carte_id', carte.id)),
      toateDupa('ctc_pccvi_coloane', '*', q => q.eq('carte_id', carte.id), 'rand_id'),
    ])
    return { ...baza, areConfiguratie: pv != null, faze, lanturi, implicite: implicite[0] || null, texte, reguli, legaturi, randuri, coloane, jurnal: await jurnalIntentii(chei) }
  }
  const { ctrl, st } = useControler({ carteId: carte.id, cont, citeste, showToast })
  const [versiuni, setVersiuni] = useState(null)
  const [cuIstoric, setCuIstoric] = useState(false)
  const d = st.date
  const grupe = useMemo(() => (d ? grupeazaCatalog({ lanturi: d.lanturi, faze: d.faze, texte: d.texte, legaturi: d.legaturi, optiuni: d.optiuni }) : []), [d])
  if (st.stare === 'incarc') return <section style={{ ...sectiune, color: G.muted, fontSize: 12.5 }}>Se încarcă catalogul PVLA al cărții…</section>
  if (st.stare !== 'gata') return <section style={{ ...sectiune, color: st.stare === 'eroare' ? G.red : G.yellow, fontSize: 12.5 }}>📑 {st.mesaj}</section>
  const o = d.optiuni, ro = d.roluri || {}
  const poateScrie = d.poateScrie === true && !!cont && d.areConfiguratie && ro.proiect === true
  const activa = d.reguli.find(x => x.stare === 'activa') || null
  const randDupaId = new Map(d.randuri.map(x => [x.id, x]))
  const coloaneDupaRand = new Map(d.coloane.map(x => [x.rand_id, x]))
  const m = st.modal
  const ocupat = st.ocupat || !!m
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <section style={sectiune}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h4 style={{ margin: 0 }}>📑 Catalogul PVLA al cărții</h4>
          <div style={{ flex: 1 }} />
          <span style={{ fontSize: 12, color: G.muted }}>rolurile tale:</span>
          <Chip text="CTC (propune)" c={ro.ctc ? 'green' : 'muted'} /><Chip text="RTE (confirmă)" c={ro.rte ? 'green' : 'muted'} /><Chip text="MP (aprobă)" c={ro.mp ? 'green' : 'muted'} />
          <button onClick={ctrl.incarca} disabled={st.ocupat} style={btnMic(G.muted)}>↻ Recitește</button>
        </div>
        {d.poateScrie === false && <div style={{ fontSize: 12, color: G.muted, marginTop: 8 }}>Contul are doar citire în CTC: acțiunile de scriere sunt ascunse.</div>}
        {d.poateScrie === null && <div style={{ fontSize: 12, color: G.yellow, marginTop: 8 }}>Dreptul de scriere nu s-a putut verifica ({d.dreptEroare}): acțiunile sunt ascunse până la recitire.</div>}
        {!d.areConfiguratie && <div style={{ fontSize: 12, color: G.yellow, marginTop: 8 }}>Cartea nu are încă o configurație activă (fila „Schelet carte”): catalogul vine din profilul configurației.</div>}
        {st.avertisment && <div style={{ fontSize: 12, color: G.red, marginTop: 8 }}>⚠ {st.avertisment}</div>}
        <div style={{ marginTop: 10 }}><DeLamurit st={st} ctrl={ctrl} poate={(op) => poateRetrimite(op, { poateScrie, roluri: ro, cont })} /></div>
      </section>

      <section style={sectiune}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <h4 style={{ margin: 0 }}>⚖️ Regulile cărții</h4>
          {activa ? <Chip text={`versiunea ${activa.versiune} · ${fmtData(activa.creat_la)}`} c="green" /> : <Chip text="nesalvate: toate necunoscute" c="yellow" />}
          <div style={{ flex: 1 }} />
          {d.reguli.length > 1 && <label style={{ fontSize: 12, color: G.muted }}><input type="checkbox" checked={cuIstoric} onChange={e => setCuIstoric(e.target.checked)} /> versiunile vechi</label>}
          {poateScrie && <button onClick={() => ctrl.deschide('reguli_noua', activa)} disabled={ocupat} style={btn(G.ctc, true)}>{activa ? '✎ Versiune nouă' : '+ Salvează regulile'}</button>}
        </div>
        {!activa && d.implicite && <div style={{ fontSize: 12, color: G.muted, marginBottom: 8 }}>Profilul propune implicitele (deciziile owner-ului). Cărțile noi le primesc automat la creare (versiunea 1); pe această carte, deschisă înainte, se aplică doar după salvare. {d.implicite.sursa}</div>}
        {activa && /^implicitele profilului /.test(activa.motiv || '') && <div style={{ fontSize: 12, color: G.muted, marginBottom: 8 }}>Versiunea activă a venit din implicitele profilului, la crearea cărții; CTC schimbă doar abaterile (versiune nouă + motiv).</div>}
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Setarea', 'Valoarea cărții', 'Implicita profilului'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {Object.keys(o.reguli).map(k => (
              <tr key={k}>
                <td style={td}>{ETICHETE_REGULI[k]?.titlu || k}</td>
                <td style={td}>{activa ? <span style={{ color: activa[k] === 'necunoscut' ? G.yellow : G.text }}>{eticheta(ETICHETE_REGULI[k]?.valori || {}, activa[k])}{k === 'montaj_echivalat_lansare' && activa.montaj_echivalat_pana_la ? ` (${fmtData(activa.montaj_echivalat_pana_la)})` : ''}</span> : <span style={{ color: G.yellow }}>necunoscut</span>}</td>
                <td style={{ ...td, color: G.muted }}>{d.implicite ? eticheta(ETICHETE_REGULI[k]?.valori || {}, d.implicite[k]) : '—'}</td>
              </tr>
            ))}
            <tr>
              <td style={td}>Toleranța de lungime</td>
              <td style={td}>{activa && activa.toleranta_lungime_pct != null ? `${String(Number(activa.toleranta_lungime_pct)).replace('.', ',')} %` : <span style={{ color: G.yellow }}>necunoscută</span>}</td>
              <td style={{ ...td, color: G.muted }}>{d.implicite?.toleranta_lungime_pct != null ? `${d.implicite.toleranta_lungime_pct} %` : 'necunoscută'}</td>
            </tr>
          </tbody>
        </table>
        {activa && <div style={{ fontSize: 12, color: G.muted, marginTop: 6 }}>motiv: {activa.motiv}</div>}
        {cuIstoric && d.reguli.filter(x => x.stare !== 'activa').sort((a, b) => b.versiune - a.versiune).map(x => (
          <div key={x.id} style={{ fontSize: 12, color: G.muted, marginTop: 4 }}>v{x.versiune} · {fmtData(x.creat_la)} → înlocuită {fmtData(x.inlocuita_la)} · motiv: {x.motiv}</div>
        ))}
      </section>

      {grupe.map(g => (
        <section key={g.lant} style={sectiune}>
          <h4 style={{ margin: '0 0 8px' }}>🧭 {eticheta(ETICHETE_LANT, g.lant)}</h4>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['#', 'Faza', 'Obiect', 'Obligativitate', 'Formular / BM', 'P sondaj', 'PCCVI', 'Textul cărții', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {g.pasi.map(p => {
                  const active = p.legaturi.filter(l => l.stare === 'activa')
                  const pasiDecizie = p.inLucru ? pasiPermisi(p.inLucru, ro) : []
                  return (
                    <tr key={p.id}>
                      <td style={td}>{p.ordine}</td>
                      <td style={td}><b>{p.faza?.denumire || p.faza_cod}</b><div style={{ fontSize: 11, color: G.muted }}>{p.faza_cod}{p.observatii ? ` · ${p.observatii}` : ''}</div></td>
                      <td style={td}>{eticheta(ETICHETE_OBIECT, p.obiect)}</td>
                      <td style={td}><span style={{ color: p.obligativitate === 'de_confirmat' ? G.yellow : G.text }}>{eticheta(ETICHETE_OBLIG, p.obligativitate)}</span>{p.conditie && <div style={{ fontSize: 11, color: G.muted }}>{eticheta(ETICHETE_CONDITIE, p.conditie)}</div>}</td>
                      <td style={td}>{eticheta(ETICHETE_FORMULAR, p.faza?.formular_cerut)}{p.faza?.bm_cerute?.length ? <div style={{ fontSize: 11, color: G.muted }}>BM: {p.faza.bm_cerute.join(', ')}</div> : null}</td>
                      <td style={td}>{p.roluri_sondaj?.length ? 'proiectant' : '—'}</td>
                      <td style={td}>
                        <div style={{ fontSize: 11, color: G.muted }}>propus: {p.pccvi_ref?.length ? p.pccvi_ref.join(', ') : '—'}</div>
                        {active.map(l => (
                          <div key={l.id} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                            <Chip text={randDupaId.get(l.pccvi_rand_id)?.identificator || `#${l.pccvi_rand_id}`} c="green" title="legătură confirmată de CTC" />
                            {poateScrie && <button onClick={() => ctrl.deschide('pccvi_retrage', l)} disabled={ocupat} style={btnMic(G.red)} title="Retrage legătura">✕</button>}
                          </div>
                        ))}
                        {poateScrie && d.randuri.length > 0 && <button onClick={() => ctrl.deschide('pccvi_leaga', p)} disabled={ocupat} style={{ ...btnMic(G.ctc), marginTop: 2 }}>🔗 Leagă</button>}
                      </td>
                      <td style={td}>
                        {p.aprobat ? <Chip text={`aprobat v${p.aprobat.versiune}`} c="green" /> : <Chip text="neaprobat" c="yellow" title="emiterea cere textul aprobat (D12)" />}
                        {p.inLucru && <div style={{ marginTop: 2 }}><Chip text={`v${p.inLucru.versiune}: ${eticheta(ETICHETE_STARE_TEXT, p.inLucru.stare)}`} c="yellow" /></div>}
                      </td>
                      <td style={{ ...td, whiteSpace: 'nowrap' }}>
                        <button onClick={() => setVersiuni(p)} style={btnMic(G.muted)} title="Textul (versiunile / modelul catalogului)">🕘</button>
                        {poateScrie && ro.ctc && !p.inLucru && <button onClick={() => ctrl.deschide('text_propune', p)} disabled={ocupat} style={{ ...btnMic(G.ctc), marginLeft: 4 }}>✎ Propune</button>}
                        {p.inLucru && pasiDecizie.length > 0 && <button onClick={() => ctrl.deschide('text_decide', p.inLucru)} disabled={ocupat} style={{ ...btnMic(G.green), marginLeft: 4 }}>⚖️ Decide</button>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <section style={sectiune}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <h4 style={{ margin: 0 }}>📋 Programul de control pe coloane</h4>
          <Chip text={`${d.randuri.length} rânduri PCCVI`} c="muted" />
          <div style={{ flex: 1 }} />
          {poateScrie && <button onClick={() => ctrl.deschide('pccvi_preia_model', null)} disabled={ocupat} style={btn(G.ctc)}>📥 Preia modelul</button>}
        </div>
        {!d.randuri.length ? <div style={{ fontSize: 12.5, color: G.muted }}>Cartea nu are rânduri PCCVI (se adaugă în „Schelet carte” sau din model).</div> : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['Nr.', 'Rândul', 'Stare', 'Formular', 'Semnează', 'Sondaj P', 'ISC', 'Granularitate', 'BM', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {[...d.randuri].sort((a, b) => a.identificator.localeCompare(b.identificator, 'ro', { numeric: true }) || a.id - b.id).map(x => {
                  const k = coloaneDupaRand.get(x.id)
                  return (
                    <tr key={x.id}>
                      <td style={td}><b>{x.identificator}</b>{x.faza_determinanta && <div style={{ fontSize: 11, color: G.ctc }}>FD</div>}</td>
                      <td style={td}>{x.descriere}</td>
                      <td style={td}>{x.stare}</td>
                      {k ? <>
                        <td style={td}>{listaText(k.formular)}</td><td style={td}>{listaText(k.semnatari)}</td>
                        <td style={td}>{eticheta(ETICHETE_DA_NU, k.sondaj_proiectant)}</td><td style={td}>{eticheta(ETICHETE_ISC, k.isc_participa)}</td>
                        <td style={td}>{k.granularitate.replace(/_/g, ' ')}</td><td style={td}>{listaText(k.bm_cerute)}</td>
                      </> : <td style={{ ...td, color: G.yellow }} colSpan={6}>coloane necompletate (necunoscute)</td>}
                      <td style={td}>{poateScrie && <button onClick={() => ctrl.deschide('pccvi_coloane', { rand: x, coloane: k || null })} disabled={ocupat} style={btnMic(G.ctc)}>✎ Coloane</button>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {m?.tip === 'reguli_noua' && <ReguliModal key={m.sesiune} optiuni={o} carteId={carte.id} activa={m.context} implicite={d.implicite} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={(p) => ctrl.trimite(p)} />}
      {m?.tip === 'text_propune' && <TextModal key={m.sesiune} optiuni={o} carteId={carte.id} pas={m.context} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={(p) => ctrl.trimite(p)} />}
      {m?.tip === 'text_decide' && <DecizieModal key={m.sesiune} text={m.context} roluri={ro} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={(p) => ctrl.trimite(p)} />}
      {m?.tip === 'pccvi_leaga' && <LegaturaModal key={m.sesiune} carteId={carte.id} pas={m.context} randuri={d.randuri} legaturi={d.legaturi} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={(p) => ctrl.trimite(p)} />}
      {m?.tip === 'pccvi_retrage' && <RetragereModal key={m.sesiune} legatura={m.context} rand={randDupaId.get(m.context.pccvi_rand_id)} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={(p) => ctrl.trimite(p)} />}
      {/* coloanele + versiunea lor (CAS) ÎNGHEȚATE la deschidere, împreună: o recitire cât formularul e deschis nu schimbă versiunea trimisă (review r1 P1) */}
      {m?.tip === 'pccvi_coloane' && <ColoaneModal key={m.sesiune} optiuni={o} rand={m.context.rand} coloane={m.context.coloane} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={(p) => ctrl.trimite(p)} />}
      {m?.tip === 'pccvi_preia_model' && <PreiaModelModal key={m.sesiune} carteId={carte.id} faza={m.faza} onClose={ctrl.inchideModal} onTrimite={(p) => ctrl.trimite(p)} />}
      {versiuni && <VersiuniModal pas={versiuni} onClose={() => setVersiuni(null)} />}
    </div>
  )
}

function Catalog({ cont, showToast }) {
  const carti = useCarti(cont)
  const [carteId, setCarteId] = useState(null)
  const carte = carti.carti.find(c => c.id === carteId) || null
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <AlegeCarte carti={carti.carti} valoare={carteId} onChange={setCarteId} />
        {carti.stare === 'eroare' && <span style={{ fontSize: 12, color: G.red }}>Cărțile nu s-au putut citi: {carti.mesaj}</span>}
      </div>
      {carte ? <CatalogCarte key={`${cont || '-'}:${carte.id}`} cont={cont} showToast={showToast} carte={carte} />
        : <div style={{ fontSize: 12.5, color: G.muted }}>{carti.stare === 'incarc' ? 'Se încarcă cărțile…' : 'Alege cartea tehnică a proiectului.'}</div>}
    </div>
  )
}

export default function CtcCatalogPvla() {
  const { showToast, ToastEl } = useToast()
  const cont = useContSesiune()
  return (
    <div style={{ padding: '18px 28px' }}>
      {cont === undefined ? <section style={{ ...sectiune, color: G.muted, fontSize: 12.5 }}>Se încarcă…</section>
        : <Catalog key={cont || '-'} cont={cont} showToast={showToast} />}
      {ToastEl}
    </div>
  )
}
