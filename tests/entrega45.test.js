// Entrega 44 (v0.45.0) · Hoy en rejilla de dos columnas (propuesta C) con el color por métrica de la v0.44.0.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const leer = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8')
const css = leer('src/styles.css')

// Pase premium: la rejilla de teselas se retiró; Hoy abre con el panel Instrumento y sus filas-botón.
test('instrumento.css usa solo tokens (sin colores sueltos) y las filas son botones de 44 px', () => {
  const inst = leer('src/features/hoy/instrumento.css')
  assert.doesNotMatch(inst, /#[0-9a-fA-F]{3,8}\b|rgba?\(/)
  for (const t of ['--sf', '--sf-2', '--r-ctl', '--sp-2', '--ac']) assert.ok(inst.includes(`var(${t})`), t)
  assert.match(inst, /\.inst-fila \{[^}]*min-height: 44px/)
  assert.match(inst, /\.inst-fila:hover[^}]*var\(--sf-2\)/)
})
test('Hoy sin teselas: el panel es el primer bloque y Peso es un botón del panel', () => {
  const h = leer('src/features/hoy/Hoy.jsx')
  assert.doesNotMatch(h, /className="teselas"|Tesela|FilaAlimentacion/)
  assert.ok(h.indexOf('<PanelInstrumento') < h.indexOf('<Preparacion'))
  assert.match(leer('src/features/hoy/PanelInstrumento.jsx'), /className="mu inst-peso" onClick=\{onActividad\}/)
  assert.ok(!css.includes('propuesta A: lista'))
})
test('el color por métrica de la v0.44.0 se mantiene en tokens (Hoy ya no usa las clases de tesela)', () => {
  const h = leer('src/features/hoy/Hoy.jsx')
  for (const m of ['m-agua', 'm-sueno', 'm-pasos', 'm-peso']) assert.ok(!h.includes(m), m)
  assert.ok(leer('src/features/comidas/FilaAlimentacion.jsx').includes('m-comida'))
  assert.match(leer('src/tokens.css'), /--m-peso:/)
})
test('documentación y reglas fijas', () => {
  // Entrega 45: ya no se fija la versión actual acá (la fija entrega46.test.js); solo que la historia no se pierda.
  assert.match(leer('CHANGELOG.md'), /## v0\.45\.0 · Entrega 44 ·/)
  assert.ok(leer('CHANGELOG.md').indexOf('v0.45.0') < leer('CHANGELOG.md').indexOf('v0.44.0'))
  assert.match(leer('README.md'), /^# Mi Mejor Versión \(MMV\) · Entrega \d+ \(v0\.\d+\.\d+\)/)
  assert.match(leer('DESIGN-TOKENS.md'), /## Hoy en rejilla \(v0\.45\.0\)/)
  assert.match(leer('src/data/db.js'), /version\(11\)/)
  assert.doesNotMatch(leer('src/data/db.js'), /version\(13\)/)
  assert.match(leer('capacitor.config.ts'), /appId: 'online\.bribayfitness\.mmv'/)
  assert.match(leer('capacitor.config.ts'), /androidScheme: 'https'/)
})
