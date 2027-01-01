// ═══════════════════════════════════════════════════════════════════════════
// restDecontat/IncarcareJurnal.jsx — încărcarea jurnalului de șantier (.xlsx, foaia „Baza Date”) în „Rest de decontat” (BD 20270402a).
// Fișierul se citește în browser (jurnalSantier.js, fără servicii externe); NIMIC nu se scrie înainte de „Confirm”. Previzualizarea arată perioada, ultima zi
// cu lucrări, rândurile legate de ofertă și cele de verificat, celulele stricate, diferențele de cantitate din zilele deja încărcate și
// potrivirea cu oferta proiectului (avertizare tare când e slabă). Serverul (fn_executie_jurnal_confirma) reverifică tot și cere aceleași
// acceptări: versiune mai veche, diferențele din trecut (numărul exact), jurnal citit cu probleme, potrivire slabă (cu motiv).
// L04 / L05: fiecare intenție are o cheie UUID, scrisă ÎNAINTE de trimitere într-un registru local (recitit; scriere eșuată = nu se trimite).
// Rezultat necunoscut (rețea / 5xx) = câmpurile rămân înghețate; lămurirea = retrimiterea IDENTICĂ (aceeași cheie, același conținut: „deja”)
// sau „Verifică starea”; registrul supraviețuiește reîncărcării paginii (același fișier refolosește aceeași cheie). Un refuz dat înaintea
// căutării cheii (drept, formă) nu dovedește nimic după un rezultat necunoscut. L24: token de generație pe fișier și pe trimitere.
// ═══════════════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { parseJurnalSantier } from './jurnalSantier.js'
import { legaJurnalOferta } from './jurnalOferta.js'
import { sha256Hex, clasificaEroare } from './incarcareLogica.js'
import { aziBucuresti } from '../hrDeciziiUtil.js'
import {
  previzualizareJurnal, lipsaAcceptari, payloadJurnal, sursePentruComparatie, rezultatTrimitere, cheieRegistruJurnal, citesteIntentie, scrieIntentie,
  stergeIntentie, PRAG_POTRIVIRE, MAX_OCTETI_CERERE,
} from './jurnalEcranLogica.js'

const G = { card: '#1C2128', card2: '#21262D', text: '#E6EDF3', muted: '#8B949E', dim: '#6E7681', border: '#30363D', blue: '#58A6FF',
  green: '#2EA043', yellow: '#D29922', orange: '#F0883E', red: '#F85149' }
const S = {
  btn: { background: 'transparent', border: `1px solid ${G.border}`, borderRadius: 6, color: G.blue, cursor: 'pointer', fontSize: 13, padding: '6px 12px', fontFamily: 'inherit' },
  inp: { background: G.card2, border: `1px solid ${G.border}`, borderRadius: 6, color: G.text, fontSize: 12.5, padding: '5px 7px', fontFamily: 'inherit' },
  th: { textAlign: 'left', fontSize: 11, color: G.dim, padding: '4px 6px', borderBottom: `1px solid ${G.border}`, whiteSpace: 'nowrap' },
  td: { fontSize: 12, color: G.text, padding: '3px 6px', borderBottom: `1px solid ${G.border}` },
  err: { color: G.red, background: G.red + '14', border: `1px solid ${G.red}44`, borderRadius: 8, padding: '8px 12px', fontSize: 13, margin: '8px 0', whiteSpace: 'pre-wrap' },
  ok: { color: G.green, background: G.green + '14', border: `1px solid ${G.green}44`, borderRadius: 8, padding: '8px 12px', fontSize: 13, margin: '8px 0' },
  warn: { color: G.yellow, background: G.yellow + '14', border: `1px solid ${G.yellow}44`, borderRadius: 8, padding: '8px 12px', fontSize: 13, margin: '8px 0' },
  lbl: { fontSize: 12.5, color: G.muted, display: 'flex', gap: 6, alignItems: 'center', margin: '4px 0' },
}
const fmtZi = z => (z ? String(z).slice(0, 10).split('-').reverse().join('.') : '—')
const fmtQ = v => (v == null ? '—' : new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 6 }).format(v))
const pct = p => (p == null ? '—' : `${String(Math.round(p * 1000) / 10).replace('.', ',')}%`)
const uuidImplicit = () => globalThis.crypto.randomUUID()
const storageImplicit = () => { try { return globalThis.localStorage } catch { return null } }

