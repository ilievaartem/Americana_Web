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

FROM python:3.13-alpine AS grader
WORKDIR /app
COPY grader/server.py ./server.py
ENV PYTHONUNBUFFERED=1
CMD ["python", "server.py"]
