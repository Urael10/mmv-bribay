// Módulo 4: guarda de la CSP de public/_headers. Si cambia el script de
// rescate de index.html o aparece un origen externo nuevo, esto falla
// antes de publicar en vez de romper en vivo.
import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync, readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

const leer = ruta => readFileSync(new URL('../' + ruta, import.meta.url), 'utf8')
const headers = leer('public/_headers')
const lineaCsp = headers.split('\n').find(l => l.trim().startsWith('Content-Security-Policy:'))
const csp = lineaCsp.trim().replace('Content-Security-Policy:', '').trim()
const directivas = Object.fromEntries(
  csp.split(';').map(d => {
    const [nombre, ...valores] = d.trim().split(/\s+/)
    return [nombre, valores]
  })
)

test('CSP cerrada: directivas base presentes, sin unsafe-inline/eval en scripts ni comodines', () => {
  assert.deepEqual(directivas['default-src'], ["'self'"])
  assert.deepEqual(directivas['object-src'], ["'none'"])
  assert.deepEqual(directivas['frame-ancestors'], ["'none'"])
  assert.deepEqual(directivas['base-uri'], ["'self'"])
  assert.deepEqual(directivas['form-action'], ["'self'"])
  assert.ok(!directivas['script-src'].includes("'unsafe-inline'"))
  assert.ok(!directivas['script-src'].includes("'unsafe-eval'"))
  assert.ok(directivas['script-src'].includes("'wasm-unsafe-eval'")) // escáner ZXing
  for (const valores of Object.values(directivas)) assert.ok(!valores.includes('*'))
  assert.match(headers, /X-Content-Type-Options: nosniff/)
  assert.match(headers, /Referrer-Policy: no-referrer/)
  assert.match(headers, /Permissions-Policy: camera=\(self\), geolocation=\(self\)/)
  assert.match(headers, /X-Frame-Options: DENY/)
})

const hashRescate = html => {
  const m = html.match(/<script>([\s\S]*?)<\/script>/)
  assert.ok(m, 'index.html debe tener el script inline de rescate')
  return 'sha256-' + createHash('sha256').update(m[1]).digest('base64')
}

test('el hash de script-src coincide con el script de rescate de index.html (y de dist si existe)', () => {
  const enCsp = directivas['script-src'].filter(v => v.startsWith("'sha256-"))
  assert.equal(enCsp.length, 1)
  assert.equal(enCsp[0], `'${hashRescate(leer('index.html'))}'`)
  const dist = new URL('../dist/index.html', import.meta.url)
  if (existsSync(dist)) assert.equal(enCsp[0], `'${hashRescate(readFileSync(dist, 'utf8'))}'`)
})

const hostsDe = ruta =>
  new Set(
    leer(ruta)
      .split('\n')
      .filter(l => !/^\s*(\/\/|\/\*|\*)/.test(l))
      .flatMap(l => [...l.matchAll(/https:\/\/([a-z0-9.-]+)/gi)].map(m => 'https://' + m[1]))
  )

test('connect-src e img-src cubren exactamente los orígenes reales del código', () => {
  // Módulo B Bribay: bribay.js aporta script.google.com literal.
  // script.googleusercontent.com es el destino de la redirección 302 del
  // /exec de Apps Script (CSP chequea también la redirección): no aparece
  // literal en el código y se declara como excepción explícita.
  const red = new Set([
    ...hostsDe('src/services/ia.js'),
    ...hostsDe('src/services/off.js'),
    ...hostsDe('src/services/bribay.js'),
    'https://script.googleusercontent.com'
  ])
  assert.deepEqual(new Set(directivas['connect-src'].filter(v => v.startsWith('https://'))), red)
  // Solo TILE_URL es imagen; la URL de atribución es un enlace de navegación.
  const tile = leer('src/domain/mapa.js').match(/TILE_URL = 'https:\/\/([a-z0-9.-]+)/)
  assert.deepEqual(new Set(directivas['img-src'].filter(v => v.startsWith('https://'))), new Set([
    'https://' + tile[1]
  ]))
})

test('sintaxis _headers de Cloudflare: ruta /*, cabeceras indentadas, líneas cortas, una sola CSP', () => {
  const lineas = headers.split('\n')
  for (const l of lineas) assert.ok(l.length < 2000, 'línea de _headers demasiado larga')
  const utiles = lineas.filter(l => l.trim() && !l.trim().startsWith('#'))
  assert.equal(utiles[0], '/*')
  for (const l of utiles.slice(1)) assert.match(l, /^\s+[A-Za-z-]+: \S/)
  assert.equal(utiles.filter(l => l.includes('Content-Security-Policy:')).length, 1)
})
