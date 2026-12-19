import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  TIPOS_GPS,
  calcularMotorGps,
  estadoSenalGps,
  clasificarCortes,
  tablaEstadoMotor
} from '../src/domain/motorGps.js'

// Trazas sintéticas: puntos sobre un meridiano, `m` metros al norte del origen, t en segundos.
const LAT0 = -34.8
const LON0 = -56.0
const GRADO_M = 111195.08 // metros por grado de latitud (R = 6371008.8)
const pt = (m, tSeg, accuracy = 4) => ({
  id: Math.round(tSeg * 1000) + 1,
  lat: LAT0 + m / GRADO_M,
  lon: LON0,
  time: tSeg * 1000,
  accuracy
})
// Avance recto a velocidad constante: de `desdeM` a `hastaM` entre t0 y t1, un punto por segundo.
const tramo = (desdeM, hastaM, t0, t1, accuracy = 4) => {
  const puntos = []
  for (let t = t0; t <= t1; t++) {
    const m = desdeM + ((hastaM - desdeM) * (t - t0)) / Math.max(1, t1 - t0)
    puntos.push(pt(m, t, accuracy))
  }
  return puntos
}
const cerca = (valor, esperado, tolerancia, mensaje) =>
  assert.ok(
    Math.abs(valor - esperado) <= tolerancia,
    `${mensaje}: ${valor} vs ${esperado} ±${tolerancia}`
  )

test('tabla por tipo: valores fijados y bicicleta sin pasos ni calibración', () => {
  assert.deepEqual(
    [TIPOS_GPS.caminata.velMax, TIPOS_GPS.caminata.TmaxSeg, TIPOS_GPS.caminata.umbralAnclaM, TIPOS_GPS.caminata.maxAccuracyM],
    [12, 10, 5, 25]
  )
  assert.deepEqual(
    [TIPOS_GPS.bicicleta.velMax, TIPOS_GPS.bicicleta.TmaxSeg, TIPOS_GPS.bicicleta.umbralAnclaM, TIPOS_GPS.bicicleta.maxAccuracyM],
    [25, 10, 8, 30]
  )
  assert.equal(TIPOS_GPS.caminata.metrica, 'ritmo')
  assert.equal(TIPOS_GPS.bicicleta.metrica, 'velocidad')
  assert.equal(TIPOS_GPS.caminata.pasos, true)
  assert.equal(TIPOS_GPS.bicicleta.pasos, false)
  assert.equal(TIPOS_GPS.caminata.calibracion, true)
  assert.equal(TIPOS_GPS.bicicleta.calibracion, false)
  for (const cfg of Object.values(TIPOS_GPS)) {
    assert.ok(cfg.velMinMovimiento > 0)
    assert.ok(cfg.autoPausa.despuesSeg > 0)
  }
})

test('bicicleta sostenida a 50 km/h se mide (no da 0) y suma 0 pasos', () => {
  const v = 50 / 3.6 // 13,89 m/s: sobre el velMax de caminata, bajo el de bicicleta
  const puntos = tramo(0, v * 120, 0, 120)
  const r = calcularMotorGps(puntos, 'bicicleta')
  cerca(r.distanciaMedidaM, v * 120, v * 120 * 0.02, 'distancia bici 50 km/h')
  assert.equal(r.distanciaEstimadaM, 0)
  assert.equal(r.pasos, 0)
  assert.equal(r.ritmoSegKm, null)
  cerca(r.velocidadMediaKmh, 50, 1, 'velocidad media')
  assert.equal(r.metricaPrincipal.tipo, 'velocidad')
  cerca(r.tiempoMovimientoSeg, 120, 2, 'tiempo en movimiento')
})

test('caminata recta de 1 km a 1,4 m/s: error de distancia ≤ 2 %', () => {
  // Con latitude/longitude (formato del plugin) y un vaivén lateral chico de ruido.
  const puntos = []
  const dur = Math.round(1000 / 1.4)
  for (let t = 0; t <= dur; t++) {
    puntos.push({
      id: t + 1,
      latitude: LAT0 + (1.4 * t) / GRADO_M,
      longitude: LON0 + (2 * Math.sin(t / 15)) / (GRADO_M * Math.cos((LAT0 * Math.PI) / 180)),
      time: t * 1000,
      accuracy: 4,
      altitude: 30
    })
  }
  const r = calcularMotorGps(puntos, 'caminata')
  cerca(r.distanciaMedidaM, 1000, 20, 'distancia caminata 1 km')
  assert.equal(r.distanciaEstimadaM, 0)
  assert.equal(r.velocidadMediaKmh, null)
  cerca(r.ritmoSegKm, 1000 / 1.4, 20, 'ritmo seg/km')
  assert.equal(r.metricaPrincipal.unidad, 'seg/km')
  assert.equal(r.segs.length, 1)
  assert.equal(r.segs[0][0].alt, 30)
  assert.equal(r.sinSenalConfiable, false)
  cerca(r.precisionMediaM, 4, 0.01, 'precisión media')
})

