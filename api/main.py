"""Expose the existing FastAPI app without copying or changing ML code.

Usage from the Equinex root:
    python -m uvicorn api.main:app --host 127.0.0.1 --port 8000
"""

import importlib.util
from pathlib import Path

_ML_MAIN = Path(__file__).resolve().parent.parent / "ml-service" / "api" / "main.py"
_spec = importlib.util.spec_from_file_location("_equinex_ml_api_main", _ML_MAIN)
_module = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_module)

app = _module.app
run_server = _module.run_server
