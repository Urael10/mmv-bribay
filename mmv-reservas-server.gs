// Módulo servidor: reservas de turno desde MMV (contrato v1).
// Archivo NUEVO para pegar en el proyecto COPIA de Apps Script. Producción
// intacta: nada de esto se publica sin batería en copia, auditoría de la
// implementación ≥9,5 y doble OK de Cooper (informe
// informe-modulo-servidor-reservas-mmv-2026-12-19.md v2+addendum v3/v4,
// condiciones F1–F5 de la ronda Claude 9,5).
//
// Depende de helpers existentes (Code.gs + módulo vinculación):
// tab/rows/seg/nd/hh/hoyUY/ahoraUY/sumaDias/estado(vence)/horariosTodos_/
// turnosEn(horarios,iso)/H/DIAS_RESERVA/MAX_POR_DIA/
// MAX_ESPERA/iguales/ (firmas vivas verificadas en la copia 2026-12-19;
// agenda propia desde Reservas/Espera, sin agendaDe)
// esAdultoConfirmado_/mmvProp_/mmvActiva_/mmvSecretos_/mmvVerificarToken_/
// mmvPinHuella_/mmvEvento_/mmvPilotos_/mmvHmacHex_/mmvEsPiloto_/
// avisarPromovidos. Orden obligatorio: Code.gs (H) → vinculación → este
// archivo; si H no cargó, el guard de abajo desactiva solo este módulo
// (dispatch ERROR_INTERNO) sin tumbar la app socio.
// Las ediciones en archivos existentes están en EDICIONES-COPIA.md.
//
// Reglas que manda este archivo:
// - socio_id sale SOLO del token firmado; cualquier id en p se ignora.
// - Alcance: el token vivo de vinculación (producción) NO trae campo
//   alcance (payload sid/did/ep/iat/exp). Alineado a ese contrato: sin
//   alcance, el alcance efectivo 'reservas' se deriva en el servidor de
//   la lista MMV_RESERVAS_PILOTO_IDS (misma puerta que mmvPausado_);
//   fuera de esa lista = 'lectura'. Alcance explícito 'lectura' nunca
//   escribe; 'reservas' firmado también vale. La autorización de
//   escritura sigue exigiendo interruptor + piloto en mmvPausado_.
// - Toda escritura MMV bajo mmvConLockEstricto_ propio (LockService
//   getScriptLock, espera acotada, aborta OCUPADO si no consigue). No se
//   usa conLock de producción (continúa sin candado a los 15 s) ni
//   mmvLock_ (getDocumentLock, no excluye al de script).
// - Idempotencia en hoja MmvIdempotencia, vigencia 48 h. Un tercero nunca
//   ejecuta la intención ajena (D1): resuelve sin ejecutar o abandona, y
//   solo con edad mínima de 2 min (F1). Reintento del dueño tras
//   'abandonada' = INTENCION_CADUCADA (F1), con agenda fresca.
// - reconciliarTurno_ solo sobre turnos válidos (F2: en ventana
//   hoy..hoy+7, con clase activa y sin empezar) y antes de responder
//   SIN_CUPO/HAY_CUPO/ESPERA_LLENA (D2): la espera tiene prioridad.
// - Promoción: primero se agrega la reserva (origen 'espera',
//   promovida_en), después se borra la fila de Espera. Sin filas en
//   MmvAvisos al promover (F3): el aviso se deriva de la reserva y
//   MmvAvisos solo guarda el visto.
// - Interruptores separados: MMV_VINCULACION_ACTIVA (lectura) y
//   MMV_RESERVAS_ACTIVA (escritura, nace apagada) + piloto de escritura
//   MMV_RESERVAS_PILOTO_IDS separada del piloto de lectura. Apagado o
//   fuera de piloto de escritura = SERVICIO_PAUSADO.
// - SpreadsheetApp.flush() UNA vez antes de liberar el candado (tras
//   cerrar idempotencia); eventos y mail de promovidos fuera del candado.
// - R7 latencia (batería copia r6: p50 20 s, 6/29 OCUPADO final): la
//   respuesta de escritura NO trae agenda (agenda_pendiente:true; el
//   cliente re-consulta mmvTurnos), huérfanos ajenos NO se resuelven en
//   cada escritura (solo barrido; la promoción la hace reconciliarTurno_
//   del propio turno y el dueño resuelve su en_proceso al reintentar),
//   idempotencia propia por TextFinder sin escanear la hoja, y lecturas
//   dentro del candado acotadas a columnas A:D de Reservas/Espera.
// - R8 (Claude r7 8,2): mmvFilasPorFecha_ hace UNA sola lectura del rango
//   A:ancho y filtra en memoria (sin col A + bloques); dentro del candado
//   socio y dispositivo se reverifican con fila fresca (TextFinder en la
//   columna clave + lectura de esa fila), no con la caché pre-candado;
//   antifuerza fijo de contrato: 60 escrituras/min por dispositivo.
// - R9 (Claude r8 B-1): fecha ilegible con datos en Reservas/Espera frena
//   toda escritura/promoción (NO_DISPONIBLE + evento fecha_ilegible),
//   nunca subcuenta cupo; parser acepta dd/mm/yy, yyyy/mm/dd y con hora.

// Encabezados: EDICIONES-COPIA.md los agrega a H en Code.gs; acá se
// completan defensivamente para que pegar este archivo nunca rompa tab()
// ni trunque columnas si la edición de H quedó a mitad.
var MMV_H_OK_ = false;
try {
  if (typeof H !== 'undefined' && H && Array.isArray(H.Reservas) && Array.isArray(H.Espera)) {
    if (H.Reservas.indexOf('origen') < 0) H.Reservas.push('origen');
    if (H.Reservas.indexOf('promovida_en') < 0) H.Reservas.push('promovida_en');
    if (!H.MmvIdempotencia) H.MmvIdempotencia = ['clave_hash', 'socio_id', 'accion', 'params_hash', 'params_json', 'estado_fila', 'resultado_json', 'creado_en', 'vence_en'];
    if (!H.MmvAvisos) H.MmvAvisos = ['id', 'socio_id', 'fecha', 'hora', 'clase', 'creado_en', 'visto_en'];
    MMV_H_OK_ = true;
  }
} catch (e) { MMV_H_OK_ = false; } // H en TDZ/ausente: no tumbar el proyecto
function mmvDependenciasOk_() {
  return MMV_H_OK_ && typeof tab === 'function' && typeof rows === 'function' &&
    typeof mmvHmacHex_ === 'function' && typeof mmvEsPiloto_ === 'function' &&
    typeof mmvVerificarToken_ === 'function' && typeof reconciliarTurno_ === 'function';
}

var MMV_RESERVAS_VERSION_CONTRATO = 1;
var MMV_IDEM_VIGENCIA_MS = 48 * 3600 * 1000;
var MMV_IDEM_EDAD_ABANDONO_MS = 2 * 60 * 1000; // F1: un tercero no abandona antes
var MMV_ESCRITURAS_MAX_MIN = 60; // R8 contrato fijo: 60 escrituras/min por dispositivo (reintentos OCUPADO incluidos)
var MMV_AVISOS_MAX_FILAS = 200; // tope total de filas de visto (E4/F3)
var MMV_HUERFANOS_POR_ESCRITURA = 0; // R7: huérfanos ajenos solo en barrido, nunca en escritura
var MMV_LOCK_ESPERA_MS = 12000; // R6: cola real medida; cliente corta 20 s y reintenta OCUPADO
var MMV_IDEM_EDAD_MAX_EJECUTAR_MS = MMV_IDEM_EDAD_ABANDONO_MS; // I2: en_proceso sin efecto más viejo no se ejecuta
var MMV_PROMO_SEQ_ = 0; // ronda 2: promovida_en única por promoción (aviso nuevo)
// R6 retención: caché por ejecución (TTL corto) de Socios/Dispositivos/
// horarios. Se limpia al autenticar cada pedido; dentro del candado se
// reusa lo leído segundos antes, no se releen hojas enteras.
var MMV_CACHE_ = { t: 0, socios: null, sociosMap: null, dispositivos: null, turnos: {}, horarios: null };
function mmvCacheLimpiar_() { MMV_CACHE_ = { t: Date.now(), socios: null, sociosMap: null, dispositivos: null, turnos: {}, horarios: null }; }
// R7: leer solo las columnas que usa este módulo (Socios trae foto/wa/
// rutina que no hacen falta y encarecen cada pedido). Rango contiguo
// 1..columna máxima necesaria según H; si H no declara alguna, rows().
function mmvLeerColumnas_(hoja, campos) {
  var enc = H[hoja] || [], max = 0;
  for (var i = 0; i < campos.length; i++) {
    var idx = enc.indexOf(campos[i]);
    if (idx < 0) return rows(hoja, true);
    if (idx + 1 > max) max = idx + 1;
  }
  var sh = tab(hoja), ult = sh.getLastRow();
  if (ult < 2) return [];
  var v = sh.getRange(2, 1, ult - 1, max).getDisplayValues(), out = [];
  for (var f = 0; f < v.length; f++) {
    if (!v[f][0]) continue;
    var o = {};
    campos.forEach(function (c) { o[c] = v[f][enc.indexOf(c)]; });
    out.push(o);
  }
  return out;
}
function mmvCamposSocio_() {
  return ['id', 'nombre', 'pin', 'vence', 'correo', 'cumple'].concat(H.Socios.indexOf('baja') >= 0 ? ['baja'] : []);
}
function mmvCamposDispositivo_() {
  return ['dispositivo_id', 'socio_id', 'estado', 'epoca', 'tope_en', 'pin_huella'];
}
function mmvSocios_() {
  if (!MMV_CACHE_.socios) MMV_CACHE_.socios = mmvLeerColumnas_('Socios', mmvCamposSocio_());
  return MMV_CACHE_.socios;
}
function mmvSociosMap_() {
  if (!MMV_CACHE_.sociosMap) { var m = {}; mmvSocios_().forEach(function (x) { m[nd(x.id)] = x; }); MMV_CACHE_.sociosMap = m; }
  return MMV_CACHE_.sociosMap;
}
function mmvDispositivos_() {
  if (!MMV_CACHE_.dispositivos) MMV_CACHE_.dispositivos = mmvLeerColumnas_('Dispositivos', mmvCamposDispositivo_());
  return MMV_CACHE_.dispositivos;
}
// R8 B3: fila FRESCA por clave, sin caché. TextFinder acotado a la
// columna clave (no a toda la hoja: un valor igual en otra columna no
// calza) + lectura de esa única fila. Si TextFinder no está o no halla
// (formato numérico distinto), escaneo solo de la columna clave.
// Devuelve null si la fila ya no existe (revocación/baja en vuelo).
function mmvFilaFresca_(hoja, campoClave, valor, campos) {
  var enc = H[hoja] || [], iClave = enc.indexOf(campoClave);
  if (iClave < 0) return null;
  var max = 0;
  campos.forEach(function (c) { var i = enc.indexOf(c); if (i + 1 > max) max = i + 1; });
  var sh = tab(hoja), ult = sh.getLastRow();
  if (ult < 2) return null;
  var buscado = String(valor == null ? '' : valor).trim();
  var calza = function (v) {
    var t = String(v == null ? '' : v).trim();
    return t === buscado || (t && buscado && nd(t) === nd(buscado) && /^\d+$/.test(nd(buscado)));
  };
  var filaN = 0, rangoClave = sh.getRange(2, iClave + 1, ult - 1, 1);
  if (typeof rangoClave.createTextFinder === 'function') {
    try {
      var hallada = rangoClave.createTextFinder(buscado).matchEntireCell(true).findNext();
      if (hallada) filaN = hallada.getRow();
    } catch (e) { filaN = 0; }
  }
  if (!filaN) {
    var col = rangoClave.getDisplayValues();
    for (var i = 0; i < col.length; i++) if (calza(col[i][0])) { filaN = i + 2; break; }
  }
  if (!filaN) return null;
  var v = sh.getRange(filaN, 1, 1, max).getDisplayValues()[0] || [];
  if (!calza(v[iClave])) return null; // se corrió entre finder y lectura
  var o = {};
  campos.forEach(function (c) { o[c] = v[enc.indexOf(c)]; });
  return o;
}
function mmvCacheReemplazar_(lista, campoClave, fresco) {
  if (!lista || !fresco) return;
  for (var i = 0; i < lista.length; i++) {
    if (String(lista[i][campoClave]) === String(fresco[campoClave])) { lista[i] = fresco; return; }
  }
  lista.push(fresco);
}
// R6 B3: marcas idempotencia como epoch texto forzado 'e<ms>' (Sheets no
// lo convierte a fecha). Parse robusto: epoch, ISO, dd/mm/yyyy hh:mm:ss.
function mmvEpochTexto_(ms) { return 'e' + String(Math.round(ms)); }
function mmvEpochMs_(v) {
  if (v && typeof v.getTime === 'function') return v.getTime();
  var t = String(v == null ? '' : v).trim();
  var m = /^e(\d{10,})$/.exec(t) || /^(\d{13,})$/.exec(t);
  if (m) return Number(m[1]);
  var d = Date.parse(t); if (!isNaN(d)) return d;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(t);
  if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  return NaN;
}

