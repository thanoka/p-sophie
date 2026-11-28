"""Offline Colab cleaning audit entry point; prediction runtime remains run_v4.py."""
from pathlib import Path
import runpy
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))
if __name__ == "__main__":
    runpy.run_module("stocksophie_v4.cleaning_audit", run_name="__main__")
