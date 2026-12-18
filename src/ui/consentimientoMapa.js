// Consentimiento del mapa OSM sincronizado (corrección Gemini B): una sola
// fuente en localStorage (mv_mapa_osm, fuera del backup). Al cambiar avisa
// en la misma pestaña (storage solo avisa a las otras), así Ajustes y
// cualquier RutaVisual montada se reflejan sin remontar.
import {CLAVE_MAPA} from '../domain/mapa'

export const EVENTO_MAPA = 'mv-mapa-osm'
export const leerMapaPermitido = () => {
  try { return localStorage.getItem('mv_' + CLAVE_MAPA) === '1' } catch { return false }
}
export const guardarMapaPermitido = permitido => {
  try { localStorage.setItem('mv_' + CLAVE_MAPA, permitido ? '1' : '0') } catch {}
  try { window.dispatchEvent(new CustomEvent(EVENTO_MAPA, {detail: {permitido: !!permitido}})) } catch {}
}
// Escucha cambios propios (misma pestaña) y de otras pestañas (storage).
export const escucharMapaPermitido = alCambiar => {
  const propio = () => alCambiar(leerMapaPermitido())
  const storage = e => { if (!e.key || e.key === 'mv_' + CLAVE_MAPA) propio() }
  window.addEventListener(EVENTO_MAPA, propio)
  window.addEventListener('storage', storage)
  return () => { window.removeEventListener(EVENTO_MAPA, propio); window.removeEventListener('storage', storage) }
}
