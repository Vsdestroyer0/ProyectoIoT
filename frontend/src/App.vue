<template>
  <div class="hoja">
    <header>
      <h1>{{ estado.equipo }} — estado</h1>
      <p class="linea-estado">
        <span v-if="conectado">conectado</span>
        <span v-else>sin conexión</span>
        · última lectura: {{ ultimaActualizacion }}
      </p>
    </header>

    <form class="conexion" @submit.prevent="conectar">
      <label for="backend">Backend</label>
      <input
        id="backend"
        v-model="backendUrl"
        type="text"
        placeholder="http://localhost:3000"
        autocomplete="off"
        spellcheck="false"
      />
      <button type="submit">Conectar</button>
      <button type="button" :disabled="!urlApi" @click="refrescar">Actualizar</button>
      <label class="auto">
        <input v-model="autoRefresh" type="checkbox" />
        cada 1,5 s
      </label>
    </form>

    <p v-if="error" class="error">{{ error }}</p>

    <table>
      <tbody>
        <tr class="seccion"><td colspan="3">Sistema</td></tr>
        <tr>
          <td class="campo">equipo</td>
          <td class="valor">{{ estado.equipo }}</td>
        </tr>
        <tr>
          <td class="campo">estado</td>
          <td class="valor" :class="{ alerta: estado.estado === 'ALERTA' }">{{ estado.estado }}</td>
        </tr>

        <tr class="seccion"><td colspan="3">Sensores</td></tr>
        <tr>
          <td class="campo">movimiento_pir</td>
          <td class="valor">{{ siNo(estado.sensores.movimiento_pir) }}</td>
        </tr>
        <tr>
          <td class="campo">distancia_cm</td>
          <td class="valor">{{ distanciaTexto }}</td>
        </tr>
        <tr>
          <td class="campo">luminosidad_pct</td>
          <td class="valor">{{ estado.sensores.luminosidad_pct }} %</td>
        </tr>

        <tr class="seccion"><td colspan="3">Actuadores</td></tr>
        <tr>
          <td class="campo">servo.angulo</td>
          <td class="valor">{{ estado.actuadores.servo.angulo }}°</td>
          <td class="indicador" rowspan="2">
            <span
              class="mdi ind-icon"
              :class="servoLiberado ? 'mdi-lock-open' : 'mdi-lock'"
              :title="estado.actuadores.servo.estado"
            ></span>
            <progress class="servo-barra" max="90" :value="estado.actuadores.servo.angulo"></progress>
            <div class="ind-text">{{ estado.actuadores.servo.angulo }}° · {{ estado.actuadores.servo.estado }}</div>
          </td>
        </tr>
        <tr>
          <td class="campo">servo.estado</td>
          <td class="valor">{{ estado.actuadores.servo.estado }}</td>
        </tr>
        <tr>
          <td class="campo">led_rojo.encendido</td>
          <td class="valor">{{ siNo(estado.actuadores.led_rojo.encendido) }}</td>
          <td class="indicador" rowspan="2">
            <span
              class="mdi ind-icon led-icon"
              :class="[ledEncendido ? 'mdi-led-on' : 'mdi-led-off', { on: ledEncendido }]"
              :title="estado.actuadores.led_rojo.estado"
            ></span>
          </td>
        </tr>
        <tr>
          <td class="campo">led_rojo.estado</td>
          <td class="valor">{{ estado.actuadores.led_rojo.estado }}</td>
        </tr>
        <tr>
          <td class="campo">buzzer.sonando</td>
          <td class="valor">{{ siNo(estado.actuadores.buzzer.sonando) }}</td>
          <td class="indicador" rowspan="4">
            <span
              class="mdi ind-icon bz-icon"
              :class="[buzzerSonando ? 'mdi-volume-high' : 'mdi-volume-off', { sonando: buzzerSonando }]"
              :title="estado.actuadores.buzzer.estado"
            ></span>
            <div class="ind-text" :class="{ sonando: buzzerSonando }">
              {{ buzzerSonando ? `SONANDO · ${estado.actuadores.buzzer.frecuencia_hz} Hz` : 'SILENCIO' }}
            </div>
          </td>
        </tr>
        <tr>
          <td class="campo">buzzer.estado</td>
          <td class="valor" :class="{ sonando: buzzerSonando }">{{ estado.actuadores.buzzer.estado }}</td>
        </tr>
        <tr>
          <td class="campo">buzzer.frecuencia_hz</td>
          <td class="valor">{{ estado.actuadores.buzzer.frecuencia_hz }} Hz</td>
        </tr>
        <tr>
          <td class="campo">buzzer.motivo</td>
          <td class="valor">{{ estado.actuadores.buzzer.motivo }}</td>
        </tr>
      </tbody>
    </table>

    <section class="historial">
      <div class="hist-encabezado">
        <h2>Historial de eventos</h2>
        <button v-if="historial.length" type="button" @click="limpiarHistorial">Limpiar</button>
      </div>

      <p v-if="!historial.length" class="hist-vacio">Sin eventos registrados todavía.</p>

      <table v-else class="tabla-historial">
        <thead>
          <tr>
            <th>Fecha y hora</th>
            <th>Evento</th>
            <th>Lectura en ese momento</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(ev, i) in historial" :key="i">
            <td class="hora">{{ formatearFecha(ev.fecha) }}</td>
            <td class="evento" :class="{ alerta: ev.estado === 'ALERTA' }">{{ ev.texto }}</td>
            <td class="detalle">{{ ev.detalle }}</td>
          </tr>
        </tbody>
      </table>
    </section>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted, onUnmounted } from 'vue'

