# Módulo B vinculación MMV–Bribay — cómo probarlo (lado MMV)

Rama `modulo-b-vinculacion` (desde `prueba`). Sin merge a `main` ni publicación
sin OK aparte del dueño. Especificación: informe
`informe-modulo-b-vinculacion-2026-12-19.md` §4.2/§4.3/§4.4/§5/§6/§10.

## Constante de producción

`src/services/bribay.js` lleva `BRIBAY_URL` fija al /exec de producción de
Bribay (la misma del cliente Bribay). No hay override por configuración: a
propósito, para que ningún build de prueba apunte a otro servidor por error.

## Prueba de integración contra la copia de Bribay (§10.3)

Sin cambiar la constante en el commit final:

1. En una copia local descartable de esta rama (worktree aparte, nunca la
   rama que se va a mergear), cambiar solo el valor de `BRIBAY_URL` por la
   URL /exec del despliegue de la copia de Bribay.
2. `npm run build && npm run preview` y abrir la web de prueba; en paralelo,
   Bribay copia con sesión de prueba que emita el código (QR + texto).
3. Recorrer: escanear QR desde otra pantalla → canje → tarjeta en Hoy con
   bloques/hechos → «Empezar esta rutina» → guardar la sesión en el historial
   local. Repetir con tipeo manual (cámara denegada) y verificar que el
   campo manual sigue operativo.
4. Casos de rechazo: reuso del mismo código, código vencido (esperar 300 s),
   revocar desde Bribay copia y leer rutina (debe dar el texto de vinculación
   no válida sin borrar el token), límite de 3 dispositivos, interruptor
   apagado en la copia → errores genéricos.
5. Descartar el worktree de la copia; la rama `modulo-b-vinculacion` conserva
   la constante de producción intacta (verificar con `git diff` antes de
   cualquier merge).

## Puertas que faltan (no verificadas en la implementación)

- Fetch real desde el origen del APK (`https://localhost`, WebView) contra el
  /exec: la evidencia de red del informe es con Origin web. Se verifica en el
  APK de prueba instalado encima del actual, sin desinstalar, comprobando
  historial, sesión en curso y token tras actualizar (§8.7 del informe).
- Escaneo QR entre pantallas con el ponyfill ZXing en el WebView del APK
  (formato `qr_code`): el escáner de alimentos anda en producción; QR no se
  probó todavía. El tipeo manual es el respaldo siempre operativo.
- Piloto real solo dueño en producción (§10.4): emitir en su Bribay, escanear
  con su MMV de prueba, rutina visible, empezar sesión, revocar y re-vincular.
  Recién con eso, OK para `main` MMV.

## Rollback

Revertir el commit en la rama. El token guardado queda huérfano pero
inofensivo (sin UI que lo use); las sesiones ya empezadas desde la rutina son
sesiones MMV normales y no se borran. El escáner de alimentos no se toca
(formatos parametrizados con el default de siempre).
