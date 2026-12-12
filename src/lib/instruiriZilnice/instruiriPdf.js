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
      // păstrează proporția paginii în A4 (210 mm lățime); pagina nu depășește 297 mm
      const h = Math.min(297, (canvas.height / canvas.width) * 210)
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 210, h)
    }
    return pdf.output('blob')
  } finally { document.body.removeChild(host) }
}
