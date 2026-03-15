#!/bin/bash

# ==========================================
# 🛠️ NAKAMA SERVER MANAGEMENT SCRIPT (AWS)
# ==========================================

ACTION=$1

# Help message
usage() {
    echo "Usage: ./manage.sh [start|stop|restart|logs|status|test]"
    exit 1
}

if [ -z "$ACTION" ]; then
    usage
fi

# Fix potential permission issues before running
sudo chmod 666 /var/run/docker.sock 2>/dev/null

case "$ACTION" in
    start)
        echo "🚀 Starting Nakama Containers..."
        sudo docker-compose up -d
        ;;
    
    stop)
        echo "🛑 Stopping Nakama Containers..."
        sudo docker-compose stop
        ;;

    restart)
        echo "🔄 Restarting System..."
        sudo docker-compose down
        # Re-build JS logic
        if [ -f "rollup.config.mjs" ]; then
            echo "🏗️  Rebuilding Game Logic..."
            # Check if npx is available, otherwise skip build
            if command -v npx &> /dev/null; then
                npx rollup -c rollup.config.mjs --silent
            else
                echo "⚠️  npx not found, skipping JS rebuild (containers will use old JS)."
            fi
        fi
        sudo docker-compose up -d
        echo "✅ System Restarted."
        ;;

    logs)
        echo "📋 Showing live logs (Ctrl+C to exit)..."
        sudo docker-compose logs -f nakama
        ;;

    status)
        echo "📊 Container Status:"
        sudo docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
        ;;

    test)
        echo "🧪 Running Health Checks..."
        # Check API
        HEALTH=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:7350/)
        if [ "$HEALTH" == "200" ]; then
            echo "✅ Nakama API: Online (200 OK)"
        else
            echo "❌ Nakama API: Offline (Code: $HEALTH)"
        fi
        
        # Check Dashboard
        DASH=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:7351/)
        if [ "$DASH" == "200" ]; then
            echo "✅ Dashboard: Accessible"
        else
            echo "⚠️  Dashboard: Not Responding"
        fi
        ;;

    *)
        usage
        ;;
esac