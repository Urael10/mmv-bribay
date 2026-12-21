import {useState, useEffect} from 'react'
import {db, hoy, cfg, setCfg} from '../../data/db'
import {leerMapaPermitido, guardarMapaPermitido, escucharMapaPermitido} from '../../ui/consentimientoMapa'
import {exportar, restaurar, puedeCompartir, ultimoBackup, hayDatos, validarArchivoBackup} from '../../data/backup'
import {archivos} from '../../platform/archivos'
import {diasDesde} from '../../domain/backup'
import {edadDe, proteinaObjetivo, ultima, PROT_KG} from '../../domain/cuerpo'
import {probarIA} from '../../services/ia'
import {avisoIA} from '../../domain/avisoIA'
import {INFO, fechaBuild, buscarActualizacion, actualizarAhora} from '../../version'
import Icono from '../../ui/Icono'
import Recordatorios from '../recordatorios/Recordatorios'
import SeccionBribay from '../bribay/SeccionBribay'
import {CLAVE_MODO_SIMPLE, EVENTO_MODO_SIMPLE, modoSimpleActivo} from '../../domain/modoSimple'
import {nivel as nivelFb, guardarNivel, sentir, confeti} from '../../services/feedback'
import {NIVELES} from '../../domain/feedback'
import {gpsNativo} from '../../platform/gpsNativo'
import {resumirRegistroGps} from '../../domain/gpsNativo'

function Version({onVersion}) {
  const [r, setR] = useState(null),
    [b, setB] = useState(false),
    [pe, setPe] = useState(null)
  useEffect(() => {
    navigator.storage
      ?.persisted?.()
      .then(setPe)
      .catch(() => {})
  }, [])
  const ver = async () => {
    setB(true)
    setR((await buscarActualizacion()) || 'offline')
    setB(false)
  }
  return (
    <section>
      <h3>Versión instalada</h3>
      <div className="lin" onClick={onVersion}>
        <span>Versión</span>
        <span className="mono">v{INFO.version}</span>
      </div>
      <div className="lin">
        <span>Entrega</span>
        <span className="mono">{INFO.entrega}</span>
      </div>
      <div className="lin">
        <span>Compilada</span>
        <span className="mono">{fechaBuild()}</span>
      </div>
      <div className="lin">
        <span>Dirección</span>
        <span className="mono">{location.host || 'local'}</span>
      </div>
      {pe !== null && (
        <div className="lin">
          <span>Datos protegidos</span>
          <span className="mono">{pe ? 'sí' : 'no'}</span>
        </div>
      )}
      <div className="row" style={{marginTop: 10}}>
        <button className="ghost" disabled={b} onClick={ver}>
          {b ? 'Buscando…' : 'Buscar actualización'}
        </button>
        {r && r.nueva && <button onClick={actualizarAhora}>Actualizar ahora</button>}
      </div>
      {r === 'offline' && (
        <small className="mu">No pude consultar la versión publicada (¿sin conexión?).</small>
      )}
      {r && r !== 'offline' && !r.nueva && (
        <small className="ok-msg">Tenés la última versión publicada.</small>
      )}
      {r && r.nueva && (
        <small className="tag" style={{display: 'block', marginTop: 6}}>
          Publicada: v{r.remota.version} · {r.remota.entrega} · {fechaBuild(r.remota.build)}
        </small>
      )}
    </section>
  )
}

function UsoIA() {
  const [n, setN] = useState(null)
  useEffect(() => {
    db.uso.where('fecha').startsWith(hoy().slice(0, 7)).count().then(setN)
  }, [])
  return (
    <section>
      <h3>Uso de IA este mes</h3>
      <div className="big">
        {n ?? '–'}
        <small> consultas</small>
      </div>
    </section>
  )
}

