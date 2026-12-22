import {describe, it} from 'node:test'
import assert from 'node:assert/strict'
import {crearServicioBribay, normalizarTurnos, CLAVE_TOKEN} from '../src/services/bribay.js'
import {readFileSync} from 'node:fs'

const storage = () => {
  const m = new Map([[CLAVE_TOKEN, 'tok']])
  return {getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k)}
}
const agenda = {
  ok: true, v: 1, hoy: '2026-12-21', fecha: '2026-12-21', dias: ['2026-12-21', '2026-12-22'],
  turnos: [
    {hora: '16:00', clase: 'Funcional Cross', cupo: 6, usados: 4, mia: false, pasado: false, espera: 0, puesto: 0},
    {hora: '17:00', clase: 'Funcional Cross', cupo: 6, usados: 6, mia: false, pasado: false, espera: 2, puesto: 0}
  ],
  mias: [], estadoCuota: 'activa', vence: '2027-01-10'
}
const resp = obj => ({json: async () => obj})

describe('turnos Bribay: contrato y normalización', () => {
  it('cupo real: libres = cupo - usados, sin cupo queda en 0', () => {
    const n = normalizarTurnos(agenda)
    assert.equal(n.turnos[0].libres, 2)
    assert.equal(n.turnos[1].libres, 0)
    assert.equal(n.estadoCuota, 'activa')
  })
it('sobrecupo fiel: usados no se recorta a cupo', () => {
    const n = normalizarTurnos({turnos: [{hora: '18:00', clase: 'F Cross', cupo: 6, usados: 9}]})
    assert.equal(n.turnos[0].usados, 9)
    assert.equal(n.turnos[0].libres, 0)
  })
  it('descarta turnos deformes y cuota desconocida no inventa vencida', () => {
    const n = normalizarTurnos({turnos: [{hora: 'x', clase: 'Y'}, null], estadoCuota: 'rara'})
    assert.deepEqual(n.turnos, [])
    assert.equal(n.estadoCuota, 'activa')
  })
})

