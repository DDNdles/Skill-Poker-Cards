import argparse
import json
import subprocess
from pathlib import Path

import torch
from torch.distributions import Categorical


CHARACTERS = [
    "lahire",
    "caesar",
    "s_k_david",
    "h_k_charles",
    "c_k_alexandre",
    "s_q_pallas",
    "h_q_judith",
    "d_q_rachel",
    "c_q_argine",
    "s_j_ogier",
    "d_j_hector",
    "c_j_lancelot",
    "joker_red",
    "joker_black",
]


def parse_args():
    parser = argparse.ArgumentParser()
    parser.add_argument("--games-per-character", type=int, default=3000)
    parser.add_argument("--batch-per-character", type=int, default=32)
    parser.add_argument("--evaluation-games", type=int, default=10000)
    parser.add_argument(
        "--evaluation-games-per-character",
        type=int,
        default=0,
        help="Evaluate this many independent games for each character",
    )
    parser.add_argument("--seed", type=int, default=918273)
    parser.add_argument("--node", default="node")
    parser.add_argument("--rollout", default="rollout-ai.mjs")
    parser.add_argument("--output", default="models/characters")
    parser.add_argument("--baseline", default="models/strong.json")
    parser.add_argument("--temperature", type=float, default=10.0)
    parser.add_argument("--learning-rate", type=float, default=0.006)
    parser.add_argument("--evaluation-only", action="store_true")
    parser.add_argument("--stochastic-evaluation", action="store_true")
    parser.add_argument("--weight-scale", type=float, default=1.0)
    parser.add_argument("--freeze-passed", action="store_true")
    return parser.parse_args()


def read_model(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def write_model(path, model):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = path.with_suffix(path.suffix + ".tmp")
    temporary_path.write_text(json.dumps(model, indent=2) + "\n", encoding="utf-8")
    temporary_path.replace(path)


def run_rollouts(
    args,
    count,
    seed,
    policy_map,
    character_policies,
    characters=None,
    deterministic=False,
    deterministic_opponents=False,
    summary_only=False,
    character_block_size=0,
    balance_positions=False,
):
    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)
    policy_map_path = output_dir / "candidate-policy-map.json"
    character_policies_path = output_dir / "opponent-policy-map.json"
    write_model(policy_map_path, policy_map)
    write_model(character_policies_path, character_policies)
    command = [
        args.node,
        args.rollout,
        "--episodes",
        str(count),
        "--seed",
        str(seed),
        "--policyMap",
        str(policy_map_path.resolve()),
        "--characterPolicies",
        str(character_policies_path.resolve()),
    ]
    if characters:
        command.extend(["--characters", ",".join(characters)])
    if character_block_size:
        command.extend(["--characterBlockSize", str(character_block_size)])
    if balance_positions:
        command.extend(["--balancePositions", "true"])
    if deterministic:
        command.extend(["--deterministic", "true"])
    if deterministic_opponents:
        command.extend(["--opponentDeterministic", "true"])
    if summary_only:
        command.extend(["--summary", "true"])
    process = subprocess.run(command, check=True, capture_output=True, text=True)
    results = [json.loads(line) for line in process.stdout.splitlines() if line.strip()]
    if len(results) != count:
        raise RuntimeError(f"Expected {count} rollout records, received {len(results)}")
    if characters:
        if character_block_size:
            if count % (len(characters) * character_block_size) != 0:
                raise RuntimeError(
                    "Episode count must contain whole per-character evaluation blocks"
                )
            games_per_character = count // len(characters)
            expected = {character: games_per_character for character in characters}
        else:
            expected = {
                character: sum(1 for episode in range(count) if characters[episode % len(characters)] == character)
                for character in characters
            }
        observed = {character: 0 for character in characters}
        for result in results:
            character = result["characterId"]
            if character in observed:
                observed[character] += 1
        if observed != expected:
            raise RuntimeError(f"Unexpected character allocation: expected {expected}, received {observed}")
    return results


