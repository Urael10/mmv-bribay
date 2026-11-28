// Tests de la función pura avisoIA (src/domain/avisoIA.js)
import test from 'node:test'
import assert from 'node:assert/strict'
import {avisoIA} from '../src/domain/avisoIA.js'

const TIPOS = ['dia', 'coach', 'pizarra', 'comida', 'prueba']
const CON_FOTO = ['pizarra', 'comida']

for (const tipo of TIPOS) {
  test(`avisoIA('${tipo}'): dice que se envía a Google (Gemini) con tu clave`, () => {
    const t = avisoIA(tipo)
    assert.match(t, /Google \(Gemini\)/)
    assert.match(t, /con tu clave/)
  })

  test(`avisoIA('${tipo}'): incluye la frase condicional del plan gratuito`, () => {
    const t = avisoIA(tipo)
    assert.match(t, /Si tu clave es del plan gratuito/)
    assert.match(t, /términos de Google/)
    assert.match(t, /mejorar sus productos/)
    assert.match(t, /personas pueden revisarlo/)
  })
}

for (const tipo of CON_FOTO) {
  test(`avisoIA('${tipo}'): declara que se envía la foto`, () => {
    assert.match(avisoIA(tipo), /la foto/)
  })
}

for (const tipo of TIPOS.filter(t => !CON_FOTO.includes(t))) {
  test(`avisoIA('${tipo}'): no dice que se envíe una foto («sin fotos» es válido)`, () => {
    assert.doesNotMatch(avisoIA(tipo), /la foto|foto del|foto de/)
  })
}

test("avisoIA('dia') y ('coach'): declaran que se envían las metas de kcal y proteína", () => {
  for (const tipo of ['dia', 'coach']) {
    const t = avisoIA(tipo)
    assert.match(t, /metas/)
    assert.match(t, /kcal/)
    assert.match(t, /proteína/)
    assert.doesNotMatch(t, /sin datos personales/)
  }
})

test('tipo desconocido: sigue diciendo que se envía a Google (Gemini)', () => {
  const t = avisoIA('inventado')
  assert.match(t, /Google \(Gemini\)/)
  assert.match(t, /Si tu clave es del plan gratuito/)
})
