from api.referidos import Referidos


def test_cuenta_por_codigo_y_evento():
    r = Referidos(":memory:")
    assert r.sumar("ABC123", "visita") and r.sumar("ABC123", "visita") and r.sumar("ABC123", "firmado")

    assert r.resumen("ABC123") == {"visita": 2, "factura_leida": 0, "firmado": 1, "documento_enviado": 0}


def test_no_cuenta_codigos_raros_ni_eventos_fuera_del_programa():
    r = Referidos(":memory:")
    assert not r.sumar("abc", "visita")            # minúsculas y corto
    assert not r.sumar("ABC123'; DROP--", "visita")  # inyección: no pasa la forma
    assert not r.sumar("ABC123", "calendario")     # no forma parte del programa
    assert r.resumen("ABC123")["visita"] == 0
