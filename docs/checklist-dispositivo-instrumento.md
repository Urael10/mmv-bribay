# Checklist en dispositivo — Instrumento (2026-12-17)
Para el Moto G04s de Cooper, con el APK debug del CI de `prueba`. Marcar cada fila con fecha y resultado; lo que falle se anota con captura.

## Visual 360/320
- [ ] Hoy: lectura, siguiente paso y Caminata/Bicicleta en el primer pliegue, sin texto fuera de cuadro.
- [ ] Comidas: cabecera y CTA fijo sin tapar contenido; registrar en 2 toques y Deshacer.
- [ ] Entreno: series, descanso y carga editables sin desborde.
- [ ] Progreso: comparación y rótulos de peso sin recorte.
- [ ] Actividad/GPS: distancia, tiempo y ritmo grandes; Pausar a todo el ancho.
- [ ] Tema claro en todas las pantallas: aviso de grabación visible, contraste legible al sol.

## Matriz de recuperación GPS (fila por fila, en dispositivo)
Umbral: pérdida máxima 15 s de traza por evento, 0 duplicados, 0 pérdida de la salida.
- [ ] Swipe para cerrar la app grabando → hoja Recuperar/Guardar/Descartar.
- [ ] Kill forzado (Ajustes → Forzar detención) grabando → hoja al reabrir.
- [ ] Batería: apagar el teléfono grabando, encender y abrir → hoja.
- [ ] Reinicio del teléfono grabando → hoja.
- [ ] Segundo plano largo con servicio vivo → no interrumpe, sigue grabando.
- [ ] Pausa + cierre → hoja al reabrir.
- [ ] Sin señal (interior) → lo dice en llano, tramo estimado punteado, sin inventar ruta.
- [ ] Terminar en pausa → resumen; Seguir grabando vuelve a la salida.
- [ ] Guardar con 0,00 km deshabilitado con aviso.
- [ ] Actualización de la PWA durante una grabación → no recarga en el medio.

## APK
- [ ] APK debug del CI instala encima del anterior sin perder datos.
- [ ] GPS pantalla apagada: salida corta, puntos y hueco máximo razonables.
- [ ] Notificación de grabación visible y aviso global en todas las pestañas.
