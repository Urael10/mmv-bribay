import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {comparacionProgreso, rotulosPeso, temaValido, claseTema} from '../src/domain/instrumento.js'
import {AJUSTES} from '../src/domain/backup.js'

const metas = {pasos: 10000, kcal: 2000, aguaMl: 2000, suenoH: 8}
const dia = (fecha, f) => ({
  fecha, pasos: 10000 * f, kcal: 2000 * f, aguaMl: 2000 * f, suenoH: 8 * f,
  seriesHechas: 10 * f, seriesTotales: 10, comidas: [{momento: 'cena'}], metas
})

test('M5 comparación contra promedio derivado: ayer y semana de la misma serie, pasado intacto', () => {
  const dias = [dia('2026-12-16', 1), dia('2026-12-17', 0.5), dia('2026-12-18', 1), dia('2026-12-19', 1)]
  const c = comparacionProgreso(dias, '2026-12-19')
  assert.equal(c.hoy.lectura, 100)
  assert.equal(c.ayer.lectura, 100) // ayer sale de la misma serie que la semana
  assert.equal(c.semana.find(x => x.fecha === '2026-12-18').lectura, c.ayer.lectura)
  // Promedio sin hoy y sin el día previo a la vigencia: (50 + 100) / 2
  assert.equal(c.promedio, 75)
  assert.equal(c.deltaPromedio, 25)
  assert.match(c.texto, /arriba de tu promedio/)
  const primero = comparacionProgreso([dia('2026-12-17', 1)], '2026-12-17')
  assert.equal(primero.promedio, null)
  assert.match(primero.texto, /Primer día/)
})

test('M5 peso: rótulos derivados para HTML, sin texto dentro del SVG', () => {
  const r = rotulosPeso([
    {fecha: '2026-12-10', peso: 82.5},
    {fecha: '2026-12-01', peso: 84},
    {fecha: '2026-12-17', peso: 81.9},
    {fecha: '2026-12-05', peso: 0}
  ])
  assert.deepEqual([r.min, r.max, r.ultimo.peso, r.delta], [81.9, 84, 81.9, -2.1])
  const jsx = readFileSync(new URL('../src/features/progreso/ProgresoInstrumento.jsx', import.meta.url), 'utf8')
  assert.ok(jsx.includes('prog-rotulos'))
  assert.ok(!jsx.includes('<text'), 'ningún rótulo dentro del SVG')
})

test('M5 tema claro/oscuro funcional y en el backup; clave IA fuera', () => {
  assert.equal(temaValido('claro'), 'claro')
  assert.equal(temaValido('cualquiera'), 'oscuro')
  assert.equal(claseTema('claro'), 'tema-claro')
  assert.equal(claseTema('oscuro'), '')
  assert.ok(AJUSTES.includes('tema'))
  assert.ok(!AJUSTES.includes('key'))
  const main = readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8')
  assert.ok(main.includes("localStorage.getItem('mv_tema') === 'claro'"))
  const ajustes = readFileSync(new URL('../src/features/ajustes/Ajustes.jsx', import.meta.url), 'utf8')
  assert.ok(ajustes.includes("classList.toggle('tema-claro'"))
  assert.ok(ajustes.includes('sin cifrar')) // aviso de backup visible, intacto
})
