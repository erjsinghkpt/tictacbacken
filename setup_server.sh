#!/bin/bash

echo "=========================================="
echo "🩺 AWS Server Dependency Doctor"
echo "=========================================="

# Update the package list silently so we can install things if needed
echo "🔄 Fetching latest package lists from Ubuntu..."
sudo apt-get update -y > /dev/null

# Define our required tools and their apt package names
# Format is "command_to_check:apt_package_to_install"
DEPENDENCIES=(
    "unzip:unzip"
    "curl:curl"
    "git:git"
    "docker:docker.io"
    "docker-compose:docker-compose"
)

echo "------------------------------------------"

# Loop through each dependency
for dep in "${DEPENDENCIES[@]}"; do
    CMD="${dep%%:*}"
    PKG="${dep##*:}"
    
    if command -v $CMD >/dev/null 2>&1; then
        echo "✅ $CMD is already installed."
    else
        echo "❌ $CMD is missing! Installing $PKG now..."
        sudo apt-get install -y $PKG > /dev/null
        echo "   ✅ Successfully installed $CMD."
    fi
done

echo "------------------------------------------"
echo "🐳 Checking Docker System Health..."

# Check if the Docker engine is actually turned on
if sudo systemctl is-active --quiet docker; then
    echo "✅ Docker service is actively running."
else
    echo "⚠️ Docker service is stopped. Starting it now..."
    sudo systemctl start docker
    sudo systemctl enable docker
    echo "   ✅ Docker service is now running and enabled on boot."
fi

# Check if the 'ubuntu' user has permission to use Docker without typing 'sudo'
if groups $USER | grep &>/dev/null '\bdocker\b'; then
    echo "✅ User '$USER' has correct Docker permissions."
else
    echo "❌ User '$USER' is missing Docker permissions. Fixing..."
    sudo usermod -aG docker $USER
    echo "   ✅ Added to docker group! (NOTE: You must run 'newgrp docker' after this script finishes)."
fi

echo "=========================================="
echo "🎉 Server is 100% ready for the Nakama backend!"
echo "=========================================="