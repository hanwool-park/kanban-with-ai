#!/bin/bash

cd "$(dirname "$0")/.." || exit 1

echo "Building and starting Kanvas Studio..."

docker build -t kanvas-studio . || exit 1

# AI settings (provider, model, API key) and the invite code are kept in a folder in your home directory
CONFIG="$HOME/.kanvas-studio"
mkdir -p "$CONFIG"
chmod 700 "$CONFIG"

# First run: set the admin password and create the invite code (asks nothing afterwards)
TTY="-i"
[ -t 0 ] && TTY="-it"
docker run --rm $TTY \
  -v kanvas-studio-data:/app/data \
  -v "$CONFIG:/app/config" \
  kanvas-studio python setup_team.py || exit 1

# Stop any existing container
docker stop kanvas-studio 2>/dev/null || true
docker rm kanvas-studio 2>/dev/null || true

# Load env file if present
ENV_FILE_ARG=""
if [ -f .env ]; then
  ENV_FILE_ARG="--env-file .env"
else
  echo "Note: .env not found. Set the AI API key in the app (AI chat > settings) or add OPENROUTER_API_KEY to .env."
fi

# This computer's address on the office network: team members open it, and the app shows it as a QR code
IP=$(ipconfig getifaddr en0 2>/dev/null)
PUBLIC_URL_ARG=""
[ -n "$IP" ] && PUBLIC_URL_ARG="-e PUBLIC_URL=http://$IP:8000"

docker run -d \
  --name kanvas-studio \
  --restart unless-stopped \
  -p 8000:8000 \
  -v kanvas-studio-data:/app/data \
  -v "$CONFIG:/app/config" \
  $ENV_FILE_ARG \
  --env-file "$CONFIG/team.env" \
  $PUBLIC_URL_ARG \
  kanvas-studio || exit 1

echo ""
echo "App is running at http://localhost:8000"
[ -n "$IP" ] && echo "Team members on the same network: http://$IP:8000"
echo "To stop, run: ./scripts/stop.sh"
