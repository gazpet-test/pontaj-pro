// Chat Web Gazpet: generează iconițele aplicației (public/chat/*.png) din desenul SVG de mai jos (identitate Gazpet: albastru firmă,
// bula de mesaj cu flacăra de gaz). Rulare din rădăcina repo-ului: node scripts/chat/genereaza_iconite.mjs  (folosește sharp, deja în dependențe)
import sharp from 'sharp'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export function desen({ plin = false } = {}) {
  // plin = „maskable”: fundal pe tot pătratul, desenul în zona sigură (80% din centru)
  const s = plin ? 0.72 : 0.86, o = (1 - s) * 256
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs><linearGradient id="f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1F6FEB"/><stop offset="1" stop-color="#0B1F3A"/></linearGradient></defs>
  <rect width="512" height="512" rx="${plin ? 0 : 112}" fill="url(#f)"/>
  <g transform="translate(${o} ${o}) scale(${s})">
    <path d="M256 70c-112 0-196 74-196 168 0 52 26 98 68 129l-20 77 86-42c20 5 40 7 62 7 112 0 196-74 196-171S368 70 256 70z" fill="#FFFFFF"/>
    <path d="M256 112c46 58 78 92 78 146 0 46-35 80-78 80s-78-34-78-80c0-34 18-58 36-74 2 28 14 44 32 50-8-44-4-82 10-122z" fill="#1F6FEB"/>
    <path d="M258 236c22 26 36 42 36 66 0 22-17 38-38 38s-38-16-38-38c0-16 8-28 18-36 2 14 8 22 17 24-4-20-2-36 5-54z" fill="#F0883E"/>
  </g>
</svg>`
}

export const ICONITE = [
  { fisier: 'icon-192.png', marime: 192, plin: false },
  { fisier: 'icon-512.png', marime: 512, plin: false },
  { fisier: 'icon-maskable-512.png', marime: 512, plin: true },
  { fisier: 'apple-touch-icon.png', marime: 180, plin: true },
]

async function main() {
  const dir = resolve(process.cwd(), 'public', 'chat')
  mkdirSync(dir, { recursive: true })
  for (const i of ICONITE) {
    const png = await sharp(Buffer.from(desen({ plin: i.plin }))).resize(i.marime, i.marime).png({ compressionLevel: 9 }).toBuffer()
    writeFileSync(resolve(dir, i.fisier), png)
    console.log(i.fisier, i.marime, png.length, 'octeți')
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
