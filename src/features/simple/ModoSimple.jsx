import {useCallback, useEffect, useMemo, useState} from 'react'
import TurnosBribay from '../bribay/TurnosBribay'
import {estadoBribay, leerRutinaBribay} from '../../services/bribay'

// Modo simple (Cooper, 2026-12-21): solo reservar, rutina, videos y ayuda.
// La salida es Ajustes (engranaje siempre visible en la cabecera).
export default function ModoSimple({onVincular}) {
  const estado = estadoBribay(),
    nombre = estado.meta?.nombre || ''
  const [datos, setDatos] = useState(null),
    [error, setError] = useState(''),
    [cargando, setCargando] = useState(false),
    [busca, setBusca] = useState('')
  const cargar = useCallback(async () => {
    setCargando(true); setError('')
    try { setDatos(await leerRutinaBribay()) }
    catch (e) { setError(e?.message || 'No pude leer la rutina de Bribay.') }
    finally { setCargando(false) }
  }, [])
  useEffect(() => { if (estado.vinculado) cargar() }, [estado.vinculado, cargar])

  const rutina = datos?.rutina,
    ejercicios = useMemo(() => {
      const lista = []
      for (const b of rutina?.bloques || [])
        for (const e of b.ejercicios || []) if (e && !lista.includes(e)) lista.push(e)
      return lista
    }, [rutina])
  const videos = ejercicios.filter(e => e.toLowerCase().includes(busca.trim().toLowerCase()))

  return (
    <div className="simple">
      <section className="ent-hero">
        <span className="motivo-k">Modo simple</span>
        <h2 className="motivo-t">{nombre ? `Hola, ${nombre}` : 'Hola'}</h2>
        <p className="motivo-d">Solo lo que necesitás para entrenar. Para salir, tocá el engranaje de arriba.</p>
      </section>

      <TurnosBribay simple onVincular={onVincular} />

      <section aria-label="Rutina de hoy">
        <h3>Rutina de hoy</h3>
        {!estado.vinculado && <p className="mu">Vinculá MMV con Bribay para ver tu rutina acá.</p>}
        {estado.vinculado && cargando && !datos && <p className="mu">Leyendo la rutina de Bribay…</p>}
        {error && (
          <>
            <p className="warn" role="alert">{error}</p>
            <button type="button" className="ghost simple-btn" disabled={cargando} onClick={cargar}>Reintentar</button>
          </>
        )}
        {datos && !rutina && <p>Hoy no hay rutina cargada en Bribay.</p>}
        {rutina && (
          <>
            {rutina.titulo && <p><b>{rutina.titulo}</b></p>}
            {(rutina.bloques || []).map((b, i) => (
              <div key={i} className="simple-bloque">
                <h4>{b.t || `Bloque ${i + 1}`}</h4>
                <ul className="simple-lista">
                  {(b.ejercicios || []).map((e, j) => <li key={j}>{e}</li>)}
                </ul>
              </div>
            ))}
          </>
        )}
      </section>

      <section aria-label="Videos de ejercicios">
        <h3>Videos</h3>
        <p className="mu">Videos externos de YouTube, se abren fuera de la app.</p>
        <label className="simple-busca">
          Buscar ejercicio
          <input type="search" value={busca} onChange={e => setBusca(e.target.value)} placeholder="Ej.: sentadilla" />
        </label>
        {!ejercicios.length && <p className="mu">Cuando haya rutina de hoy, acá aparecen sus ejercicios.</p>}
        {!!ejercicios.length && !videos.length && <p className="mu">Ningún ejercicio de hoy coincide con esa búsqueda.</p>}
        <ul className="simple-lista">
          {videos.map(e => (
            <li key={e}>
              <a className="simple-video" target="_blank" rel="noreferrer"
                 href={`https://www.youtube.com/results?search_query=${encodeURIComponent(e + ' técnica ejercicio')}`}>
                Ver video: {e}
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Ayuda">
        <h3>Ayuda</h3>
        <details><summary>¿Cómo reservo mi turno?</summary>
          <p>Elegí día y horario con lugar libre, tocá Reservar y confirmá con Sí. Vale cuando Bribay confirma en pantalla.</p></details>
        <details><summary>¿Cómo cancelo?</summary>
          <p>En tu turno reservado tocá Cancelar y confirmá con Sí. Se puede cancelar hasta que el turno empieza.</p></details>
        <details><summary>Mi mensualidad está vencida</summary>
          <p>Podés ver la rutina y los videos igual. Para reservar, renová la mensualidad en el gimnasio.</p></details>
        <details><summary>Aviso 30 minutos antes</summary>
          <p>Al confirmar tu reserva, la app Android te avisa 30 minutos antes del turno. En la versión web no hay aviso.</p></details>
        <details><summary>¿Cómo salgo del modo simple?</summary>
          <p>Tocá el engranaje de arriba y apagá Modo simple en Ajustes. No se borra ningún dato.</p></details>
      </section>
    </div>
  )
}