def update_character_policy(weights, optimizer, batch, baseline, temperature):
    rewards = torch.tensor(
        [item["sideDelta"] for item in batch],
        dtype=torch.float32,
        device=weights.device,
    )
    reward_scale = 300.0
    centered = (rewards - baseline) / reward_scale
    advantages = centered.clamp(-4, 4)
    losses = []
    entropies = []
    decision_count = 0

    for item, advantage in zip(batch, advantages):
        for trace in item["traces"]:
            features = torch.tensor(trace["features"], dtype=torch.float32, device=weights.device)
            base_scores = torch.tensor(trace["baseScores"], dtype=torch.float32, device=weights.device)
            logits = (base_scores + 24 * (features @ weights)) / temperature
            distribution = Categorical(logits=logits)
            chosen = int(trace["chosenIndex"])
            losses.append(-advantage * distribution.log_prob(torch.tensor(chosen, device=weights.device)))
            entropies.append(distribution.entropy())
            decision_count += 1

    if losses:
        loss = torch.stack(losses).mean() - 0.002 * torch.stack(entropies).mean()
        optimizer.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_([weights], max_norm=1.5)
        optimizer.step()
        with torch.no_grad():
            weights.clamp_(-2.5, 2.5)

    observed_mean = float(rewards.mean().item())
    baseline = 0.9 * baseline + 0.1 * observed_mean
    return baseline, observed_mean, decision_count