function Respaldo() {
  const nativo = archivos.disponible(),
    [msg, setMsg] = useState(null),
    [ult, setUlt] = useState(ultimoBackup()),
    [pendiente, setPendiente] = useState(null),
    [ocupado, setOcupado] = useState(false),
    d = diasDesde(ult)
  const avisar = (texto, error = false) => setMsg(texto ? {texto, error} : null)
  const hacer = async compartir => {
    setOcupado(true)
    try {
      const r = await exportar({compartir})
      setUlt(ultimoBackup())
      avisar(
        r === 'compartido'
          ? 'Backup compartido.'
          : r === 'descargado'
            ? 'Backup descargado (revisá la carpeta Descargas).'
            : 'Cancelado.'
      )
    } catch (err) {
      avisar(err?.message || 'No pude hacer el backup. Probá de nuevo.', true)
    } finally {
      setOcupado(false)
    }
  }
  const imp = async e => {
    const x = e.target.files[0]
    e.target.value = ''
    if (!x) return
    try {
      const datos = JSON.parse(await x.text())
      const validacion = validarArchivoBackup(datos)
      if (!validacion.ok) {
        setPendiente(null)
        avisar('No pude importar ese archivo: ' + validacion.error, true)
        return
      }
      const conDatos = await hayDatos()
      avisar(null)
      setPendiente({nombre: x.name, datos, conDatos})
    } catch (err) {
      setPendiente(null)
      avisar('No pude importar ese archivo: ' + (err?.message || 'JSON inválido.'), true)
    }
  }
  const confirmarRestaurar = async () => {
    if (!pendiente || ocupado) return
    setOcupado(true)
    try {
      const om = await restaurar(pendiente.datos)
      setPendiente(null)
      avisar(
        'Backup restaurado' +
          (om ? ` (${om} registros cifrados con otra clave se omitieron).` : '.')
      )
    } catch (err) {
      avisar('No pude importar ese archivo: ' + (err?.message || 'error al restaurar.'), true)
    } finally {
      setOcupado(false)
    }
  }
  return (
    <section id="ajustes-backup">
      <h3>Backup</h3>
      <p>
        Tus datos viven solo en este dispositivo.{' '}
        {d === null ? (
          <b>Todavía no hiciste ningún backup.</b>
        ) : (
          <>Último backup: {d === 0 ? 'hoy' : `hace ${d} ${d === 1 ? 'día' : 'días'}`}.</>
        )}
      </p>
      <p className="mu">
        El archivo es texto legible, <b>sin cifrar</b>: si lo compartís o lo guardás fuera del dispositivo,
        cualquiera que lo abra puede ver tus entrenos, comidas, medidas y rutas, incluidas las trazas GPS exactas de tus salidas. Tu clave de IA no va en
        el archivo. Guardalo en un destino seguro.
      </p>
      <div className="botonera">
        {puedeCompartir() && (
          <button className="pri" disabled={ocupado} onClick={() => hacer(true)}>
            {nativo ? 'Guardar o compartir backup' : 'Compartir backup'}
          </button>
        )}
        {/* En el APK la hoja de compartir ya incluye «Guardar en Archivos / Drive»: un segundo botón haría lo mismo */}
        {!nativo && (
          <button className={puedeCompartir() ? '' : 'pri'} disabled={ocupado} onClick={() => hacer(false)}>
            Descargar backup
          </button>
        )}
        <button className="ghost" disabled={ocupado} onClick={e => e.currentTarget.nextSibling.click()}>
          Importar backup
        </button>
        <input hidden type="file" accept={nativo ? undefined : 'application/json'} onChange={imp} />
      </div>
      {pendiente && (
        <div role="region" aria-label="Confirmar restauración de backup" style={{marginTop: 12}}>
          <p>
            <b>Vas a restaurar «{pendiente.nombre}».</b>{' '}
            {pendiente.conDatos
              ? 'Las tablas incluidas en el archivo reemplazarán los datos actuales de este dispositivo.'
              : 'Se cargarán los datos del archivo en este dispositivo.'}
          </p>
          <div className="botonera">
            <button type="button" className="ghost" disabled={ocupado} onClick={() => hacer(nativo)}>
              Exportar datos actuales antes de restaurar
            </button>
            <button type="button" disabled={ocupado} onClick={confirmarRestaurar}>
              {ocupado ? 'Restaurando…' : 'Confirmar y restaurar'}
            </button>
            <button
              type="button"
              className="ghost"
              disabled={ocupado}
              onClick={() => {
                setPendiente(null)
                avisar('Restauración cancelada.')
              }}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
      {msg && (
        <small className="tag" role={msg.error ? 'alert' : 'status'} style={{display: 'block', marginTop: 8}}>
          {msg.texto}
        </small>
      )}
    </section>
  )
}

function Perfil() {
  const [v, setV] = useState({
      altura: cfg('altura'),
      nac: cfg('nac'),
      pesoobj: cfg('pesoobj'),
      fechaobj: cfg('fechaobj'),
      protkg: cfg('protkg', String(PROT_KG).replace('.', ','))
    }),
    [peso, setPeso] = useState(null)
  useEffect(() => {
    db.medidas
      .toArray()
      .then(ms => setPeso(ultima(ms)?.peso ?? null))
      .catch(() => {})
  }, [])
  const set = (k, x) => {
    setV(o => ({...o, [k]: x}))
    setCfg(k, x)
  }
  const edad = edadDe(v.nac, hoy()),
    pr = proteinaObjetivo(peso, String(v.protkg).replace(',', '.'))
  return (
    <section>
      <h3>Perfil y objetivo</h3>
      <p>Estos datos se guardan solo en este dispositivo (y en tu backup).</p>
      <div className="grid2">
        <label className="mu">
          Altura (cm)
          <input
            type="text"
            inputMode="numeric"
            value={v.altura}
            onChange={e => set('altura', e.target.value)}
          />
        </label>
        <label className="mu">
          Año de nacimiento{edad !== null ? ` (${edad} años)` : ''}
          <input
            type="text"
            inputMode="numeric"
            value={v.nac}
            onChange={e => set('nac', e.target.value)}
          />
        </label>
        <label className="mu">
          Peso objetivo (kg)
          <input
            type="text"
            inputMode="decimal"
            value={v.pesoobj}
            onChange={e => set('pesoobj', e.target.value)}
          />
        </label>
        <label className="mu">
          Fecha del objetivo
          <input type="date" value={v.fechaobj} onChange={e => set('fechaobj', e.target.value)} />
        </label>
        <label className="mu">
          Proteína (g por kg de peso)
          <input
            type="text"
            inputMode="decimal"
            value={v.protkg}
            onChange={e => set('protkg', e.target.value)}
          />
        </label>
      </div>
      <small className="mu">
        {pr
          ? `Con tu último peso (${String(peso).replace('.', ',')} kg), la meta de proteína de Hoy es ${pr} g.`
          : 'La meta de proteína aparece cuando registres tu peso.'}{' '}
        1,6 g/kg es un valor de partida; en deporte se usan rangos de unos 1,4 a 2,0. Si tenés una
        condición de salud (por ejemplo renal), consultá antes con un profesional.
      </small>
    </section>
  )
}

function ProbarIA({modelo, onModelo}) {
  const [r, setR] = useState(null),
    [ocupado, setOcupado] = useState(false)
  return (
    <>
      <small className="mu" style={{display: 'block', marginTop: 8}}>
        {avisoIA('prueba')}
      </small>
      <div className="row" style={{marginTop: 8}}>
        <button
          className="ghost"
          disabled={ocupado}
          onClick={async () => {
            setOcupado(true)
            setR(await probarIA({key: cfg('key'), modelo}))
            setOcupado(false)
          }}
        >
          {ocupado ? 'Probando…' : <><Icono n="lupa" tam={16} className="en-texto" /> Probar la IA</>}
        </button>
      </div>
      {r && (
        <div role="status">
          {r.lineas.map((l, i) => (
            <small key={i} className="mu" style={{display: 'block'}}>
              {l}
            </small>
          ))}
          {r.sugeridos.length > 0 && (
            <>
              <small className="tag">Modelos disponibles: tocá uno para usarlo</small>
              <div className="row" style={{flexWrap: 'wrap'}}>
                {r.sugeridos.slice(0, 8).map(n => (
                  <button key={n} className={n === modelo ? 'mini' : 'ghost mini'} onClick={() => onModelo(n)}>
                    {n}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </>
  )
}

function MapaRutas() {
  const [on, setOn] = useState(leerMapaPermitido)
  // Sincronizado con «Activar mapa» de la ruta y con otras pestañas.
  useEffect(() => escucharMapaPermitido(setOn), [])
  return (
    <section>
      <h3>Mapa de las rutas</h3>
      <p>
        Por defecto tus rutas se ven como un trazo dibujado en el teléfono, sin conexión. Si lo activás,
        el mapa de OpenStreetMap se muestra automático durante la salida en vivo y también en el resumen
        al terminar (ahí con la ruta completa, sin recorte de extremos), y en el historial cada ruta
        guardada tendrá un botón «Ver sobre el mapa».
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={on}
          onChange={e => {
            guardarMapaPermitido(e.target.checked)
          }}
        />
        <span>Permitir el mapa de OpenStreetMap</span>
      </label>
      <small className="mu">
        Al mostrar el mapa, el teléfono le pide a los servidores de OpenStreetMap las imágenes de la zona
        visible: ellos reciben esa zona y tu dirección de internet. En vivo eso pasa solo mientras grabás,
        así que reciben la zona por la que vas en ese momento; en el resumen y en el historial, la zona de
        la ruta que estás mirando. No reciben tu nombre ni el resto de tus datos, y la IA nunca recibe
        coordenadas ni trazos (solo totales como km y minutos). Con el mapa apagado no se contacta a nadie.
      </small>
    </section>
  )
}

// Paso 0b del motor GPS: verifica el contrato del registro nativo en el teléfono real
// (ids tras stop/start y tras clear, lectura paginada en caliente). No guarda actividades.
function PruebaGpsPaso0() {
  const [paso, setPaso] = useState(0),
    [tramos, setTramos] = useState([]),
    [error, setError] = useState(''),
    [veredicto, setVeredicto] = useState('')
  if (!gpsNativo.disponible()) {
    return (
      <section>
        <h3>Prueba GPS paso 0b</h3>
        <p className="mu">Esta prueba solo funciona en la app Android (APK). En la web, la pantalla debe quedar encendida para registrar.</p>
      </section>
    )
  }
  const rango = async () => {
    const r = resumirRegistroGps(await gpsNativo.leerRegistro(0))
    return r
  }
  const anotar = (nombre, r) =>
    setTramos(t => [...t, {nombre, puntos: r.puntos, primerId: r.primerId, ultimoId: r.ultimoId,
      huecoMaxSeg: Math.round(r.huecoMaxSeg), precisionMediaM: r.precisionMediaM}])
  const correr = async fn => {
    setError('')
    try { await fn() } catch (e) { setError(String(e?.message || e)) }
  }
  const botones = [
    ['1 · Empezar tramo A (caminá 3–5 min, pantalla apagada)', async () => {
      await gpsNativo.borrarRegistro()
      await gpsNativo.iniciar(({error: e}) => e && setError(e))
      setPaso(1)
    }],
    ['2 · Terminar A y empezar B (caminá 3–5 min)', async () => {
      await gpsNativo.detener()
      anotar('A', await rango())
      await gpsNativo.iniciar(({error: e}) => e && setError(e))
      setPaso(2)
    }],
    ['3 · Leer en caliente (B sigue grabando)', async () => {
      anotar('A+B en caliente', await rango())
      setPaso(3)
    }],
    ['4 · Terminar, borrar y empezar C (caminá 2 min)', async () => {
      await gpsNativo.detener()
      anotar('A+B final', await rango())
      await gpsNativo.borrarRegistro()
      await gpsNativo.iniciar(({error: e}) => e && setError(e))
      setPaso(4)
    }],
    ['5 · Terminar y ver veredicto', async () => {
      await gpsNativo.detener()
      const c = await rango()
      anotar('C tras clear', c)
      setPaso(5)
      setVeredicto(
        c.puntos > 0
          ? 'Registro vivo tras clear. Revisá que los ids de C sean mayores que los de A+B y no se repitan; pasá esta captura.'
          : 'Sin puntos en C: el registro no retomó tras clear. Pasá esta captura.'
      )
    }]
  ]
  return (
    <section>
      <h3>Prueba GPS paso 0b</h3>
      <p>
        Verifica el registro nativo en este teléfono (~15 min, con tramos caminando y pantalla apagada).
        Tocá los pasos en orden. No guarda ninguna actividad. Si ya está registrando, no da error: sigue.
      </p>
      {error && <p>Error: {error}</p>}
      {tramos.map((t, i) => (
        <p key={i}>
          {t.nombre}: {t.puntos} puntos · ids {t.primerId ?? '—'}–{t.ultimoId ?? '—'} · hueco máx{' '}
          {t.huecoMaxSeg} s
          {t.precisionMediaM != null && ` · precisión media ±${Math.round(t.precisionMediaM)} m`}
        </p>
      ))}
      {veredicto && <p><b>{veredicto}</b></p>}
      <div className="row">
        {botones.map(([texto, fn], i) => (
          <button key={texto} type="button" className={i === paso ? 'pri' : 'ghost'}
            disabled={i !== paso} onClick={() => correr(fn)}>
            {texto}
          </button>
        ))}
        {paso >= 5 && (
          <button type="button" className="ghost" onClick={() => { setPaso(0); setTramos([]); setVeredicto('') }}>
            Repetir prueba
          </button>
        )}
      </div>
    </section>
  )
}

// M5 · Instrumento: tema claro/oscuro funcional y metas juntas. La densidad no
// existía en la app: no se inventa. Backup (aviso sin cifrar) y clave de IA quedan como están.
function Instrumento() {
  const [tema, setTema] = useState(cfg('tema') === 'claro' ? 'claro' : 'oscuro'),
    [pasos, setPasos] = useState(cfg('metapasos', '')),
    [ordenHoy, setOrdenHoy] = useState(cfg('orden_hoy') === 'bicicleta' ? 'bicicleta' : 'caminata')
  const aplicar = t => {
    setTema(t)
    setCfg('tema', t)
    document.documentElement.classList.toggle('tema-claro', t === 'claro')
  }
  return (
    <section>
      <h3>Instrumento</h3>
      <p>Tema</p>
      <div className="row" role="group" aria-label="Tema">
        {['oscuro', 'claro'].map(t => (
          <button key={t} type="button" className="chip" aria-pressed={tema === t} onClick={() => aplicar(t)}>
            {t === 'oscuro' ? 'Oscuro' : 'Claro'}
          </button>
        ))}
      </div>
      <p>Orden de Hoy a tu manera <span className="p95-tag">NUEVO</span></p>
      <div className="row" role="group" aria-label="Orden de Hoy: acceso GPS primero">
        {[['caminata', 'Caminata primero'], ['bicicleta', 'Bicicleta primero']].map(([k, n]) => (
          <button
            key={k}
            type="button"
            className="chip"
            aria-pressed={ordenHoy === k}
            style={{minHeight: 44}}
            onClick={() => {
              setOrdenHoy(k)
              setCfg('orden_hoy', k)
            }}
          >
            {n}
          </button>
        ))}
      </div>
      <small className="mu" style={{display: 'block', marginTop: 8}}>
        {ordenHoy === 'bicicleta' ? 'Bicicleta primero en Hoy.' : 'Caminata primero en Hoy.'} Probalo y volvé a Hoy.
      </small>
      <p>Meta de pasos por día (vacío: 10.000)</p>
      <input
        type="number"
        inputMode="numeric"
        value={pasos}
        placeholder="10000"
        onChange={e => {
          setPasos(e.target.value)
          setCfg('metapasos', e.target.value)
        }}
      />
      <small className="mu" style={{display: 'block', marginTop: 8}}>
        Las metas de agua y calorías están abajo en «Ajustes». El backup sigue sin cifrar y tu clave de IA
        no va en el archivo.
      </small>
    </section>
  )
}

function ModoSimpleAjuste() {
  const [on, setOn] = useState(() => modoSimpleActivo(cfg(CLAVE_MODO_SIMPLE)))
  const cambiar = () => {
    const v = !on
    setOn(v)
    setCfg(CLAVE_MODO_SIMPLE, v ? '1' : '0')
    window.dispatchEvent(new CustomEvent(EVENTO_MODO_SIMPLE, {detail: v}))
  }
  return (
    <section aria-label="Modo simple">
      <h3>Modo simple</h3>
      <p>Solo reservar tu turno, ver la rutina, videos y ayuda. Podés salir cuando quieras desde acá; no borra ningún dato.</p>
      <button type="button" role="switch" aria-checked={on} className="simple-switch" onClick={cambiar}>
        <span>{on ? 'Modo simple activado' : 'Activar modo simple'}</span>
        <span aria-hidden="true" className={'simple-switch-pista' + (on ? ' on' : '')}><span className="simple-switch-bola" /></span>
      </button>
    </section>
  )
}

export default function Ajustes({onVersion, irA}) {
  const [k, setK] = useState(cfg('key')),
    [m, setM] = useState(cfg('modelo', 'gemini-3.8-flash')),
    [a, setA] = useState(cfg('meta', 2500)),
    [kc, setKc] = useState(cfg('metakcal', 2200)),
    [so, setSo] = useState(cfg('sonido', '1') !== '0'),
    [fb, setFb] = useState(nivelFb)
  // Entrega 42: tocar el aviso de backup abre Ajustes y trae «Backup» a la vista.
  useEffect(() => {
    if (irA !== 'backup') return
    const quieto = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    document.getElementById('ajustes-backup')?.scrollIntoView({block: 'start', behavior: quieto ? 'auto' : 'smooth'})
  }, [irA])
  return (
    <>
      {/* Rediseño: primero lo que el socio busca (Bribay, avisos, mapa,
          perfil y copia); lo técnico queda abajo, sin perder nada. */}
      <section className="ent-hero">
        <span className="motivo-k">Ajustes</span>
        <h2 className="motivo-t">Tu cuenta y tu teléfono</h2>
        <p className="motivo-d">Bribay, avisos, mapa sin conexión y tu copia de seguridad, en ese orden.</p>
      </section>
      <SeccionBribay />
      <ModoSimpleAjuste />
      <Recordatorios />
      <MapaRutas />
      <Perfil />
      <Respaldo />
      <Instrumento />
      <UsoIA />
      <section>
        <h3>Ajustes</h3>
        <p>Clave de IA (Google AI Studio, plan gratuito). Se guarda solo en este dispositivo.</p>
        <input
          style={{width: '100%'}}
          type="password"
          value={k}
          placeholder="API key"
          onChange={e => {
            setK(e.target.value)
            setCfg('key', e.target.value)
          }}
        />
        <p>Modelo</p>
        <input
          style={{width: '100%'}}
          list="mods"
          value={m}
          onChange={e => {
            setM(e.target.value)
            setCfg('modelo', e.target.value)
          }}
        />
        <datalist id="mods">
          <option value="gemini-3.8-flash" />
          <option value="gemini-flash-latest" />
        </datalist>
        <ProbarIA
          modelo={m}
          onModelo={n => {
            setM(n)
            setCfg('modelo', n)
          }}
        />
        <p>Meta de agua (ml)</p>
        <input
          type="number"
          value={a}
          onChange={e => {
            setA(e.target.value)
            setCfg('meta', e.target.value)
          }}
        />
        <p>Meta de calorías (kcal por día)</p>
        <input
          type="number"
          value={kc}
          onChange={e => {
            setKc(e.target.value)
            setCfg('metakcal', e.target.value)
          }}
        />
        <p>
          <label className="check">
            <input
              type="checkbox"
              checked={so}
              onChange={e => {
                setSo(e.target.checked)
                setCfg('sonido', e.target.checked ? '1' : '0')
              }}
            />
            <span>Sonido del temporizador</span>
          </label>
        </p>
        <h3>Sonidos y vibración</h3>
        <p className="mu">
          Un toque al guardar, un festejo al cumplir cada meta del día (una vez por día) y otro al terminar el entreno.
          Con «Vibración y sonido», el sonido también se apaga con «Sonido del temporizador».
        </p>
        <div className="row" role="group" aria-label="Sonidos y vibración">
          {NIVELES.map(n => (
            <button
              key={n}
              type="button"
              className="chip"
              aria-pressed={fb === n}
              onClick={() => {
                setFb(n)
                guardarNivel(n)
              }}
            >
              {{off: 'Apagado', vib: 'Solo vibración', full: 'Vibración y sonido'}[n]}
            </button>
          ))}
          <button
            type="button"
            className="ghost"
            onClick={e => {
              sentir('meta')
              confeti(e.currentTarget, 18)
            }}
          >
            Probar
          </button>
        </div>
      </section>
      <details className="aj-tecnico">
        <summary className="tag">Prueba técnica GPS (paso 0b)</summary>
        <PruebaGpsPaso0 />
      </details>
      <Version onVersion={onVersion} />
    </>
  )
}
