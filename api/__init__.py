"""Launch shim: lets the existing ML service be started from the Equinex root.

No ML code lives here. The real package remains in Equinex/ml-service.
"""

import sys
from pathlib import Path

_ML_SERVICE = Path(__file__).resolve().parent.parent / "ml-service"
if str(_ML_SERVICE) not in sys.path:
    sys.path.insert(0, str(_ML_SERVICE))

# Resolve api.schemas / api.service / etc. from the real ML package.
__path__.append(str(_ML_SERVICE / "api"))
