# ESTADO (se sobrescribe en cada cierre)
Actualizado: 2026-12-17
Versión (package.json): 0.52.0 · Rama de trabajo: `prueba` · `main` intacto desde módulos 1/2 (no publicar a main sin OK aparte: arrastraría motor GPS + Instrumento).

## Diseño Instrumento (2026-12-17, en `prueba`)
Implementado por módulos con OK de Cooper, en orden M0 → M0b → M1 → Comidas → Entreno/Sueño → Progreso/Ajustes → M2 GPS:
- M0 tokens grafito/lima, tema claro, canal segmentado, guarda de contraste medido.
- M0b modelo derivado puro (`src/domain/instrumento.js`), calculado al vuelo, vigencia desde 2026-12-17: el pasado no se recalcula (decisión de Cooper).
- M1 Hoy: lectura del día, siguiente paso, Caminata/Bicicleta que solo navegan, aviso global de grabación de solo lectura.
- Comidas: cabecera Instrumento, registro en 2 toques con Deshacer 12 s, porción con tope 2.000 g, cena solo si se registra como cena.
- Entreno/Sueño: series individuales persistentes, descanso por hora de fin, día de descanso excluido del puntaje, sueño con horas libres.
- Progreso/Ajustes: comparación contra promedio derivado, peso con rótulos HTML, tema claro/oscuro funcional, backup con aviso sin cifrar.
- M2 Actividad/GPS: solo UI sobre motor congelado (lista + SHA-256 en `src/domain/motorCongelado.js`), feature flag `mv_instrumento_gps`, checkpoint cada 5 s, Pausar a todo el ancho, Terminar solo en pausa, recuperación con hoja Recuperar/Guardar/Descartar, SW en espera durante grabación.

## Salvedades abiertas
- Sin verificación visual en teléfono (360/320), tema claro en dispositivo ni APK con Instrumento: checklist en `docs/checklist-dispositivo-instrumento.md`.
- Matriz de recuperación GPS probada a nivel lógica; falta la tabla fila por fila en dispositivo físico (kill real, batería, reinicio).
- Fuentes Archivo/IBM Plex Mono: stacks definidos, woff2 locales pendientes (subset español ≤120 KB + licencia OFL); fallback del sistema, sin CDN.
- Paneles Instrumento conviven con teselas/filas/pestañas anteriores en Hoy, Entreno y Progreso: retirarlas es decisión de Cooper al verlo en su teléfono.
- Equivalencia bici (450 pasos/km) y macros 30/40/30: constantes declaradas, ajustables con OK.
- Aceptación GPS larga pendiente (mojones Ruta 8 km 24–26, error ≤3 %, pantalla apagada) antes de pedir OK para `main` del motor.
- Decidir visibilidad del repo público y licencia.

## Pendientes anteriores cerrados
Módulos 1–6 de la auditoría 2026-12-14 cerrados en `prueba` (docs, aviso backup, sembrar, CSP, firma, higiene).

## Plantilla de relevo
RELEVO · AAAA-MM-DD · alias · modelo · esfuerzo
Tarea y alcance:
Estado: TERMINADA | A MEDIAS (en qué paso)
HEAD y árbol: <hash> · limpio | con cambios (lista)
Verificado: npm test N/N · build OK o no · manual: sí o no (qué)
NO verificado:
Decisiones (→ DECISIONES.md):
Pendientes (orden):
Siguiente sesión: tipo · modelo · esfuerzo
