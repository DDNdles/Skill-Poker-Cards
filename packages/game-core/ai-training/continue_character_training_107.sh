#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="/home/scc/pb25071412/skill-poker-ai"
TRAINING_DIR="$PROJECT_DIR/bundle/ai-training"
OUTPUT_DIR="$PROJECT_DIR/models/characters-v7"
LOG_DIR="$PROJECT_DIR/logs"
PYTHON="$PROJECT_DIR/venv/bin/python"
NODE="$PROJECT_DIR/node/bin/node"

mkdir -p "$LOG_DIR"
exec > >(tee -a "$LOG_DIR/characters-v7-extended-training.log") 2>&1
date -Is
nvidia-smi
"$PYTHON" -c 'import torch; print("CUDA available:", torch.cuda.is_available()); print("GPU:", torch.cuda.get_device_name(0) if torch.cuda.is_available() else "none"); assert torch.cuda.is_available(), "CUDA is required for character policy training"'

cd "$TRAINING_DIR"
for GAMES_PER_CHARACTER in 40000 60000 80000 100000; do
  "$PYTHON" train_character_policies.py \
    --games-per-character "$GAMES_PER_CHARACTER" \
    --batch-per-character 128 \
    --evaluation-games-per-character 10000 \
    --seed 918273 \
    --learning-rate 0.006 \
    --freeze-passed \
    --node "$NODE" \
    --rollout "$TRAINING_DIR/rollout-ai.mjs" \
    --output "$OUTPUT_DIR" \
    --baseline "$PROJECT_DIR/models/strong.json"
  cp "$OUTPUT_DIR/character-policies.json" \
    "$OUTPUT_DIR/character-policies-$GAMES_PER_CHARACTER.json"
  if "$PYTHON" -c 'import json, sys; from pathlib import Path; report = json.loads(Path(sys.argv[1]).read_text()); sys.exit(not report["passesEveryCharacterTarget"])' \
    "$OUTPUT_DIR/evaluation-140000-10000-per-character-deterministic-scale-1.json"; then
    echo "All 14 character policies passed the 10,000-game target."
    break
  fi
done
date -Is
