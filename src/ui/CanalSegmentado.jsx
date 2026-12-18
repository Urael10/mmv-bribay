// Canal segmentado «Instrumento»: cada segmento es una unidad real
// (vaso, serie, mil pasos, media hora). Pista --pista, hecho lima.
export default function CanalSegmentado({ total, hechos, etiqueta, decorativo, parcial = 0, metaEn }) {
  const t = Math.max(0, Math.round(total) || 0)
  const h = Math.min(t, Math.max(0, Math.round(hechos) || 0))
  // Propuesta 9,5: segmento parcial (78 = 15 llenos + 60 % del 16.º) y marca
  // de meta en el borde del segmento 17 (85). Opcional: sin props, como antes.
  const p = Math.max(0, Math.min(100, Math.round(parcial) || 0))
  const segmentos = Array.from({ length: t }, (_, i) => (
    <i
      key={i}
      aria-hidden="true"
      className={
        (i < h ? 'on' : i === h && p > 0 ? 'parcial' : '') +
        (metaEn && i === metaEn - 1 ? ' meta' : '')
      }
      style={i === h && p > 0 ? {'--parcial': p + '%'} : undefined}
    />
  ))
  // Dentro de un botón (filas de Hoy) el canal es solo dibujo: un progressbar
  // anidado en un button es ARIA inválido y el botón ya dice nombre y valor.
  const clase = 'canal' + (p > 0 || metaEn ? ' p95-canal-parcial' : '')
  if (decorativo) return <span className={clase} aria-hidden="true">{segmentos}</span>
  return (
    <div className={clase} role="progressbar" aria-label={etiqueta}
      aria-valuemin={0} aria-valuemax={t} aria-valuenow={h}>
      {segmentos}
    </div>
  )
}
