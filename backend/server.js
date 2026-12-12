// SmartRack IoT · equipo 6 — backend ligero (solo librería estándar de Node)
//
// Flujo:
//   ESP32-C6 --GET /api/estado (polling)--> este backend
//   este backend --GET /api/estado | /api/historial--> Dashboard Vue
//
// El backend guarda el último estado y detecta cambios de
// estado / motivo / servo para construir el historial persistente
// (backend/historial.json), con fecha y hora completas.

import http from 'node:http'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

try {
  process.loadEnvFile(new URL('.env', import.meta.url))
} catch {
  // Sin .env: se usan los valores por defecto / variables del entorno
}

const PORT = Number(process.env.PORT || 3000)
const POLL_MS = Number(process.env.POLL_INTERVAL_MS || 1500)
const HISTORIAL_MAX = 200
const HISTORIAL_FILE = fileURLToPath(new URL('./historial.json', import.meta.url))

function normalizarUrlEsp(valor) {
  const limpio = String(valor || '').trim().replace(/\/+$/, '').replace(/\/api\/estado$/, '')
  if (!limpio) return ''
  return /^https?:\/\//.test(limpio) ? limpio : `http://${limpio}`
}
const ESP_URL = normalizarUrlEsp(process.env.ESP_URL)

const siNo = (v) => (v ? 'sí' : 'no')

function cargarHistorial() {
  try {
    const datos = JSON.parse(fs.readFileSync(HISTORIAL_FILE, 'utf8'))
    return Array.isArray(datos) ? datos : []
  } catch {
    return []
  }
}

let historial = cargarHistorial()
let ultimoEvento = historial[0] ?? null
let ultimoEstado = null
let espConectado = false
let imprimiendoConexion = false

function guardarHistorial() {
  try {
    fs.writeFileSync(HISTORIAL_FILE, JSON.stringify(historial, null, 2))
  } catch (e) {
    console.error('No se pudo guardar el historial:', e.message)
  }
}

function registrarEvento(data, fechaISO) {
  const actual = {
    estado: data.estado,
    motivo: data.actuadores?.buzzer?.motivo,
    servoEstado: data.actuadores?.servo?.estado
  }
  if (
    ultimoEvento &&
    ultimoEvento.estado === actual.estado &&
    ultimoEvento.motivo === actual.motivo &&
    ultimoEvento.servoEstado === actual.servoEstado
  ) {
    return
  }

  const cambios = []
  if (!ultimoEvento) {
    cambios.push(`estado: ${actual.estado}`)
  } else {
    if (ultimoEvento.estado !== actual.estado) cambios.push(`${ultimoEvento.estado} → ${actual.estado}`)
    if (ultimoEvento.motivo !== actual.motivo) cambios.push(`motivo: ${actual.motivo}`)
    if (ultimoEvento.servoEstado !== actual.servoEstado) cambios.push(`servo: ${actual.servoEstado}`)
  }

  const cm = Number(data.sensores?.distancia_cm)
  const detalle =
    `PIR ${siNo(data.sensores?.movimiento_pir)} · ` +
    `${Number.isFinite(cm) && cm < 999 ? cm.toFixed(1) + ' cm' : 'sin eco'} · ` +
    `luz ${data.sensores?.luminosidad_pct}% · ` +
    `LED ${data.actuadores?.led_rojo?.estado} · ` +
    `buzzer ${data.actuadores?.buzzer?.estado}`

  const evento = { fecha: fechaISO, ...actual, texto: cambios.join(' · '), detalle }
  historial = [evento, ...historial].slice(0, HISTORIAL_MAX)
  ultimoEvento = evento
  guardarHistorial()
}

async function consultarEsp() {
  if (!ESP_URL) return
  const ctrl = new AbortController()
  const timeout = setTimeout(() => ctrl.abort(), 3000)
  try {
    const res = await fetch(`${ESP_URL}/api/estado`, { signal: ctrl.signal })
    if (!res.ok) throw new Error(`HTTP ${res.status} del ESP32`)
    const data = await res.json()
    const fecha = new Date().toISOString()
    ultimoEstado = { ...data, recibidoEn: fecha }
    registrarEvento(data, fecha)
    if (!espConectado) {
      if (imprimiendoConexion) {
        process.stdout.write(' conectado\n')
        imprimiendoConexion = false
      } else {
        console.log(`[backend] ESP32 conectado (${ESP_URL})`)
      }
      espConectado = true
    }
  } catch (e) {
    if (espConectado) {
      console.log(`[backend] ESP32 sin respuesta: ${e.message}`)
      espConectado = false
    }
    // Como el Wi-Fi del ESP32: un punto por cada intervalo de polling fallido
    if (!imprimiendoConexion) {
      process.stdout.write('Conectando a arduino')
      imprimiendoConexion = true
    }
    process.stdout.write('.')
  } finally {
    clearTimeout(timeout)
  }
}

consultarEsp()
setInterval(consultarEsp, POLL_MS)

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
}

function enviarJson(res, status, cuerpo) {
  res.writeHead(status, { ...CORS, 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(cuerpo))
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)

  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS)
    res.end()
    return
  }

  if (req.method === 'GET' && url.pathname === '/') {
    enviarJson(res, 200, {
      ok: true,
      servicio: 'SmartRack IoT · backend equipo 6',
      endpoints: ['/api/estado', '/api/historial', '/api/salud']
    })
    return
  }

  if (req.method === 'GET' && (url.pathname === '/api/salud' || url.pathname === '/health')) {
    enviarJson(res, 200, {
      ok: true,
      espConfigurado: Boolean(ESP_URL),
      espConectado,
      eventos: historial.length,
      ultimoRecibidoEn: ultimoEstado?.recibidoEn ?? null
    })
    return
  }

  if (req.method === 'GET' && url.pathname === '/api/estado') {
    if (!ultimoEstado) {
      enviarJson(res, 503, {
        error: ESP_URL
          ? `Sin datos del ESP32 todavía (timeout al consultar ${ESP_URL}/api/estado)`
          : 'Falta configurar ESP_URL en backend/.env (IP del ESP32)',
        espUrl: ESP_URL || null
      })
      return
    }
    enviarJson(res, 200, ultimoEstado)
    return
  }

  if (req.method === 'GET' && url.pathname === '/api/historial') {
    const limite = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 50)))
    enviarJson(res, 200, historial.slice(0, limite))
    return
  }

  if (req.method === 'DELETE' && url.pathname === '/api/historial') {
    historial = []
    ultimoEvento = null
    guardarHistorial()
    enviarJson(res, 200, { ok: true, eventos: 0 })
    return
  }

  enviarJson(res, 404, { error: `Ruta no encontrada: ${req.method} ${url.pathname}` })
})

server.listen(PORT, () => {
  console.log(`[backend] SmartRack equipo 6 escuchando en http://localhost:${PORT}`)
  console.log(
    ESP_URL
      ? `[backend] Consultando al ESP32 cada ${POLL_MS} ms: ${ESP_URL}/api/estado`
      : '[backend] AVISO: ESP_URL no configurada. Crea backend/.env desde .env.example con la IP del ESP32.'
  )
})
