// Tests de deriva: el aviso de privacidad afirma cosas sobre lo que se envía a Gemini.
// Estos tests fallan si el código cambia y el aviso queda desactualizado.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, readdirSync, statSync} from 'node:fs'
import {join, relative, sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {datosDia, cuerpoDia} from '../src/domain/iaDia.js'

const RAIZ = fileURLToPath(new URL('..', import.meta.url))
const SRC = join(RAIZ, 'src')

// Únicos archivos autorizados a enviar imágenes. Agregar uno nuevo es una decisión
// de privacidad: hay que pasar por chica() y revisar el aviso.
const ENVIAN_IMAGEN = ['src/features/comidas/Comidas.jsx', 'src/features/entreno/Entreno.jsx']

function archivos(dir) {
  const out = []
  for (const nombre of readdirSync(dir)) {
    const ruta = join(dir, nombre)
    if (statSync(ruta).isDirectory()) out.push(...archivos(ruta))
    else if (/\.(m?js|jsx)$/.test(nombre)) out.push(ruta)
  }
  return out
}
const rel = ruta => relative(RAIZ, ruta).split(sep).join('/')
const leer = ruta => readFileSync(ruta, 'utf8')

// ---- Imágenes ----

test('deriva: solo Entreno y Comidas arman partes con imagen (inline_data)', () => {
  const con = archivos(SRC)
    .filter(f => /inline_?data/i.test(leer(f)))
    .map(rel)
    .sort()
  assert.deepEqual(con, ENVIAN_IMAGEN, 'cambió quién envía imágenes: revisar chica() y los avisos pizarra/comida')
})

for (const f of ENVIAN_IMAGEN) {
  test(`deriva: ${f} envía solo lo que sale de chica()`, () => {
    const src = leer(join(RAIZ, f))
    assert.match(src, /import\s*\{[^}]*\bchica\b[^}]*\}\s*from\s*['"][^'"]*services\/img['"]/)
    const vars = [...src.matchAll(/(?:const|let)\s+([\w$]+)\s*=\s*await\s+chica\(/g)].map(m => m[1])
    const usos = [...src.matchAll(/inline_data\s*:\s*\{[^}]*\bdata\s*:\s*([\w$]+)\s*\}/g)].map(m => m[1])
    assert.ok(usos.length > 0, 'no se encontró el uso de inline_data')
    for (const v of usos) assert.ok(vars.includes(v), `inline_data usa "${v}", que no viene de await chica()`)
  })
}

test('deriva: solo services/img.js codifica imágenes a base64', () => {
  const con = archivos(SRC)
    .filter(f => /toDataURL|readAsDataURL|base64/.test(leer(f)))
    .map(rel)
  assert.deepEqual(con, ['src/services/img.js'])
})

test('deriva: chica() redibuja en un canvas y exporta un JPEG nuevo (sin EXIF ni ubicación)', () => {
  const src = leer(join(SRC, 'services/img.js'))
  assert.match(src, /createImageBitmap\(/)
  assert.match(src, /drawImage\(/)
  assert.match(src, /toDataURL\('image\/jpeg'/)
  assert.doesNotMatch(src, /readAsDataURL|arrayBuffer\(|FileReader/)
})

// ---- Lectura del día (cuerpoDia) ----

const F = '2026-11-28'

test('deriva: cuerpoDia envía una sola parte de texto, sin imágenes', () => {
  const cuerpo = JSON.parse(cuerpoDia({fecha: F}))
  assert.equal(cuerpo.contents.length, 1)
  const partes = cuerpo.contents[0].parts
  assert.equal(partes.length, 1)
  assert.deepEqual(Object.keys(partes[0]), ['text'])
})

// Cada campo de primer nivel que viaja debe estar nombrado en el aviso 'dia'.
const MAPA_DIA = {
  sueno: /sueño/i,
  checkin: /check-in/i,
  agua: /agua/i,
  comida: /calor[ií]as|kcal/i,
  pasos: /pasos/i,
  entrenoHoy: /entreno/i,
  actividadesHoy: /actividades/i,
  cargaSemanaVsHabitual: /entreno|carga/i
}
const EXENTAS = ['fecha', 'horaDelDia']

test('deriva: todo campo que viaja en cuerpoDia está nombrado en el aviso del día', async () => {
  const {avisoIA} = await import('../src/domain/avisoIA.js')
  const aviso = avisoIA('dia')
  const datos = datosDia({fecha: F, habitos: [{fecha: F, energia: 9}]})
  for (const k of Object.keys(datos)) {
    if (EXENTAS.includes(k)) continue
    assert.ok(MAPA_DIA[k], `campo nuevo "${k}" en datosDia: agregarlo al aviso y a MAPA_DIA`)
    assert.match(aviso, MAPA_DIA[k], `el aviso 'dia' no menciona "${k}"`)
  }
})
