// Canal segmentado «Instrumento»: cada segmento es una unidad real
// (vaso, serie, mil pasos, media hora). Pista --pista, hecho lima.
export default function CanalSegmentado({ total, hechos, etiqueta, decorativo }) {
  const t = Math.max(0, Math.round(total) || 0)
  const h = Math.min(t, Math.max(0, Math.round(hechos) || 0))
  const segmentos = Array.from({ length: t }, (_, i) => (
    <i key={i} aria-hidden="true" className={i < h ? 'on' : ''} />
  ))
  // Dentro de un botón (filas de Hoy) el canal es solo dibujo: un progressbar
  // anidado en un button es ARIA inválido y el botón ya dice nombre y valor.
  if (decorativo) return <span className="canal" aria-hidden="true">{segmentos}</span>
  return (
    <div className="canal" role="progressbar" aria-label={etiqueta}
      aria-valuemin={0} aria-valuemax={t} aria-valuenow={h}>
      {segmentos}
    </div>
  )
}
