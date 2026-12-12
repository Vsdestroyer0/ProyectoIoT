# SmartRack IoT · equipo 6 — arranque y rescate

```bash
# Terminal 1 · Backend (primero siempre)
cd backend
cp .env.example .env     # una sola vez: ESP_URL=http://<IP del ESP32>
npm start                # http://localhost:3000

# Terminal 2 · Dashboard
cd frontend
npm install              # solo la primera vez
npm run dev              # http://localhost:5173 (o 5174 si el 5173 está ocupado)
```

Flujo: ESP32-C6 → backend Node (polling 1,5 s, historial) → dashboard Vue.
El dashboard no habla con el ESP32; solo lectura, sin comandos a los actuadores.

## Si algo falla (revisar en este orden)

1. **El dashboard dice «sin conexión» / el backend responde 503.**
   - Prueba directa en el navegador: `http://<IP-del-ESP32>/api/estado` debe
     devolver el JSON. Si no carga, el problema es el ESP32, no la web.
   - La IP cambia si el ESP32 se reinicia o se conecta a otra red: vuelve a
     copiar la «IP asignada» del Monitor Serie a `backend/.env` (`ESP_URL`)
     y reinicia el backend. Es la falla más probable.
   - Misma red Wi-Fi 2.4 GHz en ESP32 y la PC que corre el backend.
   - Comprueba el backend solo: `http://localhost:3000/api/salud`
     (`espConectado: true` = el backend sí alcanza al ESP32).
2. **«Sin respuesta del backend» en el dashboard.** La terminal del backend
   no está corriendo, o el campo «Backend» no apunta a
   `http://localhost:3000`. Si el puerto 3000 está ocupado, cambia `PORT`
   en `backend/.env`, reinicia el backend y ajusta ese campo.
3. **La web tarda en reflejar un cambio físico.** Hay dos polling de 1,5 s
   en cadena: espera 2–3 s antes de tomar capturas de «físico vs. dashboard».
4. **El historial no tiene eventos.** Solo se anota un cambio de `estado`,
   `buzzer.motivo` o `servo.estado`; se guarda en `backend/historial.json`.
5. **Plan B si la web muere en la demo:** el Monitor Serie del ESP32 imprime
   el mismo JSON cada 1,5 s (`[DEBUG] …`). Úsalo como evidencia de respaldo.

Sketch del ESP32: `../proyecto.ino` · Si el puerto 5173 está ocupado, Vite
usa el 5174: usa la URL que imprime la terminal.
