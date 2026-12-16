#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="/home/scc/pb25071412/skill-poker-ai"
TRAINING_DIR="$PROJECT_DIR/bundle/ai-training"
OUTPUT_DIR="$PROJECT_DIR/models/characters-v7"
LOG_DIR="$PROJECT_DIR/logs"
PYTHON="$PROJECT_DIR/venv/bin/python"
NODE="$PROJECT_DIR/node/bin/node"

mkdir -p "$LOG_DIR"
exec > >(tee -a "$LOG_DIR/characters-v7-scale-sweep.log") 2>&1
date -Is
nvidia-smi
"$PYTHON" -c 'import torch; print("CUDA available:", torch.cuda.is_available()); assert torch.cuda.is_available(), "CUDA is required on 107"'

cd "$TRAINING_DIR"
for scale in 0.5 2 4 8; do
  "$PYTHON" train_character_policies.py \
    --evaluation-only \
    --evaluation-games 1000 \
    --weight-scale "$scale" \
    --seed 918273 \
    --node "$NODE" \
    --rollout "$TRAINING_DIR/rollout-ai.mjs" \
    --output "$OUTPUT_DIR" \
    --baseline "$PROJECT_DIR/models/strong.json"
done
date -Is
