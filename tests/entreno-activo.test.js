import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  tipoCarga, ajustarKg, ajustarReps, registrarOrden, puedeReordenar,
  entryId, upsertEntry, siguienteSetSeq, comparacionHistorial, textoCarga
} from '../src/domain/entrenoActivo.js'

test('carga tipada: libre no_load, lagartijas bodyweight, goblet external', () => {
  assert.equal(tipoCarga({tipo: 'libre'}, 'Sentadilla'), 'no_load')
  assert.equal(tipoCarga({tipo: 'emom'}, '10 lagartijas'), 'bodyweight')
  assert.equal(tipoCarga({tipo: 'emom'}, 'Sentadilla goblet'), 'external_kg')
  assert.equal(tipoCarga({tipo: 'emom'}, 'Sentadilla', {loadType: 'bodyweight'}), 'bodyweight')
})
test('steppers: piso 0 externa, delta negativo corporal, reps enteras', () => {
  assert.equal(ajustarKg(0.5, -1, 'external_kg'), 0)
  assert.equal(ajustarKg(0, -2.5, 'bodyweight'), -2.5)
  assert.equal(ajustarReps(10, -1), 9)
  assert.equal(ajustarReps(0, -1), 0)
})
test('orden override por bloque sin mutar plantilla', () => {
  const s = {bloques: [{ejercicios: ['A', 'B']}]}
  const n = registrarOrden(s, 2, ['Remo', 'Sentadilla goblet'])
  assert.deepEqual(n.orderOverrideByBlock, {2: ['remo', 'sentadilla goblet']})
  assert.equal(s.orderOverrideByBlock, undefined)
})
test('reorden: EMOM/Tabata solo antes, libre durante', () => {
  assert.equal(puedeReordenar('emom', true), false)
  assert.equal(puedeReordenar('tabata', true), false)
  assert.equal(puedeReordenar('emom', false), true)
  assert.equal(puedeReordenar('libre', true), true)
})
test('entryId determinista, setSeq series repetidas, upsert idempotente', () => {
  const base = {sessionId: 's1', blockIndex: 2, roundIndex: 0, exerciseId: 'goblet'}
  assert.equal(entryId(base), 's1|2|0|goblet|0')
  let es = upsertEntry([], {...base, setSeq: 0, kg: 24, reps: 10})
  es = upsertEntry(es, {...base, setSeq: 0, kg: 26, reps: 10})
  assert.equal(es.length, 1)
  assert.equal(es[0].kg, 26)
  const seq = siguienteSetSeq(es, base)
  assert.equal(seq, 1)
  es = upsertEntry(es, {...base, setSeq: seq, kg: 26, reps: 8})
  assert.equal(es.length, 2)
})
test('comparación: última, mejor carga, diferencia; sin historial', () => {
  const regs = [
    {id: 1, fecha: '2026-12-14', clave: 'sentadilla goblet', nombre: 'Sentadilla goblet', kg: 22, reps: 10},
    {id: 2, fecha: '2026-12-07', clave: 'sentadilla goblet', nombre: 'Sentadilla goblet', kg: 26, reps: 8}
  ]
  const c = comparacionHistorial(regs, {nombre: 'Sentadilla goblet', loadType: 'external_kg', kg: 24, reps: 10})
  assert.equal(c.ultima.kg, 22)
  assert.equal(c.mejor.kg, 26)
  assert.equal(c.difKg, 2)
  assert.equal(c.porNombre, false)
  assert.equal(comparacionHistorial([], {nombre: 'X', loadType: 'external_kg'}).sinHistorial, true)
})
test('fallback por nombre exacto + loadType, con aviso persistente', () => {
  const regs = [{id: 1, fecha: '2026-12-14', clave: 'otra', nombre: 'Remo con Barra', kg: 40, reps: 8, loadType: 'external_kg'}]
  const c = comparacionHistorial(regs, {nombre: 'remo con barra', loadType: 'external_kg', kg: 42, reps: 8})
  assert.equal(c.porNombre, true)
  assert.equal(c.aviso, 'Coincidencia por nombre (revisar)')
  assert.equal(comparacionHistorial(regs, {nombre: 'remo con barra', loadType: 'bodyweight'}).sinHistorial, true)
})
test('texto carga por tipo', () => {
  assert.equal(textoCarga(24, 10, 'external_kg'), '24 kg × 10')
  assert.equal(textoCarga(5, 8, 'bodyweight'), 'BW +5 kg × 8')
  assert.equal(textoCarga(0, 12, 'no_load'), '12 reps')
})
