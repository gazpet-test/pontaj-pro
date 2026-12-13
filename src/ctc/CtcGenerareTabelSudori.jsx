// ════════════════════════════════════════════════════════════════
// CtcGenerareTabelSudori.jsx — fereastra „⚙ Din ERP” pe poziția GENERALĂ „Tabel sudori autorizați” a cărții CTC (decizia owner-ului 13.12.2026, A70
// varianta A: din datele ERP, fără semnături). Citirea O DATĂ: fn_ctc_sudori_persoane (registrul de poansoane CTC + autorizațiile de sudor din HR,
// pentru angajați și externi; fără RPC nou) → REZUMAT: rândurile (poansoanele active; omul debifează ce nu intră, alege autorizațiile fiecărui rând;
// implicit toate cele valabile), avertismentele → „Generează ciorna PDF” din EXACT ce arată rezumatul. Înaintea atașării datele se recitesc: altă
// amprentă = nu se atașează, rezumatul se reface. Ciorna se pune pe poziție prin ataseazaCiorna (CAS, refuz pe document pus de om).
// Dreptul = dreptGenerare (ca la celelalte generatoare). L24: token de generație; câmpurile blocate în timpul generării.
// ════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { G, inputSt, btn, Modal } from './ctcUi.jsx'
import { TIPURI_GENERARE, decizieCiorna, antetDocument } from './ctcGenerareSudura.js'
import { dreptGenerare, ataseazaCiorna } from './ctcGenerareSuduraDb.js'
import { CONFIG_SUDORI, TIP_SUDORI, esteTabelSudori, construiesteTabel, alegereImplicita, amprentaSudori } from './ctcTabelSudori.js'
import { genereazaPdfTabelSudori } from './ctcTabelSudoriPdf.js'

