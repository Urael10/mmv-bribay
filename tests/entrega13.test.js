import test from 'node:test'
import assert from 'node:assert/strict'
import {pedirIA, probarIA, leerJSON, segundosDeEspera, esCuota, esSobrecarga, esCuerpoConImagen} from '../src/services/ia.js'

const resp = (status, j) => async () => ({status, json: async () => j})
const ok = txt => ({candidates: [{content: {parts: [{text: txt}]}, finishReason: 'STOP'}]})
const base = {modelos: ['a', 'b'], key: 'k', cuerpo: '{}', espera: async () => {}}

test('leerJSON: acepta JSON limpio, con ```json y con texto alrededor; si no hay, null', () => {
  assert.deepEqual(leerJSON('{"a":1}'), {a: 1})
  assert.deepEqual(leerJSON('```json\n{"a":1}\n```'), {a: 1})
  assert.deepEqual(leerJSON('Acá está: {"a":[1,2]} listo'), {a: [1, 2]})
  assert.equal(leerJSON('no hay nada'), null)
  assert.equal(leerJSON('{"a":'), null)
  assert.equal(leerJSON(''), null)
})

test('cuota (429): NO reintenta el mismo modelo, prueba el otro una vez y explica el límite con el código', async () => {
  const llamadas = []
  const pedir = async url => {
    llamadas.push(url)
    return {status: 429, json: async () => ({error: {code: 429, message: 'You exceeded your current quota. Please retry in 34.2s'}})}
  }
  await assert.rejects(pedirIA({...base, pedir}), e => {
    assert.match(e.message, /límite gratuito/)
    assert.match(e.message, /35 segundos/)
    assert.match(e.message, /\[código 429 · b\]/)
    assert.doesNotMatch(e.message, /alta demanda/)
    return true
  })
  assert.equal(llamadas.length, 2, 'una por modelo, no 6')
})

test('cuota en el primer modelo y el segundo responde: devuelve el resultado', async () => {
  const pedir = async url =>
    url.includes('/a:')
      ? {status: 429, json: async () => ({error: {code: 429, message: 'RESOURCE_EXHAUSTED'}})}
      : {status: 200, json: async () => ok('{"bloques":[]}')}
  assert.deepEqual(await pedirIA({...base, pedir}), {bloques: []})
})