// ─── Tabla única de contrato/precedencia (E1) ─────────────────────────────
// Fuente única: acción × estado/error × precedencia (menor = primero) ×
// reintentable × se guarda en idempotencia. Si tabla y código discrepan,
// manda la tabla y el test de tests/ falla.
// reintentable: 'auto' = el cliente reintenta solo con la misma clave
// (OCUPADO hasta 2, jitter 400–1200 ms, D3); 'misma_clave' = la clave
// sigue usable tras esperar/reconsultar, sin reintento automático;
// 'no' = respuesta definitiva, el cliente descarta la clave.
// Indeterminado (red/timeout/respuesta no JSON o v≠1): el cliente corta a
// los 20 s, reconsulta mmvTurnos y nunca confirma sin servidor (F5).
var MMV_ESTADOS_OK = ['reservado', 'ya_reservado', 'cancelado', 'ya_cancelado', 'en_espera', 'ya_en_espera', 'fuera_espera', 'ya_fuera_espera'];
var MMV_PRECEDENCIA = {
  NO_AUTORIZADO: 10,          // auth/alcance/adulto/dispositivo/pin_huella/época/tope
  PARAMETROS_INVALIDOS: 20,   // v≠1 o formato de clave/parámetros
  SERVICIO_PAUSADO: 30,       // interruptores o fuera del piloto de escritura
  LIMITE: 40,                 // antifuerza 60/min por dispositivo (contrato R8; sin reintento auto)
  OCUPADO: 50,                // candado estricto no conseguido en LOCK_MS
  CLAVE_REUTILIZADA: 60,      // misma clave, otros parámetros
  INTENCION_CADUCADA: 61,     // F1: dueño reintenta tras 'abandonada'
  NO_DISPONIBLE: 70,          // sin clase, fuera de ventana, fecha pasada (salvo cancelar)
  TURNO_PASADO: 80,           // turno de hoy ya empezado; cancelar empezado/pasado
  ya_reservado: 90, ya_en_espera: 90, ya_cancelado: 90, ya_fuera_espera: 90, // estado natural (ok)
  CUOTA_VENCIDA: 100,
  YA_TIENE_TURNO: 110,
  SIN_CUPO: 120, HAY_CUPO: 120, ESPERA_LLENA: 120,
  reservado: 130, cancelado: 130, en_espera: 130, fuera_espera: 130,
  ERROR_INTERNO: 999          // genérico; detalle solo en log del servidor
};
var MMV_REINTENTABLE = {
  OCUPADO: 'auto', LIMITE: 'misma_clave', SERVICIO_PAUSADO: 'misma_clave',
  ERROR_INTERNO: 'misma_clave'
};
// Errores que NO se guardan en idempotencia: la clave sigue usable
// (o ni siquiera hay clave válida que guardar). El resto de errores de
// negocio y todos los estados ok sí se guardan: reintento = misma
// respuesta con repetido:true y agenda fresca.
var MMV_NO_GUARDAR = ['NO_AUTORIZADO', 'PARAMETROS_INVALIDOS', 'SERVICIO_PAUSADO', 'LIMITE', 'OCUPADO', 'CLAVE_REUTILIZADA', 'INTENCION_CADUCADA', 'ERROR_INTERNO'];
var MMV_CONTRATO_FILAS = (function () {
  var base = ['NO_AUTORIZADO', 'PARAMETROS_INVALIDOS', 'SERVICIO_PAUSADO', 'ERROR_INTERNO'];
  var escritura = ['LIMITE', 'OCUPADO', 'CLAVE_REUTILIZADA', 'INTENCION_CADUCADA', 'NO_DISPONIBLE', 'TURNO_PASADO', 'CUOTA_VENCIDA', 'YA_TIENE_TURNO'];
  var porAccion = {
    mmvTurnos: base.slice(),
    mmvReservar: base.concat(escritura, ['SIN_CUPO', 'reservado', 'ya_reservado']),
    mmvCancelarReserva: base.concat(escritura, ['cancelado', 'ya_cancelado']),
    mmvEspera: base.concat(escritura, ['HAY_CUPO', 'ESPERA_LLENA', 'en_espera', 'ya_en_espera']),
    mmvSalirEspera: base.concat(escritura, ['fuera_espera', 'ya_fuera_espera']),
    mmvAvisoVisto: base.concat(['LIMITE', 'OCUPADO'])
  };
  var filas = [];
  Object.keys(porAccion).forEach(function (accion) {
    var conIdem = accion !== 'mmvTurnos' && accion !== 'mmvAvisoVisto';
    porAccion[accion].forEach(function (resultado) {
      filas.push({
        accion: accion,
        resultado: resultado,
        tipo: MMV_ESTADOS_OK.indexOf(resultado) >= 0 ? 'estado' : 'error',
        precedencia: MMV_PRECEDENCIA[resultado],
        reintentable: MMV_REINTENTABLE[resultado] || 'no',
        guardar_idempotencia: conIdem && MMV_NO_GUARDAR.indexOf(resultado) < 0
      });
    });
  });
  return filas;
})();
var MMV_CONTRATO = {
  version: MMV_RESERVAS_VERSION_CONTRATO,
  antifuerza: {
    max_escrituras_por_minuto: MMV_ESCRITURAS_MAX_MIN, // 60, fijo R8
    ventana: 'minuto_fijo', alcance: 'dispositivo', reintentable: 'misma_clave'
  },
  filas: MMV_CONTRATO_FILAS
};
function mmvContratoFila_(accion, resultado) {
  for (var i = 0; i < MMV_CONTRATO_FILAS.length; i++) {
    var f = MMV_CONTRATO_FILAS[i];
    if (f.accion === accion && f.resultado === resultado) return f;
  }
  return null;
}

// ─── Interruptores y piloto de escritura ──────────────────────────────────
function mmvReservasActiva_() { return mmvProp_('MMV_RESERVAS_ACTIVA') === '1'; }
function mmvReservasPilotos_() {
  return String(mmvProp_('MMV_RESERVAS_PILOTO_IDS') || '').split(',')
    .map(function (x) { return x.trim(); }).filter(Boolean);
}
function mmvEsPilotoReservas_(id) { return mmvReservasPilotos_().indexOf(String(id)) >= 0; }
function mmvPausado_(auth, escritura) {
  if (!mmvActiva_()) return true;
  if (escritura && (!mmvReservasActiva_() || !mmvEsPilotoReservas_(auth.socio.id))) return true;
  return false;
}

function mmvFallo_(codigo) { var e = new Error(codigo); e.codigoMmv = codigo; return e; }
function mmvErrorResp_(codigo, extra) {
  var r = { ok: false, v: MMV_RESERVAS_VERSION_CONTRATO, error: codigo };
  if (extra) Object.keys(extra).forEach(function (k) { r[k] = extra[k]; });
  return r;
}

// Candado estricto propio (B3): si no se consigue en la espera acotada,
// aborta con CONCURRENCY_TIMEOUT (→ OCUPADO) sin ejecutar fn. Nunca
// continúa sin candado como el conLock de producción.
function mmvConLockEstricto_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(MMV_LOCK_ESPERA_MS)) {
    var e = new Error('OCUPADO'); e.codigo = 'CONCURRENCY_TIMEOUT'; throw e;
  }
  try { return fn(); } catch (e) {
    // Ronda 2: si fn escribió y después falló, flush ANTES de soltar el
    // candado: lo escrito queda persistido y visible para el próximo.
    try { SpreadsheetApp.flush(); } catch (x) {}
    throw e;
  } finally { lock.releaseLock(); }
}

// ─── Autenticación con alcance ────────────────────────────────────────────
// Orden de precedencia: auth/alcance (10) antes que formato (20) y que
// SERVICIO_PAUSADO (30). Por eso acá NO se miran los interruptores: un
// token de lectura escribiendo con el servicio pausado recibe
// NO_AUTORIZADO. Sin secretos no se puede verificar firma: NO_AUTORIZADO.
// Reverifica en cada pedido (y la escritura reverifica dentro del
// candado): firma, alcance, socio existente y adulto activo (fail-closed:
// menor o sin cumple válido = NO_AUTORIZADO), dispositivo activo, época,
// tope 90 días y pin_huella (cambio de PIN corta).
function mmvAutenticar_(p, alcanceRequerido, escritura) {
  mmvCacheLimpiar_();
  var secretos = mmvSecretos_();
  if (!secretos) return { error: 'NO_AUTORIZADO' };
  var d = mmvVerificarToken_(secretos.token, p && p.token);
  if (!d) return { error: 'NO_AUTORIZADO' };
  var socio = mmvSocios_().filter(function (s) { return String(s.id) === String(d.sid); })[0] || null;
  if (!socio || socio.baja || !esAdultoConfirmado_(socio.cumple, hoyUY())) return { error: 'NO_AUTORIZADO' };
  // Token vivo sin alcance: efectivo según piloto de reservas (ver cabecera).
  var alcance = (d.alcance === 'reservas' || (!d.alcance && mmvEsPilotoReservas_(socio.id))) ? 'reservas' : 'lectura';
  if (alcanceRequerido === 'reservas' && alcance !== 'reservas') return { error: 'NO_AUTORIZADO' };
  if (!escritura) {
    // Lectura: piloto de lectura o piloto de reservas (quien puede
    // escribir tiene que poder leer su agenda). Listas vacías = cerrado.
    if (!mmvEsPiloto_(socio.id) && !mmvEsPilotoReservas_(socio.id)) return { error: 'NO_AUTORIZADO' };
  }
  var auth = { socio: socio, alcance: alcance, did: d.did, payload: d, secretos: secretos };
  if (!mmvReverificarDispositivo_(auth)) return { error: 'NO_AUTORIZADO' };
  return auth;
}
function mmvReverificarDispositivo_(auth, dispFresco) {
  var disp = dispFresco !== undefined ? dispFresco :
    mmvDispositivos_().filter(function (x) { return String(x.dispositivo_id) === String(auth.did); })[0];
  if (!disp || String(disp.socio_id) !== String(auth.socio.id)) return false;
  if (disp.estado !== 'activo' || Number(disp.epoca) !== auth.payload.ep) return false;
  auth.topeMs = Date.parse(disp.tope_en);
  if (!(auth.topeMs > Date.now())) return false;
  if (!iguales(String(disp.pin_huella || ''), mmvPinHuella_(auth.secretos.token, auth.socio.id, auth.socio.pin))) return false;
  return true;
}
// Dentro del candado (R8 B3): socio y dispositivo con FILA FRESCA leída
// tras tomar el candado (mmvFilaFresca_), nunca la caché de la
// autenticación previa: una revocación/baja/cambio de PIN que aterrizó
// mientras este pedido esperaba el candado frena la escritura acá.
// La fila fresca reemplaza la entrada en caché para que la foto del
// núcleo (mmvCargar_/sociosMap) tampoco use datos viejos del propio socio.
function mmvReverificarEnCandado_(auth, escritura) {
  var socio = mmvFilaFresca_('Socios', 'id', auth.socio.id, mmvCamposSocio_());
  if (!socio || socio.baja || !esAdultoConfirmado_(socio.cumple, hoyUY())) return 'NO_AUTORIZADO';
  auth.socio = socio;
  mmvCacheReemplazar_(MMV_CACHE_.socios, 'id', socio);
  if (MMV_CACHE_.sociosMap) MMV_CACHE_.sociosMap[nd(socio.id)] = socio;
  var disp = mmvFilaFresca_('Dispositivos', 'dispositivo_id', auth.did, mmvCamposDispositivo_());
  mmvCacheReemplazar_(MMV_CACHE_.dispositivos, 'dispositivo_id', disp);
  if (!mmvReverificarDispositivo_(auth, disp)) return 'NO_AUTORIZADO';
  if (mmvPausado_(auth, escritura)) return 'SERVICIO_PAUSADO';
  return null;
}

