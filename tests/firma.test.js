// Módulo 5: la única clave versionada es la de depuración (a propósito).
// Cualquier otra clave de firma queda fuera del repo: .gitignore la tapa
// antes del add y esta guarda caza lo que igual se haya commiteado.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {existsSync, readFileSync} from 'node:fs'

const raiz = new URL('..', import.meta.url).pathname
const git = (args, opts = {}) =>
  spawnSync('git', args, {cwd: raiz, encoding: 'utf8', env: {...process.env, LC_ALL: 'C'}, ...opts})

const enRepo = () => {
  const r = git(['rev-parse', '--git-dir'])
  if (r.status === 0) return true
  if (process.env.CI) assert.fail('en CI la guarda de firma no se salta: ' + r.stderr)
  if (r.error?.code === 'ENOENT' || /not a git repository/.test(r.stderr)) return false
  assert.fail('git falló y no es «fuera de un repo»: ' + r.stderr)
}

const ES_CLAVE = ruta => {
  const nombre = ruta.split('/').pop().toLowerCase()
  return (
    /\.(keystore|jks|p12|pfx|bks|ks|pem|key|pk8|b64|base64)$/.test(nombre) ||
    nombre.includes('.keystore.') ||
    /\.(jks|p12|pfx)\./.test(nombre) ||
    ['key.properties', 'keystore.properties', 'signing.properties'].includes(nombre)
  )
}

test('firma: solo la clave de depuración está versionada', t => {
  if (!enRepo()) return t.skip('sin git o fuera de un repo')
  const salida = execFileSync('git', ['ls-files', '-z'], {cwd: raiz, encoding: 'utf8'})
  const claves = salida.split('\0').filter(Boolean).filter(ES_CLAVE)
  assert.deepEqual(claves, ['android/app/debug.keystore'])
})

// ruta -> patrón esperado en la salida de check-ignore -v
const CASOS = {
  'release.keystore': '*.[kK][eE][yY][sS][tT][oO][rR][eE]',
  'android/app/release.keystore': '*.[kK][eE][yY][sS][tT][oO][rR][eE]',
  'Release.Keystore': '*.[kK][eE][yY][sS][tT][oO][rR][eE]',
  'release.jks': '*.[jJ][kK][sS]',
  'RELEASE.JKS': '*.[jJ][kK][sS]',
  'clave.p12': '*.[pP]12',
  'clave.pfx': '*.[pP][fF][xX]',
  'clave.bks': '*.[bB][kK][sS]',
  'clave.ks': '*.[kK][sS]',
  'clave.pem': '*.[pP][eE][mM]',
  'clave.key': '*.[kK][eE][yY]',
  'clave.pk8': '*.[pP][kK]8',
  'clave.b64': '*.[bB]64',
  'clave.base64': '*.[bB][aA][sS][eE]64',
  'release.keystore.bak': '*.[kK][eE][yY][sS][tT][oO][rR][eE].*',
  'release.jks.bak': '*.[jJ][kK][sS].*',
  'clave.p12.bak': '*.[pP]12.*',
  'clave.pfx.bak': '*.[pP][fF][xX].*',
  'key.properties': '[kK][eE][yY].[pP][rR][oO][pP][eE][rR][tT][iI][eE][sS]',
  'android/key.properties': '[kK][eE][yY].[pP][rR][oO][pP][eE][rR][tT][iI][eE][sS]',
  'Key.properties':
    '[kK][eE][yY].[pP][rR][oO][pP][eE][rR][tT][iI][eE][sS]',
  'keystore.properties':
    '[kK][eE][yY][sS][tT][oO][rR][eE].[pP][rR][oO][pP][eE][rR][tT][iI][eE][sS]',
  'signing.properties':
    '[sS][iI][gG][nN][iI][nN][gG].[pP][rR][oO][pP][eE][rR][tT][iI][eE][sS]'
}

test('firma: .gitignore tapa toda clave que no sea la de depuración', t => {
  if (!enRepo()) return t.skip('sin git o fuera de un repo')
  for (const [ruta, patron] of Object.entries(CASOS)) {
    const r = git(['-c', 'core.ignorecase=false', 'check-ignore', '-v', '--no-index', ruta])
    assert.equal(r.status, 0, ruta + ' debería estar ignorada')
    const lineas = r.stdout.trim().split('\n')
    assert.equal(lineas.length, 1, ruta)
    assert.ok(lineas[0].startsWith('.gitignore:'), ruta + ' tapada por regla ajena: ' + lineas[0])
    assert.ok(lineas[0].includes('\t' + ruta), ruta)
    assert.ok(lineas[0].includes(':' + patron + '\t'), ruta + ' patrón inesperado: ' + lineas[0])
  }
  // --no-index es obligatorio: sin él, check-ignore no reporta rastreados
  // y este test no podría fallar nunca.
  const debug = git(['check-ignore', '--no-index', 'android/app/debug.keystore'])
  assert.equal(debug.status, 1, 'la clave de depuración no debe estar ignorada')
  const regla = git(['check-ignore', '-v', '--no-index', 'android/app/debug.keystore'])
  assert.ok(regla.stdout.includes(':!android/app/debug.keystore\t'), regla.stdout)
})

test('firma: ninguna contraseña de firma salvo la de depuración o referencias indirectas', () => {
  const archivos = [
    'android/app/build.gradle',
    'android/gradle.properties',
    'capacitor.config.ts',
    'capacitor.config.json',
    'package.json',
    '.github/workflows/android-debug.yml',
    '.github/workflows/publicar.yml'
  ].filter(f => existsSync(new URL('../' + f, import.meta.url)))
  let depuracion = 0
  for (const f of archivos) {
    const texto = readFileSync(new URL('../' + f, import.meta.url), 'utf8')
    for (const linea of texto.split('\n')) {
      if (!/storePassword|keyPassword|keystorePassword|STORE_PASSWORD|-storepass|--ks-pass/.test(linea))
        continue
      if (/System\.getenv|secrets\.|process\.env/.test(linea)) continue
      assert.match(linea, /['"]android['"]|pass:android\b/, f + ': ' + linea.trim())
      depuracion++
    }
  }
  assert.ok(depuracion >= 2, 'deben encontrarse las contraseñas de depuración esperadas')
})
