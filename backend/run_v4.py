"""Project entry point. Predictions only; no HTTP server or training."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))
from stocksophie_v4.__main__ import main

if __name__ == "__main__":
    raise SystemExit(main())
