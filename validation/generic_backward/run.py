#!/usr/bin/env python3
"""Compare generic backward trajectories against OpenDrift."""
import sys
from pathlib import Path
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from shared.backward_validation import run_suite
if __name__ == "__main__":
    run_suite("generic", HERE)
