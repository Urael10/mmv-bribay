// MMV · GPS nativo (paso 0): adaptador fino al plugin de ubicación en segundo plano del APK.
// Solo src/platform conoce el plugin. La prueba del paso 0 verifica que el registro nativo
// sigue grabando con la pantalla apagada en el teléfono real antes de rehacer el motor.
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

export function crearGpsNativo(plugin = BackgroundGeolocation, nativo = esNativo) {
  return {
    disponible: () => {
      try {
        return nativo() === true
      } catch {
        return false
      }
    },
    // El callback es solo un aviso; los puntos se leen del registro nativo.
    async iniciar(alAvisar) {
      await plugin.start({...OPCIONES_GPS_NATIVO}, (ubicacion, error) => {
        if (error) alAvisar?.({error: String(error?.message || error)})
        else alAvisar?.({ubicacion})
      })
    },
    async detener() {
      await plugin.stop()
    },
    // Lee todo el registro desde afterId, paginando (el límite por defecto es 1000 puntos).
    async leerRegistro(afterId = 0) {
      const entradas = []
      let desde = afterId
      for (;;) {
        const {entries} = await plugin.getLocationLog({afterId: desde, limit: 1000})
        if (!entries?.length) break
        entradas.push(...entries)
        desde = entries[entries.length - 1].id
        if (entries.length < 1000) break
      }
      return entradas
    },
    async borrarRegistro(upToId) {
      await plugin.clearLocationLog(upToId == null ? {} : {upToId})
    }
  }
}

export const gpsNativo = crearGpsNativo()
