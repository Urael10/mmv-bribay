// Igual a la maqueta Instrumento (v0.54.0 · entrega 53; versión vigente 0.58.0 entrega 57): Hoy y Actividad con
// los valores exactos de la maqueta aprobada. Solo presentación: la lógica A′
// (siguiente paso, slot, estados lento/fallo) no cambia.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const leer = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8')
const css = leer('src/premium.css')
const panel = leer('src/features/hoy/PanelInstrumento.jsx')
const hoy = leer('src/features/hoy/Hoy.jsx')

test('panel de la maqueta: 88px, 20 segmentos, meta a la derecha, reloj', () => {
  assert.match(css, /\.hoy \.inst-lectura \{ font-size: 88px/)
  assert.match(panel, /<CanalSegmentado total=\{20\}/)
  assert.match(panel, /inst-meta/)
  assert.match(panel, /inst-reloj/)
  assert.match(leer('src/tokens.css'), /--mq-lime: #c8f04e/)
  assert.match(leer('src/tokens.css'), /--mq-card: #0e140f/)
})

test('sin tick de meta: segmentos blancos, ningún contorno-cero', () => {
  assert.match(css, /\.hoy \.canal i\.on \{ background: var\(--seg-color, var\(--canal-on\)\); box-shadow: none; \}/)
  assert.match(css, /\.hoy \.inst \.canal i:last-child \{ outline: none; \}/)
  // la meta se lee en el valor real de cada fila, incluido Sueño sin registrar
  assert.match(panel, /sin registrar · meta/)
})

test('siguiente paso en tarjeta con botón lima; Caminata lima 64px con ícono', () => {
  assert.match(panel, /inst-paso-card/)
  assert.match(panel, /inst-paso-btn/)
  assert.match(css, /\.hoy \.inst-paso-btn \{[^}]*min-height: 56px[^}]*background: var\(--mq-lime\)/s)
  // Propuesta 9,5: el orden Caminata/Bicicleta es personalizable; el primero va lima (main).
  assert.match(panel, /ordenAccesosHoy\(cfg\('orden_hoy'\)\)/)
  assert.match(panel, /inst-acceso ' \+ \(i === 0 \? 'main' : 'sec'\)/)
  assert.match(css, /\.hoy \.inst-acceso \{[^}]*min-height: 64px/s)
  assert.match(css, /\.hoy \.inst-acceso\.main \{ background: var\(--mq-lime\)/)
})

test('canales en caja única de filas con puntaje y segmentos a todo el ancho', () => {
  assert.match(panel, /inst-filas/)
  assert.match(panel, /inst-fila-score/)
  assert.match(panel, /inst-fila-nota/)
  assert.match(css, /\.hoy \.inst-filas \{[^}]*border-radius: 10px[^}]*overflow: hidden/s)
  assert.match(css, /\.hoy \.inst-fila \{[^}]*min-height: 76px[^}]*border-bottom: 1px solid var\(--mq-line\)/s)
})

test('peso como tarjeta con chip y link Registrar; no puntúa', () => {
  assert.match(panel, /inst-chip/)
  assert.match(panel, /Registrar/)
  assert.match(panel, /No entra en la lectura del día/)
})

test('debajo: una sola caja de filas compactas, sin tarjetas grandes', () => {
  assert.match(hoy, /className="hoy-filas"/)
  assert.match(css, /\.hoy \.hoy-filas \{[^}]*border-radius: 10px[^}]*overflow: hidden/s)
  assert.match(css, /\.hoy \.hoy-filas \.pleg-b \{[^}]*min-height: 56px[^}]*background: transparent[^}]*border-radius: 0/s)
  assert.match(css, /\.hoy \.hoy-filas \.nota-b \{[^}]*background: transparent/s)
  assert.match(css, /\.hoy \.hoy-filas \.prep-fila[^{]*\{[^}]*background: transparent/s)
})

