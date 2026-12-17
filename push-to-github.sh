#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

echo "=== Birthday Surprise Studio: GitHub Push ==="
echo "Project: $ROOT"
echo

if ! command -v git >/dev/null 2>&1; then
  echo "Git is not installed. Run: sudo apt update && sudo apt install git -y"
  exit 1
fi

if [ ! -f package.json ] || [ ! -f server.js ]; then
  echo "Error: package.json or server.js not found. Run this script inside the project folder."
  exit 1
fi

# Keep local secrets, database files, and uploaded media out of Git.
if ! grep -q '^\.env$' .gitignore 2>/dev/null; then
  printf '\\n.env\\n' >> .gitignore
fi
if ! grep -q '^data/$' .gitignore 2>/dev/null; then
  printf '\\ndata/\\n' >> .gitignore
fi
if ! grep -q '^uploads/\\*$' .gitignore 2>/dev/null; then
  printf '\\nuploads/*\\n!uploads/.gitkeep\\n' >> .gitignore
fi

DEFAULT_REPO="https://github.com/tonmoytt/birthday-surprise-studio.git"
echo "GitHub repository URL [${DEFAULT_REPO}]:"
read -r REPO_URL
REPO_URL="${REPO_URL:-$DEFAULT_REPO}"
if [[ ! "$REPO_URL" =~ ^(https://github\.com/|git@github\.com:) ]]; then
  echo "That does not look like a GitHub repository URL."
  exit 1
fi

if [ ! -d .git ]; then
  git init
fi

git branch -M main

if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin "$REPO_URL"
else
  git remote add origin "$REPO_URL"
fi

echo
echo "Checking files that will be committed..."
git add .
if git diff --cached --quiet; then
  echo "No new changes to commit. Will still try to push the existing main branch."
else
  git commit -m "Migrate Birthday Surprise Studio to Supabase and Cloudinary"
fi

echo
echo "Pushing to GitHub..."
git push -u origin main

echo
echo "SUCCESS: Birthday Surprise Studio pushed to GitHub."