const params = new URLSearchParams(window.location.search)
const backendUrl = ref(
  params.get('backend') || localStorage.getItem('smartrack_backend') || 'http://localhost:3000'
)
const autoRefresh = ref(true)
const conectado = ref(false)
const error = ref(null)
const ultimaActualizacion = ref('--')
let timer = null

const estado = reactive({
  equipo: 'equipo6',
  estado: 'NORMAL',
  sensores: { movimiento_pir: false, distancia_cm: 999, luminosidad_pct: 0 },
  actuadores: {
    servo: { angulo: 0, estado: 'BLOQUEADO' },
    led_rojo: { encendido: false, estado: 'OFF' },
    buzzer: { sonando: false, estado: 'SILENCIO', frecuencia_hz: 0, motivo: 'NINGUNO' }
  }
})

const urlBase = computed(() => {
  const limpio = backendUrl.value
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api\/(estado|historial)$/, '')
  if (!limpio) return null
  return /^https?:\/\//.test(limpio) ? limpio : `http://${limpio}`
})
const urlApi = computed(() => (urlBase.value ? `${urlBase.value}/api/estado` : null))

const siNo = (v) => (v ? 'sí' : 'no')

const servoLiberado = computed(
  () => estado.actuadores.servo.estado === 'LIBERADO' || estado.actuadores.servo.angulo === 90
)
const ledEncendido = computed(() => !!estado.actuadores.led_rojo.encendido)
const buzzerSonando = computed(() => !!estado.actuadores.buzzer.sonando)

const distanciaTexto = computed(() => {
  const cm = Number(estado.sensores.distancia_cm)
  return cm >= 999 ? `${cm.toFixed(1)} cm (sin eco)` : `${cm.toFixed(1)} cm`
})

// --- Historial de eventos: lo guarda y lo sirve el backend ---
const historial = ref([])

function formatearFecha(fecha) {
  if (!fecha) return '--'
  const f = new Date(fecha)
  return Number.isNaN(f.getTime()) ? fecha : f.toLocaleString()
}

async function fetchHistorial() {
  if (!urlBase.value) return
  try {
    const res = await fetch(`${urlBase.value}/api/historial?limit=50`)
    if (!res.ok) return
    const datos = await res.json()
    if (Array.isArray(datos)) historial.value = datos
  } catch {
    // El error visible lo marca fetchEstado; aquí solo se conserva la lista
  }
}

async function limpiarHistorial() {
  if (!urlBase.value) return
  try {
    const res = await fetch(`${urlBase.value}/api/historial`, { method: 'DELETE' })
    if (res.ok) historial.value = []
  } catch {
    error.value = 'No se pudo limpiar el historial en el backend.'
  }
}

async function fetchEstado() {
  if (!urlApi.value) return
  const ctrl = new AbortController()
  const timeout = setTimeout(() => ctrl.abort(), 3000)
  try {
    const res = await fetch(urlApi.value, { signal: ctrl.signal })
    if (!res.ok) {
      let detalle = `HTTP ${res.status}`
      try {
        const cuerpo = await res.json()
        if (cuerpo?.error) detalle = cuerpo.error
      } catch {}
      throw new Error(detalle)
    }
    const data = await res.json()
    estado.equipo = data.equipo ?? estado.equipo
    estado.estado = data.estado ?? estado.estado
    estado.sensores = { ...estado.sensores, ...data.sensores }
    estado.actuadores = {
      servo: { ...estado.actuadores.servo, ...data.actuadores?.servo },
      led_rojo: { ...estado.actuadores.led_rojo, ...data.actuadores?.led_rojo },
      buzzer: { ...estado.actuadores.buzzer, ...data.actuadores?.buzzer }
    }
    conectado.value = true
    error.value = null
    ultimaActualizacion.value = data.recibidoEn
      ? new Date(data.recibidoEn).toLocaleTimeString()
      : new Date().toLocaleTimeString()
  } catch (e) {
    conectado.value = false
    error.value = e.name === 'AbortError'
      ? `Sin respuesta del backend en ${urlApi.value} (espera máxima 3 s). ¿Está corriendo? cd backend && npm start`
      : `Backend (${urlApi.value}): ${e.message}`
  } finally {
    clearTimeout(timeout)
  }
}

async function refrescar() {
  await fetchEstado()
  await fetchHistorial()
}

function conectar() {
  if (!backendUrl.value.trim()) {
    error.value = 'Primero escribe la dirección del backend.'
    return
  }
  localStorage.setItem('smartrack_backend', backendUrl.value.trim())
  error.value = null
  refrescar()
}

