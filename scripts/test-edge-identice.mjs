// Teste pentru excepția „identic verificat” din verifica-edge-functions.mjs (scripts/edgeIdentice.mjs). Rulare: node --test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { esteIdenticVerificat, IDENTICE_VERIFICATE } from './edgeIdentice.mjs'

const sha = s => createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex')

async function folderTemp(fisiere) {
  const dir = await mkdtemp(path.join(tmpdir(), 'edge-identice-'))
  await mkdir(path.join(dir, 'fn'))
  for (const [n, c] of Object.entries(fisiere)) await writeFile(path.join(dir, 'fn', n), c)
  return dir
}

const lista = cod => ({ fn: { versiune: 7, fisiere: { 'index.ts': sha(cod) } } })

test('slug în listă, aceeași versiune, același conținut → la zi', async () => {
  const dir = await folderTemp({ 'index.ts': 'x\n' })
  try { assert.deepEqual(await esteIdenticVerificat(dir, 'fn', 7, lista('x\n')), { ok: true }) } finally { await rm(dir, { recursive: true }) }
})

test('producția pe altă versiune (deploy nou) → excepția nu se aplică', async () => {
  const dir = await folderTemp({ 'index.ts': 'x\n' })
  try { const r = await esteIdenticVerificat(dir, 'fn', 8, lista('x\n')); assert.equal(r.ok, false); assert.match(r.motiv, /v8/) } finally { await rm(dir, { recursive: true }) }
})

test('fișierul modificat în repo (commit nou) → excepția nu se aplică', async () => {
  const dir = await folderTemp({ 'index.ts': 'x modificat\n' })
  try { const r = await esteIdenticVerificat(dir, 'fn', 7, lista('x\n')); assert.equal(r.ok, false); assert.match(r.motiv, /s-a schimbat/) } finally { await rm(dir, { recursive: true }) }
})

test('fișier în plus în folder → excepția nu se aplică', async () => {
  const dir = await folderTemp({ 'index.ts': 'x\n', 'logica.ts': 'y\n' })
  try { const r = await esteIdenticVerificat(dir, 'fn', 7, lista('x\n')); assert.equal(r.ok, false); assert.match(r.motiv, /fișiere diferite/) } finally { await rm(dir, { recursive: true }) }
})

test('slug în afara listei → motiv null (verificarea normală pe date)', async () => {
  const dir = await folderTemp({ 'index.ts': 'x\n' })
  try { assert.deepEqual(await esteIdenticVerificat(dir, 'alta', 7, lista('x\n')), { ok: false, motiv: null }) } finally { await rm(dir, { recursive: true }) }
})

test('lista reală: cele trei QR se potrivesc cu fișierele din repo', async () => {
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'supabase', 'functions')
  for (const [slug, e] of Object.entries(IDENTICE_VERIFICATE)) assert.deepEqual(await esteIdenticVerificat(dir, slug, e.versiune), { ok: true }, slug)
})