// Antifuerza de escrituras: 60/min por dispositivo (contrato R8, ver
// MMV_CONTRATO.antifuerza; CacheService, ventana
// fija por minuto; el contador no es atómico y la caché puede desalojar:
// defensa en profundidad, igual que el canje). Las lecturas no cuentan.
// Si la caché falla se sigue sin contador (falla abierta declarada).
function mmvAntifuerzaEscritura_(did) {
  try {
    var cache = CacheService.getScriptCache();
    var clave = 'mmv_esc_' + String(did) + '_' + Math.floor(Date.now() / 60000);
    var n = (Number(cache.get(clave)) || 0) + 1;
    cache.put(clave, String(n), 120);
    return n <= MMV_ESCRITURAS_MAX_MIN;
  } catch (e) { return true; }
}

// ─── Formato de parámetros (precedencia 20) ───────────────────────────────
function mmvFechaReal_(f) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(f || ''));
  if (!m) return false;
  var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
function mmvValidarEscritura_(p) {
  if (!p || p.v !== MMV_RESERVAS_VERSION_CONTRATO) return null;
  var fecha = String(p.fecha || ''), hora = String(p.hora || '');
  var clase = String(p.clase || '').trim(), clave = String(p.idempotencia || '');
  if (!mmvFechaReal_(fecha)) return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return null;
  if (!clase || clase.length > 60) return null;
  if (!/^[A-Za-z0-9:_-]{8,128}$/.test(clave)) return null;
  return { fecha: fecha, hora: hora, clase: clase, clave: clave };
}

// ─── Foto de hojas para una escritura ─────────────────────────────────────
// Una sola lectura de Reservas/Espera/Socios por escritura (presupuesto de
// retención D3). Las mutaciones van a la hoja y a la foto a la vez; los
// borrados ajustan los números de fila de la foto. Quien llama tiene el
// candado estricto tomado (salvo reconciliarTurno_ desde la app socio,
// que ya corre dentro de su conLock: mismo candado de script).
// Ronda 3: hora de celda normalizada a HH:MM (display puede venir
// '6:00 PM' o '18.00' según regional). Ilegible = texto recortado, que
// nunca calza con una hora válida del contrato.
function mmvHoraNorm_(v) {
  var t = String(v == null ? '' : v).trim();
  // Ronda 4: segundos opcionales y a. m./p. m. con espacios y puntos
  // ('6:00 p. m.', '6:00:00 PM', '18:00:00'). Con am/pm la hora debe ser
  // 1..12; si no, ilegible (se devuelve el texto y la escritura frena).
  var m = /^(\d{1,2})\s*[:.hH]\s*(\d{2})(?:\s*[:.]\s*(\d{2}))?\s*([aApP])?\.?\s*[mM]?\.?$/.exec(t);
  if (!m || (t.match(/[a-zA-Z]/g) && !m[4])) return hh(t);
  var h = +m[1];
  if (+m[2] > 59 || (m[3] !== undefined && +m[3] > 59)) return t;
  if (m[4]) {
    if (h < 1 || h > 12) return t;
    var pm = m[4].toLowerCase() === 'p';
    if (pm && h < 12) h += 12;
    if (!pm && h === 12) h = 0;
  }
  if (h > 23) return t;
  return (h < 10 ? '0' : '') + h + ':' + m[2];
}
function mmvHoraValida_(h) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(h || '')); }
// R8 B1: UNA sola lectura del rango A:ancho (A:D en escritura) y filtro
// por fecha en memoria. Antes: col A + un getRange por bloque contiguo
// (varias llamadas API dentro del candado si las fechas venían mezcladas).
function mmvFilasPorFecha_(sh, ancho, pred) {
  var ult = sh.getLastRow(), out = [];
  out.ilegibles = 0; // R9 B-1: filas con datos y fecha no parseable
  if (ult < 2) return out;
  var v = sh.getRange(2, 1, ult - 1, ancho).getDisplayValues();
  for (var i = 0; i < v.length; i++) {
    var f = mmvFechaISO_(v[i][0]);
    if (f && pred(f)) out.push({ fila: i + 2, v: v[i] });
    else if (!f && v[i].some(function (c) { return String(c == null ? '' : c).trim() !== ''; })) out.ilegibles++;
  }
  return out;
}
function mmvCargar_(fechaFoco) {
  fechaFoco = mmvFechaISO_(fechaFoco) || fechaFoco; // R3
  var hoy = hoyUY();
  var shR = tab('Reservas'), shE = tab('Espera');
  var ultR = shR.getLastRow(), ultE = shE.getLastRow();
  var esFoco = function (f) { return f === fechaFoco; };
  var filasR = mmvFilasPorFecha_(shR, 4, esFoco), filasE = mmvFilasPorFecha_(shE, 4, esFoco);
  var reservas = filasR.map(function (x) {
    return {
      fila: x.fila, fecha: fechaFoco, hora: mmvHoraNorm_(x.v[1]), clase: String(x.v[2] || '').trim(),
      id: String(x.v[3] || ''), nombre: '', origen: '', promovida_en: ''
    };
  });
  var espera = filasE.map(function (x) {
    return {
      fila: x.fila, fecha: fechaFoco, hora: mmvHoraNorm_(x.v[1]), clase: String(x.v[2] || '').trim(),
      id: String(x.v[3] || ''), nombre: ''
    };
  });
  var socios = mmvSociosMap_();
  // Ronda 4: hora ilegible en la fecha foco (Reservas/Espera) no cuenta
  // como libre ni como ocupada: frena la escritura (ver mmvEscritura_).
  var horasIlegibles = reservas.concat(espera).filter(function (r) { return !mmvHoraValida_(r.hora); }).length;
  return {
    fecha: fechaFoco, hoy: hoy, shR: shR, shE: shE, horasIlegibles: horasIlegibles,
    fechasIlegibles: (filasR.ilegibles || 0) + (filasE.ilegibles || 0),
    reservas: reservas, espera: espera, socios: socios,
    lastR: ultR, lastE: ultE
  };
}
function mmvReservasTurno_(snap, fecha, hora, clase) {
  return snap.reservas.filter(function (r) { return r.fecha === fecha && r.hora === hora && r.clase === clase; });
}
function mmvEsperaTurno_(snap, fecha, hora, clase) {
  return snap.espera.filter(function (r) { return r.fecha === fecha && r.hora === hora && r.clase === clase; });
}
function mmvReservasDia_(snap, id, fecha) {
  return snap.reservas.filter(function (r) { return r.fecha === fecha && nd(r.id) === nd(id); });
}
function mmvFilaEs_(v, filaObj) {
  return mmvFechaISO_(v[0]) === filaObj.fecha && mmvHoraNorm_(v[1]) === filaObj.hora &&
    String(v[2] || '') === filaObj.clase && nd(v[3]) === nd(filaObj.id);
}
// B3: antes de borrar por número de foto se revalida la identidad
// (socio+fecha+hora+clase) contra la hoja viva. Si la fila se corrió por
// un escritor externo, se busca la identidad en la hoja y se borra esa;
// si ya no existe, no se borra nada. Nunca se borra la fila de otro.
function mmvBorrarFila_(snap, hoja, filaObj) {
  var sh = hoja === 'Reservas' ? snap.shR : snap.shE;
  var lista = hoja === 'Reservas' ? snap.reservas : snap.espera;
  var filaReal = 0;
  // R6: primero solo la fila esperada (4 columnas); escaneo acotado a
  // A:D solo si se corrió. Nunca releer la hoja entera por borrado.
  if (filaObj.fila >= 2) {
    var v1 = sh.getRange(filaObj.fila, 1, 1, 4).getDisplayValues();
    if (v1[0] && mmvFilaEs_(v1[0], filaObj)) filaReal = filaObj.fila;
  }
  if (!filaReal) {
    var ult = sh.getLastRow();
    if (ult >= 2) {
      var v = sh.getRange(2, 1, ult - 1, 4).getDisplayValues();
      for (var i = 0; i < v.length; i++) if (mmvFilaEs_(v[i], filaObj)) { filaReal = i + 2; break; }
    }
  }
  if (filaReal) {
    sh.deleteRow(filaReal);
    lista.forEach(function (r) { if (r.fila > filaReal) r.fila--; });
    if (hoja === 'Reservas') snap.lastR = Math.max(0, snap.lastR - 1);
    else snap.lastE = Math.max(0, snap.lastE - 1);
  }
  var k = lista.indexOf(filaObj);
  if (k >= 0) lista.splice(k, 1);
  return !!filaReal;
}
function mmvAgregarReserva_(snap, fecha, hora, clase, socio, origen, promovidaEn) {
  var ancho = Math.max(H.Reservas.length, 8);
  var fila = [];
  for (var i = 0; i < ancho; i++) fila.push('');
  fila[0] = fecha; fila[1] = hora; fila[2] = clase; fila[3] = socio.id; fila[4] = socio.nombre;
  fila[5] = hoyUY() + ' ' + ahoraUY();
  fila[H.Reservas.indexOf('origen')] = origen || '';
  fila[H.Reservas.indexOf('promovida_en')] = promovidaEn || '';
  snap.shR.appendRow(seg(fila));
  snap.lastR = snap.lastR + 1; // R7: bajo candado appendRow va tras la última fila conocida
  var obj = {
    fila: snap.lastR, fecha: fecha, hora: hora, clase: clase, id: String(socio.id),
    nombre: String(socio.nombre || ''), origen: origen || '', promovida_en: promovidaEn || ''
  };
  snap.reservas.push(obj);
  return obj;
}
function mmvAgregarEspera_(snap, fecha, hora, clase, socio) {
  snap.shE.appendRow(seg([fecha, hora, clase, socio.id, socio.nombre, hoyUY() + ' ' + ahoraUY()]));
  snap.lastE = snap.lastE + 1;
  var obj = { fila: snap.lastE, fecha: fecha, hora: hora, clase: clase, id: String(socio.id), nombre: String(socio.nombre || '') };
  snap.espera.push(obj);
  return obj;
}
function mmvQuitarEsperaSnap_(snap, id, fecha, hora, clase) {
  // Sin hora/clase: todas las del día (alcanzó MAX_POR_DIA). Borrado de
  // abajo hacia arriba para no mover las filas que faltan borrar.
  var victimas = snap.espera.filter(function (r) {
    return r.fecha === fecha && nd(r.id) === nd(id) && (!hora || (r.hora === hora && r.clase === clase));
  }).sort(function (a, b) { return b.fila - a.fila; });
  victimas.forEach(function (r) { mmvBorrarFila_(snap, 'Espera', r); });
  return victimas.length;
}

