"""ZIP: se abre en memoria y cada archivo de dentro vuelve al registro de extractores.

Un ZIP es la puerta típica de dos ataques: la bomba (unos kilobytes que al descomprimirse llenan la
memoria) y las rutas que escriben fuera de la carpeta (`../`, `/etc/...`). Aquí nada se escribe en
disco, así que el gate son los topes: 20 archivos, 10 MB descomprimidos por archivo y 50 MB en total.
Se comprueban en la cabecera del ZIP *y* se cuentan mientras se lee, porque la cabecera la escribe
quien hizo el ZIP y puede mentir. Los ZIP dentro de ZIP se rechazan: no hacen falta y cada nivel
multiplica lo que puede salir de unos pocos bytes.

Reparto de responsabilidades: pasarse de los topes o no ser un ZIP legible invalida el archivo entero
(`DataLoadError`, y el InvoiceAgent lo deja en estado «error»); un archivo de dentro que no se puede o
no se debe leer solo invalida ese archivo (`ExtractedInvoice.error`), y los demás se auditan igual.
"""

from __future__ import annotations

import io
import zipfile

from energia_app.exceptions import DataLoadError
from energia_app.extraction.base import ExtractedInvoice, InvoiceExtractor
from energia_app.extraction.registry import extractor_for, register

MAX_ARCHIVOS = 20
MAX_POR_ARCHIVO = 10 * 1024 * 1024
MAX_TOTAL = 50 * 1024 * 1024
MB = 1024 * 1024


def _mb(tamano: int) -> int:
    """MB redondeados hacia arriba: en un mensaje de tope, 10 MB y un byte ya son 11 MB."""
    return -(-tamano // MB)


def _es_basura_de_mac(ruta: str) -> bool:
    """Los ZIP hechos en macOS traen copias de servicio que no son facturas y no deben contarse."""
    return ruta.startswith("__MACOSX/") or ruta.rsplit("/", 1)[-1].startswith("._")


def _ruta_insegura(ruta: str) -> bool:
    """`../x.csv`, `/etc/passwd` o `C:\\x.csv`: rutas que al extraerse escribirían fuera de la carpeta."""
    normal = ruta.replace("\\", "/")
    return normal.startswith("/") or ".." in normal.split("/") or normal[1:2] == ":"


@register
class ZipExtractor(InvoiceExtractor):
    extensiones = ("zip",)

    def extract(self, datos: bytes, nombre: str) -> list[ExtractedInvoice]:
        try:
            zf = zipfile.ZipFile(io.BytesIO(datos))
        except (zipfile.BadZipFile, OSError, EOFError) as exc:
            raise DataLoadError(f"{nombre}: no se puede abrir el ZIP ({exc})") from exc
        with zf:
            miembros = [x for x in zf.infolist() if not x.is_dir() and not _es_basura_de_mac(x.filename)]
            if not miembros:
                raise DataLoadError(f"{nombre}: el ZIP no contiene archivos")
            if len(miembros) > MAX_ARCHIVOS:
                raise DataLoadError(f"{nombre}: el ZIP trae {len(miembros)} archivos y el máximo es {MAX_ARCHIVOS}")
            for x in miembros:
                if x.file_size > MAX_POR_ARCHIVO:
                    raise DataLoadError(f"{nombre}: {x.filename} declara {_mb(x.file_size)} MB descomprimido "
                                        f"y el máximo por archivo es {_mb(MAX_POR_ARCHIVO)} MB")
            declarado = sum(x.file_size for x in miembros)
            if declarado > MAX_TOTAL:
                raise DataLoadError(f"{nombre}: el ZIP declara {_mb(declarado)} MB descomprimidos "
                                    f"y el máximo es {_mb(MAX_TOTAL)} MB")
            return self._por_archivo(zf, miembros, nombre)

    def _por_archivo(self, zf: zipfile.ZipFile, miembros: list[zipfile.ZipInfo], nombre: str) -> list[ExtractedInvoice]:
        salida: list[ExtractedInvoice] = []
        restante = MAX_TOTAL
        for info in miembros:
            ruta, origen = info.filename, f"{nombre}/{info.filename}"
            if _ruta_insegura(ruta):
                salida.append(ExtractedInvoice(origen=origen, error=f"Ruta no permitida dentro del ZIP: {ruta}. No se ha leído."))
                continue
            if ruta.lower().endswith(".zip"):
                salida.append(ExtractedInvoice(origen=origen, error=f"{ruta}: no se abren ZIP dentro de ZIP. Súbelo por separado."))
                continue
            # Tope real de bytes descomprimidos: ni el archivo ni la suma pasan de lo permitido
            # aunque la cabecera diga otra cosa (se pide un byte de más para notar que miente).
            tope = min(MAX_POR_ARCHIVO, restante)
            try:
                with zf.open(info) as miembro:
                    contenido = miembro.read(tope + 1)
            except (zipfile.BadZipFile, RuntimeError, OSError, EOFError) as exc:
                salida.append(ExtractedInvoice(origen=origen, error=f"{ruta}: no se puede leer dentro del ZIP ({exc})"))
                continue
            if len(contenido) > tope:
                raise DataLoadError(f"{nombre}: {ruta} ocupa al descomprimirse más de lo permitido "
                                    f"({_mb(MAX_POR_ARCHIVO)} MB por archivo y {_mb(MAX_TOTAL)} MB en total)")
            restante -= len(contenido)
            try:
                salida += extractor_for(ruta).extract(contenido, origen)
            except DataLoadError as exc:
                salida.append(ExtractedInvoice(origen=origen, error=str(exc)))
        return salida