export default function IncarcareJurnal({ proiectId, client = supabase, surse, surseVechi = false, onGata, onBlocat, onInchide, storage = storageImplicit(), uuid = uuidImplicit }) {
  const pid = Number(proiectId)
  const K = cheieRegistruJurnal(pid)
  const [fis, setFis] = useState(null)          // null | { nume, citire } | { nume, eroare } | { nume, amprenta, jurnal }
  const [acc, setAcc] = useState({})            // { mai_veche, diferente, probleme, potrivire_motiv }
  const [trim, setTrim] = useState(null)        // null | { stare: 'trimite'|'ok'|'scris'|'fisier'|'refuz'|'necunoscut', mesaj, data }
  const [intentie, setIntentie] = useState(() => citesteIntentie(storage, K))
  const [verificare, setVerificare] = useState(null)
  const gen = useRef(0)
  const ocupat = useRef(false)                  // garda anti-dublu-clic, pusă înaintea primului await
  const cerere = useRef(null)                   // cererea înghețată (cheie + conținut) cât rezultatul e necunoscut
  const necunoscutAnterior = useRef(false)
  useEffect(() => () => { gen.current++ }, [])
  const stareT = trim?.stare
  useEffect(() => { onBlocat?.(stareT === 'trimite' || stareT === 'necunoscut') }, [stareT, onBlocat])
  useEffect(() => () => onBlocat?.(false), [onBlocat])

  // registrul: o confirmare anterioară cu rezultat necunoscut, al cărei fișier e ACUM versiunea activă = scrisă (dovedit din BD)
  const activ = surse?.jurnal || null
  useEffect(() => {
    if (intentie && activ?.amprenta && activ.amprenta === intentie.amprenta && stareT !== 'trimite') {
      stergeIntentie(storage, K); setIntentie(null); necunoscutAnterior.current = false; cerere.current = null
      setTrim({ stare: 'ok', data: null, mesaj: `Confirmarea anterioară a fișierului „${intentie.fisier}” a fost scrisă: e versiunea activă a jurnalului.` })
    }
  }, [intentie, activ?.amprenta, storage, K, stareT])

  const oferte = useMemo(() => sursePentruComparatie(surse).oferte, [surse])
  const prev = useMemo(() => {
    if (!fis?.jurnal) return null
    const legare = legaJurnalOferta(fis.jurnal, oferte)
    return previzualizareJurnal({ jurnal: fis.jurnal, fisier: fis.nume, amprenta: fis.amprenta, activ, articoleActive: activ?.articole || [], liniiOferta: surse?.oferta || [], legare })
  }, [fis, oferte, activ, surse])

  const alegeFisier = async file => {
    if (stareT === 'trimite' || stareT === 'necunoscut') return
    const g = ++gen.current
    setTrim(null); setAcc({}); setVerificare(null); cerere.current = null; necunoscutAnterior.current = false
    if (!file) { setFis(null); return }
    setFis({ nume: file.name, citire: true })
    try {
      const buf = await file.arrayBuffer()
      const amprenta = await sha256Hex(buf)
      const jurnal = await parseJurnalSantier({ name: file.name, arrayBuffer: async () => buf }, { azi: aziBucuresti() })
      if (g !== gen.current) return
      // același fișier ca o confirmare anterioară cu rezultat necunoscut → aceeași cheie (retrimitere, nu intenție nouă)
      if (intentie && intentie.amprenta === amprenta) necunoscutAnterior.current = true
      setFis({ nume: file.name, amprenta, jurnal })
    } catch (e) { if (g === gen.current) setFis({ nume: file.name, eroare: e?.message || String(e) }) }
  }

  const lipsa = prev ? lipsaAcceptari(prev, acc) : []
  const alteIntentii = intentie && fis?.amprenta && intentie.amprenta !== fis.amprenta
  const poateTrimite = !!prev && !prev.blocaje.length && !lipsa.length && !alteIntentii && !surseVechi

  const trimite = async () => {
    if (ocupat.current) return
    const identic = stareT === 'necunoscut' && cerere.current
    if (!identic && !poateTrimite) return
    ocupat.current = true
    const g = gen.current
    try {
      let c = identic ? cerere.current : null
      if (!c) {
        const date = payloadJurnal(prev, acc, fis.jurnal)
        const marime = JSON.stringify(date).length
        if (marime > MAX_OCTETI_CERERE) { setTrim({ stare: 'refuz', mesaj: `Jurnalul e prea mare pentru o confirmare (${Math.round(marime / 1024)} KiB, cel mult ${MAX_OCTETI_CERERE / 1024} KiB).` }); return }
        const cheie = intentie && intentie.amprenta === fis.amprenta ? intentie.cheie : uuid()
        c = { cheie, activa: activ?.id ?? null, date, amprenta: fis.amprenta, fisier: fis.nume }
      }
      const reg = { cheie: c.cheie, amprenta: c.amprenta, fisier: c.fisier, la: new Date().toISOString() }
      if (!scrieIntentie(storage, K, reg)) {
        setTrim({ stare: 'refuz', mesaj: 'Evidența trimiterii nu se poate păstra în acest browser (spațiul local e indisponibil): confirmarea NU s-a trimis.' })
        return
      }
      setIntentie(reg); cerere.current = c
      setTrim({ stare: 'trimite' }); setVerificare(null)
      let r
      try { r = await client.rpc('fn_executie_jurnal_confirma', { p_proiect: pid, p_cheie: c.cheie, p_activa_anterioara: c.activa, p_date: c.date }) } catch (e) { r = e instanceof Error ? e : new Error(String(e)) }
      if (g !== gen.current) return               // fișier schimbat / panou închis: registrul rămâne, se lămurește la următoarea deschidere
      const t = rezultatTrimitere(r, clasificaEroare)
      if (t.stare === 'necunoscut' || (t.stare === 'nedovedit' && necunoscutAnterior.current)) {
        necunoscutAnterior.current = true
        setTrim({ stare: 'necunoscut', mesaj: t.mesaj, nedovedit: t.stare === 'nedovedit' })
        return
      }
      stergeIntentie(storage, K); setIntentie(null); necunoscutAnterior.current = false; cerere.current = null
      if (t.stare === 'ok') { setTrim({ stare: 'ok', data: t.data }); onGata?.(t.data); return }
      if (t.stare === 'scris') { setTrim({ stare: 'scris', mesaj: 'O încercare anterioară a acestei confirmări a fost deja scrisă (cu alte acceptări). Verificați versiunea activă.' }); onGata?.(null); return }
      if (t.stare === 'fisier') { setTrim({ stare: 'fisier', mesaj: t.mesaj }); onGata?.(null); return }
      setTrim({ stare: 'refuz', mesaj: t.mesaj, hint: t.hint })
    } finally { ocupat.current = false }
  }

  // „Verifică starea”: versiunea activă = fișierul trimis → scris; altfel nu se poate dovedi absența (retrimiterea identică lămurește)
  const verificaStarea = async () => {
    const g = gen.current
    setVerificare({ stare: 'citire' })
    let r
    try { r = await client.rpc('fn_executie_jurnal_stare', { p_proiect: pid }) } catch (e) { r = { error: { message: e?.message || String(e) } } }
    if (g !== gen.current) return
    if (r?.error) { setVerificare({ stare: 'eroare', mesaj: r.error.message || 'eroare' }); return }
    if (intentie && r?.data?.jurnal_activ?.amprenta === intentie.amprenta) {
      stergeIntentie(storage, K); setIntentie(null); necunoscutAnterior.current = false; cerere.current = null
      setVerificare(null); setTrim({ stare: 'ok', data: null, mesaj: 'Verificat: confirmarea a fost scrisă (e versiunea activă).' }); onGata?.(null)
      return
    }
    setVerificare({ stare: 'nedecis', mesaj: 'Fișierul trimis nu e versiunea activă. Nu se poate dovedi că nu s-a scris: apăsați „Retrimite identic” (aceeași cerere nu se scrie de două ori).' })
  }

  const ingh = stareT === 'trimite' || stareT === 'necunoscut' || stareT === 'ok' || stareT === 'scris' || stareT === 'fisier'
  const setA = (k, v) => setAcc(a => ({ ...a, [k]: v }))
  return (
    <div style={{ background: G.card2, border: `1px solid ${G.blue}44`, borderRadius: 10, padding: '10px 12px', marginTop: 10 }} data-incarcare-jurnal="1">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: G.text }}>📥 Jurnalul de șantier (.xlsx)</div>
        {!(stareT === 'trimite' || stareT === 'necunoscut') && <button style={{ ...S.btn, marginLeft: 'auto', padding: '2px 10px' }} onClick={() => onInchide?.()}>Închide</button>}
      </div>
      {intentie && (!fis?.amprenta || alteIntentii) && stareT !== 'ok' && (
        <div style={S.warn} data-intentie-nelamurita="1">
          O confirmare anterioară (fișierul „{intentie.fisier}”, {fmtZi(intentie.la)}) are rezultat necunoscut. Alegeți din nou ACEL fișier și apăsați „Confirm”
          (se retrimite aceeași cerere, care nu se poate scrie de două ori) sau verificați starea.
          <div><button style={{ ...S.btn, marginTop: 6 }} onClick={verificaStarea} disabled={verificare?.stare === 'citire'}>Verifică starea</button></div>
        </div>
      )}
      <input type="file" accept=".xlsx,.xlsm,.xls" aria-label="fișierul jurnalului" disabled={ingh} onChange={e => alegeFisier(e.target.files?.[0] || null)} />
      {fis?.citire && <div style={{ color: G.dim, fontSize: 13, padding: '6px 0' }}>Se citește „{fis.nume}”…</div>}
      {fis?.eroare && <div style={S.err}>„{fis.nume}” nu poate fi citit: {fis.eroare}</div>}
      {surseVechi && fis?.jurnal && <div style={S.warn}>Datele proiectului se recitesc — confirmarea așteaptă datele noi.</div>}

      {prev && (
        <div style={{ marginTop: 8 }} data-previzualizare-jurnal="1">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 6, fontSize: 12.5, color: G.muted }}>
            <div>Perioada: <strong style={{ color: G.text }} data-perioada="1">{fmtZi(prev.prima_zi)} – {fmtZi(prev.ultima_zi)}</strong></div>
            <div>Ultima zi cu lucrări: <strong style={{ color: G.text }}>{fmtZi(prev.ultima_zi)}</strong></div>
            <div>Data raportului: <strong style={{ color: G.text }}>{fmtZi(prev.data_raport)}</strong></div>
            <div>Articole / cantități pe zile: <strong style={{ color: G.text }}>{prev.articole} / {prev.celule}</strong></div>
            <div>Rânduri legate de ofertă: <strong style={{ color: G.text }} data-legate="1">{prev.legate ?? '—'}</strong></div>
            <div>Rânduri de verificat: <strong style={{ color: prev.de_verificat ? G.orange : G.text }} data-de-verificat="1">{prev.de_verificat ?? '—'}</strong>{prev.stadii_de_verificat ? ` (${prev.stadii_de_verificat} stadii fără deviz sigur)` : ''}</div>
            <div>Celule stricate: <strong style={{ color: prev.celule_stricate ? G.orange : G.text }} data-stricate="1">{prev.celule_stricate}</strong></div>
            <div>Probleme la citire: <strong style={{ color: prev.probleme ? G.red : G.text }}>{prev.probleme}</strong>{prev.avertismente ? ` · ${prev.avertismente} avertismente` : ''}</div>
          </div>
          {prev.rotunjite.length > 0 && <div style={S.warn}>{prev.rotunjite.length} cantități pe zile devin 0 la 6 zecimale și nu se trimit (rândurile {prev.rotunjite.slice(0, 8).map(x => x.rand).join(', ')}{prev.rotunjite.length > 8 ? ' …' : ''}).</div>}
          {prev.potrivire_slaba && (
            <div style={{ ...S.err, fontWeight: 600 }} data-potrivire-slaba="1">
              ⚠ {prev.potrivire == null
                ? 'Proiectul nu are ofertă în bază (sau jurnalul nu are coduri): potrivirea jurnalului cu lucrarea NU se poate verifica.'
                : `Doar ${pct(prev.potrivire)} din codurile jurnalului se găsesc în oferta proiectului (prag ${pct(PRAG_POTRIVIRE)}). Fișierul poate fi al ALTEI lucrări.`}
            </div>
          )}
          {!prev.potrivire_slaba && <div style={{ fontSize: 12, color: G.dim, margin: '4px 0' }}>Potrivirea cu oferta proiectului: {pct(prev.potrivire)} din coduri.</div>}
          {prev.mai_veche && <div style={S.warn} data-mai-veche="1">Fișierul e MAI VECHI decât versiunea activă ({activ?.fisier_nume}: ultima zi {fmtZi(activ?.ultima_zi)}, raport {fmtZi(activ?.data_raport)}).</div>}
          {prev.diferente.length > 0 && (
            <div style={{ margin: '6px 0' }} data-diferente={prev.diferente.length}>
              <div style={{ fontSize: 12.5, color: G.orange, fontWeight: 700 }}>{prev.diferente.length} cantități din zilele deja încărcate (până la {fmtZi(activ?.ultima_zi)}) diferă de versiunea activă:</div>
              <table style={{ borderCollapse: 'collapse', marginTop: 4 }}>
                <thead><tr><th style={S.th}>Rând (obiect | deviz | cod)</th><th style={S.th}>Zi</th><th style={S.th}>Înainte</th><th style={S.th}>Acum</th></tr></thead>
                <tbody>{prev.diferente.slice(0, 30).map(d => (
                  <tr key={d.cheie_jurnal + d.zi}><td style={S.td}>{d.cheie_jurnal}</td><td style={S.td}>{fmtZi(d.zi)}</td><td style={S.td}>{fmtQ(d.vechi)}</td><td style={S.td}>{fmtQ(d.nou)}</td></tr>
                ))}</tbody>
              </table>
              {prev.diferente.length > 30 && <div style={{ fontSize: 11.5, color: G.dim }}>… încă {prev.diferente.length - 30}</div>}
            </div>
          )}
          {prev.blocaje.map(b => <div key={b} style={S.err}>{b}</div>)}

          {(prev.cere.mai_veche || prev.cere.diferente > 0 || prev.cere.probleme || prev.cere.potrivire) && (
            <div style={{ margin: '8px 0' }}>
              {prev.cere.mai_veche && <label style={S.lbl}><input type="checkbox" aria-label="accept mai vechi" disabled={ingh} checked={acc.mai_veche === true} onChange={e => setA('mai_veche', e.target.checked)} /> Încarc totuși acest fișier mai vechi (devine versiunea activă)</label>}
              {prev.cere.diferente > 0 && <label style={S.lbl}><input type="checkbox" aria-label="accept diferențe" disabled={ingh} checked={acc.diferente === true} onChange={e => setA('diferente', e.target.checked)} /> Accept cele {prev.cere.diferente} diferențe de cantitate din zilele deja încărcate</label>}
              {prev.cere.probleme && <label style={S.lbl}><input type="checkbox" aria-label="accept probleme" disabled={ingh} checked={acc.probleme === true} onChange={e => setA('probleme', e.target.checked)} /> Accept jurnalul citit cu probleme</label>}
              {prev.cere.potrivire && (
                <label style={S.lbl}>De ce îl încărcați totuși:
                  <input aria-label="motivul potrivirii slabe" disabled={ingh} value={acc.potrivire_motiv || ''} onChange={e => setA('potrivire_motiv', e.target.value)} style={{ ...S.inp, minWidth: 320 }} />
                </label>
              )}
            </div>
          )}
          {lipsa.length > 0 && !ingh && <div style={{ fontSize: 12, color: G.dim }}>Înainte de confirmare: {lipsa.join('; ')}.</div>}
          {alteIntentii && <div style={S.err}>Nu se poate trimite alt fișier cât confirmarea anterioară („{intentie.fisier}”) are rezultat necunoscut.</div>}

          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            {stareT !== 'necunoscut' && <button style={{ ...S.btn, color: G.green, fontWeight: 700 }} disabled={!poateTrimite || ingh} onClick={trimite}>{stareT === 'trimite' ? 'Se confirmă…' : '✓ Confirm jurnalul'}</button>}
            {stareT === 'necunoscut' && <button style={{ ...S.btn, color: G.yellow, fontWeight: 700 }} onClick={trimite}>↻ Retrimite identic</button>}
            {stareT === 'necunoscut' && <button style={S.btn} onClick={verificaStarea} disabled={verificare?.stare === 'citire'}>Verifică starea</button>}
          </div>
        </div>
      )}
      {trim?.stare === 'ok' && (
        <div style={S.ok} data-jurnal-confirmat="1">
          {trim.mesaj || (trim.data?.deja ? 'Această confirmare era deja scrisă.' : `Jurnalul a fost confirmat: ${trim.data?.articole} articole, ${trim.data?.celule} cantități pe zile, ultima zi ${fmtZi(trim.data?.ultima_zi)}${trim.data?.diferente ? `, ${trim.data.diferente} diferențe acceptate` : ''}. Versiunea anterioară rămâne în istoric.`)}
        </div>
      )}
      {(trim?.stare === 'scris' || trim?.stare === 'fisier') && <div style={S.warn}>{trim.mesaj}</div>}
      {trim?.stare === 'refuz' && (
        <div style={S.err} data-jurnal-refuz={trim.hint || ''}>
          {trim.mesaj}
          {trim.hint === 'conflict' && <div><button style={{ ...S.btn, marginTop: 6 }} onClick={() => onGata?.(null)}>Reîncarcă datele</button></div>}
        </div>
      )}
      {trim?.stare === 'necunoscut' && (
        <div style={S.warn} data-jurnal-necunoscut="1">
          Rezultatul confirmării nu se știe ({trim.mesaj}). Nu s-a pierdut nimic: apăsați „Retrimite identic” (aceeași cerere nu se poate scrie de două ori) sau „Verifică starea”.
        </div>
      )}
      {verificare?.stare === 'eroare' && <div style={S.err}>Verificarea n-a reușit: {verificare.mesaj}</div>}
      {verificare?.stare === 'nedecis' && <div style={S.warn}>{verificare.mesaj}</div>}
    </div>
  )
}