// ─── Turno válido (F2) y validación de disponibilidad ─────────────────────
function mmvActivo_(v) {
  return v === true || v === 1 || /^(1|si|sí|true|activo)$/i.test(String(v == null ? '' : v).trim());
}
function mmvTurnosDia_(fecha) {
  if (MMV_CACHE_.turnos[fecha]) return MMV_CACHE_.turnos[fecha];
  if (!MMV_CACHE_.horarios) MMV_CACHE_.horarios = horariosTodos_(); // R7: 1 lectura por ejecución, no por día
  var out = turnosEn(MMV_CACHE_.horarios, fecha).filter(function (t) {
    return t.activo === undefined || mmvActivo_(t.activo);
  }).map(function (t) {
    return { hora: mmvHoraNorm_(t.hora), clase: String(t.clase || '').trim(), cupo: Number(t.cupo) || 0 };
  });
  MMV_CACHE_.turnos[fecha] = out;
  return out;
}
function mmvHorarioTurno_(fecha, hora, clase) {
  return mmvTurnosDia_(fecha).filter(function (t) { return t.hora === hora && t.clase === clase; })[0] || null;
}
function mmvTurnoValido_(fecha, hora, clase) {
  var hoy = hoyUY();
  if (fecha < hoy || fecha > sumaDias(hoy, DIAS_RESERVA)) return null;
  if (fecha === hoy && hora <= ahoraUY()) return null; // ya empezó: no promueve ni avisa
  return mmvHorarioTurno_(fecha, hora, clase);
}
// Precedencia NO_DISPONIBLE (70) → TURNO_PASADO (80) para reservar/espera.
function mmvValidarDisponible_(turno) {
  var hoy = hoyUY();
  var t = mmvHorarioTurno_(turno.fecha, turno.hora, turno.clase);
  if (turno.fecha < hoy || turno.fecha > sumaDias(hoy, DIAS_RESERVA) || !t) throw mmvFallo_('NO_DISPONIBLE');
  if (turno.fecha === hoy && turno.hora <= ahoraUY()) throw mmvFallo_('TURNO_PASADO');
  return t;
}
function mmvCuotaOk_(socio) {
  var e = estado(mmvFechaISO_(socio.vence) || socio.vence); // R3
  return e === 'Activa' || e === 'Por vencer';
}

// ─── Reconciliación y promoción (C1/D2/F2/F3) ─────────────────────────────
// «Cupo libre + válido esperando → promover», en orden de lista, hasta
// llenar o agotar válidos. Quien no cumple (sin socio, cuota vencida, ya
// tiene turno ese día/a esa hora) sale de la lista, como hoy. Limpia a
// quien esté en Reservas y Espera a la vez (manda Reservas). Idempotente:
// correrla dos veces no cambia nada la segunda. Solo turnos válidos (F2).
// Orden de promoción: agregar reserva → borrar espera (un corte entre
// ambos deja duplicado en Espera que la próxima reconciliación limpia;
// nunca pierde al promovido). Sin fila en MmvAvisos (F3): el aviso se
// deriva de origen='espera' + promovida_en. 'salida' recibe promovidos
// {s,f,hora,clase,dia} formato vivo para avisarPromovidos (usa s.correo;
// s sale de rows('Socios') e incluye correo).
// Sin candado propio: quien llama ya lo tiene.
function reconciliarTurno_(fecha, hora, clase, salida, snap) {
  fecha = mmvFechaISO_(fecha) || fecha; // R3
  hora = mmvHoraNorm_(hora);
  salida = salida || [];
  var t = mmvTurnoValido_(fecha, hora, clase);
  if (!t) return 0;
  if (!snap || snap.fecha !== fecha) snap = mmvCargar_(fecha);
  if (snap.horasIlegibles || snap.fechasIlegibles) return 0; // no promover contando mal el cupo
  var cambios = 0;
  var reservados = {};
  mmvReservasTurno_(snap, fecha, hora, clase).forEach(function (r) { reservados[nd(r.id)] = 1; });
  mmvEsperaTurno_(snap, fecha, hora, clase)
    .filter(function (r) { return reservados[nd(r.id)]; })
    .sort(function (a, b) { return b.fila - a.fila; })
    .forEach(function (r) { mmvBorrarFila_(snap, 'Espera', r); cambios++; });
  var promovidos = 0;
  while (mmvReservasTurno_(snap, fecha, hora, clase).length < t.cupo) {
    var cola = mmvEsperaTurno_(snap, fecha, hora, clase);
    if (!cola.length) break;
    var cand = cola[0];
    var s = snap.socios[nd(cand.id)];
    var suyas = s ? mmvReservasDia_(snap, s.id, fecha) : [];
    if (!s || s.baja || !mmvCuotaOk_(s) || suyas.length >= MAX_POR_DIA ||
        suyas.some(function (r) { return r.hora === hora; })) {
      mmvBorrarFila_(snap, 'Espera', cand);
      cambios++;
      continue;
    }
    mmvAgregarReserva_(snap, fecha, hora, clase, s, 'espera', new Date().toISOString() + '#' + (++MMV_PROMO_SEQ_));
    mmvBorrarFila_(snap, 'Espera', cand);
    cambios++;
    var diaCompleto = suyas.length + 1 >= MAX_POR_DIA;
    if (diaCompleto) mmvQuitarEsperaSnap_(snap, s.id, fecha);
    salida.push({ s: s, f: fecha, hora: hora, clase: clase, dia: diaCompleto });
    promovidos++;
  }
  // R7: sin flush propio; quien llama flushea una vez (escritura/barrido).
  return promovidos;
}

// ─── Núcleos tipados, sin candado propio ──────────────────────────────────
// Un solo lugar para las reglas (paridad app socio/MMV por construcción
// cuando la app socio los llame mapeando a sus mensajes de siempre; ver
// EDICIONES-COPIA.md). Devuelven el estado ok o lanzan {codigoMmv}.
// Regla turno posterior al vence: queda la vigente (si hoy la cuota está
// activa se puede reservar fecha > vence); prohibirlo es decisión abierta
// de Cooper y cambiaría también la app socio.
function reservarNucleo_(socio, turno, salida, snap) {
  var t = mmvValidarDisponible_(turno);
  reconciliarTurno_(turno.fecha, turno.hora, turno.clase, salida, snap); // D2: espera primero
  var s = snap.socios[nd(socio.id)] || socio;
  var suyas = mmvReservasDia_(snap, s.id, turno.fecha);
  if (suyas.some(function (r) { return r.hora === turno.hora && r.clase === turno.clase; })) return 'ya_reservado';
  if (!mmvCuotaOk_(s)) throw mmvFallo_('CUOTA_VENCIDA');
  if (suyas.length >= MAX_POR_DIA || suyas.some(function (r) { return r.hora === turno.hora; })) throw mmvFallo_('YA_TIENE_TURNO');
  if (mmvReservasTurno_(snap, turno.fecha, turno.hora, turno.clase).length >= t.cupo) throw mmvFallo_('SIN_CUPO');
  mmvAgregarReserva_(snap, turno.fecha, turno.hora, turno.clase, s, 'mmv', '');
  // Estando en espera del mismo turno: sale de la espera (de todo el día
  // si alcanzó MAX_POR_DIA), paridad con reservarInterno_ de la app socio.
  if (suyas.length + 1 >= MAX_POR_DIA) mmvQuitarEsperaSnap_(snap, s.id, turno.fecha);
  else mmvQuitarEsperaSnap_(snap, s.id, turno.fecha, turno.hora, turno.clase);
  return 'reservado';
}
function cancelarNucleo_(socio, turno, salida, snap) {
  var hoy = hoyUY();
  if (turno.fecha > sumaDias(hoy, DIAS_RESERVA)) throw mmvFallo_('NO_DISPONIBLE');
  if (turno.fecha < hoy || (turno.fecha === hoy && turno.hora <= ahoraUY())) throw mmvFallo_('TURNO_PASADO');
  var suyas = mmvReservasDia_(snap, socio.id, turno.fecha);
  var propia = suyas.filter(function (r) { return r.hora === turno.hora && r.clase === turno.clase; })[0];
  if (!propia) {
    // Guarda v1: reserva propia en otra clase a la misma hora = probable
    // error de clase del cliente; no se finge una cancelación.
    if (suyas.some(function (r) { return r.hora === turno.hora; })) throw mmvFallo_('NO_DISPONIBLE');
    if (!mmvHorarioTurno_(turno.fecha, turno.hora, turno.clase)) throw mmvFallo_('NO_DISPONIBLE');
    // R3: corte tras borrar la reserva (o solo residuo): quitar la
    // espera propia ANTES de reconciliar, si no se re-promueve a sí mismo.
    mmvQuitarEsperaSnap_(snap, socio.id, turno.fecha, turno.hora, turno.clase);
    reconciliarTurno_(turno.fecha, turno.hora, turno.clase, salida, snap); // D2 también en ya_cancelado
    return 'ya_cancelado';
  }
  // Ronda 2/3: cancelar quita PRIMERO la espera propia y después TODAS
  // las filas propias de ese turno (duplicadas por corte/carrera),
  // antes de reconciliar: un corte entre borrados nunca deja residuo
  // que se re-promueva a sí mismo. Respuesta fiel: cancelado y agenda
  // sin ese turno.
  mmvQuitarEsperaSnap_(snap, socio.id, turno.fecha, turno.hora, turno.clase);
  mmvReservasTurno_(snap, turno.fecha, turno.hora, turno.clase)
    .filter(function (r) { return nd(r.id) === nd(socio.id); })
    .sort(function (a, b) { return b.fila - a.fila; })
    .forEach(function (r) { mmvBorrarFila_(snap, 'Reservas', r); });
  reconciliarTurno_(turno.fecha, turno.hora, turno.clase, salida, snap);
  return 'cancelado';
}
function esperaNucleo_(socio, turno, salida, snap) {
  var t = mmvValidarDisponible_(turno);
  reconciliarTurno_(turno.fecha, turno.hora, turno.clase, salida, snap); // D2
  var s = snap.socios[nd(socio.id)] || socio;
  var cola = mmvEsperaTurno_(snap, turno.fecha, turno.hora, turno.clase);
  if (cola.some(function (r) { return nd(r.id) === nd(s.id); })) return 'ya_en_espera';
  if (!mmvCuotaOk_(s)) throw mmvFallo_('CUOTA_VENCIDA');
  var suyas = mmvReservasDia_(snap, s.id, turno.fecha);
  if (suyas.length >= MAX_POR_DIA || suyas.some(function (r) { return r.hora === turno.hora; })) throw mmvFallo_('YA_TIENE_TURNO');
  if (mmvReservasTurno_(snap, turno.fecha, turno.hora, turno.clase).length < t.cupo) throw mmvFallo_('HAY_CUPO');
  if (cola.length >= MAX_ESPERA) throw mmvFallo_('ESPERA_LLENA');
  mmvAgregarEspera_(snap, turno.fecha, turno.hora, turno.clase, s);
  return 'en_espera';
}
function salirEsperaNucleo_(socio, turno, salida, snap) {
  var hoy = hoyUY();
  if (turno.fecha < hoy || turno.fecha > sumaDias(hoy, DIAS_RESERVA)) throw mmvFallo_('NO_DISPONIBLE');
  // Salir de la espera de un turno ya empezado se permite (no promueve a
  // nadie: reconciliarTurno_ ignora turnos empezados, F2).
  var estaba = mmvEsperaTurno_(snap, turno.fecha, turno.hora, turno.clase)
    .some(function (r) { return nd(r.id) === nd(socio.id); });
  if (!estaba) {
    reconciliarTurno_(turno.fecha, turno.hora, turno.clase, salida, snap); // D2
    return 'ya_fuera_espera';
  }
  mmvQuitarEsperaSnap_(snap, socio.id, turno.fecha, turno.hora, turno.clase);
  reconciliarTurno_(turno.fecha, turno.hora, turno.clase, salida, snap);
  return 'fuera_espera';
}
var MMV_NUCLEOS = {
  mmvReservar: reservarNucleo_,
  mmvCancelarReserva: cancelarNucleo_,
  mmvEspera: esperaNucleo_,
  mmvSalirEspera: salirEsperaNucleo_
};
var MMV_ESTADO_NATURAL = {
  mmvReservar: 'reservado', mmvCancelarReserva: 'cancelado',
  mmvEspera: 'en_espera', mmvSalirEspera: 'fuera_espera'
};
function mmvEfectoPresente_(accion, socioId, turno, snap) {
  var reserva = mmvReservasTurno_(snap, turno.fecha, turno.hora, turno.clase)
    .some(function (r) { return nd(r.id) === nd(socioId); });
  var enEspera = mmvEsperaTurno_(snap, turno.fecha, turno.hora, turno.clase)
    .some(function (r) { return nd(r.id) === nd(socioId); });
  if (accion === 'mmvReservar') return reserva;
  if (accion === 'mmvCancelarReserva') return !reserva;
  if (accion === 'mmvEspera') return enEspera || reserva; // promovido también es efecto
  if (accion === 'mmvSalirEspera') return !enEspera;
  return false;
}
// Chequeo post-escritura (opción b de §4 mientras la app socio siga con
// conLock que continúa sin candado): si la carrera rompió el invariante
// del turno se registra evento para corrección manual del coach; nunca se
// borra una reserva en silencio.
function mmvChequeoInvariante_(turno, snap, eventos) {
  var t = mmvHorarioTurno_(turno.fecha, turno.hora, turno.clase);
  if (!t) return;
  var filas = mmvReservasTurno_(snap, turno.fecha, turno.hora, turno.clase);
  var vistos = {}, duplicado = false;
  filas.forEach(function (r) { if (vistos[nd(r.id)]) duplicado = true; vistos[nd(r.id)] = 1; });
  if (filas.length > t.cupo || duplicado) {
    eventos.push({
      tipo: 'reserva_conflicto', socio: '',
      detalle: turno.fecha + '|' + turno.hora + '|' + turno.clase + '|' +
        filas.map(function (r) { return r.id; }).join(',')
    });
  }
}

