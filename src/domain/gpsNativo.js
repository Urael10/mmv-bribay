// MMV · resumen del registro GPS nativo (paso 0). Puro: sin plugin ni reloj propio.
// La duración y los huecos salen del `time` de cada punto, nunca de la hora de llegada.
export function resumirRegistroGps(entradas = []) {
  const puntos = (Array.isArray(entradas) ? entradas : [])
    .filter(e => e && Number.isFinite(e.id) && Number.isFinite(e.time))
    .sort((a, b) => a.id - b.id)
  if (!puntos.length) {
    return {puntos: 0, primerId: null, ultimoId: null, duracionSeg: 0, huecoMaxSeg: 0, precisionMediaM: null, precisionMaxM: null}
  }
  let huecoMaxSeg = 0
  for (let i = 1; i < puntos.length; i++) {
    const hueco = (puntos[i].time - puntos[i - 1].time) / 1000
    if (hueco > huecoMaxSeg) huecoMaxSeg = hueco
  }
  const precisiones = puntos.map(p => p.accuracy).filter(v => Number.isFinite(v) && v > 0)
  return {
    puntos: puntos.length,
    primerId: puntos[0].id,
    ultimoId: puntos[puntos.length - 1].id,
    duracionSeg: Math.max(0, (puntos[puntos.length - 1].time - puntos[0].time) / 1000),
    huecoMaxSeg,
    precisionMediaM: precisiones.length ? precisiones.reduce((a, b) => a + b, 0) / precisiones.length : null,
    precisionMaxM: precisiones.length ? Math.max(...precisiones) : null
  }
}
