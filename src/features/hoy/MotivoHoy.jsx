import {motivoYSeguimiento} from '../../domain/motivo'
import {hoy} from '../../data/db'
import Icono from '../../ui/Icono'

// Rediseño 2026-12-19: primer bloque de Hoy. Un solo motivo para abrir hoy
// (rutina, racha, hito, check-in) y el seguimiento personalizado visible:
// semana contra la anterior, racha con perdón, próximo hito. Todo sale de
// las sesiones guardadas en el teléfono; el coach todavía no lo ve y se dice.
export default function MotivoHoy({sesiones, checkinHecho, enCurso, rutinaBribay, reservaHoy = null, vinculadoBribay = false, onAccion}) {
  const r = motivoYSeguimiento({sesiones, hoy: hoy(), checkinHecho, enCurso, rutinaBribay, reservaHoy, vinculadoBribay})
  const {motivo, seguimiento} = r
  return (
    <section className="motivo" aria-label="Tu motivo de hoy y tu seguimiento">
      <span className="motivo-k">{motivo.kicker}</span>
      <h2 className="motivo-t">{motivo.titulo}</h2>
      <p className="motivo-d">{motivo.detalle}</p>
      {/* Con sesión en curso el CTA grande es el slot de abajo (Continuar):
          acá no se duplica la acción principal. */}
      {!enCurso && (
        <button type="button" className="pri motivo-cta" onClick={() => onAccion(motivo.accion)}>
          {motivo.cta}
        </button>
      )}
      <div className="segui">
        <span className="motivo-k">Tu seguimiento</span>
        <ul className="segui-lista">
          {seguimiento.map(s => (
            <li key={s.titulo}>
              <b>{s.titulo}</b>
              <span>{s.detalle}</span>
            </li>
          ))}
        </ul>
        <p className="segui-nota">
          <Icono n="candado" tam={16} className="en-texto" /> Esto lo ves solo vos: queda en tu
          teléfono. Tu coach todavía no ve tu seguimiento; cuando se active compartir, vos
          elegís qué se comparte y podés cortarlo.
        </p>
      </div>
    </section>
  )
}
