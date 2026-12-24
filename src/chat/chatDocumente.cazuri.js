// Chat Web Gazpet: tabelul de cazuri pentru documentele de la agrafă, comun ecranului (src/chat/chatDocumente.js) și bazei de date
// (fn_chatdoc_nume_curat / fn_chatdoc_mime din migrarea 20270314a). Așteptările sunt scrise de mână, din regulă (nu din cod, L25); testul
// ecranului și proba locală a migrării (supabase/tests/pglite/20270314a_chat_documente_local.mjs) le verifică pe ACELAȘI tabel (L19).
// Regula numelui: (1) fără caractere de control (1-31, 127-159), cratimă moale, caractere fără lățime și de direcție (bidi); (2) backslash = slash,
// apoi doar ce e după ultimul slash; (3) < > : " | ? * -> _, spațiile repetate -> unul, la început fără spații și puncte, la sfârșit fără spații.
// Caracterele invizibile se scriu prin coduri (String.fromCharCode), nu direct în fișier.
const C = (...x) => String.fromCharCode(...x)
const BS = C(92)

export const CAZURI_NUME = [
  ['Raport.pdf', 'Raport.pdf'],
  ['C:' + BS + 'Users' + BS + 'x' + BS + 'Desktop' + BS + 'Oferta finala.docx', 'Oferta finala.docx'],
  ['/home/u/a/b.xlsx', 'b.xlsx'],
  ['../../etc/passwd.txt', 'passwd.txt'],
  ['Situație lucrări ' + C(0x2013) + ' martie.xlsx', 'Situație lucrări ' + C(0x2013) + ' martie.xlsx'],
  ['ȘANTIER Țăndărei îâ.pdf', 'ȘANTIER Țăndărei îâ.pdf'],
  ['factura' + C(0x202E) + 'fdp.exe.pdf', 'facturafdp.exe.pdf'],
  ['a' + C(0x2066) + 'b' + C(0x2069) + C(0x200F) + C(0x061C) + '.csv', 'ab.csv'],
  ['nume' + C(10) + 'cu' + C(9) + 'rand' + C(13) + '.pdf', 'numecurand.pdf'],
  ['   spatii   multe   .pdf  ', 'spatii multe .pdf'],
  ['...ascuns.pdf', 'ascuns.pdf'],
  [' . .pdf', 'pdf'],
  ['a<b>c:d"e|f?g*h.pdf', 'a_b_c_d_e_f_g_h.pdf'],
  ['fa' + C(0x200B) + 'ctura' + C(0x200D) + '.pdf', 'factura.pdf'],
  [C(0xFEFF) + 'doc.txt', 'doc.txt'],
  ['pro' + C(0xAD) + 'iect.dwg', 'proiect.dwg'],
  [C(0x85) + 'x' + C(0x7F) + '.csv', 'x.csv'],
  ['a' + C(0xA0) + 'b.pdf', 'a' + C(0xA0) + 'b.pdf'],
  [String.fromCodePoint(0x1F4CE) + ' plan.pdf', String.fromCodePoint(0x1F4CE) + ' plan.pdf'],
  ['dosar' + BS, ''],
  ['dosar/', ''],
  ['', ''],
  ['   ', ''],
  [null, ''],
  ['Raport.PDF', 'Raport.PDF'],
  ['a' + C(0x2028) + 'b/c.pdf', 'c.pdf'],
  ['x' + C(10) + '/../y.zip', 'y.zip'],
]

// lista pozitivă: extensie -> tipul cu care se încarcă; orice altceva = nepermis (null)
export const CAZURI_TIP = [
  ['pdf', 'application/pdf'], ['doc', 'application/msword'],
  ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'], ['xls', 'application/vnd.ms-excel'],
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], ['ppt', 'application/vnd.ms-powerpoint'],
  ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'], ['odt', 'application/vnd.oasis.opendocument.text'],
  ['ods', 'application/vnd.oasis.opendocument.spreadsheet'], ['csv', 'text/csv'], ['txt', 'text/plain'], ['dwg', 'application/acad'],
  ['dxf', 'application/dxf'], ['zip', 'application/zip'],
  ['html', null], ['htm', null], ['svg', null], ['js', null], ['mjs', null], ['exe', null], ['bat', null], ['docm', null], ['xlsm', null],
  ['pptm', null], ['jpg', null], ['png', null], ['PDF', null], ['', null], ['pdf ', null], ['rar', null],
]
