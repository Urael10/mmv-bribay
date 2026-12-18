// Interruptor accesible (propuesta 9,5): área tocable 56×44, cápsula visual
// interna, rol switch con aria-checked. El texto lo pone quien lo usa.
export default function Interruptor({activado, onCambio, etiqueta}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!!activado}
      aria-label={etiqueta}
      className="p95-switch"
      onClick={() => onCambio(!activado)}
    />
  )
}
