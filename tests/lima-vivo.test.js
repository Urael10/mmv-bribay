import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'
import {colorValor, etiquetaValor} from '../src/domain/colorValor.js'
const lum=([r,g,b])=>{const f=c=>{c/=255;return c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4};return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b)}
const ratio=(a,b)=>(Math.max(lum(a),lum(b))+0.05)/(Math.min(lum(a),lum(b))+0.05)
const rgb=s=>s.match(/\d+/g).map(Number)
test('escala continua rojo→lima y etiquetas',()=>{assert.equal(colorValor(0),'rgb(255,77,77)');assert.equal(colorValor(100),'rgb(184,255,0)');assert.notEqual(colorValor(58),colorValor(59));assert.equal(etiquetaValor(88),'alto');assert.equal(etiquetaValor(58),'bajo');assert.equal(etiquetaValor(null),'sin dato')})
test('contraste AA oscuro y claro',()=>{for(let v=0;v<=100;v+=5){assert.ok(ratio(rgb(colorValor(v)),[5,8,7])>=4.5,v);assert.ok(ratio(rgb(colorValor(v,true)),[255,255,255])>=4.5,'claro '+v)}})
test('versión 0.58.0 entrega 57 y tokens A',()=>{const pkg=JSON.parse(fs.readFileSync('package.json'));assert.equal(pkg.version,'0.58.0');assert.equal(pkg.entrega,'57');assert.match(fs.readFileSync('src/tokens.css','utf8'),/--bg: #050807/)})
test('bordes y null guards',()=>{assert.equal(colorValor(null),null);assert.equal(colorValor(undefined),null);assert.equal(colorValor(NaN),null);assert.equal(colorValor(-5),colorValor(0));assert.equal(colorValor(150),colorValor(100));assert.equal(etiquetaValor(undefined),'sin dato');assert.equal(etiquetaValor(NaN),'sin dato');assert.equal(etiquetaValor(44),'crítico');assert.equal(etiquetaValor(45),'bajo');assert.equal(etiquetaValor(65),'medio');assert.equal(etiquetaValor(75),'bueno');assert.equal(etiquetaValor(85),'alto')})
test('contraste interpolado claro cada punto',()=>{let min=99;for(let v=0;v<=100;v++){const r=ratio(rgb(colorValor(v,true)),[255,255,255]);min=Math.min(min,r);assert.ok(r>=4.5,'claro '+v+' '+r)}assert.ok(min>=4.5)})
test('tema claro reactivo con observador',()=>{const h=fs.readFileSync('src/ui/useTemaClaro.js','utf8');assert.match(h,/MutationObserver/);assert.match(h,/attributeFilter/);for(const f of ['src/ui/CanalSegmentado.jsx','src/features/hoy/PanelInstrumento.jsx','src/features/progreso/ProgresoInstrumento.jsx'])assert.doesNotMatch(fs.readFileSync(f,'utf8'),/esClaro\(\)/)})
test('contraste oscuro sobre superficie #0e140f cada punto',()=>{let min=99,en=null;for(let v=0;v<=100;v++){const r=ratio(rgb(colorValor(v)),[14,20,15]);if(r<min){min=r;en=v}assert.ok(r>=4.5,'oscuro '+v+' '+r.toFixed(2))}assert.equal(en,0);assert.ok(min>=5.7,min.toFixed(2))})
test('cascada canal/degradé sin tokens maqueta frágiles',()=>{
  const leer=f=>fs.readFileSync(f,'utf8')
  for(const f of ['src/tokens.css','src/premium.css','src/propuesta95.css','src/ui/CanalSegmentado.jsx'])assert.doesNotMatch(leer(f),/--mq-seg/,f)
  assert.match(leer('src/tokens.css'),/--canal-on: #b8ff00; --canal-off: #26301f/)
  assert.match(leer('src/premium.css'),/\.canal i\.on \{ background: var\(--seg-color, var\(--ac\)\)/)
  assert.match(leer('src/premium.css'),/\.canal\.degrade i\.on \{ box-shadow: none; \}/)
  assert.match(leer('src/propuesta95.css'),/i\.parcial::after \{[^}]*background: var\(--seg-color, var\(--ac\)\)/)
  const c=leer('src/ui/CanalSegmentado.jsx')
  assert.match(c,/'--seg-color': colorValor/)
  assert.match(c,/i < h \|\| \(i === h && p > 0\)/) // el parcial también lleva su color
  assert.doesNotMatch(c,/background: colorValor/) // sin background inline que pise la cascada
})
