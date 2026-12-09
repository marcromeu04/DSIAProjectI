# Reglas para agentes en este repo

- No hagas commits ni push. Propón el cambio; Marc revisa el diff y hace el commit.
- Antes de dar algo por terminado: `ruff check .` y `pytest -q` en verde. Di qué ejecutaste y qué salió.
- Las fronteras entre capas las comprueba `tests/test_arquitectura.py`. No lo edites para que pase.
- Si cambias la interfaz, ejecuta la app y adjunta una captura.
- Nada de secretos ni facturas reales con datos personales en código, tests o prompts.
- Funcionalidades y comportamiento esperado: `docs/FEATURES.md`.
