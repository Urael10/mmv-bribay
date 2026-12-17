// Canal segmentado «Instrumento» (M0): cada segmento es una unidad real
// (vaso, serie, mil pasos, media hora). Sin uso en pantallas todavía (M1+).
export default function CanalSegmentado({ total, hechos, etiqueta }) {
  const t = Math.max(0, Math.round(total) || 0)
  const h = Math.min(t, Math.max(0, Math.round(hechos) || 0))
  return (
    <div
      role="progressbar"
      aria-label={etiqueta}
      aria-valuemin={0}
      aria-valuemax={t}
      aria-valuenow={h}
      style={{ display: 'flex', gap: 3 }}
    >
      {Array.from({ length: t }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          style={{
            flex: 1,
            height: 10,
            borderRadius: 2,
            background: i < h ? 'var(--ac)' : 'var(--sf-2)',
            border: '1px solid var(--ln)',
          }}
        />
      ))}
    </div>
  )
}
