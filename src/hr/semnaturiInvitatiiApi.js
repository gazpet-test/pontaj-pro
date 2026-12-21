// Apelurile ecranului „📱 Invitații pe telefon” (HR → Semnături). Clientul se primește ca parametru (testele folosesc unul simulat).
// Dreptul îl verifică BD-ul: lista / lotul = fn_hr_semnatura_drept_cont (20270308a); trimiterea = nivelul SMS (modulul SMS, neschimbat);
// aprobarea semnăturii = fn_instruiri_semnatura_confirma / _respinge (20270224a). Tokenul NU trece niciodată prin acest ecran.
import { validareLista } from './semnaturiInvitatiiLogica.js'

export const BUCKET_SEMNATURI = 'hr-semnaturi'
const date = ({ data, error }) => { if (error) throw error; return data }

export function creeazaApi(client) {
  return {
    lista: async () => validareLista(date(await client.rpc('fn_hr_semnaturi_invitatii_lista'))),
    // nivelul SMS al contului (owner / utilizator / test / null): fără el, crearea lotului e refuzată de BD; ecranul o spune dinainte
    nivelSms: async () => date(await client.rpc('fn_sms_nivel')),
    // previzualizarea nu scrie nimic; crearea face lotul SMS în ciornă (cu textul-șablon din BD). Cheia = UNA pe intenție (fereastra de trimitere),
    // refolosită la reîncercare: aceeași cheie + aceeași listă întoarce lotul deja creat (L04), nu altul
    previzualizeaza: async ids => date(await client.rpc('fn_hr_semnatura_sms_lot_creeaza', { p_employee_ids: ids, p_doar_preview: true })),
    creeazaLot: async (ids, cheie) => date(await client.rpc('fn_hr_semnatura_sms_lot_creeaza', { p_employee_ids: ids, p_doar_preview: false, p_cheie: cheie })),
    // lista FIXATĂ a lotului (nume + telefon mascat + versiunea), afișată înainte de aprobare — ca în pagina SMS
    destinatariLot: async lotId => date(await client.rpc('fn_sms_lot_destinatari', { p_lot_id: lotId })),
    aprobaLot: async (lotId, versiune) => date(await client.rpc('fn_sms_lot_aproba', { p_lot_id: lotId, p_versiune: versiune })),
    trimiteLot: async lotId => {
      const { data, error } = await client.functions.invoke('sms-trimite', { body: { lot_id: lotId } })
      if (error) throw error
      if (!data || data.ok !== true) throw new Error('Răspuns neașteptat de la trimiterea SMS.')
      return data
    },
    confirma: async asteptareId => date(await client.rpc('fn_instruiri_semnatura_confirma', { p_asteptare_id: Number(asteptareId) })),
    respinge: async asteptareId => date(await client.rpc('fn_instruiri_semnatura_respinge', { p_asteptare_id: Number(asteptareId) })),
    urlSemnatura: async cale => {
      const { data, error } = await client.storage.from(BUCKET_SEMNATURI).createSignedUrl(cale, 300)
      if (error) throw error
      if (!data?.signedUrl) throw new Error('Nu am putut deschide imaginea semnăturii.')
      return data.signedUrl
    },
  }
}