// ─── Idempotencia (hoja única fuente de verdad, 48 h) ─────────────────────
function mmvClaveHash_(secretos, clave) { return mmvHmacHex_(secretos.token, 'mmv-idem|' + clave); }
function mmvParamsHash_(secretos, socioId, accion, turno) {
  return mmvHmacHex_(secretos.token, ['mmv-params', socioId, accion, turno.fecha, turno.hora, turno.clase].join('|'));
}
function mmvIdemLeer_() {
  var sh = tab('MmvIdempotencia');
  var v = sh.getDataRange().getDisplayValues(), filas = [];
  for (var i = 1; i < v.length; i++) {
    if (!v[i][0]) continue;
    var f = { fila: i + 1 };
    H.MmvIdempotencia.forEach(function (k, n) { f[k] = String(v[i][n] || ''); });
    filas.push(f);
  }
  return { sh: sh, filas: filas };
}
// R7: buscar SOLO la fila propia por clave_hash (TextFinder del lado
// servidor) en vez de leer MmvIdempotencia entera en cada escritura.
// Sin TextFinder (simulación vieja) cae a escaneo acotado por columnas.
function mmvIdemPropia_(claveHash) {
  var sh = tab('MmvIdempotencia');
  var filaN = 0, ultIdem = sh.getLastRow();
  var rangoClave = ultIdem >= 2 ? sh.getRange(2, 1, ultIdem - 1, 1) : null;
  if (rangoClave && typeof rangoClave.createTextFinder === 'function') {
    // R8: finder acotado a la columna clave_hash; un hash igual dentro de
    // params_json/resultado_json de otra fila no puede calzar.
    var finderOk = true;
    try {
      var hallada = rangoClave.createTextFinder(claveHash).matchEntireCell(true).findNext();
      if (hallada) filaN = hallada.getRow();
    } catch (e) { finderOk = false; }
    if (finderOk && !filaN) return { sh: sh, propia: null }; // TextFinder manda: sin escaneo
    if (!finderOk) { // finder roto: escaneo acotado col A
      var colF = rangoClave.getDisplayValues();
      for (var j = 0; j < colF.length; j++) if (String(colF[j][0]) === claveHash) { filaN = j + 2; break; }
    }
  } else {
    var ult = sh.getLastRow();
    var colA = ult >= 2 ? sh.getRange(2, 1, ult - 1, 1).getDisplayValues() : [];
    for (var i = 0; i < colA.length; i++) if (String(colA[i][0]) === claveHash) { filaN = i + 2; break; }
  }
  if (!filaN) return { sh: sh, propia: null };
  var v = sh.getRange(filaN, 1, 1, H.MmvIdempotencia.length).getDisplayValues()[0] || [];
  if (String(v[0] || '') !== claveHash) return { sh: sh, propia: null }; // se corrió: no es la propia
  var f = { fila: filaN };
  H.MmvIdempotencia.forEach(function (k, n) { f[k] = String(v[n] || ''); });
  return { sh: sh, propia: f };
}
function mmvIdemSet_(sh, fila, campo, valor) {
  sh.getRange(fila, H.MmvIdempotencia.indexOf(campo) + 1).setValue(valor);
}
function mmvResultadoValido_(r) {
  if (!r || typeof r !== 'object') return false;
  if (r.estado) return MMV_ESTADOS_OK.indexOf(r.estado) >= 0 && !r.error;
  return !!r.error && MMV_PRECEDENCIA[r.error] !== undefined;
}
// I1: estado_fila y resultado_json se escriben juntos (setValues en una
// sola llamada si las columnas son adyacentes; si no, resultado primero
// y estado después, nunca ok sin resultado válido). Estado o resultado
// inválidos = error, no se escribe nada.
function mmvIdemCerrar_(sh, fila, estadoFila, resultado) {
  if (estadoFila === 'terminado' && !mmvResultadoValido_(resultado)) {
    throw new Error('mmvIdemCerrar_: terminado sin resultado válido');
  }
  if (estadoFila === 'abandonada' && resultado) {
    throw new Error('mmvIdemCerrar_: abandonada con resultado');
  }
  if (estadoFila !== 'terminado' && estadoFila !== 'abandonada') {
    throw new Error('mmvIdemCerrar_: estado_fila inválido ' + estadoFila);
  }
  var json = resultado ? JSON.stringify(resultado) : '';
  var cE = H.MmvIdempotencia.indexOf('estado_fila') + 1;
  var cR = H.MmvIdempotencia.indexOf('resultado_json') + 1;
  if (cR === cE + 1) sh.getRange(fila, cE, 1, 2).setValues([[estadoFila, json]]);
  else if (cE === cR + 1) sh.getRange(fila, cR, 1, 2).setValues([[json, estadoFila]]);
  else { mmvIdemSet_(sh, fila, 'resultado_json', json); mmvIdemSet_(sh, fila, 'estado_fila', estadoFila); }
}
// Resuelve huérfanos en_proceso SIN ejecutar (D1), con edad mínima de
// 2 min (F1): efecto presente → terminado con el estado natural; efecto
// ausente → abandonada. Después reconcilia el turno (D2). Nunca ejecuta
// la intención ajena. Devuelve cuántos cerró. B1: sin caché de fotos.
function mmvResolverHuerfanos_(idem, excluirClaveHash, max, salida, eventos, snapCache) {
  var ahora = Date.now(), cerrados = 0;
  var huerfanos = idem.filas.filter(function (f) {
    return f.estado_fila === 'en_proceso' && f.clave_hash !== excluirClaveHash &&
      ahora - (mmvEpochMs_(f.creado_en) || 0) >= MMV_IDEM_EDAD_ABANDONO_MS;
  }).sort(function (a, b) { return (mmvEpochMs_(a.creado_en) || 0) - (mmvEpochMs_(b.creado_en) || 0); });
  for (var i = 0; i < huerfanos.length && cerrados < max; i++) {
    var f = huerfanos[i];
    try { // I5: un huérfano con error no traba al resto ni a la escritura
      var turno = null;
      try { turno = JSON.parse(f.params_json || 'null'); } catch (e) { turno = null; }
      if (!turno || !MMV_NUCLEOS[f.accion]) {
        mmvIdemCerrar_(idem.sh, f.fila, 'abandonada', null);
        f.estado_fila = 'abandonada';
        cerrados++;
        continue;
      }
      // B1: foto fresca por huérfano; nunca reutilizar fotos de otra
      // fecha ni de antes de un borrado que corrió las filas.
      var snap = (snapCache && snapCache[turno.fecha]) || mmvCargar_(turno.fecha);
      if (mmvEfectoPresente_(f.accion, f.socio_id, turno, snap)) {
        mmvIdemCerrar_(idem.sh, f.fila, 'terminado', { estado: MMV_ESTADO_NATURAL[f.accion] });
        f.estado_fila = 'terminado';
      } else {
        mmvIdemCerrar_(idem.sh, f.fila, 'abandonada', null);
        f.estado_fila = 'abandonada';
      }
      reconciliarTurno_(turno.fecha, turno.hora, turno.clase, salida, snap);
      if (snapCache) snapCache[turno.fecha] = snap;
      eventos.push({ tipo: 'idem_huerfano_cerrado', socio: f.socio_id, detalle: f.accion + '|' + f.estado_fila });
      cerrados++;
    } catch (e) {
      eventos.push({ tipo: 'idem_huerfano_error', socio: f.socio_id, detalle: f.accion });
      try { console.error('mmvResolverHuerfanos_: ' + String((e && e.stack) || e).slice(0, 300)); } catch (x) {}
    }
  }
  return cerrados;
}

