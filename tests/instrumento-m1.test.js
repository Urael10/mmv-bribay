import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {diaInstrumento, siguientePaso} from '../src/domain/instrumento.js'

const leer = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const metas = {pasos: 10000, kcal: 2000, aguaMl: 2000, suenoH: 8}

test('M1: siguiente paso es el canal más flojo, en llano', () => {
  const dia = diaInstrumento({fecha: '2026-12-17', pasos: 9000, kcal: 1800, aguaMl: 250, suenoH: 7.5, seriesHechas: 10, seriesTotales: 10, comidas: [{momento: 'cena'}], metas})
  const paso = siguientePaso(dia)
  assert.equal(paso.canal, 'agua')
  assert.match(paso.texto, /agua/)
})

test('M1: sin cena registrada, el siguiente paso la nombra', () => {
  const dia = diaInstrumento({fecha: '2026-12-17', pasos: 10000, kcal: 1200, aguaMl: 2000, suenoH: 8, seriesHechas: 10, seriesTotales: 10, comidas: [{momento: 'almuerzo'}], metas})
  assert.match(siguientePaso(dia).texto, /cena/)
})

test('M1: ninguna ruta del panel inicia grabación; los accesos solo navegan', () => {
  const panel = leer('src/features/hoy/PanelInstrumento.jsx')
  // solo lectura reactiva del estado GPS; nada inicia ni reinicia grabación
  assert.doesNotMatch(panel, /motor|iniciar|watchPosition|mv_gps_checkpoint/)
  assert.match(panel, /liveQuery\(\(\) =>[\s\S]*sesionesGps\.where\('estado'\)\.anyOf\(\['activa', 'pausada'\]\)/)
  assert.match(panel, /onClick=\{onActividad\}/)
  const hoy = leer('src/features/hoy/Hoy.jsx')
  assert.match(hoy, /<PanelInstrumento\s+onActividad=\{tipo => \{ if \(tipo\) setTipoActividad\(tipo\); setMasAb\(true\); setPedir/)
  // pase premium: panel primero, sin teselas, y cada fila con la acción de su tesela
  assert.ok(hoy.indexOf('<PanelInstrumento') < hoy.indexOf('<Preparacion'))
  assert.doesNotMatch(hoy, /className="teselas"|Tesela/)
  for (const t of ['onComidas={onComidas}', "onSueno={() => abrirCk('hoy-sueno-reg')}", 'onEntreno={onEmpezar}'])
    assert.ok(hoy.includes(t), t)
  assert.match(panel, /const acciones = \{actividad: onActividad, comida: onComidas, agua: onAgua, sueno: onSueno, entreno: onEntreno\}/)
})

test('M1: aviso de grabación vive en la raíz y solo lee estado', () => {
  const app = leer('src/App.jsx')
  assert.match(app, /AvisoGrabacion onVolver/)
  const aviso = leer('src/features/actividad/AvisoGrabacion.jsx')
  assert.match(aviso, /sesionesGps/)
  assert.match(aviso, /Grabando/)
  assert.doesNotMatch(app, /motor\.iniciar|iniciarGrabacion/)
})
