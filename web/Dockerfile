# Imagen del dashboard. Desde la raíz del repo:
#   docker build -f web/Dockerfile -t energia-web .
FROM python:3.12-slim

RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/*
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY web/requirements.txt web/requirements.txt
RUN pip install --no-cache-dir --upgrade pip && pip install --no-cache-dir -r web/requirements.txt
COPY web/app.py web/app.py

RUN useradd --create-home appuser && chown -R appuser /app
USER appuser

EXPOSE 8501
CMD ["streamlit", "run", "web/app.py", "--server.port", "8501", "--server.address", "0.0.0.0", "--server.headless", "true"]