test('ruido parado 10 min no acumula distancia', () => {
  const puntos = []
  for (let t = 0; t <= 600; t++) {
    // Vaivén determinista dentro de ±2 m del origen, precisión ±4 m.
    const m = 2 * Math.sin(t * 1.7) + 1.2 * Math.cos(t * 0.9)
    puntos.push(pt(m, t, 4))
  }
  const r = calcularMotorGps(puntos, 'caminata')
  assert.ok(r.distanciaMedidaM <= 30, `distancia parado: ${r.distanciaMedidaM}`)
  assert.equal(r.tiempoMovimientoSeg, 0)
  assert.equal(r.ritmoSegKm, null)
})

test('hueco quieto de 943 s: ni medida ni estimada, hueco diagnosticado', () => {
  const puntos = [
    ...tramo(0, 140, 0, 100), // camina 140 m
    ...tramo(140, 140, 100 + 943, 100 + 943), // retoma en el mismo lugar
    ...tramo(141.4, 280, 100 + 943 + 1, 100 + 943 + 100)
  ]
  const r = calcularMotorGps(puntos, 'caminata')
  cerca(r.distanciaMedidaM, 280, 10, 'medida sin el hueco')
  assert.equal(r.distanciaEstimadaM, 0)
  const hueco = r.huecos.find(h => h.motivo === 'sin-senal')
  assert.ok(hueco, 'debe registrar el hueco')
  assert.equal(hueco.duracionSeg, 943)
  assert.equal(hueco.inicio, 100000)
  assert.equal(hueco.fin, (100 + 943) * 1000)
  assert.equal(r.segs.length, 2)
  cerca(r.tiempoMovimientoSeg, 200, 5, 'movimiento sin el hueco quieto')
})

test('hueco de 60 s caminando: medida 0 en el hueco y estimada ≈ real, rotulada aparte', () => {
  const puntos = [
    ...tramo(0, 140, 0, 100),
    // 60 s sin puntos: avanza 84 m (1,4 m/s) que solo pueden ser estimada.
    ...tramo(224, 364, 160, 260)
  ]
  const r = calcularMotorGps(puntos, 'caminata')
  cerca(r.distanciaMedidaM, 280, 10, 'medida sin el hueco')
  cerca(r.distanciaEstimadaM, 84, 8.4, 'estimada del hueco de 60 s')
  const hueco = r.huecos.find(h => h.motivo === 'sin-senal')
  assert.equal(hueco.duracionSeg, 60)
})

test('hueco mayor a 120 s con desplazamiento: ni medida ni estimada', () => {
  const puntos = [...tramo(0, 140, 0, 100), ...tramo(1040, 1180, 1000, 1100)]
  const r = calcularMotorGps(puntos, 'caminata')
  cerca(r.distanciaMedidaM, 280, 10, 'medida')
  assert.equal(r.distanciaEstimadaM, 0)
})

test('moverse en pausa suma 0 y el primer punto post-pausa es ancla nueva', () => {
  const puntos = [
    ...tramo(0, 140, 0, 100),
    ...tramo(145, 640, 101, 200), // en pausa se desplaza 500 m: no cuenta
    ...tramo(641.4, 780, 201, 300)
  ]
  const r = calcularMotorGps(puntos, 'caminata', {
    pausas: [{inicioMs: 100500, finMs: 200500}],
    inicioMs: 0,
    finMs: 300000
  })
  cerca(r.distanciaMedidaM, 280, 10, 'medida sin el desplazamiento en pausa')
  assert.equal(r.distanciaEstimadaM, 0)
  cerca(r.tiempoPausaSeg, 100, 0.01, 'tiempo de pausa')
  cerca(r.tiempoTotalSeg, 200, 0.01, 'tiempo total = fin − inicio − pausas')
  assert.ok(r.huecos.some(h => h.motivo === 'pausa' && h.duracionSeg === 100))
  assert.equal(r.segs.length, 2)
  assert.ok(r.conteos.descartados.pausa > 0)
})

test('outlier aislado de 500 m no tiene efecto', () => {
  const puntos = tramo(0, 280, 0, 200)
  puntos.splice(101, 0, pt(140 + 500, 100.5)) // un solo punto corrido 500 m
  const r = calcularMotorGps(puntos, 'caminata')
  cerca(r.distanciaMedidaM, 280, 10, 'medida con outlier aislado')
  assert.equal(r.conteos.descartados.salto, 1)
  assert.equal(r.segs.length, 1)
  assert.equal(r.huecos.length, 0)
})

