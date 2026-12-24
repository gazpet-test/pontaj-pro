// „Am uitat parola” în Chat Web: importat PRIMUL în chatMain.jsx. Prima barieră e scriptul clasic din <head>-ul chat.html (același ca în
// index.html), care scoate fragmentul din adresă înaintea oricărui modul; aici: un link de recuperare ajuns pe /chat… merge la /parola-noua
// (pagina ERP, unde e preluat ca de obicei); altceva primește fragmentul înapoi.
import { recuperareSpreParolaNoua } from './parolaLogica.js'

export const tintaRecuperareChat = typeof window !== 'undefined' ? recuperareSpreParolaNoua(window.location, window.history, window) : null
if (tintaRecuperareChat) window.location.replace(tintaRecuperareChat)
