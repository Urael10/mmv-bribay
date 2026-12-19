import {useEffect, useRef, useState} from 'react'
import Icono from '../../ui/Icono'
import {
  canjearCodigoBribay,
  codigoDesdePayloadQR,
  desvincularBribay,
  estadoBribay,
  formatearEntradaCodigo,
  leerRutinaBribay,
  normalizarCodigo
} from '../../services/bribay'
import {crearDetector, iniciarLectura, mensajeCamara, mensajePausa} from '../../services/escaner'
import './bribay.css'

const fechaLocal = iso => {
  const t = Date.parse(iso || '')
  return Number.isFinite(t)
    ? new Date(t).toLocaleDateString('es-UY', {day: 'numeric', month: 'long', year: 'numeric'})
    : null
}

// Escáner QR reusando el de alimentos: formatos qr_code y validador de
// payload propio. Un QR ajeno se ignora; la cámara se apaga al leer, al
// cancelar, al salir de la sección y al pasar a segundo plano.
function EscanerQR({alLeer, cerrar}) {
  const ref = useRef(null),
    [msg, setMsg] = useState('Abriendo la cámara…'),
    [err, setErr] = useState(null)
  useEffect(() => {
    let vivo = true,
      flujo = null,
      parar = null
    const alVisibilidad = () => {
      const m = mensajePausa(document.visibilityState)
      if (!m || !vivo) return
      parar?.()
      parar = null
      flujo?.getTracks().forEach(t => t.stop())
      flujo = null
      setErr(m + ' Tipeá el código.')
    }
    document.addEventListener('visibilitychange', alVisibilidad)
    ;(async () => {
      try {
        const detector = await crearDetector(globalThis, undefined, {formatos: ['qr_code']})
        if (!navigator.mediaDevices?.getUserMedia)
          throw new Error('Este navegador no permite usar la cámara. Tipeá el código.')
        flujo = await navigator.mediaDevices.getUserMedia({
          video: {facingMode: {ideal: 'environment'}},
          audio: false
        })
        if (!vivo) {
          flujo.getTracks().forEach(t => t.stop())
          return
        }
        const v = ref.current
        v.srcObject = flujo
        await v.play().catch(() => {})
        setMsg('Apuntá al código QR que muestra Bribay (con buena luz y sin mover).')
        parar = iniciarLectura({
          detector,
          video: v,
          validar: codigoDesdePayloadQR,
          alLeer: c => {
            if (vivo) alLeer(c)
          }
        })
      } catch (e) {
        if (vivo) setErr(mensajeCamara(e, 'Tipeá el código.'))
      }
    })()
    return () => {
      vivo = false
      document.removeEventListener('visibilitychange', alVisibilidad)
      parar?.()
      flujo?.getTracks().forEach(t => t.stop())
    }
  }, [])
  return (
    <div>
      {err ? (
        <p className="warn" role="alert">{err}</p>
      ) : (
        <>
          <video ref={ref} playsInline muted className="bribay-video" aria-label="Cámara para escanear el código QR de Bribay" />
          <small className="mu" style={{display: 'block', marginTop: 4}}>{msg}</small>
        </>
      )}
      <div className="row" style={{marginTop: 6}}>
        <button type="button" className="ghost" onClick={cerrar}>
          Cerrar cámara
        </button>
      </div>
    </div>
  )
}

