"""Programa de invitaciones: cuenta, por código anónimo, qué trae cada enlace compartido.

Un código es una cadena aleatoria que genera el navegador de quien comparte. Aquí no hay nombres,
correos ni IP: solo «el código X ha traído N visitas, M facturas leídas y K firmas». Si algún día
se da una recompensa, la identidad se pide en ese momento, con su consentimiento.
SQLite basta para una instancia; con varias réplicas iría en Postgres o Redis.
"""

from __future__ import annotations

import re
import sqlite3
import threading
from pathlib import Path

CODIGO = re.compile(r"^[A-Z0-9]{6,12}$")
EVENTOS_REFERIDOS = ("visita", "factura_leida", "firmado", "documento_enviado")


class Referidos:
    def __init__(self, ruta: Path | str) -> None:
        self.ruta = str(ruta)
        self._lock = threading.Lock()
        self._conexion: sqlite3.Connection | None = None

    @property
    def _con(self) -> sqlite3.Connection:
        # Se abre al primer uso: importar la API no crea ficheros
        if self._conexion is None:
            if self.ruta != ":memory:":
                Path(self.ruta).parent.mkdir(parents=True, exist_ok=True)
            self._conexion = sqlite3.connect(self.ruta, check_same_thread=False)
            self._conexion.execute("CREATE TABLE IF NOT EXISTS referidos (codigo TEXT, evento TEXT, n INTEGER NOT NULL DEFAULT 0, "
                                   "PRIMARY KEY (codigo, evento))")
            self._conexion.commit()
        return self._conexion

    @staticmethod
    def valido(codigo: str | None) -> bool:
        return bool(codigo) and bool(CODIGO.match(codigo))

    def sumar(self, codigo: str, evento: str) -> bool:
        """Suma 1 si el código y el evento son válidos. Devuelve si lo ha contado."""
        if not self.valido(codigo) or evento not in EVENTOS_REFERIDOS:
            return False
        with self._lock:
            self._con.execute("INSERT INTO referidos (codigo, evento, n) VALUES (?, ?, 1) "
                              "ON CONFLICT (codigo, evento) DO UPDATE SET n = n + 1", (codigo, evento))
            self._con.commit()
        return True

    def resumen(self, codigo: str) -> dict[str, int]:
        filas = dict(self._con.execute("SELECT evento, n FROM referidos WHERE codigo = ?", (codigo,)).fetchall())
        return {e: int(filas.get(e, 0)) for e in EVENTOS_REFERIDOS}
