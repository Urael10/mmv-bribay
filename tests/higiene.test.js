// Módulo 6: guarda de higiene. Maqueta descartada fuera, Dependabot
// declarado y un PR nunca despliega.
import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync, readFileSync} from 'node:fs'

const leer = ruta => readFileSync(new URL('../' + ruta, import.meta.url), 'utf8')

test('la maqueta descartada no existe', () => {
  assert.equal(existsSync(new URL('../src/features/maqueta', import.meta.url)), false)
})

test('dependabot declara npm y github-actions mensual, sin target-branch', () => {
  const y = leer('.github/dependabot.yml')
  assert.match(y, /package-ecosystem: npm/)
  assert.match(y, /package-ecosystem: github-actions/)
  assert.equal((y.match(/interval: monthly/g) || []).length, 2)
  assert.doesNotMatch(y, /target-branch/)
})

test('un PR nunca despliega: publicar conserva la condición', () => {
  const y = leer('.github/workflows/publicar.yml')
  if (y.includes('pull_request')) {
    assert.ok(y.includes("if: github.event_name != 'pull_request'"))
  }
})
