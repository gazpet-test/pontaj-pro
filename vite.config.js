import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const radacina = fileURLToPath(new URL('.', import.meta.url))

// Chat Web Gazpet: a doua intrare HTML (chat.html → /chat/ și /chat/c/<id>). Pe Vercel rewrite-ul din vercel.json face legătura;
// în `vite` (dev) și `vite preview` o face middleware-ul de mai jos (aceeași regulă: paginile /chat* fără extensie → chat.html).
export const esteRutaChat = url => {
  const cale = String(url || '').split(/[?#]/)[0]
  return (cale === '/chat' || cale.startsWith('/chat/')) && !/\.[a-z0-9]+$/i.test(cale)
}
const rutaChat = () => {
  const mw = (req, _res, next) => { if (req.method === 'GET' && esteRutaChat(req.url)) req.url = '/chat.html'; next() }
  return { name: 'gazpet-ruta-chat', configureServer: s => { s.middlewares.use(mw) }, configurePreviewServer: s => { s.middlewares.use(mw) } }
}

export default defineConfig({
  plugins: [react(), rutaChat()],
  build: {
    rollupOptions: {
      // cheia „index” păstrează numele pachetului ERP de până acum (assets/index-<hash>.js)
      input: { index: resolve(radacina, 'index.html'), chat: resolve(radacina, 'chat.html') },
    },
  },
})
