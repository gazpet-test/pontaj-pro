// instruiriPdf.js — PDF-ul unic al zilei (permis → utilaje → PV) din paginile HTML ale instruiriDocs.js.
// Același tipar ca src/ctc/ctcExport.js: jsPDF / html2canvas se încarcă DINAMIC, host ascuns, 2x requestAnimationFrame
// înainte de capture, pagini A4 la 738px util. Imaginile (semnături) trebuie să fie data-URL-uri (CORS) — le pregătește apelantul.
export async function genereazaPdfInstruiri(pagini) {
  if (!pagini?.length) throw new Error('Nu există nicio pagină de generat')
  const [{ default: jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')])
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-10000px;top:0'
  host.innerHTML = pagini.join('')
  document.body.appendChild(host)
  try {
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
    for (let i = 0; i < host.children.length; i++) {
      const canvas = await html2canvas(host.children[i], { scale: 2, backgroundColor: '#fff' })
      if (i > 0) pdf.addPage()
      // proporția se păstrează MEREU (fără deformare): încape în 210 x 297 mm, centrat pe orizontală dacă pagina e mai înaltă decât A4
      let w = 210, h = (canvas.height / canvas.width) * 210
      if (h > 297) { w = 210 * (297 / h); h = 297 }
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', (210 - w) / 2, 0, w, h)
    }
    return pdf.output('blob')
  } finally { document.body.removeChild(host) }
}
