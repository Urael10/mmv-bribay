// Limpiar Hoy (v3): resumen de la fila plegada de Preparación. Función pura.
// Sin «/100»: la lectura del día ya lleva ese formato y serían dos puntajes
// distintos con la misma pinta. Los avisos se cuentan en texto, no solo color.
// Etiqueta corta por código de calcPrep (etiqueta.c: 'up' | '' | 'down');
// un código desconocido usa el texto real de la etiqueta, nunca un default
// optimista. Severidad por nivel real: etiqueta 'down' (puntaje <50) o un
// aviso grave (dolor/articulación/agudo/lesión). Hoy recomendacion() solo
// genera el aviso de dolor muscular con dolor ≥4; no hay aviso articular
// generado, el patrón cubre ese texto si aparece.
const GRAVE = /dolor|articul|agudo|lesi/i
const CORTA = {up: 'Listo para entrenar', '': 'Entrená normal', down: 'Priorizá la recuperación'}
export function resumenPrep(r) {
  if (!r?.ok) return ''
  const avisos = r.recomendacion?.avisos || [],
    grave = avisos.find(a => GRAVE.test(String(a))),
    severo = r.etiqueta?.c === 'down' || !!grave,
    base = `${r.puntaje} · ${CORTA[r.etiqueta?.c] ?? r.etiqueta?.t ?? 'Sin etiqueta'}`
  if (severo && grave) return `${base} · ${/articul/i.test(grave) ? 'Dolor articular: no cargues fuerte' : 'Dolor alto: no cargues fuerte'}`
  return avisos.length ? `${base} · ${avisos.length} aviso${avisos.length > 1 ? 's' : ''}` : base
}

// Sueño cargado como texto con coma decimal («7,5») cuenta como cargado.
export const faltaSueno = h => !(+String(h?.sueno ?? '').replace(',', '.') > 0)
