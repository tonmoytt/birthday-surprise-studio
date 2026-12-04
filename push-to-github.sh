#!/bin/bash
set -e

echo "===== Birthday Surprise Studio GitHub Push ====="

if ! command -v git >/dev/null 2>&1; then
    echo "Git is not installed."
    exit 1
fi

read -rp "Paste your GitHub Repository URL: " REPO_URL

if [[ ! "$REPO_URL" =~ ^https://github\.com/[^/]+/[^/]+(\.git)?$ ]]; then
    echo "Invalid GitHub repository URL."
    exit 1
fi

git init

git add .
git status

git commit -m "Birthday Surprise Studio initial upload" || {
    echo "Nothing new to commit."
}

git branch -M main

if git remote get-url origin >/dev/null 2>&1; then
    git remote set-url origin "$REPO_URL"
else
    git remote add origin "$REPO_URL"
fi

git push -u origin main

echo "===== GitHub Push Successful ====="
