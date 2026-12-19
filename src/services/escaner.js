// Lector de códigos de barras con la cámara (lógica sin React, para poder probarla sin cámara).
// Usa BarcodeDetector del navegador (Chrome/Edge en Android y escritorio compatibles). Si no existe, la app avisa y se tipea el número.
import {gtinValido, soloDigitos} from './off.js'

export const FORMATOS = ['ean_13', 'ean_8', 'upc_a']
export const INTERVALO_MS = 250

// UPC-A (12 dígitos) se guarda en OFF como EAN-13 con un 0 adelante: se unifica para que coincida con tu base y con la web.
export const canonico = c => {
  const d = soloDigitos(c)
  return d.length === 12 ? '0' + d : d
}

export const soportaEscaner = (g = globalThis) =>
  typeof g.BarcodeDetector === 'function' && !!g.navigator?.mediaDevices?.getUserMedia

// Alternativa para los navegadores sin BarcodeDetector, sobre todo el WebView del APK de Android (Entrega 46): el
// decodificador ZXing en WebAssembly (paquete `barcode-detector`), con el mismo contrato. Se baja recién al hacer falta
// y el .wasm sale del propio paquete (sin CDN), así que anda sin conexión.
const cargarAlternativa = async () => (await import('./escanerWasm.js')).BarcodeDetector
const sinCamara = g => !g.navigator?.mediaDevices?.getUserMedia

// Devuelve un detector listo, o lanza Error con un mensaje claro en español.
// `alternativa` (opcional): función async que devuelve la clase BarcodeDetector de reemplazo.
// `formatos` (opcional): formatos a pedir; por defecto los de alimentos. El
// QR de Bribay pide ['qr_code'] sin tocar el escáner de alimentos.
export async function crearDetector(g = globalThis, alternativa = cargarAlternativa, {formatos: pedidos = FORMATOS} = {}) {
  const esQr = pedidos.includes('qr_code')
  let Clase = g.BarcodeDetector
  if (typeof Clase !== 'function' && !sinCamara(g)) {
    try {
      Clase = await alternativa()
    } catch {
      Clase = undefined
    }
  }
  if (typeof Clase !== 'function')
    throw new Error(
      esQr
        ? 'Este navegador no puede leer códigos QR con la cámara. Tipeá el código.'
        : 'Este navegador no puede leer códigos de barras con la cámara. Tipeá el número en el buscador.'
    )
  let formatos = pedidos
  try {
    const ok = await Clase.getSupportedFormats?.()
    if (Array.isArray(ok)) {
      formatos = pedidos.filter(f => ok.includes(f))
      if (!formatos.length) throw new Error('x')
    }
  } catch {
    throw new Error(
      esQr
        ? 'Este navegador no lee códigos QR con la cámara. Tipeá el código.'
        : 'Este navegador no lee los códigos de barras de alimentos (EAN/UPC). Tipeá el número en el buscador.'
    )
  }
  return new Clase({formats: formatos})
}

// Validador por defecto: código de alimentos con dígito de control correcto.
const validarAlimento = crudo => {
  const c = canonico(crudo)
  return gtinValido(c) ? c : null
}

// Mira un cuadro de video y devuelve el primer código válido según
// `validar` (por defecto, GTIN de alimentos), o null. El QR de Bribay pasa
// su validador de payload: un QR ajeno se ignora sin disparar nada.
export async function leerCuadro(detector, fuente, validar = validarAlimento) {
  let r
  try {
    r = await detector.detect(fuente)
  } catch {
    return null
  } // un cuadro que falla no corta el escaneo
  for (const b of r || []) {
    const c = validar(b?.rawValue)
    if (c) return c
  }
  return null
}

// Entrega 43 · La cámara se corta cuando la app pasa a segundo plano (y en el APK, al abrir otra app): al volver el video
// queda congelado y el bucle seguiría «mirando» un cuadro viejo. Devuelve el mensaje para mostrar, o null si hay que seguir.
export const mensajePausa = visibilidad =>
  visibilidad === 'hidden' ? 'La cámara se pausó al salir de la app. Cerrala y volvé a abrirla para escanear.' : null

// Traduce los errores de getUserMedia a mensajes entendibles. `respaldo` es
// la salida manual que se ofrece (buscar por número o tipear el código).
export function mensajeCamara(e, respaldo = 'Tipeá el número en el buscador.') {
  const n = e?.name
  if (n === 'NotAllowedError' || n === 'SecurityError')
    return 'No tengo permiso para usar la cámara. Permitila en los ajustes del navegador para este sitio y probá de nuevo. ' + respaldo
  if (n === 'NotFoundError' || n === 'OverconstrainedError')
    return 'No encontré una cámara en este dispositivo. ' + respaldo
  if (n === 'NotReadableError')
    return 'La cámara está siendo usada por otra app. Cerrala y probá de nuevo. ' + respaldo
  return e?.message || 'No pude abrir la cámara. ' + respaldo
}

// Bucle de lectura: llama a alLeer(código) una sola vez y se detiene. Devuelve una función para cancelar.
export function iniciarLectura({
  detector,
  video,
  alLeer,
  validar,
  intervalo = INTERVALO_MS,
  programar = setTimeout,
  cancelar = clearTimeout
}) {
  let activo = true,
    t = null
  const paso = async () => {
    if (!activo) return
    if (video.readyState >= 2) {
      const c = await leerCuadro(detector, video, validar)
      if (c && activo) {
        activo = false
        alLeer(c)
        return
      }
    }
    if (activo) t = programar(paso, intervalo)
  }
  t = programar(paso, 0)
  return () => {
    activo = false
    if (t != null) cancelar(t)
  }
}
