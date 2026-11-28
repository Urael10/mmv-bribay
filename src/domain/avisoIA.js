// Avisos de privacidad antes de cada envío a Gemini (función pura).
// Tipos: 'dia' | 'coach' | 'pizarra' | 'comida' | 'prueba'
// Cada aviso incluye siempre: que se envía a Google (Gemini) con tu clave,
// qué se envía exactamente, y la frase condicional sobre el plan gratuito.

const PLAN_GRATUITO =
  'Si tu clave es del plan gratuito, según los términos de Google pueden usar lo enviado para mejorar sus productos y personas pueden revisarlo.'

export function avisoIA(tipo) {
  switch (tipo) {
    case 'dia':
      return (
        'Se envía a Google (Gemini) con tu clave: los totales numéricos de hoy (sueño, check-in, agua, calorías y macros, tus metas de kcal y proteína, pasos, actividades y entreno) — sin fotos, sin nombres de comidas ni de ejercicios, sin recorridos.' +
        ' ' +
        PLAN_GRATUITO
      )
    case 'coach':
      return (
        'Se envía a Google (Gemini) con tu clave: el resumen numérico de la semana (sesiones, carga, sueño, agua, kcal y proteína con tus metas, pasos y actividades) — sin fotos, sin nombres de ejercicios, sin recorridos ni gasto estimado.' +
        ' ' +
        PLAN_GRATUITO
      )
    case 'pizarra':
      return (
        'Se envía a Google (Gemini) con tu clave: la foto de la pizarra (reducida y sin metadatos de ubicación).' +
        ' ' +
        PLAN_GRATUITO
      )
    case 'comida':
      return (
        'Se envía a Google (Gemini) con tu clave: la foto del plato o de la etiqueta (reducida y sin metadatos de ubicación).' +
        ' ' +
        PLAN_GRATUITO
      )
    case 'prueba':
      return (
        'Se envía a Google (Gemini) con tu clave: solo un mensaje de prueba de texto.' +
        ' ' +
        PLAN_GRATUITO
      )
    default:
      return 'Se envía a Google (Gemini) con tu clave lo que indica esta pantalla. ' + PLAN_GRATUITO
  }
}