watch(autoRefresh, (on) => {
  clearInterval(timer)
  if (on) timer = setInterval(refrescar, 1500)
})

onMounted(() => {
  refrescar()
  if (autoRefresh.value) timer = setInterval(refrescar, 1500)
})
onUnmounted(() => clearInterval(timer))
</script>

<style>
* { box-sizing: border-box; }

body {
  margin: 0;
  background: #eceae4;
  color: #1b1b1b;
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
  font-size: 15px;
}

.hoja {
  max-width: 620px;
  margin: 32px auto;
  padding: 0 16px 40px;
}

header h1 {
  font-size: 20px;
  font-weight: 600;
  margin: 0 0 4px;
}

.linea-estado {
  margin: 0 0 20px;
  color: #55524b;
  font-size: 13px;
}

.conexion {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding-bottom: 16px;
  border-bottom: 1px solid #1b1b1b;
}

.conexion label { font-size: 13px; color: #55524b; }

.conexion input[type="text"] {
  flex: 1 1 160px;
  padding: 6px 8px;
  font: inherit;
  font-family: ui-monospace, "SF Mono", Menlo, monospace;
  background: #fff;
  border: 1px solid #8a877e;
  border-radius: 0;
}

.conexion button {
  padding: 6px 12px;
  font: inherit;
  font-size: 13px;
  background: #fff;
  border: 1px solid #1b1b1b;
  border-radius: 0;
  cursor: pointer;
}

.conexion button:hover:not(:disabled) { background: #1b1b1b; color: #fff; }
.conexion button:disabled { opacity: 0.4; cursor: default; }

.conexion .auto { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }

.error {
  margin: 12px 0 0;
  padding: 8px 10px;
  border: 1px solid #a12622;
  color: #a12622;
  background: #fff;
}

table {
  width: 100%;
  margin-top: 20px;
  border-collapse: collapse;
  background: #fff;
  border: 1px solid #1b1b1b;
}

td {
  padding: 7px 12px;
  border-bottom: 1px solid #ddd9cf;
}

tr.seccion td {
  background: #1b1b1b;
  color: #fff;
  font-size: 12px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  border-bottom: none;
  padding-top: 9px;
  padding-bottom: 9px;
}

td.campo {
  width: 45%;
  font-family: ui-monospace, "SF Mono", Menlo, monospace;
  font-size: 13px;
  color: #55524b;
}

td.valor {
  font-family: ui-monospace, "SF Mono", Menlo, monospace;
  font-size: 14px;
}

td.valor.alerta { color: #a12622; font-weight: 700; }
td.valor.sonando { color: #e65100; font-weight: 700; }

/* Indicadores gráficos de actuadores */
td.indicador {
  width: 132px;
  text-align: center;
  vertical-align: middle;
  border-left: 1px solid #ddd9cf;
}

.ind-icon {
  display: inline-block;
  font-size: 42px;
  line-height: 1;
  color: #9a978c;
  transition: color 0.2s ease;
}

.led-icon.on {
  color: #e53935;
  text-shadow: 0 0 14px rgba(229, 57, 53, 0.85);
}

.servo-barra {
  display: block;
  width: 96px;
  height: 10px;
  margin: 8px auto 2px;
  accent-color: #1b1b1b;
}

.bz-icon.sonando {
  color: #e65100;
  animation: latido 0.5s ease-in-out infinite alternate;
}

@keyframes latido {
  from { transform: scale(1); }
  to { transform: scale(1.18); }
}

.ind-text {
  margin-top: 4px;
  font-family: ui-monospace, "SF Mono", Menlo, monospace;
  font-size: 11px;
  color: #55524b;
}

.ind-text.sonando { color: #e65100; font-weight: 700; }

/* Historial de eventos */
.historial { margin-top: 28px; }

.hist-encabezado {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.hist-encabezado h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.hist-encabezado button {
  padding: 4px 10px;
  font: inherit;
  font-size: 12.5px;
  background: #fff;
  border: 1px solid #1b1b1b;
  border-radius: 0;
  cursor: pointer;
}

.hist-encabezado button:hover { background: #1b1b1b; color: #fff; }

.hist-vacio {
  margin: 10px 0 0;
  color: #55524b;
  font-size: 13px;
}

.tabla-historial { margin-top: 10px; }

.tabla-historial th {
  padding: 6px 12px;
  text-align: left;
  font-size: 12px;
  font-weight: 600;
  color: #55524b;
  border-bottom: 1px solid #1b1b1b;
}

td.hora {
  width: 86px;
  font-family: ui-monospace, "SF Mono", Menlo, monospace;
  font-size: 12.5px;
  color: #55524b;
  white-space: nowrap;
}

td.evento {
  font-family: ui-monospace, "SF Mono", Menlo, monospace;
  font-size: 13px;
}

td.evento.alerta { color: #a12622; font-weight: 700; }

td.detalle {
  font-family: ui-monospace, "SF Mono", Menlo, monospace;
  font-size: 12px;
  color: #55524b;
}

tr:last-child td { border-bottom: none; }
</style>