test('salto sostenido: 3 coherentes re-anclan sin contar el salto', () => {
  const puntos = [
    ...tramo(0, 140, 0, 100),
    // La traza reaparece 500 m más adelante y sigue caminando desde ahí.
    ...tramo(640, 780, 101, 200)
  ]
  const r = calcularMotorGps(puntos, 'caminata')
  cerca(r.distanciaMedidaM, 280, 12, 'medida sin contar el salto de 500 m')
  assert.ok(r.huecos.some(h => h.motivo === 'reancla-salto'))
  assert.equal(r.segs.length, 2)
})

test('desfase de reloj clasifica los bordes de pausa', () => {
  // Reloj de sesión 90 s adelantado respecto del time de los puntos.
  const desfaseMs = 90000
  const puntos = [
    ...tramo(0, 140, 0, 100),
    ...tramo(145, 640, 101, 200), // desplazamiento en pausa
    ...tramo(641.4, 780, 201, 300)
  ]
  const r = calcularMotorGps(puntos, 'caminata', {
    desfaseMs,
    pausas: [{inicioMs: 100500 + desfaseMs, finMs: 200500 + desfaseMs}],
    inicioMs: desfaseMs,
    finMs: 300000 + desfaseMs
  })
  cerca(r.distanciaMedidaM, 280, 10, 'medida con desfase')
  cerca(r.tiempoTotalSeg, 200, 0.01, 'tiempo total con desfase')
  const huecoPausa = r.huecos.find(h => h.motivo === 'pausa')
  assert.equal(huecoPausa.inicio, 100500) // en la base de time de los puntos
  assert.equal(huecoPausa.fin, 200500)
})

test('precisión mala: traza cruda conservada, conteos y sin señal confiable', () => {
  const puntos = tramo(0, 140, 0, 100, 80) // accuracy 80 > maxAccuracyM caminata
  const r = calcularMotorGps(puntos, 'caminata')
  assert.equal(r.distanciaMedidaM, 0)
  assert.equal(r.sinSenalConfiable, true)
  assert.equal(r.trazaCruda.length, puntos.length)
  assert.equal(r.conteos.descartados.precision, puntos.length)
  assert.equal(r.conteos.usados, 0)
  cerca(r.precisionMediaM, 80, 0.01, 'precisión media de la traza cruda')
})

test('estadoSenalGps: umbrales, edad y sin accuracy', () => {
  assert.equal(estadoSenalGps({precision: 10, edadSeg: 0}).estado, 'buena')
  assert.equal(estadoSenalGps({precision: 10.1, edadSeg: 0}).estado, 'debil')
  assert.equal(estadoSenalGps({precision: 25, edadSeg: 15}).estado, 'debil')
  assert.equal(estadoSenalGps({precision: 25.1, edadSeg: 0}).estado, 'buscando')
  assert.equal(estadoSenalGps({precision: 4, edadSeg: 15.1}).estado, 'buscando')
  const sinAccuracy = estadoSenalGps({precision: null, edadSeg: 0})
  assert.equal(sinAccuracy.estado, 'buscando')
  assert.match(sinAccuracy.texto, /±\? m/)
  assert.match(estadoSenalGps({precision: 4, edadSeg: 2}).texto, /±4 m · señal buena/)
})

test('clasificarCortes: plan B solo con 2 o más cortes no provocados', () => {
  const uno = clasificarCortes([{cortes: [{motivo: 'proceso-muerto'}]}])
  assert.equal(uno.cortesNoProvocados, 1)
  assert.equal(uno.planB, false)

  const dos = clasificarCortes([
    {cortes: [{motivo: 'proceso-muerto'}]},
    {cortes: [{motivo: 'permiso-revocado'}, {provocado: true, motivo: 'fin'}]}
  ])
  assert.equal(dos.cortesNoProvocados, 2)
  assert.equal(dos.cortesProvocados, 1)
  assert.equal(dos.planB, true)

  const provocados = clasificarCortes([
    {cortes: [{provocado: true}, {motivo: 'pausa'}, {motivo: 'manual'}]}
  ])
  assert.equal(provocados.cortesNoProvocados, 0)
  assert.equal(provocados.planB, false)

  const sinRastro = clasificarCortes([{cortes: [{sinRastro: true}]}])
  assert.equal(sinRastro.cortesSinRastro, 1)
  assert.equal(sinRastro.planB, false) // un solo corte no alcanza, aunque sea sin rastro
})

test('tablaEstadoMotor: filas paso0, paso0b, motor y campo', () => {
  const filas = tablaEstadoMotor()
  assert.deepEqual(filas.map(f => f.id), ['paso0', 'paso0b', 'motor', 'campo'])
  for (const f of filas) {
    assert.ok(f.etapa.length > 0)
    assert.ok(f.estado.length > 0)
    assert.ok(f.detalle.length > 0)
  }
  assert.equal(tablaEstadoMotor({campo: 'en-curso'})[3].estado, 'en-curso')
})
