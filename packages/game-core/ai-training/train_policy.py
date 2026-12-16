import argparse
import json
import subprocess
from pathlib import Path

import torch
from torch.distributions import Categorical


TIERS = {
    "weak": {"temperature": 27.0, "inferenceTemperature": 55.0, "learning_rate": 0.008},
    "medium": {"temperature": 18.0, "inferenceTemperature": 18.0, "learning_rate": 0.012},
    "strong": {"temperature": 12.0, "inferenceTemperature": 12.0, "learning_rate": 0.015},
}


def parse_args():
    parser = argparse.ArgumentParser()
    parser.add_argument("--episodes", type=int, default=1000, help="Training games per tier")
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--evaluation-games", type=int, default=360)
    parser.add_argument("--seed", type=int, default=8675309)
    parser.add_argument("--node", default="node")
    parser.add_argument("--rollout", default="rollout-ai.mjs")
    parser.add_argument("--output", default="models")
    parser.add_argument("--baseline-policy", default=None)
    return parser.parse_args()


def run_rollouts(args, count, seed, policy, deterministic=False):
    policy_file = Path(args.output) / "active-policy.json"
    policy_file.parent.mkdir(parents=True, exist_ok=True)
    policy_file.write_text(json.dumps(policy), encoding="utf-8")
    command = [
        args.node,
        args.rollout,
        "--episodes",
        str(count),
        "--seed",
        str(seed),
        "--policy",
        str(policy_file.resolve()),
    ]
    if deterministic:
        command.extend(["--deterministic", "true"])
    if args.baseline_policy:
        command.extend(["--baseline-policy", str(Path(args.baseline_policy).resolve())])
    process = subprocess.run(command, check=True, capture_output=True, text=True)
    results = []
    for line in process.stdout.splitlines():
        if not line.strip():
            continue
        results.append(json.loads(line))
    if len(results) != count:
        raise RuntimeError(f"Expected {count} rollout records, received {len(results)}")
    return results


def update_policy(weights, optimizer, batch, baseline, temperature):
    episode_losses = []
    episode_rewards = torch.tensor(
        [item["reward"] for item in batch],
        dtype=torch.float32,
        device=weights.device,
    )
    reward_std = episode_rewards.std(unbiased=False).clamp_min(0.25)
    advantages = ((episode_rewards - baseline) / reward_std).clamp(-3, 3)
    entropies = []
    sample_index = 0

    for episode_index, item in enumerate(batch):
        traces = item["traces"]
        if not traces:
            continue
        advantage = advantages[episode_index]
        for trace in traces:
            features = torch.tensor(trace["features"], dtype=torch.float32, device=weights.device)
            base_scores = torch.tensor(trace["baseScores"], dtype=torch.float32, device=weights.device)
            logits = (base_scores + 24 * (features @ weights)) / temperature
            distribution = Categorical(logits=logits)
            chosen = int(trace["chosenIndex"])
            episode_losses.append(-advantage * distribution.log_prob(torch.tensor(chosen, device=weights.device)))
            entropies.append(distribution.entropy())
            sample_index += 1

    if not episode_losses:
        return baseline, 0.0

    policy_loss = torch.stack(episode_losses).mean()
    entropy_bonus = torch.stack(entropies).mean()
    loss = policy_loss - 0.003 * entropy_bonus
    optimizer.zero_grad(set_to_none=True)
    loss.backward()
    torch.nn.utils.clip_grad_norm_([weights], max_norm=2.0)
    optimizer.step()
    with torch.no_grad():
        weights.clamp_(-2.5, 2.5)

    observed_mean = float(episode_rewards.mean().item())
    baseline = 0.92 * baseline + 0.08 * observed_mean
    return baseline, sample_index


