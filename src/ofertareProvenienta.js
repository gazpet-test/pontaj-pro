// Proveniența textului unui document (ofertare_doc_texte_prov, TKT-0329 B + 20261101b): ce a produs text_extras și cât e de sigur.
// Datele vin din fn_ofertare_cb_doc_prov_curent: pe fiecare document cu text (sau cu proveniență) ultimul rând ales în SQL + `curent`
// (sha-ul rândului = sha-ul textului ACTUAL) + are_text; prov_id NULL = text FĂRĂ proveniență (review #795 r1 + r2, Copilot / Gemini).
// 'ocr_local_neverificat' (laboratorul OCR, decizia Răzvan 19.10.2026) se arată VIZIBIL: textul nu e verificat de om și nu e sursă de
// extragere a cantităților (fn_ofertare_cb_text_valid_asof acceptă doar 'transcriere' sau confirmarea omului).
// nivel: 'atentie' = portocaliu (citire neverificată / proveniență veche / necunoscută); 'info' = vizibil, discret (lipsă / indisponibil).

export const ORIGINI = {
  transcriere: { text: 'transcriere AI', icon: '📝', nivel: 'ok' },
  sinteza_ai: { text: 'sinteză AI', icon: '🤖', nivel: 'ok' },
  ocr_local_neverificat: { text: 'OCR local neverificat', icon: '⚠', nivel: 'atentie' },
}
const NU_SURSA = 'Textul actual NU e sursă pentru extragerea cantităților până la confirmarea omului.'

// rows = rezultatul RPC-ului (un rând pe document) → Map(document_id → rând); dubluri (n-ar trebui) → păstrează prov_id cel mai mare
export function provPeDocument(rows) {
  const m = new Map()
  for (const r of rows || []) {
    if (r?.document_id == null) continue
    const v = m.get(r.document_id)
    if (!v || Number(r.prov_id || 0) > Number(v.prov_id || 0)) m.set(r.document_id, r)
  }
  return m
}

// RPC-ul n-a răspuns (încă) sau a dat eroare: NU se arată o etichetă veche (review r2 P1, fail-closed)
export const PROV_INDISPONIBILA = { text: 'proveniență indisponibilă', icon: '⚠', nivel: 'info',
  titlu: 'Proveniența textului nu s-a putut încărca acum. Reîncarcă lista; până atunci nu presupune că textul e verificat.' }

// Producătorul citirii locale ERP (20270310a) → ce s-a făcut, în cuvinte. null = alt producător (ex. laboratorul OCR vechi): eticheta generică.
const RE_OCR_LOCAL = /^ocr-local-(lighton-mineru|fara-benzi)(-claude|-claude-partial)?(-transcriere)?$/
export function descriereOcrLocal(producator) {
  const m = RE_OCR_LOCAL.exec(String(producator || ''))
  if (!m) return null
  const [, citire, verificare, transcriere] = m
  const parti = [verificare === '-claude' ? 'diferențe verificate automat' : verificare === '-claude-partial' ? 'diferențe verificate automat parțial' : '',
    transcriere ? 'pagini transcrise automat' : '', citire === 'fara-benzi' ? 'fără citire locală pe benzi' : ''].filter(Boolean)
  const titlu = [citire === 'lighton-mineru' ? 'citit local de doi cititori' : 'fără citire locală pe benzi (orientare nerezolvată / pagini albe)',
    verificare === '-claude' ? 'toate diferențele dintre citiri au fost verificate automat pe imagine'
      : verificare === '-claude-partial' ? 'doar o parte din diferențe au fost verificate automat (oprire la plafon / restul la om)'
        : citire === 'lighton-mineru' ? 'diferențele dintre citiri NU au fost verificate automat' : '',
    transcriere ? 'paginile fără citire locală au fost transcrise automat, de un singur cititor: cifrele se verifică pe document' : '']
    .filter(Boolean).join('; ')
  return { text: parti.length ? `OCR local, ${parti.join(', ')} — neverificat de om` : null, titlu }
}

// eticheta pentru UI; fail-closed: origine NECUNOSCUTĂ, proveniență care nu mai e a textului curent sau text fără proveniență = vizibile
export function etichetaProvenienta(p) {
  if (!p) return null
  if (p.prov_id == null) {
    return p.are_text === false ? null : { text: 'fără proveniență', icon: '⚠', nivel: 'info',
      titlu: 'Textul documentului nu are proveniență înregistrată (citit înainte de TKT-0329 B sau scrierea provenienței a eșuat). ' + NU_SURSA }
  }
  const o0 = ORIGINI[p.origine] || { text: `origine necunoscută: ${p.origine}`, icon: '⚠', nivel: 'atentie' }
  // 20270310a (OCR local implicit): producătorul spune EXACT ce s-a făcut (#1486 r9, aceeași gramatică ca BD):
  // ocr-local-<lighton-mineru | fara-benzi>[-claude | -claude-partial][-transcriere]. Rămâne „neverificat” (portocaliu): verificarea automată
  // NU e confirmarea omului pe cifre.
  const ol = p.origine === 'ocr_local_neverificat' ? descriereOcrLocal(p.producator) : null
  const o = ol?.text ? { ...o0, text: ol.text } : o0
  const cand = p.constatat_la ? new Date(p.constatat_la).toLocaleString('ro-RO') : ''
  if (p.curent !== true) {
    return { text: 'proveniență veche — textul s-a schimbat după', icon: '⚠', nivel: 'atentie',
      titlu: `Ultima proveniență înregistrată (${o.text}${cand ? `, ${cand}` : ''}) NU e a textului actual: textul documentului a fost ` +
             'rescris după, fără proveniență nouă (sau textul lipsește). ' + NU_SURSA }
  }
  const titlu = [`Proveniența textului: ${o.text}`, p.producator ? `producător ${p.producator}` : '',
    p.completitudine ? `text ${p.completitudine}` : '', cand ? `din ${cand}` : '',
    ol?.titlu || '',
    p.origine === 'ocr_local_neverificat' ? 'produs de OCR local, NEverificat la producere: devine sursă pentru extragerea cantităților ' +
      'doar după confirmarea omului pe acest text (decizia „text confirmat”)'
      : o.nivel === 'atentie' ? 'origine necunoscută pentru această versiune a aplicației: nu presupune că textul e verificat' : '']
    .filter(Boolean).join(' · ')
  return { ...o, titlu }
}