def main():
    args = parse_args()
    if not torch.cuda.is_available():
        raise SystemExit("CUDA is unavailable. Refusing to train on CPU.")
    device = torch.device("cuda")
    print(f"Training on {torch.cuda.get_device_name(device)}", flush=True)

    baseline_model = read_model(args.baseline)
    baseline_policy = {
        "version": 1,
        "temperature": float(baseline_model.get("temperature", 12.0)),
        "weights": baseline_model["weights"],
    }
    opponent_policies = {character: baseline_policy for character in CHARACTERS}
    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)
    model_path = output_dir / "character-policies.json"
    policies = {
        character: {
            "version": 1,
            "temperature": args.temperature,
            "weights": [float(value) for value in baseline_policy["weights"]],
        }
        for character in CHARACTERS
    }
    saved_model = read_model(model_path) if model_path.exists() else None
    if saved_model is not None:
        policies = saved_model["policies"]
    if args.evaluation_only and saved_model is None:
        raise SystemExit(f"Evaluation requires a trained model at {model_path}")
    if args.evaluation_only and args.weight_scale != 1.0:
        for policy in policies.values():
            policy["weights"] = [weight * args.weight_scale for weight in policy["weights"]]
    weights = {
        character: torch.nn.Parameter(torch.tensor(policy["weights"], dtype=torch.float32, device=device))
        for character, policy in policies.items()
    }
    optimizers = {
        character: torch.optim.Adam([weights[character]], lr=args.learning_rate)
        for character in CHARACTERS
    }
    baselines = {character: 0.0 for character in CHARACTERS}
    completed = {
        character: int(saved_model.get("trainingGamesPerCharacter", {}).get(character, 0))
        if saved_model is not None
        else 0
        for character in CHARACTERS
    }
    frozen_characters = set()
    frozen_characters_path = output_dir / "frozen-characters.json"
    if frozen_characters_path.exists():
        frozen_characters.update(read_model(frozen_characters_path).get("characters", []))
    if args.freeze_passed:
        if args.evaluation_games_per_character < 10000 or args.weight_scale != 1.0:
            raise SystemExit("Freezing passed characters requires their 10,000-game scale-1 evaluation")
        evaluation_path = output_dir / (
            f"evaluation-{args.evaluation_games_per_character * len(CHARACTERS)}-"
            f"{args.evaluation_games_per_character}-per-character-deterministic-scale-1.json"
        )
        if not evaluation_path.exists():
            raise SystemExit(f"Passed-character evaluation was not found at {evaluation_path}")
        prior_evaluation = read_model(evaluation_path)
        frozen_characters.update(
            character
            for character, passed in prior_evaluation.get("perCharacterPassesTarget", {}).items()
            if passed
        )
        write_model(frozen_characters_path, {"characters": sorted(frozen_characters)})
        print(f"Keeping passed character checkpoints: {sorted(frozen_characters)}", flush=True)

    trainable_characters = [character for character in CHARACTERS if character not in frozen_characters]
    while (
        not args.evaluation_only
        and trainable_characters
        and min(completed[character] for character in trainable_characters) < args.games_per_character
    ):
        completed_floor = min(completed[character] for character in trainable_characters)
        count = min(args.batch_per_character, args.games_per_character - completed_floor)
        current_map = {
            character: {
                "version": 1,
                "temperature": args.temperature,
                "weights": weights[character].detach().cpu().tolist(),
            }
            for character in CHARACTERS
        }
        batch_seed = args.seed + completed_floor * len(CHARACTERS) * 7919
        results = run_rollouts(
            args,
            count * len(CHARACTERS),
            batch_seed,
            current_map,
            opponent_policies,
            CHARACTERS,
            balance_positions=True,
        )
        by_character = {character: [] for character in CHARACTERS}
        for item in results:
            by_character[item["characterId"]].append(item)

        for character in CHARACTERS:
            batch = by_character[character]
            if len(batch) != count:
                raise RuntimeError(f"Expected {count} games for {character}, received {len(batch)}")
            if character in frozen_characters:
                continue
            baselines[character], observed_mean, decision_count = update_character_policy(
                weights[character],
                optimizers[character],
                batch,
                baselines[character],
                args.temperature,
            )
            completed[character] += len(batch)
            policies[character]["weights"] = [
                round(float(value), 8)
                for value in weights[character].detach().cpu().tolist()
            ]
            print(
                f"{character}: {completed[character]}/{args.games_per_character} games, "
                f"batch mean chips={observed_mean:.2f}, decisions={decision_count}, "
                f"weights={policies[character]['weights']}",
                flush=True,
            )

        checkpoint = {
            "version": 1,
            "objective": "mean_final_settlement_chip_delta",
            "trainingGamesPerCharacter": completed.copy(),
            "temperature": args.temperature,
            "policies": policies,
        }
        write_model(model_path, checkpoint)

    if args.evaluation_games_per_character < 0:
        raise SystemExit("--evaluation-games-per-character must be positive when supplied")
    per_character_evaluation = args.evaluation_games_per_character > 0
    evaluation_games = (
        args.evaluation_games_per_character * len(CHARACTERS)
        if per_character_evaluation
        else args.evaluation_games
    )
    evaluation_seed = args.seed + 3_700_000_000 + sum(completed.values()) * 31
    evaluated = run_rollouts(
        args,
        evaluation_games,
        evaluation_seed,
        {character: policies[character] for character in CHARACTERS},
        opponent_policies,
        CHARACTERS,
        deterministic=not args.stochastic_evaluation,
        deterministic_opponents=True,
        summary_only=True,
        character_block_size=args.evaluation_games_per_character if per_character_evaluation else 0,
        balance_positions=per_character_evaluation,
    )
    by_character = {character: [] for character in CHARACTERS}
    for item in evaluated:
        by_character[item["characterId"]].append(item)

    metrics = {}
    target_delta_sum = 0.0
    for character in CHARACTERS:
        batch = by_character[character]
        if not batch:
            raise RuntimeError(f"No evaluation games were assigned to {character}")
        metrics[character] = {
            "games": len(batch),
            "meanFinalChipDelta": sum(item["sideDelta"] for item in batch) / len(batch),
            "meanFinalChips": sum(item["finalChips"] for item in batch) / len(batch),
            "winRate": sum(item["learnerWon"] for item in batch) / len(batch),
            "landlordGames": sum(item["learnerIsLandlord"] for item in batch),
            "meanLandlordChipDelta": (
                sum(item["sideDelta"] for item in batch if item["learnerIsLandlord"])
                / max(1, sum(item["learnerIsLandlord"] for item in batch))
            ),
            "farmerGames": sum(not item["learnerIsLandlord"] for item in batch),
            "meanFarmerChipDelta": (
                sum(item["sideDelta"] for item in batch if not item["learnerIsLandlord"])
                / max(1, sum(not item["learnerIsLandlord"] for item in batch))
            ),
        }
        target_delta_sum += sum(item["sideDelta"] for item in batch)
        character_passes_target = (
            per_character_evaluation
            and len(batch) >= 10000
            and metrics[character]["meanFinalChipDelta"] >= 150
        )
        write_model(
            output_dir / "character-checkpoints" / f"{character}.json",
            {
                "version": 1,
                "objective": "mean_final_settlement_chip_delta",
                "characterId": character,
                "trainingGames": completed[character],
                "evaluationGames": len(batch),
                "evaluationMeanFinalChipDelta": metrics[character]["meanFinalChipDelta"],
                "passesTarget": character_passes_target,
                "policy": policies[character],
            },
        )
        if character_passes_target:
            frozen_characters.add(character)
        write_model(
            output_dir
            / "character-checkpoints"
            / f"{character}-train-{completed[character]}-seed-{evaluation_seed}.json",
            {
                "version": 1,
                "objective": "mean_final_settlement_chip_delta",
                "characterId": character,
                "trainingGames": completed[character],
                "evaluationSeed": evaluation_seed,
                "evaluationGames": len(batch),
                "evaluationMeanFinalChipDelta": metrics[character]["meanFinalChipDelta"],
                "passesTarget": character_passes_target,
                "policy": policies[character],
            },
        )
    write_model(frozen_characters_path, {"characters": sorted(frozen_characters)})
    total_delta = sum(item["sideDelta"] for item in evaluated) / len(evaluated)
    evaluation = {
        "games": len(evaluated),
        "gamesPerCharacter": args.evaluation_games_per_character if per_character_evaluation else None,
        "seed": evaluation_seed,
        "trainingGamesPerCharacter": completed,
        "meanFinalChipDelta": total_delta,
        "meanFinalChips": sum(item["finalChips"] for item in evaluated) / len(evaluated),
        "meanStartingChips": sum(item["startingChips"] for item in evaluated) / len(evaluated),
        "passesTarget": total_delta >= 150,
        "passesEveryCharacterTarget": per_character_evaluation and all(
            item["games"] >= 10000 and item["meanFinalChipDelta"] >= 150
            for item in metrics.values()
        ),
        "perCharacterPassesTarget": {
            character: item["games"] >= 10000 and item["meanFinalChipDelta"] >= 150
            for character, item in metrics.items()
        },
        "characterBalancedMeanFinalChipDelta": target_delta_sum / len(evaluated),
        "opponentPolicy": "fixed strong baseline",
        "deterministicPolicy": not args.stochastic_evaluation,
        "deterministicOpponents": True,
        "weightScale": args.weight_scale,
        "characters": metrics,
    }
    evaluation_mode = "sampled" if args.stochastic_evaluation else "deterministic"
    population_suffix = (
        f"-{args.evaluation_games_per_character}-per-character" if per_character_evaluation else ""
    )
    output_suffix = f"{population_suffix}-{evaluation_mode}-scale-{args.weight_scale:g}"
    write_model(
        output_dir / f"evaluation-{evaluation_games}{output_suffix}.json",
        evaluation,
    )
    if per_character_evaluation:
        write_model(
            output_dir / f"evaluation-{evaluation_games}{output_suffix}-seed-{evaluation_seed}.json",
            evaluation,
        )
    print(json.dumps(evaluation, sort_keys=True), flush=True)


if __name__ == "__main__":
    main()
