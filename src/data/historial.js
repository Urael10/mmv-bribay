// Historial de rutinas: editar/borrar en UNA transacción (sesión, registros,
// biblioteca, plantillas). Renombrar es global y atómico; Deshacer repone la
// foto completa y aplica el renombre inverso a la sesión en curso actual,
// sin pisarla con una foto vieja (lo cargado después se conserva).
// Registros viejos sin sesionId se reclaman solo si son inequívocos: misma
// fecha, clave y tipo, y ninguna otra sesión de esa fecha tiene ese ejercicio.
import {db} from './db.js'
import {validarNombre, renombrarEnBloques, renombrarTexto} from '../domain/biblioteca.js'
import {claveEjercicio} from '../domain/entreno.js'
import {
  registrosDesdeSesion,
  validarEdicionHistorial,
  aplicarEdicionHistorial,
  renombresHistorial
} from '../domain/propuesta95.js'

export async function listarSesiones() {
  return db.sesiones.orderBy('fecha').reverse().toArray()
}
const clavesDe = s =>
  new Set((s?.bloques || []).flatMap(b => (b.ejercicios || []).map(e => `${b.tipo}|${claveEjercicio(e)}`)))
export function registrosLegados(sesion, registros, sesionesMismaFecha) {
  const propias = clavesDe(sesion),
    otras = (sesionesMismaFecha || []).filter(s => s.id !== sesion?.id)
  return (registros || []).filter(
    r =>
      r.sesionId == null &&
      r.fecha === sesion?.fecha &&
      propias.has(`${r.tipo}|${r.clave}`) &&
      !otras.some(s => clavesDe(s).has(`${r.tipo}|${r.clave}`))
  )
}
export async function registrosDeSesion(id) {
  const sesion = await db.sesiones.get(id)
  if (!sesion) return []
  const [propios, deFecha, sesiones] = await Promise.all([
    db.registros.filter(r => r.sesionId === id).toArray(),
    db.registros.where('fecha').equals(sesion.fecha).toArray(),
    db.sesiones.where('fecha').equals(sesion.fecha).toArray()
  ])
  return [...propios, ...registrosLegados(sesion, deFecha, sesiones)]
}
export async function fotoSesion(id) {
  const sesion = await db.sesiones.get(id)
  if (!sesion) return null
  return {sesion, registros: await registrosDeSesion(id)}
}
// Foto global previa a renombres: todo lo que un renombre puede tocar.
async function fotoGlobal(renombres) {
  if (!renombres.length) return null
  const claves = new Set(renombres.flatMap(r => [r.viejaClave]))
  const [ejercicios, registros, sesiones, rutinas] = await Promise.all([
    db.ejercicios.toArray(),
    db.registros.filter(r => claves.has(r.clave)).toArray(),
    db.sesiones.toArray(),
    db.rutinas.toArray()
  ])
  return {
    ejercicios: ejercicios.filter(e => claves.has(e.clave)),
    registros,
    sesiones: sesiones.filter(s => renombres.some(r => renombrarEnBloques(s.bloques, r.viejaClave, 'x').n)),
    rutinas: rutinas.filter(s => renombres.some(r => renombrarEnBloques(s.bloques, r.viejaClave, 'x').n)),
    clavesNuevas: [],
    renombres: []
  }
}
export async function guardarEdicionHistorial(id, edit) {
  const errores = validarEdicionHistorial(edit)
  if (errores.length) throw new Error(errores[0])
  const previa = await fotoSesion(id)
  if (!previa) throw new Error('Esa rutina ya no está en el historial.')
  const renombres = renombresHistorial(previa.sesion, edit)
  // Validar todos los renombres antes de escribir nada.
  const clavesBib = new Set((await db.ejercicios.toArray()).map(e => e.clave))
  const validados = renombres.map(r => {
    const v = validarNombre(r.nuevoNombre, clavesBib, {claveActual: r.viejaClave})
    if (!v.ok) throw new Error(v.error + ' No se guardó nada.')
    return {...r, nuevaClave: v.clave, nombre: v.nombre}
  })
  if (new Set(validados.map(r => r.nuevaClave)).size !== validados.length)
    throw new Error('Dos ejercicios quedarían con el mismo nombre. No se guardó nada.')
  const global = await fotoGlobal(validados)
  if (global) {
    global.clavesNuevas = validados.map(r => r.nuevaClave)
    global.renombres = validados.map(r => ({
      viejaClave: r.viejaClave, nuevaClave: r.nuevaClave, viejoNombre: r.viejoNombre
    }))
  }
  const editada = aplicarEdicionHistorial(previa.sesion, edit)
  const registros = registrosDesdeSesion(editada, id)
  await db.transaction('rw', db.sesiones, db.registros, db.ejercicios, db.rutinas, async () => {
    for (const r of validados) {
      await db.registros.where('clave').equals(r.viejaClave).modify(x => {
        x.nombre = renombrarTexto(x.nombre, r.nombre)
        x.clave = r.nuevaClave
      })
      for (const tabla of [db.sesiones, db.rutinas])
        for (const fila of await tabla.toArray()) {
          const x = renombrarEnBloques(fila.bloques, r.viejaClave, r.nombre)
          if (x.n) await tabla.update(fila.id, {bloques: x.bloques})
        }
      const vieja = await db.ejercicios.get(r.viejaClave)
      if (r.nuevaClave !== r.viejaClave) await db.ejercicios.delete(r.viejaClave)
      await db.ejercicios.put({...(vieja || {}), clave: r.nuevaClave, nombre: r.nombre})
    }
    await db.sesiones.put(editada)
    for (const r of previa.registros) if (r.id != null) await db.registros.delete(r.id)
    await db.registros.filter(r => r.sesionId === id).delete()
    if (registros.length) await db.registros.bulkAdd(registros)
  })
  // Sesión en curso: fuera de Dexie; se aplica tras el commit y Deshacer la repone.
  if (validados.length)
    try {
      const raw = localStorage.getItem('mv_sesion'),
        s = raw && JSON.parse(raw)
      if (s?.bloques) {
        let bloques = s.bloques
        for (const r of validados) bloques = renombrarEnBloques(bloques, r.viejaClave, r.nombre).bloques
        localStorage.setItem('mv_sesion', JSON.stringify({...s, bloques}))
      }
    } catch {}
  return {...previa, global}
}
export async function borrarSesionHistorial(id) {
  const previa = await fotoSesion(id)
  if (!previa) return null
  await db.transaction('rw', db.sesiones, db.registros, async () => {
    for (const r of previa.registros) if (r.id != null) await db.registros.delete(r.id)
    await db.registros.filter(r => r.sesionId === id).delete()
    await db.sesiones.delete(id)
  })
  return previa
}
export async function restaurarFotoSesion(foto) {
  if (!foto?.sesion) return
  const id = foto.sesion.id,
    g = foto.global
  await db.transaction('rw', db.sesiones, db.registros, db.ejercicios, db.rutinas, async () => {
    if (g) {
      for (const c of g.clavesNuevas || []) await db.ejercicios.delete(c)
      if (g.ejercicios?.length) await db.ejercicios.bulkPut(g.ejercicios)
      for (const s of g.sesiones || []) await db.sesiones.put(s)
      for (const s of g.rutinas || []) await db.rutinas.put(s)
      for (const r of g.registros || []) await db.registros.put(r)
    }
    await db.sesiones.put(foto.sesion)
    await db.registros.filter(r => r.sesionId === id).delete()
    if (foto.registros?.length) await db.registros.bulkPut(foto.registros)
  })
  // Renombre inverso sobre la sesión en curso ACTUAL: si se cargó otra
  // después de editar, no se pisa ni se resucita una borrada.
  if (g?.renombres?.length)
    try {
      const raw = localStorage.getItem('mv_sesion'),
        s = raw && JSON.parse(raw)
      if (s?.bloques) {
        let bloques = s.bloques
        for (const r of g.renombres)
          bloques = renombrarEnBloques(bloques, r.nuevaClave, r.viejoNombre).bloques
        localStorage.setItem('mv_sesion', JSON.stringify({...s, bloques}))
      }
    } catch {}
}
