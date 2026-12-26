// Probe pentru scripts/verifica-no-undef.mjs (rulare: node --test scripts/test-verifica-no-undef.mjs, cu REDARI_ESLINT_DIR setat).
// Pozitiv + negativ: un nume nedeclarat într-un .jsx / .js / test e prins (cod 1, cu fișier:linie); un fișier de cod de alt tip (.ts) nedeclarat
// în listă pică; inventarul gol pică; o globală „confuză” a ferestrei (name / status) folosită ca variabilă e prinsă; un fișier curat trece;
// lipsa uneltei = cod 2. Fixturile stau într-un folder temporar sub .tmp/ (ignorat de git), șters la final.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const RADACINA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT = path.join(RADACINA, 'scripts', 'verifica-no-undef.mjs')
const BAZA = path.join(RADACINA, '.tmp', `probe-no-undef-${process.pid}`)
after(() => fs.rmSync(BAZA, { recursive: true, force: true }))

function folder(nume, fisiere) {
  const dir = path.join(BAZA, nume)
  for (const [n, c] of Object.entries(fisiere)) { fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true }); fs.writeFileSync(path.join(dir, n), c) }
  return dir
}
const ruleaza = (tinta, env = {}) => spawnSync(process.execPath, [SCRIPT, tinta], { cwd: RADACINA, encoding: 'utf8', env: { ...process.env, ...env } })

test('unealta e disponibilă (altfel probele de mai jos n-ar dovedi nimic)', () => {
  assert.ok(process.env.REDARI_ESLINT_DIR, 'REDARI_ESLINT_DIR trebuie setat (eslint + globals instalate în afara proiectului)')
})

test('curat: .jsx cu JSX, importuri, globale de browser și confirm(), test cu globale Node -> cod 0', () => {
  const d = folder('curat', {
    'a.jsx': "import React from 'react'\nexport default function A({ x }) { const y = x + 1; if (confirm('ok?')) fetch('/x'); return <div>{y}{window.name}</div> }\n",
    'b.test.js': "import { it } from 'vitest'\nit('x', () => { Buffer.from('a'); process.env.X })\n",
  })
  const r = ruleaza(d)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /OK: niciun nume nedeclarat în 2 fișiere/)
})

test('nume nedeclarat într-un .jsx (ca `user?.id` din raportul zilnic) -> cod 1, cu fișier și linie', () => {
  const d = folder('jsx', { 'R.jsx': "export function R() {\n  const trimite = async () => { try { return { deschis_de: user?.id || null } } catch (e) { return null } }\n  return <button onClick={trimite} />\n}\n" })
  const r = ruleaza(d)
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.match(r.stderr, /R\.jsx:2:\d+ 'user' is not defined/)
})

test('globală „confuză” a ferestrei folosită ca variabilă (name, status) -> prinsă', () => {
  const d = folder('confuze', { 'c.js': 'export const f = () => name + status\n' })
  const r = ruleaza(d)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /'name' is not defined/)
  assert.match(r.stderr, /'status' is not defined/)
})

test('comentariu „eslint-disable” nu ascunde un nume nedeclarat', () => {
  const d = folder('inline', { 'd.js': '/* eslint-disable no-undef */\nexport const g = () => lipsa // eslint-disable-line no-undef\n' })
  const r = ruleaza(d)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /'lipsa' is not defined/)
})

test('fișier .ts nedeclarat în listă -> cod 1 („NEVERIFICAT”), nu trece tăcut', () => {
  const d = folder('ts', { 'ok.js': 'export const a = 1\n', 'nou.ts': 'export const b: number = lipsa\n' })
  const r = ruleaza(d)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /nou\.ts:0:0 fișier de cod NEVERIFICAT/)
})

test('fișierele din foldere care încep cu punct se verifică și ele', () => {
  const d = folder('punct', { '.ascuns/e.js': 'export const h = () => nedeclarat\n' })
  const r = ruleaza(d)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /'nedeclarat' is not defined/)
})

test('eroare de parsare -> cod 1 (fișier neverificabil)', () => {
  const d = folder('parsare', { 'p.js': 'export const = 1\n' })
  const r = ruleaza(d)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /PARSARE/)
})

test('inventar gol -> cod 1', () => {
  const d = folder('gol', { 'note.md': '# nimic\n' })
  const r = ruleaza(d)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /inventar gol/)
})

test('unealta lipsă -> cod 2, explicit', () => {
  const d = folder('fara-unealta', { 'a.js': 'export const a = 1\n' })
  const gol = path.join(BAZA, 'eslint-gol'); fs.mkdirSync(gol, { recursive: true })
  const r = ruleaza(d, { REDARI_ESLINT_DIR: gol })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /LIPSEȘTE eslint/)
})
