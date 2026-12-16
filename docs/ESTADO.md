# ESTADO (se sobrescribe en cada cierre)
Actualizado: 2026-12-14
Versión (package.json): 0.52.0 · Entrega 51 · HEAD previo: cf4148c (prueba y main) + este commit de docs
Línea base histórica: npm test 726/726 · build OK · 27/11/2026 (código de 0896ae4). No es la línea base del HEAD actual.

## Último relevo
Tarea: auditoría de solo lectura del repo (2026-12-14) + revisión externa de Gemini; módulo 1: docs al día y .gitignore defensivo, sin cambios de código.
Archivos: docs/ESTADO.md, AGENTS.md, README.md, .gitignore.
Verificado: repo público confirmado vía GitHub; ícono/splash Android hecho (af77cb3); allowBackup="false" aplicado (e3d7932); caché del SW por compilación (cf4148c); git ls-files por secretos devuelve solo android/app/debug.keystore (ningún .env versionado).
No verificado: npm test y build del HEAD actual (los corre el CI al pushear a prueba); restauración de backups de versiones más antiguas que la anterior en producción; producción en vivo contra el repo.
Ramas: se trabaja en prueba; main es producción. La prueba anterior (36358e0) está en respaldo/prueba-antigua.

## En curso
(nada)

## Pendientes (orden)
1) Aviso «backup sin cifrar» en la UI de Respaldo (el JSON lleva salud y trazos GPS en texto plano).
2) Flag de sembrar() en src/data/db.js: si bulkAdd falla, igual marca semilla=1 y no reintenta.
3) public/_headers con CSP básica compatible con Gemini/Open Food Facts/OSM.
4) Firma: clave de release protegida por .gitignore + tests/firma.test.js (módulo 5, 2026-12-16); decidir visibilidad del repo público y licencia. La debug sigue versionada a propósito; la de release nunca vive en el clon, irá como secreto de CI.
5) Higiene: src/features/maqueta/ sin uso, actions de publicar.yml, Dependabot.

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
Cuota (grupo: % antes → después): Gemini … · Claude/GPT …
