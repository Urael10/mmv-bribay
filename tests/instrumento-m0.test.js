import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, statSync, existsSync } from 'node:fs'

const css = readFileSync(new URL('../src/tokens.css', import.meta.url), 'utf8')

function bloque(selector) {
  const i = css.indexOf(selector + ' {')
  assert.ok(i >= 0, `falta ${selector}`)
  const j = css.indexOf('\n}', i)
  const vars = {}
  for (const m of css.slice(i, j).matchAll(/(--[\w-]+):\s*([^;]+);/g)) vars[m[1]] = m[2].trim()
  return vars
}
const oscuro = bloque(':root')
const claro = { ...oscuro, ...bloque('.tema-claro') }

function lum(hex) {
  const c = hex.replace('#', '')
  const f = (v) => {
    v /= 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(parseInt(c.slice(0, 2), 16)) + 0.7152 * f(parseInt(c.slice(2, 4), 16)) + 0.0722 * f(parseInt(c.slice(4, 6), 16))
}
function contraste(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
const hex = (vars, nombre) => {
  let v = vars[nombre]
  while (v?.startsWith('var(')) v = vars[v.slice(4, -1)]
  assert.match(v ?? '', /^#[0-9a-f]{6}$/i, `${nombre} debe ser hex, es ${v}`)
  return v
}

test('M0 Instrumento: identidad grafito/lima/ámbar y radios premium', () => {
  assert.equal(oscuro['--ac'], '#b8ff00') // lima eléctrico = accionable/vivo
  assert.equal(claro['--ac'], '#3f7300') // lima eléctrica oscurecida hasta AA en claro
  assert.ok(oscuro['--warn'])
  for (const r of ['--r-card', '--r-tile', '--r-ctl']) assert.ok(parseInt(oscuro[r]) <= 16, r) // pase premium: radio suave, no píldora
  assert.match(oscuro['--font-text'], /Archivo/)
  assert.match(oscuro['--font-data'], /IBM Plex Mono/)
  assert.equal(oscuro['--fs-12'], '12px')
})

for (const [nombre, vars] of [['oscuro', oscuro], ['claro', claro]]) {
  test(`M0 contraste ${nombre}: texto ≥4,5:1 y UI ≥3:1 medidos`, () => {
    for (const fg of ['--tx', '--tx-2', '--tx-3'])
      for (const bg of ['--bg', '--sf', '--sf-2'])
        assert.ok(contraste(hex(vars, fg), hex(vars, bg)) >= 4.5, `${fg} sobre ${bg}: ${contraste(hex(vars, fg), hex(vars, bg)).toFixed(2)}`)
    assert.ok(contraste(hex(vars, '--on-ac'), hex(vars, '--ac')) >= 4.5, 'on-ac/ac')
    for (const bg of ['--bg', '--sf', '--sf-2'])
      assert.ok(contraste(hex(vars, '--ac'), hex(vars, bg)) >= 4.5, `--ac sobre ${bg}: ${contraste(hex(vars, '--ac'), hex(vars, bg)).toFixed(2)}`)
    for (const fg of ['--ac', '--bd', '--pista', '--warn'])
      assert.ok(contraste(hex(vars, fg), hex(vars, '--bg')) >= 3, `${fg} sobre --bg`)
    assert.ok(contraste(hex(vars, '--hero-tx'), hex(vars, '--hero-2')) >= 4.5, 'hero')
  })
}

test('M0: theme-color y manifest coinciden con --bg', () => {
  const bg = oscuro['--bg'].toUpperCase()
  assert.match(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), new RegExp(bg, 'i'))
  assert.match(readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'), new RegExp(bg, 'i'))
})

test('premium: fuentes locales OFL incrustadas sin CDN, subset ≤120 KB', () => {
  const fuentes = readFileSync(new URL('../src/fuentes.css', import.meta.url), 'utf8')
  const caras = [...fuentes.matchAll(/data:font\/woff2;base64,([A-Za-z0-9+/=]+)/g)]
  assert.equal(caras.length, 5)
  const total = caras.reduce((s, m) => s + Buffer.from(m[1], 'base64').length, 0)
  assert.ok(total <= 120 * 1024, `fuentes ${total} bytes`)
  for (const f of ['Archivo', 'IBM Plex Mono']) assert.match(fuentes, new RegExp(f))
  assert.doesNotMatch(fuentes + css, /fonts\.googleapis|fonts\.gstatic/)
  for (const lic of ['OFL-Archivo.txt', 'OFL-IBMPlexMono.txt'])
    assert.match(readFileSync(new URL(`../public/fonts/${lic}`, import.meta.url), 'utf8'), /SIL Open Font License/)
  const styles = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
  assert.doesNotMatch(styles, /'Inter'|'Bebas Neue'|'Chakra Petch'/) // fuentes viejas nunca cargadas
})