// ─── Avisos derivados (F3/E2) ─────────────────────────────────────────────
// El aviso nace de la reserva promovida (origen 'espera' + promovida_en),
// no de una fila en MmvAvisos: si un corte dejó la reserva sin aviso, el
// aviso igual aparece. MmvAvisos solo guarda el visto. Viaja solo en
// respuestas a tokens con alcance 'reservas' (E2).
// Ronda 2: el id lleva promovida_en (única por promoción): una segunda
// promoción al mismo turno tras el visto genera aviso NUEVO visible.
// Ronda 4: id corto determinístico (clase larga no lo estira; el cliente
// lo guarda entero sin truncar). FNV-1a 64-bit en dos mitades de 32.
function mmvHashCorto_(texto) {
  var h1 = 0x811c9dc5, h2 = 0x01000193;
  for (var i = 0; i < texto.length; i++) {
    var c = texto.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  var hex = function (n) { return ('0000000' + n.toString(16)).slice(-8); };
  return hex(h1) + hex(h2);
}
function mmvAvisoId_(fecha, hora, clase, promovidaEn) {
  return 'espera:' + mmvHashCorto_([fecha, hora, clase, promovidaEn || ''].join('|'));
}
// Reservas por índice, no por encabezado: si la hoja viva trae datos más
// anchos que el encabezado (origen sin promovida_en en la fila 1),
// rows() perdería promovida_en y el aviso derivado no aparecería.
function mmvReservasCrudas_() {
  var iOr = H.Reservas.indexOf('origen'), iPr = H.Reservas.indexOf('promovida_en');
  var sh = tab('Reservas'), ult = sh.getLastRow(), ancho = Math.max(4, iOr + 1, iPr + 1);
  var v = ult >= 2 ? [[]].concat(sh.getRange(2, 1, ult - 1, ancho).getDisplayValues()) : [[]], out = [];
  for (var i = 1; i < v.length; i++) {
    if (!v[i][0]) continue;
    out.push({
      fecha: mmvFechaISO_(v[i][0]) || '', hora: mmvHoraNorm_(v[i][1]), clase: String(v[i][2] || ''),
      id: String(v[i][3] || ''),
      origen: iOr >= 0 ? String(v[i][iOr] || '') : '',
      promovida_en: iPr >= 0 ? String(v[i][iPr] || '') : ''
    });
  }
  return out;
}
function mmvAvisosDe_(socioId, crudas) {
  var hoy = hoyUY(), ahora = ahoraUY();
  var vistos = {};
  mmvLeerColumnas_('MmvAvisos', ['id', 'socio_id', 'visto_en']).forEach(function (a) {
    if (String(a.socio_id) === String(socioId) && a.visto_en) vistos[String(a.id)] = 1;
  });
  return (crudas || mmvReservasCrudas_()).filter(function (r) {
    return nd(r.id) === nd(socioId) && String(r.origen || '') === 'espera' && r.promovida_en &&
      (r.fecha > hoy || (r.fecha === hoy && r.hora > ahora));
  }).map(function (r) {
    return { id: mmvAvisoId_(r.fecha, r.hora, r.clase, r.promovida_en), fecha: r.fecha, hora: r.hora, clase: r.clase, origen: 'espera' };
  }).filter(function (a) { return !vistos[a.id]; });
}
function mmvAgendaRespuesta_(auth, fecha) {
  // Agenda propia desde Reservas/Espera (sin agendaDe vivo, que es para
  // la app socio y puede traer nombres): misma forma que espera MMV.
  var hoy = hoyUY(), hasta = sumaDias(hoy, DIAS_RESERVA), ahora = ahoraUY();
  var dias = [];
  for (var i = 0; i <= DIAS_RESERVA; i++) {
    var f = sumaDias(hoy, i);
    if (mmvTurnosDia_(f).length) dias.push(f);
  }
  var fechaOk = dias.indexOf(fecha) >= 0 ? fecha : (dias[0] || hoy);
  // R8: Reservas solo ventana hoy..hoy+7 (una lectura A:H, filtro en memoria;
  // sirve turnos/mias/avisos) y Espera solo el día; la historia no viaja.
  var iOr = H.Reservas.indexOf('origen'), iPr = H.Reservas.indexOf('promovida_en');
  var crudas = mmvFilasPorFecha_(tab('Reservas'), Math.max(4, iOr + 1, iPr + 1),
    function (f) { return f >= hoy && f <= hasta; }).map(function (x) {
    return {
      fecha: mmvFechaISO_(x.v[0]) || '', hora: mmvHoraNorm_(x.v[1]), clase: String(x.v[2] || ''),
      id: String(x.v[3] || ''),
      origen: iOr >= 0 ? String(x.v[iOr] || '') : '',
      promovida_en: iPr >= 0 ? String(x.v[iPr] || '') : ''
    };
  });
  var todasRes = crudas.map(function (r) {
    return { fecha: r.fecha, hora: r.hora, clase: String(r.clase || '').trim(), id: r.id };
  });
  var resDia = todasRes.filter(function (r) { return r.fecha === fechaOk; });
  var espDia = mmvFilasPorFecha_(tab('Espera'), 4, function (f) { return f === fechaOk; }).map(function (x) {
    return { fecha: fechaOk, hora: mmvHoraNorm_(x.v[1]), clase: String(x.v[2] || '').trim(), id: String(x.v[3] || '') };
  });
  var turnos = mmvTurnosDia_(fechaOk).map(function (t) {
    var ocupan = resDia.filter(function (r) { return r.hora === t.hora && r.clase === t.clase; });
    var fila = espDia.filter(function (r) { return r.hora === t.hora && r.clase === t.clase; });
    var puesto = 0;
    fila.forEach(function (r, n) { if (!puesto && nd(r.id) === nd(auth.socio.id)) puesto = n + 1; });
    return {
      hora: t.hora, clase: t.clase, cupo: t.cupo, usados: ocupan.length,
      mia: ocupan.some(function (r) { return nd(r.id) === nd(auth.socio.id); }),
      pasado: fechaOk === hoy && t.hora <= ahora,
      espera: fila.length, puesto: puesto
    };
  });
  var mias = todasRes.filter(function (r) {
    return nd(r.id) === nd(auth.socio.id) && r.fecha >= hoy && r.fecha <= hasta;
  }).map(function (r) { return { fecha: r.fecha, hora: r.hora, clase: r.clase }; })
    .sort(function (a, b) { return (a.fecha + a.hora) < (b.fecha + b.hora) ? -1 : 1; });
  var venceISO = mmvFechaISO_(auth.socio.vence) || auth.socio.vence || ''; // R3
  var e = estado(venceISO); // vivo: 'Activa'/'Por vencer'/'Vencida'
  var r = {
    hoy: hoy, fecha: fechaOk, dias: dias, turnos: turnos, mias: mias,
    estadoCuota: e === 'Activa' ? 'activa' : e === 'Por vencer' ? 'por_vencer' : 'vencida',
    vence: venceISO
  };
  r.socio = { id: String(auth.socio.id), nombre: String(auth.socio.nombre || '') };
  if (auth.alcance === 'reservas') r.avisos = mmvAvisosDe_(auth.socio.id, crudas);
  // Renovación como vinculación viva: campo token + vence_en (no
  // tokenRenovado); el cliente lo guarda igual que en mmvRutinaDia.
  var ahoraMs = Date.now(), pl = auth.payload || {};
  var nuevaExpMs = Math.min(ahoraMs + 30 * 24 * 3600 * 1000, auth.topeMs || 0);
  if (typeof mmvEmitirToken_ === 'function' && auth.topeMs > ahoraMs &&
      nuevaExpMs > pl.exp * 1000 &&
      pl.exp * 1000 - ahoraMs <= 7 * 24 * 3600 * 1000 && Number(pl.iat) > 0 &&
      ahoraMs - Number(pl.iat) * 1000 > 24 * 3600 * 1000) {
    var tk = mmvEmitirToken_(auth.secretos.token, auth.socio.id, auth.did, pl.ep, auth.topeMs);
    if (tk && tk.token) { r.token = tk.token; r.vence_en = tk.vence_en; }
  }
  return r;
}

// R7: la escritura responde SOLO el estado confirmado/error +
// agenda_pendiente:true y la fecha; la agenda completa (8 días +
// Reservas/Espera/Avisos) la re-consulta el cliente con mmvTurnos.
// En la batería r6 armarla en cada respuesta (29 en paralelo) competía
// por Sheets con quien tenía el candado y disparaba la latencia.
function mmvConAgenda_(base, auth, fecha) {
  var r = Object.assign({}, base);
  r.agenda_pendiente = true;
  r.fecha = fecha;
  return r;
}

// ─── Escritura con idempotencia ───────────────────────────────────────────
// Precedencia: auth (10) → formato (20) → pausado (30) → LIMITE (40) →
// candado/OCUPADO (50) → idempotencia (60/61) → núcleo (70…130).
// Dentro del candado: reverificar fila fresca socio/dispositivo → idempotencia
// propia (TextFinder col A) → foto A:D una lectura → reconciliar+núcleo →
// guardar resultado → un flush. Huérfanos ajenos: solo barrido (R7).
// Eventos y mail fuera del candado.
function mmvEscritura_(accion, p) {
  var auth = mmvAutenticar_(p, 'reservas', true);
  if (auth.error) return mmvErrorResp_(auth.error);
  var turno = mmvValidarEscritura_(p);
  if (!turno) return mmvErrorResp_('PARAMETROS_INVALIDOS');
  if (mmvPausado_(auth, true)) return mmvErrorResp_('SERVICIO_PAUSADO');
  if (!mmvAntifuerzaEscritura_(auth.did)) return mmvErrorResp_('LIMITE');
  var salida = [], eventos = [], respuesta = null;
  try {
    respuesta = mmvConLockEstricto_(function () {
      var err = mmvReverificarEnCandado_(auth, true);
      if (err) return mmvErrorResp_(err);
      var claveHash = mmvClaveHash_(auth.secretos, turno.clave);
      var paramsHash = mmvParamsHash_(auth.secretos, auth.socio.id, accion, turno);
      // R7: sin resolver huérfanos ajenos acá (barrido) y sin leer
      // MmvIdempotencia entera: solo la fila propia por TextFinder.
      var idem = mmvIdemPropia_(claveHash);
      var snap = mmvCargar_(turno.fecha);
      if (snap.horasIlegibles || snap.fechasIlegibles) { // cupo no contable, no se escribe
        eventos.push({ tipo: snap.fechasIlegibles ? 'fecha_ilegible' : 'hora_ilegible',
          socio: auth.socio.id, detalle: turno.fecha + ' fechas=' + (snap.fechasIlegibles || 0) });
        return mmvErrorResp_('NO_DISPONIBLE'); // definitivo: reintentar no arregla la celda
      }
      var propia = idem.propia;
      if (propia && mmvEpochMs_(propia.vence_en) <= Date.now()) {
        // Fuera de vigencia (48 h): la clave se trata como nueva. El
        // cliente nunca reusa una clave vieja; el estado natural protege
        // igual contra duplicar el efecto. Identidad ya revalidada en
        // mmvIdemPropia_ (clave_hash de esa fila).
        idem.sh.deleteRow(propia.fila);
        propia = null;
      }
      if (propia) {
        if (String(propia.socio_id) !== String(auth.socio.id)) return mmvErrorResp_('NO_AUTORIZADO');
        if (!iguales(propia.params_hash, paramsHash)) return mmvErrorResp_('CLAVE_REUTILIZADA');
        if (propia.estado_fila === 'abandonada') {
          // F1: la intención murió; no se ejecuta ni se resucita.
          reconciliarTurno_(turno.fecha, turno.hora, turno.clase, salida, snap);
          SpreadsheetApp.flush();
          return mmvConAgenda_(mmvErrorResp_('INTENCION_CADUCADA', { repetido: true }), auth, turno.fecha);
        }
        if (propia.estado_fila === 'terminado') {
          var guardado = null;
          try { guardado = JSON.parse(propia.resultado_json || 'null'); } catch (e) { guardado = null; }
          reconciliarTurno_(turno.fecha, turno.hora, turno.clase, salida, snap); // D2 también en replay
          SpreadsheetApp.flush();
          if (!mmvResultadoValido_(guardado)) { // I1: nunca ok sin estado válido
            eventos.push({ tipo: 'idem_resultado_invalido', socio: auth.socio.id, detalle: accion });
            return mmvConAgenda_(mmvErrorResp_('INTENCION_CADUCADA', { repetido: true }), auth, turno.fecha);
          }
          if (guardado.error) return mmvConAgenda_(mmvErrorResp_(guardado.error, { repetido: true }), auth, turno.fecha);
          return mmvConAgenda_({ ok: true, v: 1, estado: guardado.estado, repetido: true }, auth, turno.fecha);
        }
        // en_proceso del dueño con la misma clave: huérfano (el candado
        // serializa; si el original siguiera vivo, este pedido esperaría).
        // Efecto presente → cerrar con estado natural. Ausente → ejecutar
        // una sola vez, solo el dueño con su clave (D1).
        if (mmvEfectoPresente_(accion, auth.socio.id, turno, snap)) {
          mmvIdemCerrar_(idem.sh, propia.fila, 'terminado', { estado: MMV_ESTADO_NATURAL[accion] });
          reconciliarTurno_(turno.fecha, turno.hora, turno.clase, salida, snap);
          SpreadsheetApp.flush();
          return mmvConAgenda_(
            { ok: true, v: 1, estado: MMV_ESTADO_NATURAL[accion], repetido: true }, auth, turno.fecha);
        }
        // I2: en_proceso sin efecto y más viejo que la edad máxima no se
        // ejecuta (pudo haberse ejecutado y cancelado por fuera): caduca
        // y el socio toca de nuevo con clave nueva.
        if (Date.now() - (mmvEpochMs_(propia.creado_en) || 0) > MMV_IDEM_EDAD_MAX_EJECUTAR_MS) {
          mmvIdemCerrar_(idem.sh, propia.fila, 'abandonada', null);
          reconciliarTurno_(turno.fecha, turno.hora, turno.clase, salida, snap);
          SpreadsheetApp.flush();
          return mmvConAgenda_(mmvErrorResp_('INTENCION_CADUCADA', { repetido: true }), auth, turno.fecha);
        }
        return mmvEjecutarNucleo_(accion, auth, turno, snap, idem, propia.fila, salida, eventos);
      }
      var ahora = new Date();
      idem.sh.appendRow(seg([claveHash, String(auth.socio.id), accion, paramsHash,
        JSON.stringify({ fecha: turno.fecha, hora: turno.hora, clase: turno.clase }),
        'en_proceso', '', mmvEpochTexto_(ahora.getTime()),
        mmvEpochTexto_(ahora.getTime() + MMV_IDEM_VIGENCIA_MS)]));
      // R7: sin flush intermedio ni getLastRow: un solo flush al cerrar
      // (mmvEjecutarNucleo_). Si la ejecución muere antes, en_proceso y
      // efecto caen juntos y el reintento del dueño resuelve por estado
      // natural o ejecuta una vez; nunca duplica.
      var filaNueva = idem.sh.getLastRow();
      return mmvEjecutarNucleo_(accion, auth, turno, snap, idem, filaNueva, salida, eventos);
    });
  } catch (e) {
    if (e && e.codigo === 'CONCURRENCY_TIMEOUT') return mmvErrorResp_('OCUPADO');
    // ERROR_INTERNO no se guarda: la fila queda en_proceso y el reintento
    // del dueño resuelve por estado natural o ejecuta una vez.
    eventos.push({ tipo: 'reserva_error_interno', socio: auth.socio.id, detalle: accion });
    try { console.error('mmvEscritura_ ' + accion + ': ' + String((e && e.stack) || e).slice(0, 400)); } catch (x) {}
    respuesta = mmvErrorResp_('ERROR_INTERNO');
  }
  eventos.forEach(function (ev) { mmvEvento_(ev.tipo, ev.socio, ev.detalle); });
  mmvAvisarSeguro_(salida); // mail fuera del candado, en try (R3)
  return respuesta;
}
function mmvEjecutarNucleo_(accion, auth, turno, snap, idem, filaIdem, salida, eventos) {
  var estadoOk = null, errorNegocio = null;
  try {
    estadoOk = MMV_NUCLEOS[accion](auth.socio, turno, salida, snap);
  } catch (e) {
    if (!e || !e.codigoMmv) throw e; // inesperado: en_proceso queda, ERROR_INTERNO afuera
    errorNegocio = e.codigoMmv;
  }
  mmvChequeoInvariante_(turno, snap, eventos);
  var resultado = errorNegocio ? { error: errorNegocio } : { estado: estadoOk };
  mmvIdemCerrar_(idem.sh, filaIdem, 'terminado', resultado);
  SpreadsheetApp.flush(); // antes de liberar el candado
  eventos.push({
    tipo: accion === 'mmvReservar' ? 'reserva_mmv' : accion === 'mmvCancelarReserva' ? 'cancelacion_mmv' : 'espera_mmv',
    socio: auth.socio.id,
    detalle: turno.fecha + '|' + turno.hora + '|' + turno.clase + '|' + (errorNegocio || estadoOk)
  });
  if (errorNegocio) return mmvConAgenda_(mmvErrorResp_(errorNegocio), auth, turno.fecha);
  return mmvConAgenda_({ ok: true, v: 1, estado: estadoOk }, auth, turno.fecha);
}

// ─── Acciones del contrato v1 ─────────────────────────────────────────────
// Lectura: nunca escribe, nunca cierra huérfanos ni reconcilia (D1).
function mmvTurnos(p) {
  var auth = mmvAutenticar_(p, 'lectura', false);
  if (auth.error) return mmvErrorResp_(auth.error);
  if (!p || p.v !== MMV_RESERVAS_VERSION_CONTRATO) return mmvErrorResp_('PARAMETROS_INVALIDOS');
  if (p.fecha !== undefined && !mmvFechaReal_(String(p.fecha))) return mmvErrorResp_('PARAMETROS_INVALIDOS');
  if (mmvPausado_(auth, false)) return mmvErrorResp_('SERVICIO_PAUSADO');
  try {
    return Object.assign({ ok: true, v: 1 }, mmvAgendaRespuesta_(auth, p.fecha ? String(p.fecha) : hoyUY()));
  } catch (e) {
    try { console.error('mmvTurnos: ' + String((e && e.stack) || e).slice(0, 400)); } catch (x) {}
    return mmvErrorResp_('ERROR_INTERNO');
  }
}
function mmvReservar(p) { return mmvEscritura_('mmvReservar', p); }
function mmvCancelarReserva(p) { return mmvEscritura_('mmvCancelarReserva', p); }
function mmvEspera(p) { return mmvEscritura_('mmvEspera', p); }
function mmvSalirEspera(p) { return mmvEscritura_('mmvSalirEspera', p); }
// Idempotente: visto dos veces = ok. Aviso ajeno o inexistente =
// NO_AUTORIZADO sin revelar existencia. Exige alcance reservas y cuenta
// para el antifuerza de escritura. Solo crea la fila de visto (F3).
function mmvAvisoVisto(p) {
  var auth = mmvAutenticar_(p, 'reservas', true);
  if (auth.error) return mmvErrorResp_(auth.error);
  var aviso = String((p && p.aviso) || '');
  if (!p || p.v !== MMV_RESERVAS_VERSION_CONTRATO || !aviso || aviso.length > 120) {
    return mmvErrorResp_('PARAMETROS_INVALIDOS');
  }
  if (mmvPausado_(auth, true)) return mmvErrorResp_('SERVICIO_PAUSADO');
  if (!mmvAntifuerzaEscritura_(auth.did)) return mmvErrorResp_('LIMITE');
  var respuesta;
  try {
    respuesta = mmvConLockEstricto_(function () {
      var err = mmvReverificarEnCandado_(auth, true);
      if (err) return mmvErrorResp_(err);
      var sh = tab('MmvAvisos');
      var v = sh.getDataRange().getDisplayValues();
      var iId = H.MmvAvisos.indexOf('id'), iSocio = H.MmvAvisos.indexOf('socio_id');
      var iVisto = H.MmvAvisos.indexOf('visto_en');
      // B2: el id derivado no lleva socio; buscar por id+socio_id y
      // seguir si la fila es de otro (dos promovidos al mismo turno en
      // fechas/… comparten id solo si coincide turno; nunca frenar ni
      // marcar el visto ajeno).
      for (var i = 1; i < v.length; i++) {
        if (String(v[i][iId]) === aviso && String(v[i][iSocio]) === String(auth.socio.id)) {
          if (!v[i][iVisto]) sh.getRange(i + 1, iVisto + 1).setValue(new Date().toISOString());
          SpreadsheetApp.flush();
          return { ok: true, v: 1 };
        }
      }
      // Id corto ronda 4: se resuelve recomputando sobre reservas propias.
      if (/^espera:[0-9a-f]{16}$/.test(aviso)) {
        var propiaCorta = mmvReservasCrudas_().filter(function (r) {
          return nd(r.id) === nd(auth.socio.id) && String(r.origen || '') === 'espera' && r.promovida_en &&
            mmvAvisoId_(r.fecha, r.hora, r.clase, r.promovida_en) === aviso;
        })[0];
        if (!propiaCorta) return mmvErrorResp_('NO_AUTORIZADO');
        if (v.length - 1 >= MMV_AVISOS_MAX_FILAS) sh.deleteRows(2, Math.min(v.length - MMV_AVISOS_MAX_FILAS + 19, v.length - 1));
        var ahoraC = new Date().toISOString();
        sh.appendRow(seg([aviso, String(auth.socio.id), propiaCorta.fecha, propiaCorta.hora, propiaCorta.clase, ahoraC, ahoraC]));
        SpreadsheetApp.flush();
        return { ok: true, v: 1 };
      }
      var m = /^espera:(\d{4}-\d{2}-\d{2})\|(\d{2}:\d{2})\|(.+)$/.exec(aviso);
      if (!m) return mmvErrorResp_('NO_AUTORIZADO');
      // Id nuevo: clase|promovida_en; id viejo sin promovida_en sigue
      // valiendo (compatibilidad). La clase puede llevar '|' solo si el
      // resto calza con una promovida_en propia real.
      var resto = m[3], corte = resto.lastIndexOf('|');
      var claseId = corte > 0 ? resto.slice(0, corte) : resto;
      var promoId = corte > 0 ? resto.slice(corte + 1) : '';
      var propia = mmvReservasCrudas_().some(function (r) {
        return nd(r.id) === nd(auth.socio.id) && r.fecha === m[1] && r.hora === m[2] &&
          String(r.origen || '') === 'espera' && r.promovida_en &&
          (r.clase === resto || (r.clase === claseId && String(r.promovida_en) === promoId));
      });
      if (!propia) return mmvErrorResp_('NO_AUTORIZADO');
      // Tope total de filas de visto (E4): al tocarlo se borran las más
      // viejas; si se toca seguido, la poda del barrido está rota.
      var total = v.length - 1;
      if (total >= MMV_AVISOS_MAX_FILAS) {
        var borrar = Math.min(total - MMV_AVISOS_MAX_FILAS + 20, total);
        sh.deleteRows(2, borrar);
      }
      var ahoraIso = new Date().toISOString();
      sh.appendRow(seg([aviso, String(auth.socio.id), m[1], m[2], claseId, ahoraIso, ahoraIso]));
      SpreadsheetApp.flush();
      return { ok: true, v: 1 };
    });
  } catch (e) {
    if (e && e.codigo === 'CONCURRENCY_TIMEOUT') return mmvErrorResp_('OCUPADO');
    try { console.error('mmvAvisoVisto: ' + String((e && e.stack) || e).slice(0, 400)); } catch (x) {}
    return mmvErrorResp_('ERROR_INTERNO');
  }
  if (respuesta.ok) mmvEvento_('aviso_visto_mmv', auth.socio.id, aviso);
  return respuesta;
}
// Dispatch sin envolver {ok,r}: devuelve la respuesta del contrato o null
// si la acción no es de este módulo (ver EDICIONES-COPIA.md).
// R3: fallo de mail nunca convierte una reserva ya hecha en
// ERROR_INTERNO ni frena el barrido; queda evento para el coach.
function mmvAvisarSeguro_(salida) {
  if (!salida || !salida.length) return;
  try { avisarPromovidos(salida); } catch (e) {
    try { mmvEvento_('mail_promovidos_error', '', String((e && e.message) || e).slice(0, 200)); } catch (x) {}
    try { console.error('avisarPromovidos: ' + String((e && e.stack) || e).slice(0, 300)); } catch (x) {}
  }
}
function mmvDespachar_(a, p) {
  var mapa = {
    mmvTurnos: mmvTurnos, mmvReservar: mmvReservar,
    mmvCancelarReserva: mmvCancelarReserva, mmvEspera: mmvEspera,
    mmvSalirEspera: mmvSalirEspera, mmvAvisoVisto: mmvAvisoVisto
  };
  if (!Object.prototype.hasOwnProperty.call(mapa, a)) return null;
  if (!mmvDependenciasOk_()) return mmvErrorResp_('ERROR_INTERNO');
  try { return mapa[a](p || {}); }
  catch (e) {
    try { console.error('mmvDespachar_ ' + a + ': ' + String((e && e.stack) || e).slice(0, 400)); } catch (x) {}
    return mmvErrorResp_('ERROR_INTERNO');
  }
}

// ─── Barrido diario (D2/C3): red de seguridad, no camino principal ───────
// Disparador por tiempo en horario valle (madrugada). Por lotes: cada lote
// toma mmvConLockEstricto_, hace flush y libera antes del siguiente, con
// presupuesto total de ~5 min. Reconcilia hoy..hoy+7 con espera, cierra
// huérfanos sin ejecutar (D1/F1) y poda idempotencia (48 h), avisos de
// turno pasado + tope, espera pasada y reservas viejas. La poda de
// reservas borra filas (nunca reescribe con ancho menor: origen y
// promovida_en quedan intactas) y sale del camino de reservar.
function mmvEsValle_() {
  var h = ahoraUY();
  return h >= '00:00' && h < '06:00';
}
// valida(sh, fila) revalida la fila viva justo antes de borrar (B3):
// si un escritor externo corrió las filas, esa fila no se borra.
function mmvBorrarFilasLote_(sh, filasDesc, max, valida) {
  var n = 0;
  for (var i = 0; i < filasDesc.length && n < max; i++) {
    if (valida && !valida(sh, filasDesc[i])) continue;
    sh.deleteRow(filasDesc[i]); n++;
  }
  return n;
}
// Ronda 2: fecha real de celda. Acepta Date, ISO yyyy-mm-dd y
// dd/mm/yyyy (display según locale). Ilegible o inválida = null y la
// poda NUNCA la borra; futura tampoco. Solo fecha válida vencida poda.
function mmvFechaISO_(v) {
  if (v && typeof v.getTime === 'function' && typeof v.getFullYear === 'function') { // Date (duck-type)
    if (isNaN(v.getTime())) return null;
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    return v.getFullYear() + '-' + p2(v.getMonth() + 1) + '-' + p2(v.getDate());
  }
  var t = String(v == null ? '' : v).trim();
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return mmvFechaReal_(m[1] + '-' + m[2] + '-' + m[3]) ? m[1] + '-' + m[2] + '-' + m[3] : null;
  m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(t); // R9: yyyy/mm/dd
  if (m) {
    var isoY = m[1] + '-' + (m[2].length < 2 ? '0' : '') + m[2] + '-' + (m[3].length < 2 ? '0' : '') + m[3];
    return mmvFechaReal_(isoY) ? isoY : null;
  }
  m = /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})(?:[ T].*)?$/.exec(t); // dd/mm/yyyy, dd/mm/yy, con hora
  if (m) {
    var anio = m[3].length === 2 ? '20' + m[3] : m[3];
    var iso = anio + '-' + (m[2].length < 2 ? '0' : '') + m[2] + '-' + (m[1].length < 2 ? '0' : '') + m[1];
    return mmvFechaReal_(iso) ? iso : null;
  }
  return null;
}
function mmvValidaFechaAntes_(corte) {
  return function (sh, fila) {
    var v = sh.getRange(fila, 1).getDisplayValues();
    var f = v[0] ? mmvFechaISO_(v[0][0]) : null;
    return !!f && f < corte;
  };
}
function mmvBarridoDiario() {
  if (!mmvEsValle_() && mmvProp_('MMV_BARRIDO_FORZAR') !== '1') {
    return { ok: false, error: 'FUERA_DE_VALLE', hora: ahoraUY() };
  }
  var t0 = Date.now(), salida = [], eventos = [];
  var resumen = { huerfanos: 0, reconciliados: 0, promovidos: 0, podas: {} };
  var turnosHechos = {};
  var quedan = true, lotes = 0;
  while (quedan && Date.now() - t0 < 5 * 60 * 1000 && lotes < 50) {
    lotes++;
    var lote;
    try {
      lote = mmvConLockEstricto_(function () {
        var quedaAlgo = false, hoy = hoyUY(), ahora = ahoraUY();
        // 1) Huérfanos sin ejecutar (edad mínima 2 min, F1).
        var idem = mmvIdemLeer_();
        var cerrados = mmvResolverHuerfanos_(idem, '', 50, salida, eventos);
        resumen.huerfanos += cerrados;
        if (cerrados >= 50) quedaAlgo = true;
        // 2) Reconciliar turnos de hoy..hoy+7 con espera no vacía.
        var hasta = sumaDias(hoy, DIAS_RESERVA);
        var vistosTurno = {}, pendientes = [];
        rows('Espera').forEach(function (r) {
          var f = mmvFechaISO_(r.fecha);
          if (!f || f < hoy || f > hasta) return;
          var k = f + '|' + mmvHoraNorm_(r.hora) + '|' + r.clase;
          if (!vistosTurno[k] && !turnosHechos[k]) { vistosTurno[k] = 1; pendientes.push([f, mmvHoraNorm_(r.hora), r.clase]); }
        });
        pendientes.slice(0, 20).forEach(function (tp) {
          turnosHechos[tp.join('|')] = 1;
          // Ronda 2: try por turno; un turno roto no frena al resto ni
          // a los mails de los promovidos de otros turnos.
          try {
            resumen.promovidos += reconciliarTurno_(tp[0], tp[1], tp[2], salida);
            resumen.reconciliados++;
          } catch (e) {
            resumen.erroresTurnos = (resumen.erroresTurnos || 0) + 1;
            eventos.push({ tipo: 'barrido_turno_error', socio: '', detalle: tp.join('|') });
            try { console.error('mmvBarridoDiario turno ' + tp.join('|') + ': ' + String((e && e.stack) || e).slice(0, 300)); } catch (x) {}
          }
        });
        if (pendientes.length > 20) quedaAlgo = true;
        // 3) Poda idempotencia vencida (48 h).
        idem = mmvIdemLeer_();
        var vencidas = idem.filas.filter(function (f) { return mmvEpochMs_(f.vence_en) <= Date.now(); })
          .map(function (f) { return f.fila; }).sort(function (a, b) { return b - a; });
        resumen.podas.idempotencia = (resumen.podas.idempotencia || 0) + mmvBorrarFilasLote_(idem.sh, vencidas, 500);
        if (vencidas.length > 500) quedaAlgo = true;
        // 4) Poda avisos: turno pasado y tope total (más viejos primero).
        var shA = tab('MmvAvisos'), vA = shA.getDataRange().getDisplayValues();
        var iF = H.MmvAvisos.indexOf('fecha'), iH = H.MmvAvisos.indexOf('hora');
        var filasA = [];
        for (var i = 1; i < vA.length; i++) {
          if (!vA[i][0]) continue;
          var fA = mmvFechaISO_(vA[i][iF]);
          if (fA && (fA < hoy || (fA === hoy && mmvHoraNorm_(vA[i][iH]) <= ahora))) filasA.push(i + 1);
        }
        var exceso = (vA.length - 1) - filasA.length - MMV_AVISOS_MAX_FILAS;
        for (var j = 1; j < vA.length && exceso > 0; j++) {
          var fE = mmvFechaISO_(vA[j][iF]);
          if (vA[j][0] && fE && fE <= hoy && filasA.indexOf(j + 1) < 0) { filasA.push(j + 1); exceso--; }
        }
        filasA.sort(function (a, b) { return b - a; });
        resumen.podas.avisos = (resumen.podas.avisos || 0) + mmvBorrarFilasLote_(shA, filasA, 500);
        if (filasA.length > 500) quedaAlgo = true;
        // 5) Poda espera de días pasados.
        var shE = tab('Espera'), vE = shE.getDataRange().getDisplayValues(), filasE = [];
        for (var k2 = 1; k2 < vE.length; k2++) { var f2 = mmvFechaISO_(vE[k2][0]); if (f2 && f2 < hoy) filasE.push(k2 + 1); }
        filasE.sort(function (a, b) { return b - a; });
        resumen.podas.espera = (resumen.podas.espera || 0) + mmvBorrarFilasLote_(shE, filasE, 500, mmvValidaFechaAntes_(hoy));
        if (filasE.length > 500) quedaAlgo = true;
        // 6) Poda reservas viejas (>14 días) borrando filas: ancho H
        // completo preservado, sin reescribir la hoja.
        var corte = sumaDias(hoy, -14);
        var shR = tab('Reservas'), vR = shR.getDataRange().getDisplayValues(), filasR = [];
        for (var m = 1; m < vR.length; m++) { var f3 = mmvFechaISO_(vR[m][0]); if (f3 && f3 < corte) filasR.push(m + 1); }
        filasR.sort(function (a, b) { return b - a; });
        // R6 B5: NO borrar reservas viejas por defecto. Solo con opt-in
        // explícito + respaldo reciente registrado por el coach.
        resumen.reservasViejas = filasR.length;
        var respaldoMs = mmvEpochMs_(mmvProp_('MMV_RESPALDO_RESERVAS_EN') || '');
        if (mmvProp_('MMV_BARRIDO_PODAR_RESERVAS') === '1' && respaldoMs > Date.now() - 7 * 864e5) {
          resumen.podas.reservas = (resumen.podas.reservas || 0) + mmvBorrarFilasLote_(shR, filasR, 500, mmvValidaFechaAntes_(corte));
          if (filasR.length > 500) quedaAlgo = true;
        } else resumen.podas.reservas = 0;
        SpreadsheetApp.flush();
        return quedaAlgo;
      });
    } catch (e) {
      if (e && e.codigo === 'CONCURRENCY_TIMEOUT') break; // valle ocupado: mañana sigue
      // Ronda 2: un lote roto no se lleva puestos los mails/eventos de
      // lo ya promovido en lotes/turnos anteriores.
      resumen.errorLote = String((e && e.message) || e).slice(0, 200);
      eventos.push({ tipo: 'barrido_lote_error', socio: '', detalle: resumen.errorLote });
      try { console.error('mmvBarridoDiario lote: ' + String((e && e.stack) || e).slice(0, 400)); } catch (x) {}
      break;
    }
    quedan = lote;
    if (quedan && typeof Utilities !== 'undefined' && Utilities.sleep) Utilities.sleep(200);
  }
  eventos.forEach(function (ev) { mmvEvento_(ev.tipo, ev.socio, ev.detalle); });
  mmvAvisarSeguro_(salida); // mail fuera del candado, en try (R3)
  mmvEvento_('mmv_barrido', '', JSON.stringify(resumen).slice(0, 300));
  return { ok: !resumen.errorLote, lotes: lotes, quedan: quedan, resumen: resumen };
}

