# Stage 1: Build frontend
FROM node:20-alpine AS frontend-builder

WORKDIR /app/frontend

# Copy package files
COPY frontend/package*.json ./

# Install dependencies
RUN npm ci

# Copy source code
COPY frontend/ ./

# Same-origin API calls: FastAPI serves both the UI and /api, so the app works from any host name
ENV NEXT_PUBLIC_API_URL=""
RUN npm run build

# Stage 2: Python backend
FROM python:3.12-slim AS backend

# Install uv package manager
RUN pip install uv

# Set working directory
WORKDIR /app

# Copy backend files
COPY backend/ ./backend/

# Copy built frontend from stage 1
COPY --from=frontend-builder /app/frontend/out ./frontend/out

# Install Python dependencies
WORKDIR /app/backend
RUN uv pip install --system fastapi uvicorn[standard] python-dotenv openai httpx

# Expose port
EXPOSE 8000

# Persist SQLite database in a dedicated directory (mounted as a volume)
RUN mkdir -p /app/data
ENV DATABASE_PATH=/app/data/kanban.db

# AI provider, model and API key live in a JSON file on the host (start script mounts ~/.kanvas-studio here)
RUN mkdir -p /app/config
ENV AI_SETTINGS_PATH=/app/config/ai-settings.json

# Run FastAPI with uvicorn
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
