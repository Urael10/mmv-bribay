// Canal segmentado «Instrumento»: cada segmento es una unidad real
// (vaso, serie, mil pasos, media hora). Pista --pista, hecho lima.
export default function CanalSegmentado({ total, hechos, etiqueta }) {
  const t = Math.max(0, Math.round(total) || 0)
  const h = Math.min(t, Math.max(0, Math.round(hechos) || 0))
  return (
    <div className="canal" role="progressbar" aria-label={etiqueta}
      aria-valuemin={0} aria-valuemax={t} aria-valuenow={h}>
      {Array.from({ length: t }, (_, i) => (
        <i key={i} aria-hidden="true" className={i < h ? 'on' : ''} />
      ))}
    </div>
  )
}
