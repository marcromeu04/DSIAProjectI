"""Servidor MCP del agente de ahorro energético.

Es un adaptador: traduce las herramientas que ve un agente (Claude Code, Claude Desktop,
un agente personal) en llamadas HTTP a la API del proyecto. No importa `energia_app`,
así que no hay dos versiones de las reglas de negocio: solo la que sirve la API.
"""
