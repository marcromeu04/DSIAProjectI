"""NIF/NIE/CIF y CUPS españoles con su control (la misma regla que la web, en frontend/src/ui/firma.ts)."""

from __future__ import annotations

import re

LETRAS = "TRWAGMYFPDXBNJZSQVHLCKE"


def limpia(valor: str) -> str:
    return re.sub(r"[\s.\-]", "", (valor or "").upper())


def validar_nif(valor: str) -> bool:
    v = limpia(valor)
    if re.fullmatch(r"\d{8}[A-Z]", v):
        return LETRAS[int(v[:8]) % 23] == v[8]
    if re.fullmatch(r"[XYZ]\d{7}[A-Z]", v):
        return LETRAS[int(str("XYZ".index(v[0])) + v[1:8]) % 23] == v[8]
    if re.fullmatch(r"[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]", v):
        suma = 0
        for i, x in enumerate(int(c) for c in v[1:8]):
            if i % 2:
                suma += x
            else:
                suma += sum(divmod(x * 2, 10))
        control = (10 - suma % 10) % 10
        return v[8] in (str(control), "JABCDEFGHI"[control])
    return False


def validar_cups(valor: str) -> bool:
    m = re.fullmatch(r"ES(\d{16})([A-Z]{2})(\d[FPCRXYZ])?", limpia(valor))
    if not m:
        return False
    r = int(m.group(1)) % 529
    return LETRAS[r // 23] + LETRAS[r % 23] == m.group(2)


def enmascarar(valor: str, ver: int = 4) -> str:
    v = limpia(valor)
    return f"{v[:ver]}…{v[-ver:]}" if len(v) > 2 * ver else "…"
