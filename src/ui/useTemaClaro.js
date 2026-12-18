import {useState, useEffect} from 'react'
import {esClaro} from '../domain/colorValor'
// Reactivo: observa la clase tema-claro en <html>; al cambiar en Ajustes,
// los colores por valor se recalculan sin recargar.
export default function useTemaClaro(){
  const [claro, setClaro] = useState(esClaro)
  useEffect(() => {
    setClaro(esClaro())
    if (typeof MutationObserver === 'undefined') return
    const obs = new MutationObserver(() => setClaro(esClaro()))
    obs.observe(document.documentElement, {attributes: true, attributeFilter: ['class']})
    return () => obs.disconnect()
  }, [])
  return claro
}