const unicNou = () => `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
const PLAFON_SERVER = 1000
// ziua de azi în Europe/Bucharest (nu UTC, L17): YYYY-MM-DD
export const aziRo = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))

// L23: RPC-ul nu are paginare. Două dovezi de completitudine, nu doar plafonul presupus: (1) lista nu atinge plafonul (o listă tăiată la plafon e eroare);
// (2) numărul poansoanelor ACTIVE din listă = numărul lor din registru (COUNT exact, citire separată): un plafon mai mic al serverului sau altă tăiere
// = altă cifră = eroare, nu un tabel incomplet.
export async function citestePersoaneSudori(sb) {
  const [r, c] = await Promise.all([sb.rpc('fn_ctc_sudori_persoane'), sb.from('ctc_poansoane').select('id', { count: 'exact', head: true }).eq('stare', 'activa')])
  if (r.error) throw r.error
  if (c.error) throw c.error
  const d = r.data || []
  if (d.length >= PLAFON_SERVER) throw new Error(`Persoanele: lista a atins plafonul serverului (${PLAFON_SERVER}); se cere paginare.`)
  const active = d.reduce((n, p) => n + (p.poansoane || []).filter(z => z.stare === 'activa').length, 0)
  if (!Number.isInteger(c.count) || c.count !== active) throw new Error(`Lista sudorilor pare incompletă: ${active} poansoane active citite, ${c.count ?? '?'} în registru. Reîncearcă; dacă se repetă, se cere paginare pe server.`)
  return d
}

export default function CtcGenerareTabelSudori({ carte, doc, profile, onClose, onAtasat, genereazaPdf = genereazaPdfTabelSudori, citeste = citestePersoaneSudori, azi = aziRo(), cfg = CONFIG_SUDORI }) {
  const tip = TIP_SUDORI
  const [baza, setBaza] = useState({ stare: 'incarc' })
  const [foto, setFoto] = useState({ stare: 'nimic' })
  const [excluse, setExcluse] = useState(() => new Set())
  const [alegeri, setAlegeri] = useState({})
  const [rts, setRts] = useState('')
  const [lucru, setLucru] = useState(null)
  const [eroare, setEroare] = useState(null)
  const gen = useRef(0)
  const viu = useRef(true)
  useEffect(() => { viu.current = true; return () => { viu.current = false; gen.current++ } }, [])

  useEffect(() => {
    const g = ++gen.current   // orice schimbare a cărții invalidează citirile / generarea în curs (L24)
    setBaza({ stare: 'incarc' }); setFoto({ stare: 'nimic' }); setEroare(null); setLucru(null); setExcluse(new Set()); setAlegeri({}); setRts('')
    if (carte?.proiect_id == null) { setBaza({ stare: 'eroare', mesaj: 'Cartea nu e legată de un proiect din Execuție.' }); return }
    ;(async () => {
      try {
        const drept = await dreptGenerare(supabase, carte.id, carte.proiect_id)
        if (g !== gen.current || !viu.current) return
        setBaza({ stare: 'gata', drept })
        setFoto({ stare: 'incarc' })
        const persoane = await citeste(supabase)
        if (g !== gen.current || !viu.current) return
        setFoto({ stare: 'gata', persoane })
      } catch (e) { if (g === gen.current && viu.current) setFoto({ stare: 'eroare', mesaj: e?.message || String(e) }) }
    })()
  }, [carte?.id, carte?.proiect_id])   // eslint-disable-line react-hooks/exhaustive-deps

  const tabel = useMemo(() => {
    if (foto.stare !== 'gata') return null
    try { return { ok: construiesteTabel(foto.persoane, { azi, excluse, alegeri }) } } catch (e) { return { eroare: e?.message || String(e) } }
  }, [foto, azi, excluse, alegeri])
  const dec = decizieCiorna(doc, carte.id)
  const oprit = !esteTabelSudori(doc.denumire_document) ? 'Poziția nu e „Tabel sudori autorizați”.'
    : baza.stare === 'eroare' ? baza.mesaj : baza.stare !== 'gata' ? 'se încarcă'
      : baza.drept === null ? 'Dreptul de scriere în cartea CTC / accesul la proiect nu s-a putut verifica: reîncearcă.'
        : baza.drept !== true ? 'Nu ai drept de editare în cartea CTC sau acces la proiectul ei în Execuție.' : !dec.permis ? dec.motiv
          : foto.stare !== 'gata' ? 'Datele sudorilor nu sunt încă citite.' : tabel?.eroare ? tabel.eroare : tabel.ok.gol ? 'Tabelul n-ar avea niciun sudor (niciun rând bifat / niciun poanson activ).' : null

  const comutaRand = (id) => setExcluse(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const comutaAut = (rand, autId) => setAlegeri(a => {
    const cur = a[rand.poansonId] ?? alegereImplicita(rand)
    return { ...a, [rand.poansonId]: cur.includes(autId) ? cur.filter(x => x !== autId) : [...cur, autId] }
  })

  const genereaza = async () => {
    if (oprit || lucru) return
    const g = gen.current, t = tabel.ok, persCitite = foto.persoane, numeRts = rts
    const esteValid = () => viu.current && g === gen.current
    setLucru('genereaza'); setEroare(null)
    try {
      const ctx = { obiectiv: antetDocument(carte, null).obiectiv, rts: numeRts }
      const { blob, pagini } = await genereazaPdf({ tabel: t, ctx, cfg })
      if (!esteValid()) return
      // sursele se recitesc chiar înaintea atașării; altă amprentă = nu se atașează, rezumatul se reface din datele noi
      const nou = await citeste(supabase)
      if (!esteValid()) return
      if (amprentaSudori(nou) !== amprentaSudori(persCitite)) {
        setFoto({ stare: 'gata', persoane: nou })
        setEroare('Datele sudorilor s-au schimbat de la citire: rezumatul s-a refăcut din datele noi. Verifică-l și generează din nou (nu s-a atașat nimic).')
        return
      }
      const r = await ataseazaCiorna(supabase, { carteId: carte.id, doc, tip, tronsonCod: cfg.eticheta, blob, nrPagini: pagini, profileId: profile?.id, unic: unicNou(), esteValid })
      if (esteValid()) onAtasat?.(r.row, { pagini, avertisment: r.avertisment, inlocuit: r.inlocuit })
    } catch (e) {
      if (!esteValid()) return   // cererea altei cărți / ferestre închise: nicio urmă în fereastra curentă (L24)
      setEroare(e?.message || String(e))
      if (e?.necunoscut || e?.conflict) onAtasat?.(null, { reincarca: true, mesaj: e.message })
    } finally { if (esteValid()) setLucru(null) }
  }

  const t = tabel?.ok
  return (
    <Modal titlu={`⚙ ${TIPURI_GENERARE[tip].titlu} — din ERP`} onClose={lucru ? () => {} : onClose} latime={860}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 12, lineHeight: 1.5 }}>
        Poziția: <b style={{ color: G.text }}>{doc.denumire_document}</b>.<br />
        Sudorii = poansoanele active din registrul CTC, cu autorizațiile lor de sudor din HR (angajați și externi). Debifează rândurile care nu intră și
        alege autorizațiile fiecăruia (implicit cele valabile). PDF-ul se pune pe poziție ca <b>ciornă</b> (încărcat, neverificat), fără semnături.
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10, fontSize: 12.5 }}>
        <span style={{ fontWeight: 700 }}>RTS (doar numele, opțional):</span>
        <input data-camp="rts" value={rts} disabled={!!lucru} maxLength={40} onChange={e => setRts(e.target.value)} style={{ ...inputSt, width: 240, padding: '5px 8px' }} />
      </div>
      {foto.stare === 'incarc' && <div style={{ color: G.muted, fontSize: 12.5 }}>Se citesc sudorii…</div>}
      {foto.stare === 'eroare' && <div style={{ color: G.red, fontSize: 12.5 }}>⚠ Datele sudorilor nu s-au putut citi: {foto.mesaj}</div>}
      {t && (
        <div data-rezumat="1" style={{ border: `1px solid ${G.border}`, borderRadius: 10, padding: '10px 12px', marginBottom: 10, fontSize: 12 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>Rezumat: {t.randuri.length} sudori în tabel (din {t.toate.length} poansoane active)</div>
          <div style={{ maxHeight: 340, overflowY: 'auto' }}>
            {t.toate.map(r => {
              const inclus = !excluse.has(r.poansonId)
              const alese = alegeri[r.poansonId] ?? alegereImplicita(r)
              const nr = t.randuri.find(x => x.poansonId === r.poansonId)?.nr
              return (
                <div key={r.poansonId} data-rand={r.poansonId} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '3px 0', borderBottom: `1px solid ${G.border}`, opacity: inclus ? 1 : 0.5 }}>
                  <input type="checkbox" data-inclus={r.poansonId} checked={inclus} disabled={!!lucru} onChange={() => comutaRand(r.poansonId)} />
                  <span style={{ width: 26, textAlign: 'right' }}>{inclus ? `${nr}.` : ''}</span>
                  <span style={{ flex: 1 }}><b>{r.nume}</b>{r.extern ? <span style={{ color: G.dim }}> — {r.firma || 'extern'}</span> : null}
                    <span style={{ color: G.dim }}> · poanson {r.poanson}{r.panaLa ? ` (până la ${r.panaLa})` : ''}</span>
                    <div style={{ marginTop: 2 }}>
                      {r.candidati.length === 0 ? <span style={{ color: G.yellow }}>fără autorizație în HR („-”)</span>
                        : r.candidati.map(c => (
                          <label key={c.id} style={{ marginRight: 12, whiteSpace: 'nowrap', color: c.valabila ? G.text : G.yellow }}>
                            <input type="checkbox" data-aut={`${r.poansonId}:${c.id}`} checked={alese.includes(c.id)} disabled={!!lucru || !inclus} onChange={() => comutaAut(r, c.id)} /> {c.text}{c.stare === 'expirata' ? ' (expirată)' : c.stare === 'necunoscuta' ? ' (expirare necompletată)' : ''}
                          </label>
                        ))}
                    </div>
                  </span>
                </div>
              )
            })}
          </div>
          {t.avertismente.map((n, i) => <div key={i} style={{ fontSize: 11.5, color: G.yellow, marginTop: 4 }}>• {n}</div>)}
        </div>
      )}
      {oprit && baza.stare !== 'incarc' && foto.stare !== 'incarc' && <div data-oprit="1" style={{ fontSize: 12, color: G.yellow, marginBottom: 8 }}>{oprit}</div>}
      {eroare && <div style={{ fontSize: 12, color: G.red, marginBottom: 8 }}>⚠ {eroare}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button onClick={onClose} disabled={!!lucru} style={btn(G.muted)}>Închide</button>
        <button onClick={genereaza} disabled={!!oprit || !!lucru} style={{ ...btn(G.ctc, true), opacity: oprit || lucru ? 0.5 : 1 }}>
          {lucru ? 'Se generează…' : dec.inlocuieste ? '↻ Regenerează ciorna' : '⚙ Generează ciorna PDF'}
        </button>
      </div>
    </Modal>
  )
}
