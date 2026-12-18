import type {CapacitorConfig} from '@capacitor/cli'

// MMV · contenedor Android (Capacitor). Es la misma app web (carpeta dist): Capacitor solo la empaqueta en un APK.
//
// OJO, dos valores no se cambian una vez instalado el primer APK:
//  · appId: Android lo toma como identidad de la app; con otro valor es OTRA app y la anterior queda con sus datos.
//  · server.androidScheme: define el origen del WebView (https://localhost). Con otro esquema cambia el origen
//    y Dexie/IndexedDB y localStorage quedan inaccesibles (se verían vacíos).
const config: CapacitorConfig = {
  appId: 'online.bribayfitness.mmv',
  appName: 'Mi Mejor Versión',
  webDir: 'dist',
  // Mismo color que --bg (tokens.css) y theme-color de index.html: evita el destello blanco antes del primer dibujo.
  backgroundColor: '#050807',
  server: {androidScheme: 'https'},
  // Motor GPS: sin puente heredado. La fuente es el registro nativo paginado y el callback es solo aviso,
  // así que el corte de callbacks en segundo plano no debería importar (se verifica en el paso 0b de campo).
  android: {useLegacyBridge: false},
  plugins: {
    SystemBars: {
      // La app ya usa viewport-fit=cover y env(safe-area-inset-*): con «native» el WebView respeta esas medidas.
      insetsHandling: 'native',
      initialViewportFitValueHint: 'cover',
      // La app es siempre oscura: íconos claros en la barra de estado y la de navegación (aunque el teléfono esté en modo claro).
      style: 'DARK'
    },
    // Recordatorios (Entrega 41): silueta de un solo color en la barra de estado (res/drawable/ic_stat_mmv.xml) y el
    // celeste de la app (--ac) para el acento de la notificación.
    LocalNotifications: {
      smallIcon: 'ic_stat_mmv',
      iconColor: '#C8F04E'
    }
  }
}

export default config
