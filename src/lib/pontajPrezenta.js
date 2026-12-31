// Prezență = pontat cu oră de intrare, fără cod de absență și cu șantier (regula din Pontaj: check_in && !norma).
// O singură definiție (L19), folosită de exportul „Oameni pe șantier” (executieOameniXlsx.js) și de fila „📈 Dashboard” (autorizațiile oamenilor prezenți);
// stă separat ca fila să n-o ia împreună cu biblioteca Excel.
export const estePrezenta = (r) => !!r && r.check_in != null && r.check_in !== '' && !r.norma && r.site_id != null