test('alta demanda (503) sigue reintentando y el mensaje conserva la alternativa y el código', async () => {
  let n = 0
  const pedir = async () => {
    n++
    return {status: 503, json: async () => ({error: {code: 503, message: 'high demand'}})}
  }
  await assert.rejects(pedirIA({...base, pedir, alt: 'cargá a mano'}), /alta demanda[\s\S]*cargá a mano[\s\S]*\[código 503/)
  assert.equal(n, 6)
})

test('clave inválida: corta enseguida y manda a «Probar la IA»', async () => {
  let n = 0
  const pedir = async () => {
    n++
    return {status: 400, json: async () => ({error: {code: 400, message: 'API key not valid. Please pass a valid API key.'}})}
  }
  await assert.rejects(pedirIA({...base, pedir}), /no aceptó tu clave[\s\S]*Probar la IA/)
  assert.equal(n, 1)
})

test('respuesta con ```json y texto: se lee igual; si es ilegible se reintenta y después se explica', async () => {
  assert.deepEqual(
    await pedirIA({...base, pedir: resp(200, ok('```json\n{"bloques":[{"tipo":"emom"}]}\n```'))}),
    {bloques: [{tipo: 'emom'}]}
  )
  let n = 0
  const pedir = async () => {
    n++
    return {status: 200, json: async () => ({candidates: [{content: {parts: [{text: '{"bloques":[{"ti'}]}, finishReason: 'MAX_TOKENS'}]})}
  }
  await assert.rejects(pedirIA({...base, pedir}), /se cortó[\s\S]*MAX_TOKENS/)
  assert.equal(n, 6)
})

test('foto bloqueada por Google: lo dice con el motivo', async () => {
  await assert.rejects(
    pedirIA({...base, pedir: resp(200, {promptFeedback: {blockReason: 'OTHER'}})}),
    /no aceptó la foto \(OTHER\)/
  )
})

test('modelo retirado en el primero: pasa al segundo sin gastar reintentos', async () => {
  const urls = []
  const pedir = async url => {
    urls.push(url)
    return url.includes('/a:')
      ? {status: 404, json: async () => ({error: {code: 404, message: 'models/a is not found for API version v1beta'}})}
      : {status: 200, json: async () => ok('{"x":1}')}
  }
  assert.deepEqual(await pedirIA({...base, pedir}), {x: 1})
  assert.equal(urls.length, 2)
})

test('clasificadores: cuota vs sobrecarga y segundos de espera', () => {
  assert.equal(esCuota({error: {code: 429}}, 429), true)
  assert.equal(esCuota({error: {message: 'Quota exceeded for metric'}}, 400), true)
  assert.equal(esCuota({error: {code: 503, message: 'overloaded'}}, 503), false)
  assert.equal(esSobrecarga({error: {code: 503}}, 503), true)
  assert.equal(esSobrecarga({error: {code: 429, message: 'quota'}}, 429), false)
  assert.equal(segundosDeEspera('Please retry in 34.2s.'), 35)
  assert.equal(segundosDeEspera('sin dato'), null)
})

test('probarIA: clave buena + modelo que existe y responde; sugiere solo los flash con generateContent', async () => {
  const pedir = async (url, o) =>
    o?.method === 'POST'
      ? {status: 200, json: async () => ok('ok')}
      : {
          status: 200,
          json: async () => ({
            models: [
              {name: 'models/gemini-x-flash', supportedGenerationMethods: ['generateContent']},
              {name: 'models/gemini-x-pro', supportedGenerationMethods: ['generateContent']},
              {name: 'models/embed-flash', supportedGenerationMethods: ['embedContent']}
            ]
          })
        }
  const r = await probarIA({key: 'k', modelo: 'gemini-x-flash', pedir})
  assert.deepEqual(r.sugeridos, ['gemini-x-flash'])
  assert.ok(r.lineas.some(l => /clave es válida/.test(l)))
  assert.ok(r.lineas.some(l => /responde/.test(l)))
})

test('probarIA: clave mala, modelo inexistente, cuota y sin conexión (nunca lanza)', async () => {
  let r = await probarIA({key: 'k', modelo: 'm', pedir: resp(400, {error: {code: 400, message: 'API key not valid'}})})
  assert.match(r.lineas[0], /no aceptó la clave/)
  r = await probarIA({key: '', modelo: 'm'})
  assert.match(r.lineas[0], /No cargaste la clave/)
  r = await probarIA({key: 'k', modelo: 'm', pedir: async () => { throw new Error('x') }})
  assert.match(r.lineas.join(' '), /No hay conexión/)
  const pedir = async (url, o) =>
    o?.method === 'POST'
      ? {status: 429, json: async () => ({error: {code: 429, message: 'quota. retry in 10s'}})}
      : {status: 200, json: async () => ({models: [{name: 'models/otro-flash', supportedGenerationMethods: ['generateContent']}]})}
  r = await probarIA({key: 'k', modelo: 'viejo', pedir})
  assert.ok(r.lineas.some(l => /no figura/.test(l)))
  assert.ok(r.lineas.some(l => /límite gratuito[\s\S]*10 s/.test(l)))
  assert.deepEqual(r.sugeridos, ['otro-flash'])
})

test('seguridad: la clave viaja en header x-goog-api-key, nunca en la URL (pedirIA y probarIA)', async () => {
  const secreto = 'AIzaSyClaveSecretaDePrueba123'
  const vistas = []
  const pedir = async (url, opts) => {
    vistas.push({url, opts})
    return url.includes('/models?')
      ? {status: 200, json: async () => ({models: [{name: 'models/gemini-flash', supportedGenerationMethods: ['generateContent']}]})}
      : {status: 200, json: async () => ok('{"ok":true}')}
  }
  await pedirIA({...base, key: secreto, pedir})
  await probarIA({key: secreto, modelo: 'gemini-flash', pedir})
  assert.equal(vistas.length, 3)
  for (const {url, opts} of vistas) {
    assert.doesNotMatch(url, /key=/)
    assert.equal(url.includes(secreto), false)
    assert.equal(opts?.headers?.['x-goog-api-key'], secreto)
    if (opts?.method === 'POST') assert.equal(opts.headers['Content-Type'], 'application/json')
  }
})

test('timeout: aborta por AbortController con el mensaje esperado, sin tratarse como cuota ni sumar reintentos', async () => {
  let llamadas = 0
  const pedir = (url, {signal}) =>
    new Promise((_, reject) => {
      llamadas++
      signal.addEventListener('abort', () => {
        const err = new Error('aborted')
        err.name = 'AbortError'
        reject(err)
      })
    })
  await assert.rejects(
    pedirIA({...base, pedir, timeoutMs: 15, timeoutTotalMs: 500}),
    e => {
      assert.match(e.message, /tardó demasiado en responder/)
      assert.match(e.message, /\[código timeout · b\]/)
      assert.doesNotMatch(e.message, /límite gratuito|cuota/)
      return true
    }
  )
  assert.equal(llamadas, 6, 'respeta intentos existentes (3 por modelo) sin sumar nuevos')
})

test('timeout total en pedirIA: corta antes de llegar a 6 × timeout', async () => {
  let llamadas = 0
  const pedir = (url, {signal}) =>
    new Promise((_, reject) => {
      llamadas++
      signal.addEventListener('abort', () => {
        const err = new Error('aborted')
        err.name = 'AbortError'
        reject(err)
      })
    })
  await assert.rejects(
    pedirIA({...base, pedir, timeoutMs: 25, timeoutTotalMs: 40}),
    /tardó demasiado en responder/
  )
  assert.ok(llamadas < 6, `esperaba cortar antes de 6 intentos, hizo ${llamadas}`)
})

test('timeout en probarIA: devuelve mensaje claro sin lanzar', async () => {
  const pedir = (url, {signal}) =>
    new Promise((_, reject) => {
      signal.addEventListener('abort', () => {
        const err = new Error('aborted')
        err.name = 'AbortError'
        reject(err)
      })
    })
  const r = await probarIA({key: 'AIzaSyClavePrueba', modelo: 'm', pedir, timeoutMs: 15})
  assert.match(r.lineas[0], /tardó demasiado/)
})

test('payload real con imagen (inline_data como en Comidas y Entreno) se detecta y respeta timeout', async () => {
  const cuerpoImagen = JSON.stringify({
    contents: [{parts: [{text: 'Analizá'}, {inline_data: {mime_type: 'image/jpeg', data: 'base64'}}]}],
    generationConfig: {responseMimeType: 'application/json'}
  })
  assert.equal(esCuerpoConImagen(cuerpoImagen), true)
  assert.equal(esCuerpoConImagen(JSON.stringify({contents: [{parts: [{text: 'solo texto'}]}]})), false)

  const pedir = (url, {signal}) =>
    new Promise((_, reject) => {
      signal.addEventListener('abort', () => {
        const err = new Error('aborted')
        err.name = 'AbortError'
        reject(err)
      })
    })
  await assert.rejects(
    pedirIA({...base, cuerpo: cuerpoImagen, pedir, timeoutMs: 15, timeoutTotalMs: 35}),
    /tardó demasiado en responder/
  )
})

test('la clave nunca aparece en mensajes de error aunque la devuelva el servidor', async () => {
  const secreto = 'AIzaSySuperSecreta987654'
  const pedir = async () => ({
    status: 422,
    json: async () => ({error: {code: 422, message: `Fallo en https://x?key=${secreto} con clave ${secreto}`}})
  })
  await assert.rejects(
    pedirIA({...base, modelos: ['a'], key: secreto, intentos: 1, pedir}),
    e => {
      assert.equal(e.message.includes(secreto), false)
      assert.match(e.message, /\[clave\]/)
      return true
    }
  )
  const r = await probarIA({key: secreto, modelo: 'm', pedir})
  assert.equal(r.lineas.join(' ').includes(secreto), false)
})