def train_tier(args, tier, settings, device, start_seed):
    weights = torch.nn.Parameter(torch.zeros(9, dtype=torch.float32, device=device))
    optimizer = torch.optim.Adam([weights], lr=settings["learning_rate"])
    baseline = 0.0
    completed = 0
    win_count = 0
    delta_sum = 0
    skill_synergy_choices = 0

    while completed < args.episodes:
        count = min(args.batch_size, args.episodes - completed)
        policy = {
            "version": 1,
            "temperature": settings["temperature"],
            "weights": weights.detach().cpu().tolist(),
        }
        batch = run_rollouts(args, count, start_seed + completed * 31, policy)
        baseline, decision_count = update_policy(
            weights,
            optimizer,
            batch,
            baseline,
            settings["temperature"],
        )
        completed += count
        win_count += sum(1 for item in batch if item["learnerWon"])
        delta_sum += sum(item["sideDelta"] for item in batch)
        skill_synergy_choices += sum(item["skillSynergyChoices"] for item in batch)
        print(
            f"{tier}: {completed}/{args.episodes} games, "
            f"recent win rate={sum(item['learnerWon'] for item in batch) / count:.3f}, "
            f"policy decisions={decision_count}, weights="
            f"{[round(value, 3) for value in weights.detach().cpu().tolist()]}"
        )
        checkpoint = {
            "version": 1,
            "temperature": settings["temperature"],
            "weights": weights.detach().cpu().tolist(),
            "training": {
                "episodes": completed,
                "winRateAgainstBaseline": win_count / completed,
                "meanSettlementDelta": delta_sum / completed,
                "skillSynergyChoicesPerGame": skill_synergy_choices / completed,
                "seed": start_seed,
            },
        }
        write_model(Path(args.output) / f"{tier}-checkpoint.json", checkpoint)

    learned = {
        "version": 1,
        "temperature": settings["temperature"],
        "weights": weights.detach().cpu().tolist(),
        "training": {
            "episodes": completed,
            "winRateAgainstBaseline": win_count / completed,
            "meanSettlementDelta": delta_sum / completed,
            "skillRelatedActionsPerGame": skill_synergy_choices / completed,
            "seed": start_seed,
            "trainingTemperature": settings["temperature"],
        },
    }
    return learned


def evaluate_tier(args, model, seed):
    results = run_rollouts(args, args.evaluation_games, seed, model, deterministic=False)
    return {
        "games": len(results),
        "winRateAgainstDefaultMedium": sum(item["learnerWon"] for item in results) / len(results),
        "meanSettlementDelta": sum(item["sideDelta"] for item in results) / len(results),
        "skillRelatedActionsPerGame": sum(
            item["skillSynergyChoices"] for item in results
        ) / len(results),
        "roleWins": {
            "landlord": sum(
                item["learnerWon"] and item["learnerIsLandlord"]
                for item in results
            ),
            "farmer": sum(
                item["learnerWon"] and not item["learnerIsLandlord"]
                for item in results
            ),
        },
        "roleGames": {
            "landlord": sum(item["learnerIsLandlord"] for item in results),
            "farmer": sum(not item["learnerIsLandlord"] for item in results),
        },
    }


def write_model(path, model):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(model, indent=2) + "\n", encoding="utf-8")


def main():
    args = parse_args()
    if not torch.cuda.is_available():
        raise SystemExit("CUDA is unavailable. Refusing to train on CPU.")
    device = torch.device("cuda")
    print(f"Training on {torch.cuda.get_device_name(device)}")

    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)
    metrics = {}
    models = {}
    evaluation_seed = args.seed + 100_000_000
    for tier_index, (tier, settings) in enumerate(TIERS.items()):
        train_seed = args.seed + tier_index * 10_000_000
        model = train_tier(args, tier, settings, device, train_seed)
        model["temperature"] = settings["inferenceTemperature"]
        model["calibration"] = {
            "trainingTemperature": settings["temperature"],
            "inferenceTemperature": settings["inferenceTemperature"],
        }
        model["weights"] = [round(value, 8) for value in model["weights"]]
        models[tier] = model
        write_model(output_dir / f"{tier}.json", model)

    args.baseline_policy = output_dir / "medium.json"
    for tier, model in models.items():
        metrics[tier] = evaluate_tier(args, model, evaluation_seed)
        print(f"{tier} holdout: {json.dumps(metrics[tier], sort_keys=True)}")

    write_model(
        output_dir / "evaluation.json",
        {
            "_setup": {
                "seed": args.seed + 100_000_000,
                "gamesPerTier": args.evaluation_games,
                "opponents": "the other two seats use the in-game default medium AI",
            },
            **metrics,
        },
    )
    print("All three tiers trained and evaluated.")


if __name__ == "__main__":
    main()
