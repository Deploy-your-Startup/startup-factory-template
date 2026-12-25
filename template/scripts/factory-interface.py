"""Create an explicit startup contract from the owner's chosen test command."""

import argparse
import json
import re
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("startup", help="Checkout name under projects/startups")
    parser.add_argument("command", nargs=argparse.REMAINDER, help="Test executable and its arguments")
    args = parser.parse_args()
    parent = Path(__file__).resolve().parents[1] / "projects" / "startups"
    root = parent / args.startup
    if (
        not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]*", args.startup)
        or root.is_symlink()
        or not (root / ".git").exists()
    ):
        parser.error("Choose an existing startup checkout under projects/startups.")
    if not args.command or not all(args.command):
        parser.error("Give the test command after the checkout name.")
    legacy = root / "startup-interface.yaml"
    if legacy.exists() or legacy.is_symlink():
        parser.error("Rename startup-interface.yaml to factory-interface.yaml before continuing.")
    target = root / "factory-interface.yaml"
    try:
        with target.open("x", encoding="utf-8") as file:
            file.write("version: 1\nactions:\n  checks.test:\n    argv: " + json.dumps(args.command) + "\n")
    except FileExistsError:
        parser.error("factory-interface.yaml already exists. Edit it in the startup repository.")
    print(f"Review and commit {target} in your startup. The test command has not run.")


if __name__ == "__main__":
    main()
