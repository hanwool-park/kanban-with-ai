#!/bin/bash

echo "Stopping Kanvas Studio..."

docker stop kanvas-studio 2>/dev/null || true
docker rm kanvas-studio 2>/dev/null || true

echo "App stopped."
