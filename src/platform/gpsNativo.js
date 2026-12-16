// MMV · GPS nativo: adaptador fino al plugin de ubicación en segundo plano del APK.
// Solo src/platform conoce el plugin. El registro nativo (locationLog) es la fuente de
// verdad de los puntos; el callback en vivo es solo un aviso para refrescar.
import {BackgroundGeolocation} from '@capgo/background-geolocation'
import {esNativo} from './plataforma.js'

// Parámetros fijados por la auditoría del informe sesión 1:
// backgroundMessage es lo que garantiza el servicio en primer plano en segundo plano;
// locationLog guarda cada punto del lado nativo (fuente de verdad);
// stale/networkFallback apagados para no meter puntos viejos ni de red (error hasta 300 m).
export const OPCIONES_GPS_NATIVO = {
  backgroundTitle: 'Mi Mejor Versión',
  backgroundMessage: 'Registrando tu actividad con GPS. Tocá para volver a MMV.',
  requestPermissions: true,
  stale: false,
  distanceFilter: 0,
  locationLog: true,
  networkFallback: false
}

// «Service already started» no es un fallo: el servicio ya corre (doble inicio o
// servicio adoptado tras recrearse la WebView). Se normaliza acá para que ningún
// consumidor dependa del texto crudo del plugin.
export function esYaIniciado(e) {
  const texto = `${e?.code ?? ''} ${e?.message ?? e ?? ''}`.toLowerCase()
  return /already[ _-]?(started|running)|service[ _-]?already|ya[ _-]?(iniciado|en marcha)/.test(texto)
}

export function crearGpsNativo(plugin = BackgroundGeolocation, nativo = esNativo) {
  const leerPagina = async (afterId = 0, limit = 1000) => {
    const lim = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 1000
    const {entries} = await plugin.getLocationLog({afterId, limit: lim})
    const entradas = Array.isArray(entries) ? entries : []
    const ids = entradas.map(e => e?.id).filter(Number.isFinite)
    return {
      entradas,
      afterId,
      ultimoId: ids.length ? Math.max(...ids) : afterId,
      hayMas: entradas.length >= lim
    }
  }
  return {
    disponible: () => {
      try {
        return nativo() === true
      } catch {
        return false
      }
    },
    // Devuelve {ok:true, yaIniciado} sin exponer el error crudo de «ya iniciado».
    // Cualquier otro error (permiso, GPS apagado) se relanza tal cual.
    // El callback es solo un aviso; los puntos se leen del registro nativo.
    async iniciar(alAvisar) {
      try {
        await plugin.start({...OPCIONES_GPS_NATIVO}, (ubicacion, error) => {
          if (error) alAvisar?.({error: String(error?.message || error)})
          else alAvisar?.({ubicacion})
        })
        return {ok: true, yaIniciado: false}
      } catch (e) {
        if (esYaIniciado(e)) return {ok: true, yaIniciado: true}
        throw e
      }
    },
    async detener() {
      await plugin.stop()
    },
    // Una página del registro desde afterId (exclusivo). `hayMas` indica que la
    // página vino llena y puede quedar otra; el consumidor avanza por ultimoId.
    leerPagina,
    // Lee todo el registro desde afterId, paginando (el límite por defecto es 1000 puntos).
    async leerRegistro(afterId = 0) {
      const entradas = []
      let desde = afterId
      for (;;) {
        const pagina = await leerPagina(desde, 1000)
        if (!pagina.entradas.length) break
        entradas.push(...pagina.entradas)
        if (pagina.ultimoId <= desde) break // defensivo: sin avance no se sigue
        desde = pagina.ultimoId
        if (!pagina.hayMas) break
      }
      return entradas
    },
    async borrarRegistro(upToId) {
      await plugin.clearLocationLog(upToId == null ? {} : {upToId})
    }
  }
}

export const gpsNativo = crearGpsNativo()