// Ajustes → Bribay (Módulo B §4.2): vincular escaneando el QR o tipeando el
// código, ver el estado local, probar la conexión y desvincular.
export default function SeccionBribay() {
  const [estado, setEstado] = useState(estadoBribay),
    [codigo, setCodigo] = useState(''),
    [etiqueta, setEtiqueta] = useState('Mi teléfono'),
    [escaneando, setEscaneando] = useState(false),
    [ocupado, setOcupado] = useState(false),
    [msg, setMsg] = useState(null),
    [invalido, setInvalido] = useState(false),
    [confirmarDesvincular, setConfirmarDesvincular] = useState(false)
  const avisar = (texto, error = false) => setMsg(texto ? {texto, error} : null)
  // Al abrir la sección con vínculo, una lectura silenciosa detecta el token
  // vencido/revocado para ofrecer re-vincular sin esperar a «Probar conexión»
  // (comparte la llamada en vuelo con la tarjeta de Hoy por el mutex).
  useEffect(() => {
    if (!estadoBribay().vinculado) return
    let vivo = true
    leerRutinaBribay().then(
      () => { if (vivo) setEstado(estadoBribay()) },
      e => { if (vivo && e?.codigo === 'NO_AUTORIZADO') setInvalido(true) }
    )
    return () => { vivo = false }
  }, [])

  const vincular = async codigoCrudo => {
    if (ocupado) return
    setOcupado(true)
    avisar(null)
    try {
      const {meta} = await canjearCodigoBribay(codigoCrudo, etiqueta)
      setCodigo('')
      setInvalido(false)
      setEstado(estadoBribay())
      avisar(meta?.nombre ? `Vinculado como ${meta.nombre}.` : 'Vinculado a Bribay.')
    } catch (e) {
      avisar(e?.message || 'No pude vincular. Probá de nuevo.', true)
    } finally {
      setOcupado(false)
    }
  }
  const probar = async () => {
    if (ocupado) return
    setOcupado(true)
    avisar(null)
    try {
      const r = await leerRutinaBribay()
      setEstado(estadoBribay()) // la renovación pudo mover el vencimiento
      avisar(
        r.rutina
          ? 'Conexión OK: Bribay respondió con la rutina de hoy.'
          : 'Conexión OK: hoy no hay rutina cargada en Bribay.'
      )
    } catch (e) {
      if (e?.codigo === 'NO_AUTORIZADO') setInvalido(true)
      avisar(e?.message || 'No pude probar la conexión.', true)
    } finally {
      setOcupado(false)
    }
  }
  const desvincular = async () => {
    if (ocupado) return
    setOcupado(true)
    try {
      await desvincularBribay()
      setEstado(estadoBribay())
      setInvalido(false)
      setConfirmarDesvincular(false)
      avisar('Dispositivo desvinculado de MMV.')
    } finally {
      setOcupado(false)
    }
  }

  const meta = estado.meta,
    vinculadoEl = fechaLocal(meta?.vinculado_el),
    venceEl = fechaLocal(meta?.vence_en)
  return (
    <section aria-label="Bribay">
      <h3>Bribay</h3>
      {estado.vinculado && !invalido ? (
        <>
          <p className="bribay-estado">
            <span className="bribay-punto" aria-hidden="true" />
            {meta?.nombre ? `Vinculado como ${meta.nombre}` : 'Vinculado a Bribay'}
          </p>
          <p className="mu">
            {meta?.etiqueta ? <>Dispositivo: {meta.etiqueta}. </> : null}
            {vinculadoEl ? <>Vinculado el {vinculadoEl}. </> : null}
            {venceEl ? <>La vinculación vence el {venceEl} y se renueva sola al usarla.</> : null}
          </p>
          <p className="mu">
            En Hoy vas a ver la rutina del día de Bribay. Lo que entrenes acá queda en MMV: nada
            vuelve a Bribay.
          </p>
          <div className="botonera">
            <button type="button" className="pri" disabled={ocupado} onClick={probar}>
              {ocupado ? 'Probando…' : 'Probar conexión'}
            </button>
            {!confirmarDesvincular && (
              <button type="button" className="ghost" disabled={ocupado} onClick={() => setConfirmarDesvincular(true)}>
                Desvincular este dispositivo
              </button>
            )}
          </div>
          {confirmarDesvincular && (
            <div role="region" aria-label="Confirmar desvinculación" style={{marginTop: 12}}>
              <p>
                <b>¿Desvincular este dispositivo?</b> MMV deja de ver la rutina de Bribay. Esto
                borra la vinculación de este teléfono; para revocarla también en el servidor,
                hacelo desde Bribay → Yo → Vincular MMV.
              </p>
              <div className="botonera">
                <button type="button" disabled={ocupado} onClick={desvincular}>
                  Sí, desvincular
                </button>
                <button type="button" className="ghost" disabled={ocupado} onClick={() => setConfirmarDesvincular(false)}>
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <p>
            Conectá MMV con tu cuenta de Bribay para ver la rutina del día en Hoy y empezarla como
            sesión de entreno. Generá el código en Bribay → Yo → Vincular MMV: dura 5 minutos y se
            usa una sola vez.
          </p>
          <p className="mu">
            Al vincular se envía a Bribay solo el código y la etiqueta del dispositivo; MMV recibe
            tu nombre y la rutina del día. Nunca se pide tu documento ni tu PIN, y nada de lo que
            entrenes acá vuelve a Bribay.
          </p>
          {invalido && (
            <p className="warn" role="alert">
              La vinculación dejó de ser válida (vencida, revocada o cambió tu PIN). Vinculá de
              nuevo con un código nuevo.
            </p>
          )}
          <label className="mu bribay-campo">
            Etiqueta del dispositivo
            <input
              type="text"
              value={etiqueta}
              maxLength={60}
              autoComplete="off"
              onChange={e => setEtiqueta(e.target.value)}
            />
          </label>
          {!escaneando && (
            <div className="botonera" style={{marginTop: 12}}>
              <button type="button" className="pri" disabled={ocupado} onClick={() => setEscaneando(true)}>
                <Icono n="camara" tam={18} className="en-texto" /> Escanear código QR
              </button>
            </div>
          )}
          {escaneando && (
            <EscanerQR
              cerrar={() => setEscaneando(false)}
              alLeer={c => {
                setEscaneando(false)
                vincular(c)
              }}
            />
          )}
          <label className="mu bribay-campo">
            O tipeá el código
            <input
              type="text"
              className="bribay-codigo"
              value={codigo}
              placeholder="XXXXX-XXXXX"
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              onChange={e => setCodigo(formatearEntradaCodigo(e.target.value))}
            />
          </label>
          <div className="botonera" style={{marginTop: 12}}>
            <button
              type="button"
              disabled={ocupado || !normalizarCodigo(codigo)}
              onClick={() => vincular(codigo)}
            >
              {ocupado ? 'Vinculando…' : 'Vincular'}
            </button>
            {estado.vinculado && !confirmarDesvincular && (
              <button type="button" className="ghost" disabled={ocupado} onClick={() => setConfirmarDesvincular(true)}>
                Desvincular este dispositivo
              </button>
            )}
          </div>
          {estado.vinculado && confirmarDesvincular && (
            <div role="region" aria-label="Confirmar desvinculación" style={{marginTop: 12}}>
              <p>
                <b>¿Desvincular este dispositivo?</b> Esto borra la vinculación de este teléfono;
                para revocarla también en el servidor, hacelo desde Bribay → Yo → Vincular MMV.
              </p>
              <div className="botonera">
                <button type="button" disabled={ocupado} onClick={desvincular}>
                  Sí, desvincular
                </button>
                <button type="button" className="ghost" disabled={ocupado} onClick={() => setConfirmarDesvincular(false)}>
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {msg && (
        <small
          className="tag"
          role={msg.error ? 'alert' : 'status'}
          style={{display: 'block', marginTop: 8}}
        >
          {msg.texto}
        </small>
      )}
    </section>
  )
}
