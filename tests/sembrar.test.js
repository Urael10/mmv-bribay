// Módulo 3: sembrar() todo-o-nada. Un fallo no marca la semilla ni deja
// carga parcial; el próximo arranque reintenta solo.
import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import {SEMILLA} from '../src/data/semilla.js'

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

const {db, sembrar, cfg, setCfg} = await import('../src/data/db.js')
await db.open()

const reiniciar = async () => {
  await db.alimentos.clear()
  delete mem.mv_semilla
}

test('siembra normal: carga las 69, marca semilla=1, devuelve 69; segunda vez 0', async () => {
  await reiniciar()
  assert.equal(await sembrar(), SEMILLA.length)
  assert.equal(await db.alimentos.count(), SEMILLA.length)
  assert.equal(cfg('semilla'), '1')
  assert.equal(await sembrar(), 0)
  assert.equal(await db.alimentos.count(), SEMILLA.length)
})

test('bulkAdd que falla siempre: rechaza, tabla en 0, sin marca; al arreglarlo carga todo', async () => {
  await reiniciar()
  const real = db.alimentos.bulkAdd
  try {
    db.alimentos.bulkAdd = async () => {
      throw new Error('cuota llena')
    }
    await assert.rejects(sembrar(), /cuota llena/)
    assert.equal(await db.alimentos.count(), 0)
    assert.notEqual(cfg('semilla'), '1')
  } finally {
    db.alimentos.bulkAdd = real
  }
  assert.equal(await sembrar(), SEMILLA.length)
  assert.equal(cfg('semilla'), '1')
})

test('fallo a mitad con duplicado real: rollback total, conteo 0, sin marca', async () => {
  await reiniciar()
  const real = db.alimentos.bulkAdd.bind(db.alimentos)
  try {
    db.alimentos.bulkAdd = async filas => {
      await real(filas.slice(0, Math.floor(filas.length / 2)))
      return real([filas[0]]) // clave duplicada real dentro de la transacción
    }
    await assert.rejects(sembrar())
    assert.equal(await db.alimentos.count(), 0)
    assert.notEqual(cfg('semilla'), '1')
  } finally {
    db.alimentos.bulkAdd = real
  }
})

test('carrera: dos sembrar() en paralelo suman exactamente 69, sin duplicados', async () => {
  await reiniciar()
  const [a, b] = await Promise.all([sembrar(), sembrar()])
  assert.equal(a + b, SEMILLA.length)
  assert.equal(await db.alimentos.count(), SEMILLA.length)
  assert.equal(cfg('semilla'), '1')
})

test('primera lectura de claves falla: rechaza, tabla en 0, sin marca', async () => {
  await reiniciar()
  const real = db.alimentos.orderBy
  try {
    db.alimentos.orderBy = () => {
      throw new Error('base bloqueada')
    }
    await assert.rejects(sembrar(), /base bloqueada/)
    assert.equal(await db.alimentos.count(), 0)
    assert.notEqual(cfg('semilla'), '1')
  } finally {
    db.alimentos.orderBy = real
  }
})

test('forzar repone solo faltantes sin tocar editados; semilla=1 no reintenta solo', async () => {
  await reiniciar()
  await sembrar()
  const [primero, segundo] = await db.alimentos.toArray()
  await db.alimentos.update(primero.id, {nombre: primero.nombre + ' (mío)'})
  await db.alimentos.delete(segundo.id)
  assert.equal(await sembrar(true), 1)
  const editado = await db.alimentos.get(primero.id)
  assert.equal(editado.nombre, primero.nombre + ' (mío)')
  assert.equal(await db.alimentos.count(), SEMILLA.length)

  await db.alimentos.clear()
  setCfg('semilla', '1')
  assert.equal(await sembrar(false), 0)
  assert.equal(await db.alimentos.count(), 0)
  assert.equal(await sembrar(true), SEMILLA.length)
})