// ─── Instalación SOLO en copia ────────────────────────────────────────────
// Crea MmvIdempotencia/MmvAvisos, completa encabezados de Reservas
// (origen/promovida_en) y siembra socios PRUEBA adultos para la batería.
// Guarda dura (I6): solo corre si la planilla se llama «Copia …» Y
// existe la propiedad MMV_ES_COPIA=1 (ponerla solo en la copia, nunca en
// producción). En el build de producción esta siembra no debe viajar.
function mmvEsCopia_() {
  // I6: bandera explícita Y nombre de copia; una sola no alcanza para
  // sembrar PRUEBA ni crear disparadores.
  if (mmvProp_('MMV_ES_COPIA') !== '1') return false;
  try { return /copia/i.test(SpreadsheetApp.getActive().getName()); } catch (e) { return false; }
}
function mmvReservasInstalarCopia() {
  if (!mmvEsCopia_() || mmvProp_('MMV_PERMITIR_SIEMBRA') !== '1') return { ok: false, error: 'NO_ES_COPIA' };
  tab('MmvIdempotencia');
  tab('MmvAvisos');
  tab('Reservas'); // tab() completa encabezados hasta H.Reservas.length
  var existentes = {};
  rows('Socios', true).forEach(function (s) { existentes[nd(s.id)] = 1; });
  var sembrados = 0;
  for (var i = 1; i <= 25; i++) {
    var id = String(90000000 + i);
    if (existentes[nd(id)]) continue;
    var datos = {
      id: id, nombre: 'PRUEBA MMV ' + i, pin: '0000', plan: 'Funcional Cross',
      vence: sumaDias(hoyUY(), 60), wa: '', rutina: '', correo: '',
      cumple: '1990-01-01', peso: '', altura: '', foto: ''
    };
    tab('Socios').appendRow(seg(H.Socios.map(function (k) { return datos[k] !== undefined ? datos[k] : ''; })));
    sembrados++;
  }
  SpreadsheetApp.flush();
  return {
    ok: true, sembrados: sembrados,
    encabezados: {
      Reservas: H.Reservas.slice(), MmvIdempotencia: H.MmvIdempotencia.slice(),
      MmvAvisos: H.MmvAvisos.slice()
    }
  };
}
// Disparador diario del barrido en horario valle (~03:00). Solo copia;
// en producción se crea recién con el OK de publicación.
function mmvReservasInstalarDisparadorBarrido() {
  if (!mmvEsCopia_()) return { ok: false, error: 'NO_ES_COPIA' };
  var ya = ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === 'mmvBarridoDiario';
  });
  if (ya) return { ok: true, ya_estaba: true };
  ScriptApp.newTrigger('mmvBarridoDiario').timeBased().everyDays(1).atHour(3).create();
  return { ok: true, creado: true };
}
