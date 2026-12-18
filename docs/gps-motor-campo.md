# Motor GPS — estado y prueba de campo

## Tabla de estado

| Pieza | Estado |
|---|---|
| Paso 0 (48 min, 1873 puntos, hueco quieto 943 s, ±4 m) | Hecho en el Moto G04s, 2026-12-15 |
| Contrato del plugin Capgo 8.6.5 | Verificado en tipos: `id` creciente y nunca reutilizado; `getLocationLog({afterId, limit})` paginado; sin `ACCESS_BACKGROUND_LOCATION`; `allowBackup=false` |
| Paso 0b (ids tras stop/start/clear, lectura en caliente) | Implementado en Ajustes, **pendiente de campo** |
| Motor (dominio + sesión Dexie + UI Caminata/Bicicleta) | Implementado en `prueba`, tests verdes |
| `useLegacyBridge` | Apagado: la fuente es el registro nativo, el callback es solo aviso. Se verifica en el paso 0b |
| Criterios §7 (3 salidas por tipo, referencia ≤1 %, batería vs. control) | Pendientes de campo |

## Paso 0b — instrucciones exactas (Moto G04s, ~20 min)

En el APK nuevo: Ajustes → «Prueba GPS paso 0b». La pantalla guía la
secuencia y anota ids por tramo; no guarda actividades.

1. Tocá «1 · Empezar tramo A», caminá 3–5 min con la pantalla apagada.
2. «2 · Terminar A y empezar B»: anota el último id de A y arranca B sin
   borrar. Caminá 3–5 min.
3. «3 · Leer en caliente»: lee paginado mientras B sigue grabando.
4. «4 · Terminar, borrar y empezar C»: clear + start; caminá 2 min.
5. «5 · Terminar y ver veredicto»: muestra ids por tramo y si crecieron
   sin reutilizarse tras stop/start y tras clear.

Pasá la captura del veredicto. Si algún id se reutiliza o la lectura en
caliente falla, el diseño se ajusta antes de declarar el motor confiable.

Además, cuando puedas: 45–60 min quieto sobre mesa, sin cargador,
pantalla apagada (con y sin ahorro de batería) y 5 min caminando después;
debe retomar en menos de 30 s de moverte.

## Salidas de aceptación (§7)

- 3 salidas por tipo en condiciones distintas (ahorro de batería, otras
  apps abiertas, datos apagados), una de 60–90 min, pantalla apagada.
- Referencia objetiva con error ≤1 % (pista o mojones; cuentakm solo
  calibrado). Error de distancia medida ≤3 %.
- Batería % al empezar/terminar y una hora control sin rastreo.
- Todo corte no pedido cuenta como falla; 2 cortes no provocados activan
  el plan B (plugin propio). Las pruebas inducidas no cuentan.
- Quitar MMV de recientes termina el seguimiento: al reabrir se ofrece
  guardar lo recuperado o descartar, sin prometer continuidad.
