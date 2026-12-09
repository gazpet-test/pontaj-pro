// ════════════════════════════════════════════════════════════════
// CtcIncarcareModal.jsx — fereastra „⬆ Încarcă” pe o poziție a cărții CTC (cerere din teren, 07.12.2026):
//   * mai multe fișiere pentru ACELAȘI document: lista în ordinea din document (↑ ↓ ✕), lipite într-un singur PDF la încărcare;
//   * poziția are deja fișier: „înlocuiești” SAU „adaugi pe alt tronson / altă probă” (poziția soră, ctcIncarcare.tintaAdaugare);
//   * Excel-ul manometrului înregistrator (un singur .xls / .xlsx, pe poziția de diagramă): se citește tabelul, se arată previzualizarea și avertismentele,
//     iar la încărcare se generează PDF-ul diagramei (ctcManometruPdf.js) pentru tronsonul / proba pe care intră; PDF-ul merge pe același drum de încărcare.
// Încărcarea propriu-zisă o face ecranul cărții (onIncarca); fereastra arată progresul și eroarea, și nu se închide cât se lucrează.
// ════════════════════════════════════════════════════════════════
import { useState, useEffect, useRef } from 'react'
import { esteExcel, citesteExcelManometru } from './ctcManometru.js'
import { genereazaPdfManometru } from './ctcManometruPdf.js'
import CtcManometruPrevizualizare from './CtcManometruPrevizualizare.jsx'
import jsPDF from 'jspdf'
import { G, inputSt, btn, btnMic, Modal, fmtMb } from './ctcUi.jsx'
import { etichetaTronson, esteProba } from './ctcUtil.js'
import { verificaSelectie, mutaInLista, scoateDinLista, unitatiSora, tintaAdaugare, numeDocumentLipit } from './ctcIncarcare.js'
import { lipesteFisiere } from './ctcLipirePdf.js'
import { incarcaPdfjs, randeazaPagina, OPTIUNI_PDFJS } from './CtcPaginiCarte.jsx'
import { scaraRandare } from './ctcPagini.js'
import { imageToPdf } from '../CitesteOricePanel.jsx'

// Lipirea în browser: pdf.js (din CDN, ca la „✂ Pagini”, fără eval) → pagină JPEG ~160 dpi → jsPDF. Întoarce { blob, pagini, paginiPeFisier }.
export async function lipesteInBrowser(fisiere, { onProgres, esteValid } = {}) {
  const lib = await incarcaPdfjs()
  return lipesteFisiere(fisiere, {
    convertesteImagine: (f) => imageToPdf(f),
    deschide: async (f) => lib.getDocument({ ...OPTIUNI_PDFJS, data: new Uint8Array(await f.arrayBuffer()) }).promise,
    randeaza: async (pdf, nr) => {
      const { canvas, latime, inaltime } = await randeazaPagina(pdf, nr, scaraRandare)
      return { jpeg: canvas.toDataURL('image/jpeg', 0.82), latime, inaltime, elibereaza: () => { canvas.width = 0; canvas.height = 0 } }
    },
    nouPdf: (latime, inaltime, orient) => new jsPDF({ unit: 'pt', format: [latime, inaltime], orientation: orient, compress: true }),
    onProgres, esteValid,
  })
}

const etichetaUnitate = (t) => (esteProba(t) ? '🧪 Probă: ' : '🔧 Tronson: ') + etichetaTronson(t)

