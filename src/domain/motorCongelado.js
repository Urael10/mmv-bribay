// M2 · Motor GPS congelado (informe Instrumento v2.1 B2): lista versionada de
// rutas + hash de contenido. La guarda de tests falla si un módulo de diseño
// toca el motor; cambiar un hash exige OK explícito y actualizar esta lista.
export const MOTOR_CONGELADO = [
  {ruta: 'src/services/motorGps.js', sha256: '25be4f9c281121784bac38cde156b11e13ecf472fd18da453d314eac799946fd'},
  {ruta: 'src/domain/motorGps.js', sha256: '22528f983f313175639c3fc41ffe76e957304cbbb1c2a15c678ee573e349560a'},
  {ruta: 'src/platform/gpsNativo.js', sha256: '969d628a8c41830ff0ab4c1725f9d5e27ee3de2f4e6ccf2076f7205f47a43843'},
  {ruta: 'src/domain/gpsNativo.js', sha256: '7eb3352616195c11c0cb6ae3bcb128f56c9adddda3f189b5eea68805e199d2a8'}
]
