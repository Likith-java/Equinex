#!/usr/bin/env python3
"""CLI: train the real CNN-GRU on the full historical universe."""

from __future__ import annotations

import sys

from config.config import get_settings
from training.common import build_train_parser, settings_from_args
from training.train_all import train_one


def main(argv: list[str] | None = None) -> int:
    parser = build_train_parser("train_cnn_gru", "Train the CNN-GRU on real historical data")
    args = parser.parse_args(argv)
    train_one("cnn_gru", limit=args.limit, settings=settings_from_args(get_settings(), args))
    return 0


if __name__ == "__main__":
    sys.exit(main())
