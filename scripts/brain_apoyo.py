"""Una petición agrupada por entrada estándar. Sin acceso al repositorio."""
import argparse
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import brain_canal as canal


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("id")
    args = parser.parse_args()
    if canal.mode() != "claude":
        raise SystemExit("Codex activo. No se envió nada.")
    os.environ["BRAIN_OPUS_CASE"] = args.id
    try:
        print(canal.ask("claude", sys.stdin.read(canal.MAX_PROMPT_CHARS + 1), task="desarrollo"))
    except (RuntimeError, ValueError, OSError) as exc:
        raise SystemExit(str(exc)) from None


if __name__ == "__main__":
    main()
