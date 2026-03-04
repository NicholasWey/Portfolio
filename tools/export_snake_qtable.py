from __future__ import annotations

import json
import pickle
from pathlib import Path


ACTIONS = ("up", "down", "left", "right")


def state_to_key(state: tuple[object, object, object, object, object]) -> str:
    food_dir_x, food_dir_y, surroundings, direction, tail_state = state
    bits = "".join("1" if bool(v) else "0" for v in surroundings)
    return f"{food_dir_x}|{food_dir_y}|{bits}|{direction}|{tail_state}"


def main() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    source_path = repo_root / "Snake" / "q_table.pkl"
    out_path = repo_root / "Dashboard" / "data" / "snake_q_table.json"

    with source_path.open("rb") as fh:
        raw_q_table = pickle.load(fh)

    converted: dict[str, dict[str, float]] = {}
    for state, actions in raw_q_table.items():
        if not isinstance(state, tuple) or len(state) != 5:
            continue
        key = state_to_key(state)
        row = {}
        for action in ACTIONS:
            row[action] = float(actions.get(action, 0.0))
        converted[key] = row

    payload = {
        "format": "snake-lab-qtable-v1",
        "source": "Snake/q_table.pkl",
        "state_count": len(converted),
        "recommended_epsilon": 0.05,
        "q_table": converted,
    }

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"Wrote {payload['state_count']} states to {out_path}")


if __name__ == "__main__":
    main()
