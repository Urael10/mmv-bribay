import {useState, useEffect} from 'react'
import {db} from '../../data/db'

// M1 · Aviso global de grabación: se monta en la raíz (App) y se ve en todas
// las pestañas. Solo lee el estado de la sesión GPS; nunca inicia ni reinicia nada.
export default function AvisoGrabacion({onVolver}) {
  const [grabando, setGrabando] = useState(null)
  useEffect(() => {
    let vigente = true
    const leer = () =>
      db.sesionesGps
        ?.where('estado')
        .anyOf(['activa', 'pausada'])
        .first()
        .then(s => vigente && setGrabando(s || null))
        .catch(() => vigente && setGrabando(null))
    leer()
    const id = setInterval(leer, 5000)
    return () => {
      vigente = false
      clearInterval(id)
    }
  }, [])
  if (!grabando) return null
  return (
    <button className="upd inst-grabando" onClick={onVolver}>
      Grabando {grabando.tipo === 'bicicleta' ? 'bicicleta' : 'caminata'} · volver
    </button>
  )
}
