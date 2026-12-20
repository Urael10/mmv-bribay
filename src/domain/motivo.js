// Motivo diario y seguimiento personalizado (rediseño 2026-12-19).
// Lógica pura: solo datos que MMV ya tiene (sesiones guardadas, check-in,
// sesión en curso). Nada se inventa: sin sesiones, el motivo es empezar y
// el seguimiento dice que todavía no hay historia.
import {lunes, sumaDias} from './stats.js'

const HITOS = [5, 10, 25, 50, 75, 100, 150, 200, 300, 400, 500]

const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)

/**
 * @param {{sesiones?:Array<{fecha:string}>, hoy:string, checkinHecho?:boolean,
 *          enCurso?:boolean, rutinaBribay?:boolean}} e
 * @returns {{motivo:{kicker:string,titulo:string,detalle:string,cta:string,accion:string},
 *            seguimiento:Array<{titulo:string,detalle:string}>,
 *            semana:number, semanaAnterior:number, total:number,
 *            rachaSemanas:number, proximoHito:number|null, faltanParaHito:number|null,
 *            diasDesdeUltimo:number|null}}
 */
export function motivoYSeguimiento({sesiones = [], hoy, checkinHecho, enCurso = false, rutinaBribay = false, reservaHoy = null, vinculadoBribay = false} = {}) {
  const fechas = [...new Set(sesiones.map(s => s?.fecha).filter(f => f && f <= hoy))].sort()
  const total = sesiones.filter(s => s?.fecha && s.fecha <= hoy).length
  const lun = lunes(hoy)
  const enSemana = desde => fechas.filter(f => f >= desde && f <= sumaDias(desde, 6)).length
  const semana = enSemana(lun)
  const semanaAnterior = enSemana(sumaDias(lun, -7))
  const entrenoHoy = fechas.includes(hoy)
  const ultimo = fechas[fechas.length - 1] || null
  const diasDesdeUltimo = ultimo ? diasEntre(ultimo, hoy) : null

  // Racha de semanas con 2+ entrenos. La semana en curso no corta la racha
  // si todavía no llegó a 2: se cuenta desde la anterior (perdón incorporado,
  // sin castigo por un día flojo).
  let rachaSemanas = 0
  let cursor = semana >= 2 ? lun : sumaDias(lun, -7)
  while (enSemana(cursor) >= 2) {
    rachaSemanas++
    cursor = sumaDias(cursor, -7)
    if (rachaSemanas > 104) break
  }

  const proximoHito = HITOS.find(h => total < h) ?? null
  const faltanParaHito = proximoHito === null ? null : proximoHito - total

  let motivo
  if (enCurso) {
    motivo = {
      kicker: 'Tu motivo de hoy',
      titulo: 'Tenés un entreno en curso',
      detalle: 'Quedó guardado en tu teléfono. Seguí donde ibas, sin perder nada.',
      cta: 'Continuar entreno',
      accion: 'entreno'
    }
  } else if (reservaHoy) {
    // El motivo conoce la reserva: el día de clase es el motivo más fuerte.
    motivo = {
      kicker: 'Tu motivo de hoy',
      titulo: `Tenés turno hoy ${reservaHoy.hora}`,
      detalle: `${reservaHoy.clase}, reservado y confirmado por Bribay. Llegá unos minutos antes.`,
      cta: rutinaBribay ? 'Ver la rutina de hoy' : 'Preparar mi entreno',
      accion: 'entreno'
    }
  } else if (vinculadoBribay && !entrenoHoy) {
    motivo = {
      kicker: 'Tu motivo de hoy',
      titulo: 'Reservá tu turno de hoy',
      detalle: 'Todavía no tenés turno reservado. Elegí horario arriba: el cupo es el real del gimnasio.',
      cta: 'Reservar mi turno',
      accion: 'turnos'
    }
  } else if (!total) {
    motivo = {
      kicker: 'Tu motivo de hoy',
      titulo: rutinaBribay ? 'Hoy hay rutina en Bribay' : 'Tu primer entreno empieza acá',
      detalle: rutinaBribay
        ? 'La rutina del gimnasio ya está en la app: empezala con un toque.'
        : 'Foto de la pizarra o sesión manual: en un minuto estás entrenando.',
      cta: rutinaBribay ? 'Ver la rutina de hoy' : 'Empezar mi primer entreno',
      accion: 'entreno'
    }
  } else if (!entrenoHoy && diasDesdeUltimo >= 3) {
    motivo = {
      kicker: 'Tu motivo de hoy',
      titulo: `Volvé hoy, a tu ritmo`,
      detalle: `Tu último entreno fue hace ${diasDesdeUltimo} días. Uno corto alcanza para retomar${rachaSemanas ? ` y cuidar tu racha de ${rachaSemanas} ${rachaSemanas === 1 ? 'semana' : 'semanas'}` : ''}.`,
      cta: rutinaBribay ? 'Ver la rutina de hoy' : 'Entrenar hoy',
      accion: 'entreno'
    }
  } else if (!entrenoHoy) {
    motivo = {
      kicker: 'Tu motivo de hoy',
      titulo: rutinaBribay ? 'Hoy hay rutina en Bribay' : 'Hoy toca entrenar',
      detalle:
        semana === 0
          ? 'Primer entreno de la semana: el que abre la racha.'
          : `Llevás ${semana} ${semana === 1 ? 'entreno' : 'entrenos'} esta semana${semanaAnterior ? ` (la pasada fueron ${semanaAnterior})` : ''}. Uno más y la semana queda redonda.`,
      cta: rutinaBribay ? 'Ver la rutina de hoy' : 'Entrenar hoy',
      accion: 'entreno'
    }
  } else if (checkinHecho === false) {
    motivo = {
      kicker: 'Tu motivo de hoy',
      titulo: 'Entreno hecho. Falta tu check-in',
      detalle: '20 segundos: energía, ánimo y dolor. Con eso tu preparación de mañana se calcula mejor.',
      cta: 'Hacer el check-in',
      accion: 'checkin'
    }
  } else {
    motivo = {
      kicker: 'Tu motivo de hoy',
      titulo: 'Día cumplido',
      detalle:
        faltanParaHito !== null && faltanParaHito <= 3
          ? `Estás a ${faltanParaHito} ${faltanParaHito === 1 ? 'entreno' : 'entrenos'} de tus ${proximoHito} sesiones. Mañana se sigue.`
          : 'Entrenaste y registraste tu día. Si comés algo más, foto del plato y listo.',
      cta: 'Registrar comida',
      accion: 'comidas'
    }
  }

  const seguimiento = []
  if (!total) {
    seguimiento.push({
      titulo: 'Todavía sin historia',
      detalle: 'Cuando guardes tu primer entreno, acá vas a ver tu semana, tu racha y tu próximo hito.'
    })
  } else {
    seguimiento.push({
      titulo: `Esta semana: ${semana} ${semana === 1 ? 'entreno' : 'entrenos'}`,
      detalle:
        semanaAnterior === 0
          ? 'La semana pasada no registraste entrenos.'
          : semana > semanaAnterior
            ? `Vas arriba de la semana pasada (${semanaAnterior}).`
            : semana === semanaAnterior
              ? `Igual que la semana pasada (${semanaAnterior}).`
              : `La semana pasada fueron ${semanaAnterior}: todavía hay días para alcanzarla.`
    })
    if (rachaSemanas > 0)
      seguimiento.push({
        titulo: `Racha: ${rachaSemanas} ${rachaSemanas === 1 ? 'semana' : 'semanas'} con 2+ entrenos`,
        detalle: 'Una semana floja no la borra de golpe: la racha se cuida, no se castiga.'
      })
    if (proximoHito !== null)
      seguimiento.push({
        titulo: `Próximo hito: ${proximoHito} sesiones`,
        detalle: `Llevás ${total}. Te ${faltanParaHito === 1 ? 'falta 1 entreno' : `faltan ${faltanParaHito} entrenos`}.`
      })
    if (ultimo && !entrenoHoy)
      seguimiento.push({
        titulo: diasDesdeUltimo === 1 ? 'Último entreno: ayer' : `Último entreno: hace ${diasDesdeUltimo} días`,
        detalle: 'Tu próximo paso personal es el de arriba: un entreno hoy, del tamaño que puedas.'
      })
  }

  return {
    motivo,
    seguimiento,
    semana,
    semanaAnterior,
    total,
    rachaSemanas,
    proximoHito,
    faltanParaHito,
    diasDesdeUltimo
  }
}
