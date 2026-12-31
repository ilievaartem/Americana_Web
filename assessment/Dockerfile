FROM node:24-alpine AS node-app
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .

FROM node-app AS api
RUN npm run build:api
CMD ["npm", "run", "start:api"]

FROM node-app AS web
ARG ASSESSMENT_API_URL=http://api:3101
ENV ASSESSMENT_API_URL=$ASSESSMENT_API_URL
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build
CMD ["npm", "run", "start:web", "--", "--hostname", "0.0.0.0"]

FROM python:3.12-slim-bookworm AS grader
WORKDIR /app
COPY grader/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
ENV ASSESSMENT_WHISPER_MODEL=/opt/whisper/base.en
RUN HF_HUB_DISABLE_XET=1 python -c "import os; from faster_whisper.utils import download_model; download_model('base.en', output_dir=os.environ['ASSESSMENT_WHISPER_MODEL'])"
COPY grader/server.py grader/speech.py grader/scoring.py grader/feedback.py grader/generation.py grader/language_model.py ./
ENV PYTHONUNBUFFERED=1 HF_HUB_OFFLINE=1
CMD ["python", "server.py"]