export default function CtcIncarcareModal({ carte, doc, docs, fisiere: fisiereInitiale, onIncarca, onClose }) {
  const [fisiere, setFisiere] = useState(() => [...(fisiereInitiale || [])])
  const areFisier = !!doc.fisier_path
  const [mod, setMod] = useState(areFisier ? null : 'inlocuieste')   // pe o poziție cu fișier omul alege explicit
  const [unitate, setUnitate] = useState('')
  // poziția vine la zi din ecran: dacă fișierul de pe ea s-a schimbat între timp (altă sesiune, recitire după conflict), alegerea se cere din nou
  const [fisierVazut, setFisierVazut] = useState(doc.fisier_path || null)
  const [schimbata, setSchimbata] = useState(false)
  if ((doc.fisier_path || null) !== fisierVazut) {
    setFisierVazut(doc.fisier_path || null); setMod(doc.fisier_path ? null : 'inlocuieste'); setSchimbata(true)
  }
  const [lucru, setLucru] = useState(null)       // null | text de progres
  const [eroare, setEroare] = useState(null)
  // fereastra montată (L24): setat în efect, nu la inițializare — în StrictMode ciclul montare → demontare → montare îl reface corect
  const viu = useRef(false)
  useEffect(() => { viu.current = true; return () => { viu.current = false } }, [])
  const adaugaRef = useRef(null)
  // Excel-ul manometrului: fixat la deschidere (fereastra nu primește alte fișiere în acest mod); citit o dată, rezultatul aplicat doar cât e montată (L24)
  const [excel] = useState(() => ((fisiereInitiale || []).length === 1 && esteExcel(fisiereInitiale[0]) ? fisiereInitiale[0] : null))
  const [citire, setCitire] = useState(excel ? { stare: 'incarc' } : null)
  useEffect(() => {
    if (!excel) return undefined
    let activ = true
    citesteExcelManometru(excel).then(
      rez => { if (activ) setCitire({ stare: 'ok', rez }) },
      e => { if (activ) setCitire({ stare: 'eroare', mesaj: e?.message || String(e) }) },
    )
    return () => { activ = false }
  }, [excel])

  const unitati = unitatiSora(carte, doc)
  const eroareSel = excel ? null : verificaSelectie(fisiere)
  const tinta = mod === 'adauga' && unitate ? tintaAdaugare(docs, doc, unitate) : null
  // tronsonul / proba pe care intră documentul (tipărită în antetul diagramei): cea aleasă la „adaug”, altfel a poziției
  const unitateTinta = mod === 'adauga' ? (unitate || null) : (doc.tronson ?? null)
  const gata = !eroareSel && !lucru && (!excel || citire?.stare === 'ok') && (mod === 'inlocuieste' || (mod === 'adauga' && !!unitate))

  const porneste = async () => {
    if (!gata) return
    setEroare(null); setLucru('Se pregătește…')
    const esteValid = () => viu.current
    try {
      let alese = fisiere, pregatit = null
      if (excel) {
        // diagrama se generează ACUM, pentru unitatea aleasă (antetul o tipărește); PDF-ul merge apoi pe drumul obișnuit de încărcare
        const r = await genereazaPdfManometru({
          rez: citire.rez, carte, unitate: unitateTinta, esteValid,
          onPagina: (k, n) => { if (viu.current) setLucru(`Se desenează diagrama: pagina ${k}/${n}`) },
        })
        const fisier = new File([r.blob], r.nume, { type: 'application/pdf' })
        alese = [fisier]; pregatit = { fisier, nrPagini: r.pagini }
      }
      await onIncarca({
        fisiere: alese, pregatit, mod, unitate: mod === 'adauga' ? unitate : null,
        onProgres: (k, n) => { if (viu.current) setLucru(`Se lipesc paginile: ${k}/${n}`) },
        onEtapa: (t) => { if (viu.current) setLucru(t) },
        esteValid,
      })
    } catch (e) {
      if (viu.current) { setEroare(e?.message || String(e)); setLucru(null) }
    }
  }
  const inchide = () => { if (!lucru) onClose() }   // cât se lucrează fereastra nu se închide (încărcarea nu se poate opri la jumătate)

  return (
    <Modal titlu={excel ? `📈 Diagrama probei din Excel-ul manometrului — „${doc.denumire_document}”` : `⬆ Încarcă pe „${doc.denumire_document}”`} onClose={inchide} latime={excel ? 760 : 640}>
      {doc.tronson && <div style={{ fontSize: 12, color: G.muted, marginTop: -6, marginBottom: 10 }}>{etichetaUnitate(doc.tronson)}</div>}

      {excel ? (
        <>
          <div style={{ fontSize: 11, fontWeight: 700, color: G.muted, marginBottom: 6, textTransform: 'uppercase' }}>Tabelul manometrului</div>
          <div style={{ border: `1px solid ${G.border}`, borderRadius: 8, marginBottom: 10, padding: '6px 10px', fontSize: 12.5, display: 'flex', gap: 8 }}>
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={excel.name}>📊 {excel.name}</span>
            <span style={{ color: G.dim, fontSize: 11 }}>{fmtMb(excel.size)}</span>
          </div>
          <CtcManometruPrevizualizare citire={citire} carte={carte} unitate={unitateTinta} />
        </>
      ) : (<>
      <div style={{ fontSize: 11, fontWeight: 700, color: G.muted, marginBottom: 6, textTransform: 'uppercase' }}>
        {fisiere.length > 1 ? `Fișierele documentului, în ordine (${fisiere.length})` : 'Fișierul'}
      </div>
      <div style={{ border: `1px solid ${G.border}`, borderRadius: 8, marginBottom: 8 }}>
        {fisiere.map((f, i) => (
          <div key={i + ':' + f.name + ':' + f.size} style={{ display: 'grid', gridTemplateColumns: '28px minmax(0,1fr) 70px 110px', gap: 8, alignItems: 'center', padding: '6px 10px', borderBottom: i < fisiere.length - 1 ? `1px solid ${G.border}` : 'none', fontSize: 12.5 }}>
            <b style={{ color: G.muted }}>{i + 1}.</b>
            <span title={f.name} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{/^image\//.test(f.type) ? '🖼 ' : '📄 '}{f.name}</span>
            <span style={{ color: G.dim, fontSize: 11 }}>{fmtMb(f.size)}</span>
            <span style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
              <button type="button" disabled={!!lucru || i === 0} onClick={() => setFisiere(l => mutaInLista(l, i, -1))} style={{ ...btnMic(G.muted), opacity: i === 0 ? 0.3 : 1 }} title="Mai sus în document">↑</button>
              <button type="button" disabled={!!lucru || i === fisiere.length - 1} onClick={() => setFisiere(l => mutaInLista(l, i, 1))} style={{ ...btnMic(G.muted), opacity: i === fisiere.length - 1 ? 0.3 : 1 }} title="Mai jos în document">↓</button>
              <button type="button" disabled={!!lucru} onClick={() => setFisiere(l => scoateDinLista(l, i))} style={btnMic(G.red)} title="Scoate din listă">✕</button>
            </span>
          </div>
        ))}
        {!fisiere.length && <div style={{ padding: 12, color: G.dim, fontSize: 12, textAlign: 'center' }}>Niciun fișier ales.</div>}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
        <input ref={adaugaRef} type="file" multiple accept="application/pdf,image/*" style={{ display: 'none' }}
          onChange={e => { const l = [...(e.target.files || [])]; e.target.value = ''; if (l.length) setFisiere(v => [...v, ...l]) }} />
        <button type="button" disabled={!!lucru} onClick={() => adaugaRef.current?.click()} style={btnMic(G.ctc)}>＋ Mai adaugă fișiere</button>
        {fisiere.length > 1 && (
          <span style={{ fontSize: 11.5, color: G.dim, flex: 1, minWidth: 220 }}>
            Se lipesc într-un singur PDF, în ordinea de mai sus („{numeDocumentLipit(fisiere)}”); paginile intră ca imagine (~160 dpi) și se numără toate în borderou.
          </span>
        )}
      </div>
      </>)}

      {areFisier && (
        <div style={{ background: G.card2, border: `1px solid ${G.border}`, borderRadius: 8, padding: '10px 12px', marginBottom: 12, fontSize: 12.5 }}>
          <div style={{ marginBottom: 8 }}>Poziția are deja fișierul <b>{doc.fisier_nume || '—'}</b>. Ce faci cu {excel ? 'diagrama generată' : fisiere.length > 1 ? 'fișierele alese' : 'fișierul ales'}?</div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6, cursor: 'pointer' }}>
            <input type="radio" name="mod-incarcare" checked={mod === 'inlocuieste'} disabled={!!lucru} onChange={() => setMod('inlocuieste')} />
            Înlocuiesc fișierul de pe această poziție{doc.sursa === 'upload' ? ' (cel vechi se șterge)' : ' (documentul din arhiva comenzilor rămâne neatins)'}
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: unitati.length ? 'pointer' : 'default', opacity: unitati.length ? 1 : 0.55 }}>
            <input type="radio" name="mod-incarcare" checked={mod === 'adauga'} disabled={!!lucru || !unitati.length} onChange={() => setMod('adauga')} />
            Le adaug ca document separat pentru alt tronson / altă probă
          </label>
          {!unitati.length && <div style={{ fontSize: 11.5, color: G.dim, marginLeft: 24, marginTop: 4 }}>Cartea nu are alte tronsoane / probe: adaugă-le întâi cu „➕ Tronson / probă”.</div>}
          {mod === 'adauga' && (
            <div style={{ marginLeft: 24, marginTop: 8 }}>
              <select value={unitate} disabled={!!lucru} onChange={e => setUnitate(e.target.value)} style={inputSt}>
                <option value="">— alege tronsonul / proba —</option>
                {unitati.map(t => <option key={t} value={t}>{etichetaUnitate(t)}</option>)}
              </select>
              {tinta && (
                <div style={{ fontSize: 11.5, color: G.dim, marginTop: 5 }}>
                  {tinta.tip === 'existenta'
                    ? `Se încarcă pe poziția goală „${tinta.doc.denumire_document}” care există deja pe ${etichetaTronson(unitate)}.`
                    : `Se creează poziția „${doc.denumire_document}” pe ${etichetaTronson(unitate)} (apare în borderou lângă cea de acum).`}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {schimbata && <div style={{ color: G.yellow, fontSize: 12, marginBottom: 10 }}>⚠ Fișierul de pe poziție s-a schimbat între timp (recitit): verifică alegerea de mai sus.</div>}
      {eroareSel && fisiere.length > 0 && <div style={{ color: G.orange, fontSize: 12, marginBottom: 10 }}>⚠ {eroareSel}</div>}
      {eroare && <div style={{ color: G.red, fontSize: 12.5, marginBottom: 10, whiteSpace: 'pre-wrap' }}>✕ {eroare}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}>
        {lucru && <span style={{ color: G.muted, fontSize: 12, flex: 1 }}>{lucru}</span>}
        <button onClick={inchide} disabled={!!lucru} style={btn(G.muted)}>Anulează</button>
        <button onClick={porneste} disabled={!gata} style={{ ...btn(G.ctc, true), opacity: gata ? 1 : 0.5 }}>
          {lucru ? 'Se încarcă…' : excel ? (mod === 'adauga' ? '📈 Generează și adaugă diagrama' : areFisier ? '📈 Generează și înlocuiește' : '📈 Generează diagrama PDF și încarc-o') : mod === 'adauga' ? '⬆ Adaugă documentul' : areFisier ? '⬆ Înlocuiește' : '⬆ Încarcă'}
        </button>
      </div>
    </Modal>
  )
}
