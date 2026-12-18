// Propuesta 9,5 datos: historial con IndexedDB simulada. Editar/borrar tocan
// sesión + registros en transacción; renombrar pasa por biblioteca; Deshacer
// repone la foto exacta. Sin migración: Dexie sigue en v12 (origen es un campo).
import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'

const mem = {}
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: k => mem[k] ?? null,
    setItem: (k, v) => {
      mem[k] = String(v)
    },
    removeItem: k => {
      delete mem[k]
    }
  }
})
const {db} = await import('../src/data/db.js')
const H = await import('../src/data/historial.js')

test('editar historial: sesión y registros cambian juntos; deshacer repone', async () => {
  await db.open()
  assert.equal(db.verno, 12, 'sin migración nueva: origen no exige esquema')
  const sid = await db.sesiones.add({
    fecha: '2026-12-17', rpe: 8, origen: 'foto',
    bloques: [{tipo: 'emom', minutos: 12, ejercicios: ['Swing kb'], reg: {0: {kg: 16, reps: 60}}}]
  })
  await db.registros.add({fecha: '2026-12-17', sesionId: sid, clave: 'swing kb', nombre: 'Swing kb', tipo: 'emom', kg: 16, reps: 60})
  await db.ejercicios.put({clave: 'swing kb', nombre: 'Swing kb'})
  const previa = await H.guardarEdicionHistorial(sid, {
    fecha: '2026-12-16', rpe: 9,
    bloques: [{minutos: 14, ejercicios: [{nombre: 'Swing con kettlebell', kg: 18, reps: 55}]}]
  })
  const s = await db.sesiones.get(sid),
    regs = await H.registrosDeSesion(sid)
  assert.deepEqual([s.fecha, s.rpe, s.bloques[0].minutos, s.origen], ['2026-12-16', 9, 14, 'foto'])
  assert.equal(regs.length, 1)
  assert.deepEqual([regs[0].clave, regs[0].kg, regs[0].fecha], ['swing con kettlebell', 18, '2026-12-16'])
  assert.ok(await db.ejercicios.get('swing con kettlebell'), 'biblioteca renombrada')
  assert.equal(await db.ejercicios.get('swing kb'), undefined)
  await H.restaurarFotoSesion(previa)
  const s2 = await db.sesiones.get(sid),
    regs2 = await H.registrosDeSesion(sid)
  assert.deepEqual([s2.fecha, s2.rpe], ['2026-12-17', 8])
  assert.deepEqual([regs2[0].clave, regs2[0].kg], ['swing kb', 16])
})

test('renombrar a un nombre que ya existe rechaza y no guarda la edición', async () => {
  const sid = await db.sesiones.add({
    fecha: '2026-12-15', rpe: 7, origen: 'manual',
    bloques: [{tipo: 'emom', minutos: 10, ejercicios: ['Remo'], reg: {0: {kg: 20, reps: 30}}}]
  })
  await db.ejercicios.put({clave: 'remo', nombre: 'Remo'})
  await db.ejercicios.put({clave: 'sentadilla', nombre: 'Sentadilla'})
  await assert.rejects(
    () =>
      H.guardarEdicionHistorial(sid, {
        fecha: '2026-12-15', rpe: 7,
        bloques: [{minutos: 10, ejercicios: [{nombre: 'Sentadilla', kg: 20, reps: 30}]}]
      }),
    /ya está|biblioteca/i
  )
  const s = await db.sesiones.get(sid)
  assert.equal(s.bloques[0].ejercicios[0], 'Remo', 'la edición no se guardó')
})

test('borrar historial: sesión y registros juntos; deshacer repone mismos ids', async () => {
  const sid = await db.sesiones.add({
    fecha: '2026-12-14', rpe: 6, origen: 'repetir',
    bloques: [{tipo: 'tabata', minutos: 4, ejercicios: ['Burpee'], reg: {0: {reps: 40}}}]
  })
  const rid = await db.registros.add({fecha: '2026-12-14', sesionId: sid, clave: 'burpee', nombre: 'Burpee', tipo: 'tabata', kg: 0, reps: 40})
  const previa = await H.borrarSesionHistorial(sid)
  assert.equal(await db.sesiones.get(sid), undefined)
  assert.equal((await H.registrosDeSesion(sid)).length, 0)
  await H.restaurarFotoSesion(previa)
  assert.ok(await db.sesiones.get(sid))
  const regs = await H.registrosDeSesion(sid)
  assert.deepEqual(regs.map(r => r.id), [rid])
  assert.equal((await db.sesiones.get(sid)).origen, 'repetir')
})
