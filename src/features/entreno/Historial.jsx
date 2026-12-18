import {useState, useEffect, useCallback} from 'react'
import Icono from '../../ui/Icono'
import {fechaDMA} from '../../domain/formato'
import {TIPOS as T} from '../../domain/temporizador'
import {
  renombresHistorial,
  filtrarHistorial,
  resumenHistorial,
  detalleSesion,
  etiquetaOrigen,
  estadoInicialEdicion,
  cambiarMinutos,
  cambiarEjercicio
} from '../../domain/propuesta95'
import {
  listarSesiones,
  registrosDeSesion,
  guardarEdicionHistorial,
  borrarSesionHistorial,
  restaurarFotoSesion
} from '../../data/historial'

// Historial de rutinas (propuesta 9,5): lista por fecha con buscador, detalle
// con cargas, repetir, editar (fecha/RPE/minutos/ejercicios) con
// Guardar/Cancelar y Deshacer, y borrar con confirmación en línea + Deshacer.
// Sin diálogos del navegador: todo en la propia pantalla.
export default function Historial({onRepetir, onCambio}) {
  const [sesiones, setSesiones] = useState(null),
    [error, setError] = useState(''),
    [q, setQ] = useState(''),
    [abierta, setAbierta] = useState(null),
    [detalle, setDetalle] = useState(null),
    [editando, setEditando] = useState(null),
    [confirmar, setConfirmar] = useState(null),
    [deshacer, setDeshacer] = useState(null),
    [msg, setMsg] = useState(''),
    [confirmarRenombre, setConfirmarRenombre] = useState(false)
  const cargar = useCallback(async () => {
    try {
      setSesiones(await listarSesiones())
      setError('')
    } catch (e) {
      setError('No pude leer tu historial: ' + (e?.message || e))
    }
  }, [])
  useEffect(() => {
    cargar()
  }, [cargar])
  const abrir = async s => {
    if (abierta === s.id) return setAbierta(null)
    setAbierta(s.id)
    setEditando(null)
    setConfirmar(null)
    try {
      setDetalle(detalleSesion(s, await registrosDeSesion(s.id)))
    } catch {
      setDetalle(detalleSesion(s, []))
    }
  }
  const empezarEditar = async s => {
    // Cargas desde reg y registros: editar una rutina vieja sin reg no pierde kg/reps.
    const d = detalleSesion(s, await registrosDeSesion(s.id).catch(() => []))
    setEditando(estadoInicialEdicion(s, d))
    setMsg('')
  }
  const renombres = editando ? renombresHistorial(editando.original, editando) : []
  const guardar = async () => {
    if (renombres.length && !confirmarRenombre) return setConfirmarRenombre(true)
    try {
      const previa = await guardarEdicionHistorial(editando.id, editando)
      setDeshacer({foto: previa, texto: 'Rutina actualizada.'})
      setEditando(null)
      setConfirmarRenombre(false)
      setAbierta(null)
      setMsg('')
      await cargar()
      if (renombres.length) onCambio?.() // solo el renombre toca mv_sesion en curso
    } catch (e) {
      setMsg(e.message)
    }
  }
  const borrar = async s => {
    try {
      const previa = await borrarSesionHistorial(s.id)
      setConfirmar(null)
      setAbierta(null)
      if (previa) setDeshacer({foto: previa, texto: `Rutina del ${fechaDMA(s.fecha)} borrada.`})
      await cargar() // borrar no renombra: mv_sesion en curso no se toca
    } catch (e) {
      setMsg('No pude borrarla: ' + (e?.message || e))
    }
  }
  const deshacerAccion = async () => {
    try {
      await restaurarFotoSesion(deshacer.foto)
      setDeshacer(null)
      setMsg('Deshecho: quedó como estaba.')
      await cargar()
      if (deshacer.foto?.global?.renombres?.length) onCambio?.()
    } catch (e) {
      setMsg('No pude deshacer: ' + (e?.message || e))
    }
  }
  const lista = sesiones ? filtrarHistorial(sesiones, q) : []
  return (
    <section aria-label="Historial de rutinas">
      <h3>
        Historial de rutinas <span className="p95-tag">NUEVO</span>
      </h3>
      <p className="mu" style={{marginTop: 0}}>
        Tocá una rutina para verla, editarla o repetirla.
      </p>
      {deshacer && (
        <div className="p95-deshacer" role="status">
          <span>{deshacer.texto}</span>
          <button type="button" className="ghost" onClick={deshacerAccion}>
            <Icono n="deshacer" tam={16} className="en-texto" /> Deshacer
          </button>
        </div>
      )}
      {msg && (
        <p role="status" className="warn">
          {msg}
        </p>
      )}
      {error ? (
        <div role="alert">
          <p className="warn">{error}</p>
          <button type="button" onClick={cargar}>
            Reintentar
          </button>
        </div>
      ) : sesiones === null ? (
        <p className="mu" aria-busy="true">
          Leyendo tu historial…
        </p>
      ) : sesiones.length === 0 ? (
        <p className="mu">
          Sin rutinas todavía. Cuando termines y guardes un entreno, queda acá para verlo, editarlo o
          repetirlo.
        </p>
      ) : (
        <>
          <input
            className="p95-hist-buscar"
            type="search"
            inputMode="search"
            aria-label="Buscar en el historial por ejercicio, bloque, fecha u origen"
            placeholder="Buscar ejercicio, fecha…"
            value={q}
            onChange={e => setQ(e.target.value)}
          />
          {lista.length === 0 ? (
            <p className="mu">Ninguna rutina coincide con esa búsqueda.</p>
          ) : (
            <div className="p95-hist-lista">
              {lista.map(s => {
                const r = resumenHistorial(s),
                  abierto = abierta === s.id
                return (
                  <article className="p95-hist-item" key={s.id}>
                    <button
                      type="button"
                      className="p95-fila"
                      aria-expanded={abierto}
                      aria-label={`Rutina del ${fechaDMA(s.fecha)}: ${r.nBloques} bloques, ${r.nEjercicios} ejercicios`}
                      onClick={() => abrir(s)}
                    >
                      <span className="p95-fila-txt">
                        <b>{fechaDMA(s.fecha)}</b>
                        <small>
                          {r.minutos ? `${r.minutos} min · ` : ''}
                          {r.rpe ? `RPE ${r.rpe} · ` : ''}
                          {r.nBloques} {r.nBloques === 1 ? 'bloque' : 'bloques'} · {r.nEjercicios}{' '}
                          {r.nEjercicios === 1 ? 'ejercicio' : 'ejercicios'} · {etiquetaOrigen(r.origen)}
                        </small>
                      </span>
                      <Icono n={abierto ? 'chevron-abajo' : 'chevron-der'} tam={18} />
                    </button>
                    {abierto && editando?.id !== s.id && (
                      <>
                        <div className="p95-hist-detalle">
                          {(detalle || []).map((b, i) => (
                            <div key={i}>
                              <b>
                                {T[b.tipo] || b.tipo}
                                {b.minutos ? ` · ${b.minutos} min` : ''}
                              </b>
                              <ul>
                                {b.ejercicios.map((e, j) => (
                                  <li key={j}>
                                    {e.nombre}
                                    {e.kg || e.reps || e.repsL || e.repsR
                                      ? ` — ${e.kg ?? '—'} kg × ${e.uni ? `${e.repsL ?? '—'}/${e.repsR ?? '—'}` : (e.reps ?? '—')}`
                                      : ' — sin carga registrada'}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                        {confirmar === s.id ? (
                          <div className="p95-confirmar" role="alert">
                            <span>¿Borrar la rutina del {fechaDMA(s.fecha)}? Podés deshacerlo.</span>
                            <button type="button" onClick={() => borrar(s)}>
                              Sí, borrar
                            </button>
                            <button type="button" className="ghost" onClick={() => setConfirmar(null)}>
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <div className="p95-hist-acciones">
                            <button type="button" onClick={() => onRepetir(s)}>
                              <Icono n="repetir" tam={16} className="en-texto" /> Repetir esta rutina
                            </button>
                            <button type="button" className="ghost" onClick={() => empezarEditar(s)}>
                              Editar
                            </button>
                            <button type="button" className="ghost" onClick={() => setConfirmar(s.id)}>
                              Borrar
                            </button>
                          </div>
                        )}
                      </>
                    )}
                    {abierto && editando?.id === s.id && (
                      <form
                        className="p95-editar"
                        onSubmit={e => {
                          e.preventDefault()
                          guardar()
                        }}
                      >
                        <div className="p95-editar-fila">
                          <label>
                            Fecha
                            <input
                              type="date"
                              required
                              value={editando.fecha}
                              onChange={e => setEditando({...editando, fecha: e.target.value})}
                            />
                          </label>
                          <label>
                            RPE (1–10, opcional)
                            <input
                              type="number"
                              inputMode="numeric"
                              min="1"
                              max="10"
                              value={editando.rpe}
                              onChange={e => setEditando({...editando, rpe: e.target.value})}
                            />
                          </label>
                        </div>
                        {editando.bloques.map((b, i) => (
                          <fieldset key={i} style={{border: 0, padding: 0, margin: 0, display: 'grid', gap: 8}}>
                            <legend style={{fontSize: 14, fontWeight: 700, padding: 0}}>
                              {T[s.bloques[i]?.tipo] || s.bloques[i]?.tipo}
                            </legend>
                            <label style={{maxWidth: 160}}>
                              Minutos del bloque
                              <input
                                type="number"
                                inputMode="numeric"
                                min="0"
                                max="600"
                                value={b.minutos}
                                onChange={e => setEditando(ed => cambiarMinutos(ed, i, e.target.value))}
                              />
                            </label>
                            {b.ejercicios.map((e, j) => {
                              const cambiar = p => setEditando(ed => cambiarEjercicio(ed, i, j, p))
                              return (
                                <div className="p95-editar-fila" key={j}>
                                  <label>
                                    Ejercicio
                                    <input
                                      type="text"
                                      maxLength={60}
                                      value={e.nombre}
                                      aria-label={`Nombre del ejercicio ${j + 1} del bloque ${i + 1}`}
                                      onChange={ev => { setConfirmarRenombre(false); cambiar({nombre: ev.target.value}) }}
                                    />
                                  </label>
                                  <label>
                                    kg
                                    <input
                                      type="number"
                                      inputMode="decimal"
                                      step="0.5"
                                      min="0"
                                      value={e.kg}
                                      aria-label={`kg de ${e.nombre || 'ejercicio'}`}
                                      onChange={ev => cambiar({kg: ev.target.value})}
                                    />
                                  </label>
                                  {e.uni ? (
                                    <label>
                                      reps I/D
                                      <span style={{display: 'flex', gap: 4}}>
                                        <input
                                          type="number"
                                          inputMode="numeric"
                                          min="0"
                                          value={e.repsL}
                                          aria-label={`Repeticiones izquierda de ${e.nombre}`}
                                          onChange={ev => cambiar({repsL: ev.target.value})}
                                        />
                                        <input
                                          type="number"
                                          inputMode="numeric"
                                          min="0"
                                          value={e.repsR}
                                          aria-label={`Repeticiones derecha de ${e.nombre}`}
                                          onChange={ev => cambiar({repsR: ev.target.value})}
                                        />
                                      </span>
                                    </label>
                                  ) : (
                                    <label>
                                      reps
                                      <input
                                        type="number"
                                        inputMode="numeric"
                                        min="0"
                                        value={e.reps}
                                        aria-label={`Repeticiones de ${e.nombre || 'ejercicio'}`}
                                        onChange={ev => cambiar({reps: ev.target.value})}
                                      />
                                    </label>
                                  )}
                                </div>
                              )
                            })}
                          </fieldset>
                        ))}
                        {renombres.length > 0 && (
                          <p role="alert" className="warn">
                            {confirmarRenombre ? 'Confirmá: ' : 'Aviso: '}
                            {renombres.map(r => `«${r.viejoNombre}» pasa a «${r.nuevoNombre}»`).join('; ')} en
                            TODO tu historial, plantillas y biblioteca, no solo en esta rutina. Podés deshacerlo
                            después de guardar.
                          </p>
                        )}
                        <div className="p95-hist-acciones">
                          <button type="submit" className="pri">
                            {renombres.length && !confirmarRenombre ? 'Revisar renombre global' : 'Guardar'}
                          </button>
                          <button type="button" className="ghost" onClick={() => setEditando(null)}>
                            Cancelar
                          </button>
                        </div>
                      </form>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </>
      )}
    </section>
  )
}
