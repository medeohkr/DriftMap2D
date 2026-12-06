#!/usr/bin/env python3
"""Plot completed backward-reference comparisons."""
import sys
from pathlib import Path
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from shared.backward_validation import analyze_suite
if __name__ == "__main__":
    analyze_suite(HERE)