test('nav de la maqueta: sin píldora, activo lima con barra de 24px', () => {
  assert.match(css, /nav button\.on \{ background: transparent; color: var\(--mq-lime\)/)
  assert.match(css, /nav button\.on::before \{[^}]*width: 24px; height: 3px/s)
})

test('Actividad mismo sistema: botones 64px sin glow, pasos hero 62px', () => {
  assert.match(css, /\.hoy \.gps-grande \{[^}]*min-height: 64px[^}]*box-shadow: none/s)
  assert.match(css, /\.hoy \.gps-grande:disabled \{ opacity: 0\.55; \}/)
  assert.match(css, /\.hoy \.pasos-inst \.pasos-n \{ font-size: 62px/)
})

test('lógica A′ intacta y versión 0.58.0 entrega 57', () => {
  assert.match(hoy, /ctaEntreno\(\{enCurso: enCursoSlot/)
  assert.match(panel, /setTimeout\(\(\) => \{ if \(vigente\) setSinDato\(true\) \}, 3000\)/)
  const pkg = JSON.parse(leer('package.json'))
  assert.equal(pkg.version, '0.58.0')
  assert.equal(pkg.entrega, '57')
})

// Auditoría ciega Antigravity 6,5/10 sobre este diff: B1-B4, I1-I4, M1-M4.
const motor = leer('src/features/actividad/MotorGps.jsx')
const canal = leer('src/ui/CanalSegmentado.jsx')
const instCss = leer('src/features/hoy/instrumento.css')

test('B1: accesos reactivos por liveQuery y checkpoint limpio sin sesión', () => {
  assert.match(panel, /liveQuery/)
  assert.doesNotMatch(panel, /mv_gps_checkpoint/)
  assert.match(motor, /r\.ok !== false\) \{ try \{ localStorage\.removeItem\('mv_gps_checkpoint'\)/)
})

test('B2: bloques grandes al inicio con scroll-margin, chicos centrados', () => {
  assert.match(hoy, /pedir\.id === 'hoy-mas' \|\| pedir\.id === 'hoy-checkin'/)
  assert.match(hoy, /block: grande \? 'start' : 'center'/)
  assert.match(instCss, /#hoy-mas \{ scroll-margin-top: 16px; \}|#hoy-sueno-reg, #hoy-mas \{ scroll-margin-top: 16px; \}/)
})

test('B3: dato GPS adaptativo y distancia con clamp a 380px', () => {
  assert.match(css, /\.gps-dato \{ font-size: clamp\(15px, 4\.7vw, 25px\);[^}]*min-width: 0; overflow-wrap: break-word;/) // I6/I1 clamp: calculando entra a 320px
  assert.match(css, /\.gps-fila > div \{[^}]*min-width: 0; \}/)
  assert.match(css, /@media \(max-width: 380px\) \{[\s\S]*?\.gps-dist \{ font-size: clamp\(44px, 14vw, 62px\); \}/)
})

test('B4: foco interior solo filas planas, onlime en continuar, offset 2 el resto', () => {
  assert.match(css, /\.pleg-b:focus-visible,[\s\S]*?\.hoy-foto:focus-visible \{\s*outline: 2px solid var\(--mq-lime\); outline-offset: -3px;/)
  assert.match(css, /\.hoy-filas button:focus-visible \{ outline: 2px solid var\(--mq-lime\); outline-offset: 2px; \}/)
  assert.match(css, /\.hoy-continuar-btn:focus-visible \{ outline: 2px solid var\(--mq-onlime\); outline-offset: -3px; \}/)
})

test('I1/I2: hover-active-filter maqueta en hoy-filas y warn sin sombra', () => {
  assert.match(css, /button:not\(\.pri\):not\(\.cta\):not\(\.hoy-continuar-btn\):not\(\.on\):not\(\.mant\):hover[\s\S]*?background: var\(--mq-card2\); color: var\(--mq-ink\); filter: none;/)
  assert.match(css, /button\.pri:hover[\s\S]*?\.chip\.on:active:not\(:disabled\) \{\s*background: var\(--mq-lime\); color: var\(--mq-onlime\); border-color: var\(--mq-lime\); filter: none;/)
  assert.match(css, /button\.gps-pausar:not\(\.pri\) \{\s*background: var\(--mq-card2\);/)
  assert.match(css, /section\.warn \{[^}]*box-shadow: none; \}/)
})

test('I3/I4: nav sin padding-top y chips de sueño que entran a 320px', () => {
  assert.match(css, /nav \{ background: var\(--mq-navbg\);[^}]*padding-top: 0; \}/)
  assert.match(css, /\.sq-chip \{ padding-inline: 2px; font-size: 13px; white-space: nowrap; \}/)
  assert.match(css, /\.hoy-filas \.chip\.on, \.hoy \.hoy-filas \.chip\[aria-pressed='true'\] \{\s*background: var\(--mq-lime\); border-color: var\(--mq-lime\); color: var\(--mq-onlime\);/)
})

test('M1-M4: botón actividad, aria peso dinámico, fila flex, canal decorativo', () => {
  assert.match(panel, /actividad: 'Ir a Actividad'/)
  assert.match(panel, /aria-label=\{pesoInfo\?\.hoy[\s\S]*?Editar en Actividad y cuerpo[\s\S]*?Registrar en Actividad y cuerpo/)
  assert.doesNotMatch(panel, /aria-label="Peso: abrir/)
  assert.match(css, /\.inst-fila-txt \{ display: block; flex: 1; min-width: 0; \}/)
  assert.match(panel, /<CanalSegmentado total=\{total\} hechos=\{hechos\} decorativo degrade \/>/)
  assert.match(canal, /if \(decorativo\) return <span className=\{clase\} aria-hidden="true">/)
  assert.match(canal, /role="progressbar"/) // otros usos intactos
  assert.match(panel, /aguaAbierta \? \{'aria-controls': 'hoy-agua'\} : \{\}/)
})
