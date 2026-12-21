"""Shared pytest fixtures for the whole ML-service suite.

Only the ROOTDIR export is global; the data-layer fixtures live in
``tests/data/conftest.py``.
"""

from __future__ import annotations

import sys
from pathlib import Path

# Make ``config``, ``preprocessing``, ``models``, ... importable regardless of
# the directory pytest is invoked from.
_PROJECT_ROOT = Path(__file__).resolve().parent
if str(_PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(_PROJECT_ROOT))