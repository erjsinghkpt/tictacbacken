#!/bin/bash

# ==========================================
# 🚀 AWS LIGHTSAIL SMART CODE TRANSFER
# ==========================================

# Your Server Configuration
SERVER_IP="13.204.23.151"
SSH_KEY="/Users/jatinderpal.singh/Downloads/LightsailDefaultKey-ap-south-1.pem"
USER="ubuntu"
REMOTE_DIR="Backend"

echo "=========================================="
echo "🚀 Copying code to $SERVER_IP..."
echo "=========================================="

# 1. Clean up any old zip files locally
rm -f deploy.zip

# 2. Zip the project
echo "📦 1/4: Packaging project..."
zip -r deploy.zip . -x "node_modules/*" -x ".git/*" -x "deploy.zip" > /dev/null

# 3. Secure Copy (SCP) the zip file to AWS
echo "⬆️  2/4: Uploading to AWS server..."
scp -i "$SSH_KEY" deploy.zip $USER@$SERVER_IP:~/

# 4. SSH into AWS, Check Dependencies, and Unpack
echo "⚙️  3/4: Preparing server and unpacking code..."
ssh -i "$SSH_KEY" $USER@$SERVER_IP << EOF
    # --- DEPENDENCY CHECK ---
    REQUIRED_PKGS=("unzip" "docker.io" "docker-compose")
    for pkg in "\${REQUIRED_PKGS[@]}"; do
        if ! dpkg -s \$pkg >/dev/null 2>&1; then
            echo "   🛠️ Installing missing dependency: \$pkg..."
            sudo apt-get update -y > /dev/null
            sudo apt-get install -y \$pkg > /dev/null
        fi
    done

    # Ensure Docker is running and user has permissions
    sudo systemctl start docker > /dev/null
    if ! groups $USER | grep &>/dev/null '\bdocker\b'; then
        sudo usermod -aG docker $USER
    fi

    # --- UNPACK CODE ---
    mkdir -p $REMOTE_DIR
    unzip -o ~/deploy.zip -d $REMOTE_DIR > /dev/null
    
    # Cleanup zip on server
    rm ~/deploy.zip
    
    echo "   ✅ Server dependencies checked and code unpacked."
EOF

# 5. Clean up the local zip file on your Mac
echo "🧹 4/4: Cleaning up local files..."
rm deploy.zip

echo "=========================================="
echo "✅ CODE TRANSFER COMPLETE!"
echo "Your code is ready in: ~/$REMOTE_DIR"
echo "Next step: Run 'docker-compose up' or './dev.sh' on the server."
echo "=========================================="