// „Am uitat parola”: importat PRIMUL în main.jsx (înaintea App.jsx și a Sentry.init).
// Prima barieră e scriptul clasic din <head>-ul index.html (data-gazpet="parola"): rulează înaintea ORICĂRUI modul — la build, Rollup pune
// clientul Supabase într-un pachet comun evaluat înaintea pachetului de intrare, deci ordinea importurilor nu ajunge singură. El mută
// fragmentul în window.__gazpetLinkParola; aici se decide (link de recuperare → memorie + /parola-noua; altceva → fragmentul înapoi).
// Fără script (de ex. testele), aceeași funcție citește direct adresa.
// Pe adresa proprie a chat-ului pagina ERP doar redirecționează (main.jsx): linkul nu se consumă în memorie (s-ar pierde la mutare), ci devine
// ținta absolută de pe domeniul ERP, cu fragmentul întreg.
import { preiaRecuperareDinAdresa, recuperareSpreParolaNoua } from './parolaLogica.js'
import { esteHostChat } from '../chat/chatHost.js'

const peHostChat = typeof window !== 'undefined' && esteHostChat(window.location)
export const tintaRecuperareHostChat = peHostChat ? recuperareSpreParolaNoua(window.location, window.history, window) : null
if (typeof window !== 'undefined' && !peHostChat) preiaRecuperareDinAdresa(window.location, window.history, window)
