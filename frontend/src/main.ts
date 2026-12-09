/* Punto de entrada: solo arranca la página, en este orden. Cada paso vive en su módulo de src/app/
   y el estado que comparten está en src/app/estado.ts. */
import "./styles/main.css";
import { iniciarSonido } from "./app/avisos";
import { iniciarLeads } from "./app/contacto";
import { iniciarFactura } from "./app/factura";
import { prepararFondo } from "./app/fondo";
import { iniciarHero } from "./app/hero";
import { iniciarCompartir } from "./app/invitaciones";
import { cargarPrevision, iniciarManana } from "./app/manana";
import { iniciarFirma } from "./app/papeles";
import { iniciarRecorrido } from "./app/recorrido";
import { iniciarResultado } from "./app/resultado";
import { cargarResumen } from "./app/resumen";
import { cargarSalud } from "./app/salud";
import { avisarDemo, medir } from "./app/servicio";
import { iniciarSubida } from "./app/subida";

/* ---------------- Preparación: lo que antes corría al cargar el módulo ---------------- */
prepararFondo();     // primero: decide si la página arranca quieta, y el resto lo lee
avisarDemo();
iniciarManana();
iniciarResultado();

/* ---------------- Arranque ---------------- */
medir("visita", true);
iniciarHero();
iniciarFactura();    // pide el primer cálculo; su respuesta llega después de que todo esté enganchado
iniciarSubida();
iniciarFirma();
iniciarCompartir();
iniciarLeads();
iniciarRecorrido();
cargarResumen();
cargarPrevision();
cargarSalud();
iniciarSonido();
