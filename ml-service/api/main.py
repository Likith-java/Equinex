"""FastAPI service exposing the trained inference pipeline to the backend.

Run locally with::

    uvicorn api.main:app --reload

Endpoints
---------
``POST /predict``
    Body ``{"symbol": "RELIANCE"}`` -> trend, confidence, risk, indicators,
    per-model predictions, ensemble, explanation and model version.
``GET /health``
    Liveness/readiness summary; always returns 200.
``GET /model-status``
    Detailed model readiness; returns 503 while models are unavailable.

All errors are returned as controlled JSON bodies.  Stack traces and internal
exception details are logged server-side only and never sent to clients.
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from api.schemas import (
    ErrorResponse,
    HealthResponse,
    ModelStatusResponse,
    PredictRequest,
    PredictResponse,
)
from api.service import PredictionService
from config.config import get_settings
from inference.exceptions import InferenceServiceError

logger = logging.getLogger("api")

# Controlled mapping from domain error codes to HTTP status codes.
ERROR_STATUS = {
    "invalid_symbol": 422,
    "insufficient_data": 422,
    "data_provider_failure": 502,
    "model_loading_failure": 503,
    "model_not_ready": 503,
    "inference_failure": 500,
    "internal_error": 500,
}


def configure_logging(level: str = "INFO") -> None:
    """Attach one console handler to the API/inference loggers (idempotent)."""
    numeric_level = getattr(logging, str(level).upper(), logging.INFO)
    formatter = logging.Formatter(
        "%(asctime)s %(levelname)-7s %(name)s: %(message)s", datefmt="%H:%M:%S"
    )
    for name in ("api", "inference", "models", "preprocessing"):
        package_logger = logging.getLogger(name)
        package_logger.setLevel(numeric_level)
        if not package_logger.handlers:
            handler = logging.StreamHandler()
            handler.setFormatter(formatter)
            package_logger.addHandler(handler)
        package_logger.propagate = False


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Load models once when the application starts."""
    try:
        app.state.service = PredictionService.load()
    except InferenceServiceError as exc:
        logger.error("Startup model loading failed (%s): %s", exc.code, exc)
        app.state.service = None
        app.state.startup_error = exc.code
        app.state.startup_message = str(exc)
    except Exception as exc:  # noqa: BLE001 - logged, never exposed
        logger.exception("Unexpected startup failure")
        app.state.service = None
        app.state.startup_error = "internal_error"

    yield

    app.state.service = None


def create_app() -> FastAPI:
    """Build the FastAPI application (also used by the test suite)."""
    try:
        configure_logging(get_settings().log_level)
    except Exception:  # noqa: BLE001 - logging must never block startup
        configure_logging()

    app = FastAPI(
        title="Stock Trend & Risk Analysis ML Service",
        description="CNN/CNN-LSTM/CNN-GRU ensemble -> UP/DOWN/SIDEWAYS + risk.",
        version="1.0.0",
        lifespan=lifespan,
    )

    # -- Controlled error handling ---------------------------------------
    @app.exception_handler(InferenceServiceError)
    async def handle_domain_error(request: Request, exc: InferenceServiceError) -> JSONResponse:
        logger.warning("%s %s -> %s: %s", request.method, request.url.path, exc.code, exc)
        return JSONResponse(
            status_code=ERROR_STATUS.get(exc.code, 500),
            content={"error": exc.code, "message": str(exc)},
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        details = []
        for error in exc.errors()[:5]:
            location = [str(part) for part in error.get("loc", ()) if part != "body"]
            details.append(
                {
                    "field": ".".join(location) or "body",
                    "message": error.get("msg", "Invalid value"),
                }
            )
        logger.info("%s %s -> validation_error", request.method, request.url.path)
        return JSONResponse(
            status_code=422,
            content={
                "error": "validation_error",
                "message": "Request validation failed.",
                "details": details,
            },
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        message = str(exc.detail) if isinstance(exc.detail, str) else "HTTP error"
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": "http_error", "message": message},
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        # Log the full traceback server-side; return a fixed generic message.
        logger.exception("Unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=500,
            content={"error": "internal_error", "message": "An internal error occurred."},
        )

    # -- Dependencies -----------------------------------------------------
    def get_service(request: Request) -> PredictionService:
        from inference.exceptions import ModelLoadError, ModelNotReadyError

        service = getattr(request.app.state, "service", None)
        if service is None or not service.ready:
            if getattr(request.app.state, "startup_error", None) == "model_loading_failure":
                message = getattr(request.app.state, "startup_message", None)
                raise ModelLoadError(message or "Inference models could not be loaded.")
            raise ModelNotReadyError("Inference models are not available.")
        return service

    # -- Endpoints --------------------------------------------------------
    @app.get("/health", response_model=HealthResponse, tags=["ops"])
    def health(request: Request) -> dict[str, Any]:
        service = getattr(request.app.state, "service", None)
        ready = bool(service and service.ready)
        return {
            "status": "ok" if ready else "degraded",
            "ready": ready,
            "model_loaded": bool(service and service.model_loaded),
            "model_version": service.model_version if service else "unavailable",
            "artifacts": service.artifacts if service else {},
        }

    @app.get("/model-status", response_model=ModelStatusResponse, tags=["ops"])
    def model_status(service: PredictionService = Depends(get_service)) -> dict[str, Any]:
        return {
            "ready": service.ready,
            "model_loaded": service.model_loaded,
            "models": sorted(service.models),
            "artifacts": service.artifacts,
            "model_version": service.model_version,
        }

    @app.post("/predict", response_model=PredictResponse, tags=["prediction"])
    def predict(
        payload: PredictRequest,
        request: Request,
        service: PredictionService = Depends(get_service),
    ) -> dict[str, Any]:
        logger.info("POST /predict for symbol=%s from=%s", payload.symbol, request.client.host if request.client else "unknown")
        return service.predict(payload.symbol)

    return app


app = create_app()


def run_server(host: str = "0.0.0.0", port: int = 8000) -> None:
    """Start uvicorn programmatically (``python -m api.main``)."""
    import uvicorn

    uvicorn.run("api.main:app", host=host, port=port, reload=False)


if __name__ == "__main__":
    run_server()
