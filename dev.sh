#!/bin/bash

# --- 1. Cleanup ---
echo "🛑 Stopping existing containers..."
docker-compose down

# --- 2. Rebuild TypeScript ---
echo "🏗️ Compiling TypeScript to JavaScript..."
# We added --silent to hide the annoying (but harmless) TypeScript 'any' warnings
npx rollup -c rollup.config.mjs --silent

if [ $? -ne 0 ]; then
    echo "❌ Build failed! You have a critical JavaScript syntax error."
    exit 1
fi

# --- 5. Automated Curl Test 1 ---
echo "🧪 Testing hello_world RPC..."
RESPONSE=$(curl -s -X POST "http://13.204.23.151:7350/v2/rpc/hello_world?http_key=defaultkey" \
     -H "Content-Type: application/json" -d '"{}"')

if [[ $RESPONSE == *"Fresh Server says Hello!"* ]]; then
    echo "✅ Hello World RPC is working!"
else
    echo "❌ TEST FAILED: hello_world returned incorrect data. Response: $RESPONSE"
    exit 1
fi

# --- 6. Automated Curl Test 2 ---
echo "🧪 Testing try_join_or_create RPC..."
RESPONSE1=$(curl -s -X POST "http://13.204.23.151:7350/v2/rpc/try_join_or_create?http_key=defaultkey" \
     -H "Content-Type: application/json" -d '"{}"')

if [[ $RESPONSE1 == *"matchId"* ]]; then
    echo "✅ Match Creation is working!"
    echo "🎉 DEPLOYMENT COMPLETELY SUCCESSFUL!"
else
    echo "❌ TEST FAILED: try_join_or_create did not return a match ID."
    echo "Response received: $RESPONSE1"
    echo "🔥 CHECKING LOGS FOR ERRORS:"
    docker-compose logs nakama
    exit 1
fi
# --- 3. Deploy ---
echo "🚀 Starting Docker containers..."
docker-compose up -d

# --- 4. Wait for Healthcheck ---
echo "⏳ Waiting for Nakama API to wake up (This may take ~20s on Mac M-Series)..."
MAX_RETRIES=30
COUNT=0

# Loop until port 7350 is reachable
while ! curl -s http://127.0.0.1:7350 > /dev/null; do
    printf '.'
    sleep 1
    ((COUNT++))
    if [ $COUNT -ge $MAX_RETRIES ]; then
        echo -e "\n❌ Timeout: Nakama didn't start in time or crashed."
        echo "====================================================="
        echo "🔥 NAKAMA CRASH LOGS:"
        echo "====================================================="
        docker-compose logs nakama
        exit 1
    fi
done
echo -e "\n🟢 Nakama is Awake!"

