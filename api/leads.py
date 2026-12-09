"""Leads: pymes que piden «lo gestionamos por ti» (y quien reclama una recompensa por invitar).

Aquí sí hay datos personales, así que:
- solo se guarda lo que la persona escribe, con su consentimiento expreso y la fecha;
- se activa con LEADS_ACTIVOS=1 cuando hay titular, privacidad y bases publicadas (si no, 503);
- solo los lee quien tiene ADMIN_TOKEN (cabecera X-Admin-Token); sin token configurado, no hay lectura.
"""

from __future__ import annotations

import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path


class Leads:
    def __init__(self, ruta: Path | str) -> None:
        self.ruta = str(ruta)
        self._lock = threading.Lock()
        self._conexion: sqlite3.Connection | None = None

    @property
    def _con(self) -> sqlite3.Connection:
        if self._conexion is None:
            if self.ruta != ":memory:":
                Path(self.ruta).parent.mkdir(parents=True, exist_ok=True)
            self._conexion = sqlite3.connect(self.ruta, check_same_thread=False)
            self._conexion.execute(
                "CREATE TABLE IF NOT EXISTS leads (id INTEGER PRIMARY KEY AUTOINCREMENT, creado TEXT, tipo TEXT, "
                "nombre TEXT, empresa TEXT, contacto TEXT, mensaje TEXT, ahorro_anual_eur REAL, ref TEXT, codigo_propio TEXT)")
            self._conexion.commit()
        return self._conexion

    def guardar(self, datos: dict) -> int:
        with self._lock:
            cur = self._con.execute(
                "INSERT INTO leads (creado, tipo, nombre, empresa, contacto, mensaje, ahorro_anual_eur, ref, codigo_propio) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (datetime.now(timezone.utc).isoformat(timespec="seconds"), datos["tipo"], datos["nombre"], datos.get("empresa", ""),
                 datos["contacto"], datos.get("mensaje", ""), datos.get("ahorro_anual_eur"), datos.get("ref"), datos.get("codigo_propio")))
            self._con.commit()
            return int(cur.lastrowid)

    def guardar_consentimiento(self, cups_mascara: str, nif_mascara: str, version: str, dias: int = 182) -> dict:
        """Prueba del consentimiento para Datadis: cuándo, qué texto y hasta cuándo. Sin CUPS ni NIF completos."""
        ahora = datetime.now(timezone.utc)
        caduca = ahora.timestamp() + dias * 86400
        fila = {"creado": ahora.isoformat(timespec="seconds"), "caduca": datetime.fromtimestamp(caduca, timezone.utc).date().isoformat(),
                "cups": cups_mascara, "nif": nif_mascara, "version": version}
        with self._lock:
            self._con.execute("CREATE TABLE IF NOT EXISTS consentimientos (id INTEGER PRIMARY KEY AUTOINCREMENT, creado TEXT, caduca TEXT, cups TEXT, nif TEXT, version TEXT)")
            self._con.execute("INSERT INTO consentimientos (creado, caduca, cups, nif, version) VALUES (:creado, :caduca, :cups, :nif, :version)", fila)
            self._con.commit()
        return fila

    def listar(self, limite: int = 200) -> list[dict]:
        cur = self._con.execute("SELECT * FROM leads ORDER BY id DESC LIMIT ?", (limite,))
        nombres = [c[0] for c in cur.description]
        return [dict(zip(nombres, fila, strict=True)) for fila in cur.fetchall()]
