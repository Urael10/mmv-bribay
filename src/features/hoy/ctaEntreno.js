// Limpiar Hoy (v3): qué CTA de entreno muestra Hoy. Función pura.
// El botón grande solo existe con sesión en curso («Continuar»); los videos
// sin marcar nunca lo activan, solo avisan. La foto de la pizarra va siempre.
export function ctaEntreno({enCurso, videosSinMarcar} = {}) {
  return {
    grande: !!enCurso,
    avisoSesion: !!enCurso,
    avisoVideos: !!videosSinMarcar,
    foto: true
  }
}
