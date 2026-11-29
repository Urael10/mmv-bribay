import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import {readFileSync, writeFileSync} from 'node:fs'
// Trazabilidad: versión (package.json) + fecha y hora de compilación, visibles en la app y en /version.json
const pkg = JSON.parse(readFileSync('./package.json', 'utf8'))
const info = {version: pkg.version, entrega: pkg.entrega, build: new Date().toISOString()}
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'version-json',
      generateBundle() {
        this.emitFile({type: 'asset', fileName: 'version.json', source: JSON.stringify(info)})
      }
    },
    {
      // Pone la compilación en el nombre de la caché del service worker; así cada despliegue deja un sw.js distinto y el navegador lo actualiza.
      name: 'sw-build',
      apply: 'build',
      closeBundle() {
        const f = 'dist/sw.js'
        writeFileSync(f, readFileSync(f, 'utf8').replaceAll('__BUILD__', info.build))
      }
    }
  ],
  define: {__APP_INFO__: JSON.stringify(info)},
  base: './'
})
