import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {cabeceraComida, limitarPorcion, TOPE_PORCION_G, DESHACER_MS, macrosDeMeta} from '../src/domain/instrumento.js'

const ui = readFileSync(new URL('../src/features/comidas/Comidas.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/features/comidas/comidas-instrumento.css', import.meta.url), 'utf8')

test('cabecera: kcal y macros derivados de la meta M0b', () => {
  const cab = cabeceraComida({fecha: '2026-12-17', kcal: 1100, proteina: 80, carbos: 120, grasas: 40, metaKcal: 2200, comidas: [{momento: 'Almuerzo'}]})
  assert.equal(cab.kcal, 1100)
  assert.deepEqual(cab.macros.map(m => m.meta), [macrosDeMeta(2200).proteina, macrosDeMeta(2200).carbos, macrosDeMeta(2200).grasas])
  assert.equal(cab.bloquesMeta, 11) // bloques de 200 kcal
  assert.equal(cab.bloques, 5)
})

test('cena solo si se registra como cena', () => {
  const base = {fecha: '2026-12-17', kcal: 500, metaKcal: 2200}
  assert.equal(cabeceraComida({...base, comidas: [{momento: 'Snack'}]}).cenaHecha, false)
  assert.equal(cabeceraComida({...base, comidas: [{momento: 'Cena'}]}).cenaHecha, true)
})

test('porción editable con tope', () => {
  assert.equal(limitarPorcion(5000), TOPE_PORCION_G)
  assert.equal(limitarPorcion('250,5'), 250.5)
  assert.equal(limitarPorcion(''), '')
  assert.match(ui, /limitarPorcion\(e\.target\.value\)/)
})

test('deshacer 12 s como operación inversa inmediata', () => {
  assert.equal(DESHACER_MS, 12000)
  assert.match(ui, /db\.comidas\.delete\(deshacer\.id\)/)
  assert.match(ui, /db\.comidas\.put\(deshacer\.previa\)/)
  assert.match(ui, /setTimeout\(\(\) => setDeshacer\(null\), DESHACER_MS\)/)
})

test('CTA fijo sin tapar y estados en llano; escáner y OFF intactos', () => {
  assert.match(css, /\.com-cta \{ position: sticky/)
  assert.match(ui, /className="com-cta"/)
  assert.match(ui, /Sin conexión: tu base y el diario siguen andando/)
  assert.match(ui, /No pude buscar en la web/)
  assert.match(ui, /buscarCodigoOFF/)
  assert.match(ui, /Escaner/)
})
