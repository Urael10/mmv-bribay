import {useCallback, useEffect, useState} from 'react'
import Icono from '../../ui/Icono'
import {estadoBribay, leerRutinaBribay} from '../../services/bribay'
import {esHechoBribay, sesionDesdeRutinaBribay} from '../../domain/bribay'
import {haySesionEnCurso} from '../../domain/entreno'
import './bribay.css'

// Hoy → «Rutina de hoy en Bribay» (Módulo B §4.3): solo si vinculado, lectura
// en vivo sin caché, error sin bloquear el resto de Hoy.
// `datosIniciales` solo lo usa la evidencia visual de prueba (render sin red);
// en la app siempre se lee en vivo al montar.
export default function TarjetaBribay({onEmpezar, datosIniciales = null}) {
  // Se lee en cada render: Hoy queda montado al ir a Ajustes y volver, así la
  // tarjeta aparece/desaparece según el vínculo vigente.
  const estado = estadoBribay(),
    vinculado = estado.vinculado,
    claveVinculo = estado.meta?.vinculado_el || (vinculado ? 'vinculado' : '')
  const [datos, setDatos] = useState(datosIniciales),
    [error, setError] = useState(null),
    [cargando, setCargando] = useState(false),
    [confirmarReemplazo, setConfirmarReemplazo] = useState(false)

  const cargar = useCallback(async () => {
    setCargando(true)
    setError(null)
    try {
      setDatos(await leerRutinaBribay())
    } catch (e) {
      setDatos(null)
      setError(e?.message || 'No pude leer la rutina de Bribay.')
    } finally {
      setCargando(false)
    }
  }, [])
  useEffect(() => {
    if (datosIniciales) return
    if (vinculado) cargar()
    else {
      setDatos(null)
      setError(null)
    }
  }, [vinculado, claveVinculo, cargar, datosIniciales])

  if (!vinculado) return null
  const rutina = datos?.rutina,
    hechos = datos?.hechos || [],
    sesion = rutina ? sesionDesdeRutinaBribay(rutina) : null

  const empezar = () => {
    if (!sesion) return
    if (haySesionEnCurso(localStorage.getItem('mv_sesion')) && !confirmarReemplazo) {
      setConfirmarReemplazo(true)
      return
    }
    localStorage.setItem('mv_sesion', JSON.stringify(sesion))
    setConfirmarReemplazo(false)
    onEmpezar?.()
  }

  return (
    <section aria-label="Rutina de hoy en Bribay">
      <h3>Rutina de hoy en Bribay</h3>
      {cargando && !datos && <p className="mu">Leyendo la rutina de Bribay…</p>}
      {error && (
        <>
          <p className="warn" role="alert">{error}</p>
          <div className="botonera">
            <button type="button" className="ghost" disabled={cargando} onClick={cargar}>
              Reintentar
            </button>
          </div>
        </>
      )}
      {datos && !rutina && (
        <>
          <p>Hoy no hay rutina cargada en Bribay.</p>
          <div className="botonera">
            <button type="button" className="ghost" disabled={cargando} onClick={cargar}>
              <Icono n="repetir" tam={16} className="en-texto" /> Refrescar
            </button>
          </div>
        </>
      )}
      {rutina && (
        <>
          {rutina.titulo && <p className="bribay-titulo"><b>{rutina.titulo}</b></p>}
          {/* Rediseño: la rutina se lee de un vistazo (bloques en filas);
              los ejercicios quedan a un toque, sin scroll largo en Hoy. */}
          <ol className="bribay-resumen">
            {rutina.bloques.map((b, i) => (
              <li key={i}>
                <span className="mono">{i + 1}</span>
                <b>{b.t || `Bloque ${i + 1}`}</b>
                <small className="mu">{b.ejercicios.length} {b.ejercicios.length === 1 ? 'ejercicio' : 'ejercicios'}</small>
              </li>
            ))}
          </ol>
          <details className="bribay-detalle">
            <summary className="tag">Ver los ejercicios</summary>
            {rutina.bloques.map((b, i) => (
              <div className="bribay-bloque" key={i}>
                <h4>{b.t || `Bloque ${i + 1}`}</h4>
                <ul className="bribay-ejercicios">
                  {b.ejercicios.map((e, j) => {
                    const hecho = esHechoBribay(e, hechos)
                    return (
                      <li key={j} className={hecho ? 'hecho' : undefined}>
                        {hecho ? (
                          <span className="bribay-tilde" aria-label="Hecho en Bribay">
                            <Icono n="check" tam={18} />
                          </span>
                        ) : (
                          <span className="bribay-sin-tilde" aria-hidden="true" />
                        )}
                        <span>{e}</span>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </details>
          <p className="mu" style={{marginTop: 12}}>
            Revisá los tiempos en Entreno antes de arrancar el reloj.
            {hechos.length > 0 &&
              ` En Bribay ya marcaste ${hechos.length} ${hechos.length === 1 ? 'ejercicio' : 'ejercicios'}; acá empezás de cero.`}{' '}
            Lo que entrenes acá queda en MMV; los tildes de Bribay se marcan en Bribay.
          </p>
          {confirmarReemplazo ? (
            <div role="region" aria-label="Confirmar reemplazo de la sesión en curso">
              <p><b>Ya tenés una sesión en curso. ¿La reemplazás por la rutina de Bribay?</b></p>
              <div className="botonera">
                <button type="button" className="pri" onClick={empezar}>
                  Sí, reemplazar
                </button>
                <button type="button" className="ghost" onClick={() => setConfirmarReemplazo(false)}>
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <div className="botonera">
              <button type="button" className="pri" disabled={!sesion} onClick={empezar}>
                Empezar esta rutina
              </button>
              <button type="button" className="ghost" disabled={cargando} onClick={cargar}>
                <Icono n="repetir" tam={16} className="en-texto" /> {cargando ? 'Leyendo…' : 'Refrescar'}
              </button>
            </div>
          )}
          {!sesion && <small className="mu">La rutina de hoy no tiene bloques para empezar.</small>}
        </>
      )}
    </section>
  )
}