describe('turnos Bribay: reservar fiel e idempotente', () => {
  it('confirmación solo del servidor; ya_reservado no duplica', async () => {
    const cuerpos = []
    const s = crearServicioBribay({
      storage: storage(),
      fetchFn: async (u, o) => {
        cuerpos.push(JSON.parse(o.body))
        return resp({...agenda, estado: 'ya_reservado'})
      }
    })
    const r = await s.reservarTurno({fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross', clave: 'k1'})
    assert.equal(r.estado, 'ya_reservado')
    assert.equal(cuerpos[0].a, 'mmvReservar')
    assert.equal(cuerpos[0].p.idempotencia, 'k1')
    assert.equal(cuerpos[0].p.token, 'tok')
  })
  it('falla de red: reintenta solo con la misma clave', async () => {
    const claves = []
    let n = 0
    const s = crearServicioBribay({
      storage: storage(),
      fetchFn: async (u, o) => {
        claves.push(JSON.parse(o.body).p.idempotencia)
        if (++n === 1) throw new Error('red caída')
        return resp({...agenda, estado: 'reservado'})
      }
    })
    const r = await s.reservarTurno({fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross', clave: 'k2'})
    assert.equal(r.estado, 'reservado')
    assert.deepEqual(claves, ['k2', 'k2'])
  })
  it('sin cupo y cuota vencida son errores fieles, sin reintento', async () => {
    for (const [codigo, msg] of [['SIN_CUPO', /completó/], ['CUOTA_VENCIDA', /vencida/]]) {
      let n = 0
      const s = crearServicioBribay({
        storage: storage(),
        fetchFn: async () => {
          n++
          return resp({ok: false, v: 1, error: codigo})
        }
      })
      await assert.rejects(
        s.reservarTurno({fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross', clave: 'k3'}),
        msg
      )
      assert.equal(n, 1)
    }
  })

  it('R7 escritura sin agenda: re-consulta mmvTurnos y fusiona', async () => {
    const acciones = []
    const s = crearServicioBribay({
      storage: storage(),
      fetchFn: async (u, o) => {
        const cuerpo = JSON.parse(o.body); acciones.push(cuerpo.a)
        if (cuerpo.a === 'mmvReservar') return resp({ok: true, v: 1, estado: 'reservado', agenda_pendiente: true, fecha: '2026-12-21'})
        return resp({...agenda, mias: [{fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross'}]})
      }
    })
    const r = await s.reservarTurno({fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross', clave: 'k7'})
    assert.deepEqual(acciones, ['mmvReservar', 'mmvTurnos'])
    assert.equal(r.estado, 'reservado')
    assert.equal(r.agendaPendiente, false)
    assert.equal(r.mias.length, 1)
  })
  it('R7 re-consulta caída: estado confirmado manda, agendaPendiente sin inventar', async () => {
    const s = crearServicioBribay({
      storage: storage(),
      fetchFn: async (u, o) => {
        const cuerpo = JSON.parse(o.body)
        if (cuerpo.a === 'mmvReservar') return resp({ok: true, v: 1, estado: 'reservado', agenda_pendiente: true, fecha: '2026-12-21'})
        throw new Error('red caída')
      }
    })
    const r = await s.reservarTurno({fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross', clave: 'k6'})
    assert.equal(r.estado, 'reservado')
    assert.equal(r.agendaPendiente, true)
  })
  it('cancelar usa mmvCancelarReserva con idempotencia', async () => {
    let cuerpo
    const s = crearServicioBribay({
      storage: storage(),
      fetchFn: async (u, o) => {
        cuerpo = JSON.parse(o.body)
        return resp({...agenda, estado: 'cancelado'})
      }
    })
    await s.cancelarTurno({fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross', clave: 'k4'})
    assert.equal(cuerpo.a, 'mmvCancelarReserva')
    assert.equal(cuerpo.p.idempotencia, 'k4')
  })
})

describe('turnos Bribay: pantalla principal de Hoy', () => {
  const hoy = readFileSync(new URL('../src/features/hoy/Hoy.jsx', import.meta.url), 'utf8')
  const comp = readFileSync(new URL('../src/features/bribay/TurnosBribay.jsx', import.meta.url), 'utf8')
  it('Turnos va antes que el motivo en Hoy', () => {
    assert.ok(hoy.indexOf('<TurnosBribay') < hoy.indexOf('<MotivoHoy'))
  })
  it('Hoy recibe onVincular y se lo pasa a Turnos (regresión APK 2026-12-21)', () => {
    // Sin esto, Hoy revienta al montar con «onVincular is not defined» y la app no abre.
    assert.match(hoy, /function Hoy\(\{[^}]*\bonVincular\b[^}]*\}\)/)
    assert.ok(hoy.includes('<TurnosBribay onVincular={onVincular}'))
    const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
    assert.ok(app.includes("onVincular={() => ir('ajustes')}"))
  })
  it('confirmación solo con respuesta del servidor, nada optimista', () => {
    assert.ok(comp.includes('La reserva vale cuando Bribay confirma'))
    assert.ok(comp.includes('no se duplica'))
    assert.ok(!comp.includes('setDatos(d => ({...(d || {}), turnos:'))
  })
})

describe('turnos Bribay: contrato v1 corregido (auditoría Claude)', () => {
  it('LIMITE y SERVICIO_PAUSADO no se reintentan solos', async () => {
    for (const codigo of ['LIMITE', 'SERVICIO_PAUSADO', 'ESPERA_LLENA', 'CLAVE_REUTILIZADA']) {
      let n = 0
      const s = crearServicioBribay({storage: storage(), fetchFn: async () => { n++; return resp({ok: false, v: 1, error: codigo}) }})
      await assert.rejects(s.reservarTurno({fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross', clave: 'k9'}), e => e.codigo === codigo)
      assert.equal(n, 1, codigo)
    }
  })
  it('manda v:1 y devuelve repetido con agenda fresca', async () => {
    let cuerpo
    const s = crearServicioBribay({storage: storage(), fetchFn: async (u, o) => { cuerpo = JSON.parse(o.body); return resp({...agenda, estado: 'reservado', repetido: true, v: 1}) }})
    const r = await s.reservarTurno({fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross', clave: 'k8'})
    assert.equal(cuerpo.p.v, 1)
    assert.equal(r.repetido, true)
  })
  it('avisos de promoción se normalizan y avisoVisto llama mmvAvisoVisto', async () => {
    const n = normalizarTurnos({...agenda, mias: [{fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross'}], avisos: [{id: 'av1', fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross'}, {id: 3}]})
    assert.deepEqual(n.avisos, [{id: 'av1', fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross', origen: 'espera'}])
    let cuerpo
    const s = crearServicioBribay({storage: storage(), fetchFn: async (u, o) => { cuerpo = JSON.parse(o.body); return resp({ok: true, v: 1}) }})
    await s.avisoVisto('av1')
    assert.equal(cuerpo.a, 'mmvAvisoVisto')
    assert.equal(cuerpo.p.aviso, 'av1')
  })
  it('clave de idempotencia con formato válido de servidor', async () => {
    const {claveIdempotencia} = await import('../src/services/bribay.js')
    const k = claveIdempotencia('mmvReservar', '2026-12-21', '16:00', 'Funcional Cross')
    assert.match(k, /^[A-Za-z0-9:_-]{8,128}$/)
    assert.ok(!k.includes(' '))
  })
  it('reserva a 7 días y motivo que conoce la reserva', async () => {
    const comp = readFileSync(new URL('../src/features/bribay/TurnosBribay.jsx', import.meta.url), 'utf8')
    assert.ok(comp.includes('slice(0, 8)'))
    assert.ok(!comp.includes('slice(0, 2)'))
    const {motivoYSeguimiento} = await import('../src/domain/motivo.js')
    const con = motivoYSeguimiento({sesiones: [{fecha: '2026-12-20'}], hoy: '2026-12-21', reservaHoy: {hora: '18:00', clase: 'Funcional Cross'}, vinculadoBribay: true})
    assert.match(con.motivo.titulo, /Tenés turno hoy 18:00/)
    const sin = motivoYSeguimiento({sesiones: [{fecha: '2026-12-20'}], hoy: '2026-12-21', vinculadoBribay: true})
    assert.equal(sin.motivo.accion, 'turnos')
    assert.match(sin.motivo.titulo, /Reservá tu turno/)
  })
})

describe('turnos Bribay: addendum v3 (C3-C5)', () => {
  it('respuesta sin v o con v distinta no confirma: indeterminado', async () => {
    for (const r of [{...agenda, v: undefined, estado: 'reservado'}, {...agenda, v: 2, estado: 'reservado'}]) {
      const s = crearServicioBribay({storage: storage(), fetchFn: async () => resp(r)})
      await assert.rejects(s.reservarTurno({fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross', clave: 'kv'}), e => e.codigo === 'RED')
    }
  })
  it('ya_en_espera es estado ok, no error', async () => {
    const s = crearServicioBribay({storage: storage(), fetchFn: async () => resp({...agenda, estado: 'ya_en_espera'})})
    const r = await s.anotarEspera({fecha: '2026-12-21', hora: '17:00', clase: 'Funcional Cross', clave: 'ke'})
    assert.equal(r.estado, 'ya_en_espera')
  })
  it('clave con edad máxima 24 h y jitter en el reintento (código)', () => {
    const comp = readFileSync(new URL('../src/features/bribay/TurnosBribay.jsx', import.meta.url), 'utf8')
    assert.ok(comp.includes('24 * 3600 * 1000'))
    const serv = readFileSync(new URL('../src/services/bribay.js', import.meta.url), 'utf8')
    assert.ok(serv.includes('Math.random() * 800'))
  })
})

describe('turnos Bribay: cierre D3/E1/E2', () => {
  it('aviso derivado con reserva cancelada se descarta sin error', () => {
    const n = normalizarTurnos({...agenda, mias: [], avisos: [{id: 'espera:2026-12-21|16:00|Funcional Cross', fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross'}]})
    assert.deepEqual(n.avisos, [])
  })
  it('OCUPADO reintenta 2 veces solo con la misma clave; al tercero definitivo honesto', async () => {
    let n = 0
    const s = crearServicioBribay({storage: storage(), fetchFn: async () => { n++; return n < 3 ? resp({ok: false, v: 1, error: 'OCUPADO'}) : resp({...agenda, estado: 'reservado'}) }})
    const r = await s.reservarTurno({fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross', clave: 'ko'})
    assert.equal(r.estado, 'reservado'); assert.equal(n, 3)
    let m = 0
    const s2 = crearServicioBribay({storage: storage(), fetchFn: async () => { m++; return resp({ok: false, v: 1, error: 'OCUPADO'}) }})
    await assert.rejects(s2.reservarTurno({fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross', clave: 'ko2'}), e => e.codigo === 'OCUPADO')
    assert.equal(m, 3)
  })
  it('YA_EN_ESPERA ya no es código de error del contrato', () => {
    const serv = readFileSync(new URL('../src/services/bribay.js', import.meta.url), 'utf8')
    assert.ok(!serv.includes('YA_EN_ESPERA'))
  })
})

describe('turnos Bribay: F1 intención caducada', () => {
  it('INTENCION_CADUCADA es definitivo: texto fiel, sin reintento automático', async () => {
    let n = 0
    const s = crearServicioBribay({storage: storage(), fetchFn: async () => { n++; return resp({ok: false, v: 1, error: 'INTENCION_CADUCADA'}) }})
    await assert.rejects(
      s.reservarTurno({fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross', clave: 'kc'}),
      e => e.codigo === 'INTENCION_CADUCADA' && e.message === 'Ese pedido venció; revisá tu turno y tocá de nuevo si querés'
    )
    assert.equal(n, 1)
  })
  it('pantalla: descarta la clave, reconsulta mmvTurnos y clave nueva solo al tocar', () => {
    const comp = readFileSync(new URL('../src/features/bribay/TurnosBribay.jsx', import.meta.url), 'utf8')
    assert.match(comp, /const DEFINITIVOS = \[[^\]]*'INTENCION_CADUCADA'/)
    assert.ok(comp.includes('await cargar(fechaTurno, {silencioso: true})'))
    // Sin clave previa guardada, actuar genera una nueva: intención explícita.
    assert.ok(comp.includes('claves.current[claveAccion] = {clave: claveIdempotencia('))
  })
})

describe('rutina Bribay: E3j pausa no es vínculo inválido', () => {
  it('SERVICIO_PAUSADO en rutina se distingue de NO_AUTORIZADO', async () => {
    const s = crearServicioBribay({storage: storage(), fetchFn: async () => resp({ok: false, error: 'SERVICIO_PAUSADO'})})
    await assert.rejects(s.leerRutinaDia(), e => e.codigo === 'SERVICIO_PAUSADO' && /vínculo sigue/.test(e.message))
  })
})

describe('turnos Bribay: renovación de token', () => {
  it('respuesta de reservar con token nuevo lo guarda', async () => {
    const st = storage()
    const s = crearServicioBribay({
      storage: st,
      fetchFn: async () => resp({...agenda, estado: 'reservado', token: 'tok-nuevo', vence_en: '2027-02-01T00:00:00.000Z'})
    })
    const r = await s.reservarTurno({fecha: '2026-12-21', hora: '16:00', clase: 'Funcional Cross', clave: 'k-renov'})
    assert.equal(r.estado, 'reservado')
    assert.equal(st.getItem(CLAVE_TOKEN), 'tok-nuevo')
  })
  it('respuesta de turnos con token nuevo lo guarda', async () => {
    const st = storage()
    const s = crearServicioBribay({
      storage: st,
      fetchFn: async () => resp({...agenda, token: 'tok-nuevo-2', vence_en: '2027-02-01T00:00:00.000Z'})
    })
    await s.turnos('2026-12-21')
    assert.equal(st.getItem(CLAVE_TOKEN), 'tok-nuevo-2')
  })
})
