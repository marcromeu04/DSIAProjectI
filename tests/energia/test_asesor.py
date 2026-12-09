import pytest

from energia_app import asesor
from energia_app.asesor import Contexto, detectar_intencion, numeros_seguros, responder

CTX = Contexto(sector="nave", tarifa="6.1TD", dias=31, potencia_contratada_kw=56, potencia_maxima_kw=16.8,
               potencia_optima_kw=18, ahorro_potencia_eur=195.05, penalizacion_reactiva_eur=6.31,
               importe_total_eur=412.35, mejores_horas=["14:00", "15:00", "16:00"])


@pytest.mark.parametrize("pregunta,intencion", [
    ("¿Cuánto voy a ahorrar?", "ahorro"),
    ("¿Por qué me sobra potencia?", "potencia"),
    ("¿Qué es eso de la reactiva?", "reactiva"),
    ("¿Es fiable? ¿De dónde sale?", "fiable"),
    ("¿Qué tengo que hacer ahora?", "firmar"),
    ("¿Cuándo pongo las máquinas mañana?", "horas"),
    ("¿Cuánto ahorro ahora con la energía?", "ahorro"),  # «ahora» no es una hora y «energía» no es «IA»
    ("hola", "ahorro"),  # lo que no se entiende, se responde con el ahorro
])
def test_detecta_la_intencion(pregunta, intencion):
    assert detectar_intencion(pregunta) == intencion


def test_la_respuesta_de_ahorro_lleva_las_cifras_exactas_y_la_web_las_ensena():
    r = responder("¿Cuánto voy a ahorrar?", CTX)

    assert "201,36 euros" in r.texto  # 195,05 + 6,31
    assert "195,05" in r.texto and "6,31" in r.texto
    assert {"tipo": "ir", "selector": "#resultado"} in r.acciones
    assert r.fuente == "plantilla"
    assert len(r.texto.split()) < 60  # se dice en voz alta: corto


def test_las_horas_se_dicen_como_se_hablan():
    assert "a las 14, 15 y 16 horas" in responder("¿cuándo pongo las máquinas?", CTX).texto


def test_sin_ahorro_lo_dice_sin_inventar():
    sin = Contexto(**{**CTX.__dict__, "ahorro_potencia_eur": 0.0, "penalizacion_reactiva_eur": 0.0})
    assert "bien ajustada" in responder("¿Cuánto ahorro?", sin).texto


def test_formato_espanol_de_euros():
    assert asesor.eur(1042.5) == "1.042,50"
    assert asesor.num(18.0) == "18" and asesor.num(16.8) == "16,8"


class IAFalsa:
    mode = "hf"

    def __init__(self, texto=None, error=False):
        self.texto, self.error = texto, error

    def redactar(self, sistema, usuario):
        if self.error:
            raise RuntimeError("caído")
        return self.texto


def test_la_ia_puede_reescribir_si_respeta_las_cifras():
    r = responder("¿Cuánto voy a ahorrar?", CTX, IAFalsa("Vas a recuperar 201,36 euros: 195,05 de potencia y 6,31 de reactiva."))
    assert r.fuente == "ia" and r.texto.startswith("Vas a recuperar")


def test_guardarrail_si_la_ia_inventa_una_cifra_se_usa_la_plantilla():
    r = responder("¿Cuánto voy a ahorrar?", CTX, IAFalsa("Vas a ahorrar 5.000 euros al año, garantizado."))
    assert r.fuente == "plantilla" and "201,36" in r.texto


def test_si_la_ia_falla_responde_igual():
    assert responder("¿Cuánto ahorro?", CTX, IAFalsa(error=True)).fuente == "plantilla"


def test_numeros_seguros_entiende_el_formato_espanol():
    assert numeros_seguros("son 1.042,50 euros", "recuperas 1.042,50 euros")
    assert not numeros_seguros("son 1.043 euros", "recuperas 1.042,50 euros")


def test_pregunta_libre_con_ia_responde_libre_pero_sin_inventar_cifras():
    from energia_app.asesor import encaja

    assert not encaja("¿Qué es la tarifa 6.1TD?")
    libre = responder("¿Qué es la tarifa 6.1TD?", CTX, IAFalsa("Es la tarifa de alta tensión que tiene tu nave."))
    assert libre.fuente == "ia"
    inventa = responder("¿Qué es la tarifa 6.1TD?", CTX, IAFalsa("Te ahorras 9999 euros."))
    assert inventa.fuente == "plantilla"
