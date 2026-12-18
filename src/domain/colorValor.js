// Lima vivo con degradé por valor (0.57.0, entrega 56; Gemini 9,55): escala
// continua rojo→naranja→ámbar→verde→lima. Siempre con rótulo textual.
export const ESCALA = [[0,[255,77,77]],[40,[255,122,26]],[60,[255,176,32]],[75,[215,224,33]],[85,[142,230,58]],[100,[184,255,0]]]
// Claro: mismos tonos oscurecidos para AA sobre blanco (≥4,5:1)
export const ESCALA_CLARA = [[0,[185,28,28]],[40,[194,65,12]],[60,[146,64,14]],[75,[77,124,10]],[85,[63,115,0]],[100,[54,100,0]]]
export function colorValor(v, clara=false){
  if(v===null||v===undefined||!Number.isFinite(+v)) return null
  const esc = clara?ESCALA_CLARA:ESCALA, x=Math.max(0,Math.min(100,+v))
  for(let i=1;i<esc.length;i++){const [a,ca]=esc[i-1],[b,cb]=esc[i]
    if(x<=b){const t=b===a?0:(x-a)/(b-a);const rgb=ca.map((c,j)=>Math.round(c+(cb[j]-c)*t));return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`}}
  const c=esc.at(-1)[1];return `rgb(${c[0]},${c[1]},${c[2]})`
}
export const etiquetaValor = v => v===null||v===undefined||!Number.isFinite(+v)?'sin dato':+v>=85?'alto':+v>=75?'bueno':+v>=65?'medio':+v>=45?'bajo':'crítico'
export const esClaro = () => typeof document!=='undefined' && document.documentElement.classList.contains('tema-claro')
