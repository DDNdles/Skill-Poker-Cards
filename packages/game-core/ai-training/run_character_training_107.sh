#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="/home/scc/pb25071412/skill-poker-ai"
TRAINING_DIR="$PROJECT_DIR/bundle/ai-training"
OUTPUT_DIR="$PROJECT_DIR/models/characters-v7"
LOG_DIR="$PROJECT_DIR/logs"
PYTHON="$PROJECT_DIR/venv/bin/python"
NODE="$PROJECT_DIR/node/bin/node"
BASELINE="$TRAINING_DIR/models/strong.json"

mkdir -p "$OUTPUT_DIR" "$LOG_DIR"
: > "$LOG_DIR/characters-v7.log"
exec > >(tee -a "$LOG_DIR/characters-v7.log") 2>&1

date -Is
nvidia-smi
"$PYTHON" -c 'import torch; print("CUDA available:", torch.cuda.is_available()); print("GPU:", torch.cuda.get_device_name(0) if torch.cuda.is_available() else "none"); assert torch.cuda.is_available(), "CUDA is required for character policy training"'
"$NODE" --version
unzip -o "$PROJECT_DIR/character-training-v7.zip" -d "$PROJECT_DIR/bundle"

cd "$TRAINING_DIR"
"$NODE" rollout-ai.mjs --episodes 3 --seed 726381 --characters lahire,caesar,s_k_david --deterministic true --opponentDeterministic true --summary true | "$PYTHON" -c 'import json,sys; rows=[json.loads(line) for line in sys.stdin if line.strip()]; assert len(rows)==3 and all("traces" not in row for row in rows); print("Rollout smoke check passed:", [(row["characterId"], row["sideDelta"]) for row in rows])'
"$PYTHON" train_character_policies.py \
  --games-per-character 3000 \
  --batch-per-character 32 \
  --evaluation-games 10000 \
  --seed 918273 \
  --node "$NODE" \
  --rollout "$TRAINING_DIR/rollout-ai.mjs" \
  --output "$OUTPUT_DIR" \
  --baseline "$BASELINE"

date -Is
