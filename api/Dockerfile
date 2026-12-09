# Imagen de la API. Se construye desde la raíz del repo:
#   docker build -f api/Dockerfile -t energia-api .
FROM python:3.12-slim

# Parches de seguridad del sistema base (Trivy) y Python sin .pyc ni buffer en los logs
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/*
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY api/requirements.txt api/requirements.txt
RUN pip install --no-cache-dir --upgrade pip && pip install --no-cache-dir -r api/requirements.txt

COPY energia_app/ energia_app/
COPY api/ api/
COPY params.yaml params.yaml
COPY data/raw/precios_pvpc.csv data/raw/precios_pvpc.csv

# Se entrena dentro de la imagen: así el modelo y la versión de scikit-learn siempre coinciden
RUN python -m energia_app.train

# No correr como root dentro del contenedor
RUN useradd --create-home appuser && chown -R appuser /app
USER appuser

EXPOSE 5500
CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "5500"]
