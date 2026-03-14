#!/bin/bash

# --- 1. Cleanup ---
echo "🛑 Stopping existing containers..."
docker-compose down

# --- 2. Rebuild TypeScript ---
echo "🏗️ Compiling TypeScript to JavaScript..."
npx rollup -c rollup.config.mjs

if [ $? -ne 0 ]; then
    echo "❌ Build failed! Check your TypeScript code for syntax errors."
    exit 1
fi

# --- 3. Deploy ---
echo "🚀 Starting Docker containers..."
docker-compose up -d

# --- 4. Wait for Healthcheck ---
echo "⏳ Waiting for Nakama API to wake up..."
MAX_RETRIES=60
COUNT=0

# Loop until port 7350 is reachable
while ! curl -s http://127.0.0.1:7350 > /dev/null; do
    printf '.'
    sleep 1
    ((COUNT++))
    if [ $COUNT -ge $MAX_RETRIES ]; then
        echo -e "\n❌ Timeout: Nakama didn't start in time."
        docker-compose logs nakama
        exit 1
    fi
done
echo " Ready!"

# --- 5. Automated Curl Test ---
echo "🧪 Running Smoke Test (RPC Hello World)..."
# NOTE: Updated to look for our new "Tic-Tac-Toe Server Active!" message
RESPONSE=$(curl -s -X POST "http://127.0.0.1:7350/v2/rpc/hello_world?http_key=defaultkey" \
     -H "Content-Type: application/json" \
     -d '"{}"')

# Validation logic
if [[ $RESPONSE == *"Tic-Tac-Toe Server Active!"* ]]; then
    echo "✅ DEPLOYMENT SUCCESSFUL!"
    echo "Server Response: $RESPONSE"
else
    echo "❌ TEST FAILED: Server is up but the response logic is incorrect."
    echo "Response received: $RESPONSE"
    echo "Check logs with: docker-compose logs nakama"
fi

# --- 6. Automated Curl Test ---
echo "🧪 Running Smoke Test (RPC try_join_or_create)..."
# NOTE: Updated to look for our new "Tic-Tac-Toe Server Active!" message
RESPONSE1=$(curl -s -X POST "http://127.0.0.1:7350/v2/rpc/try_join_or_create?http_key=defaultkey" \
     -H "Content-Type: application/json" \
     -d '"{}"')

# Validation logic
if [[ $RESPONSE1 == *"Tic-Tac-Toe Server Active!"* ]]; then
    echo "✅ DEPLOYMENT SUCCESSFUL!"
    echo "Server Response: $RESPONSE1"
else
    echo "❌ TEST FAILED: Server is up but the response logic is incorrect."
    echo "Response received: $RESPONSE1"
    echo "Check logs with: docker-compose logs nakama"
    exit 1
fi