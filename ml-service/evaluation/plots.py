"""Plots for model/dataset evaluation.

``matplotlib`` is an OPTIONAL dependency: importing this module must not fail
when it is absent, because the ML service's core (API, training, evaluation
metrics) does not need figures.  Call these functions only in interactive /
report contexts, after ``pip install matplotlib``.

These functions are NOT exercised by the test suite (no fabricated metrics).
"""

from __future__ import annotations

from typing import Sequence

import numpy as np


def _plt():
    import matplotlib.pyplot as plt  # optional, imported lazily

    return plt


def plot_confusion_matrix(
    cm: np.ndarray,
    class_names: Sequence[str],
    title: str = "Confusion Matrix",
    path: str | None = None,
):
    """Render an (n_classes, n_classes) confusion matrix to a figure."""
    plt = _plt()
    fig, ax = plt.subplots(figsize=(5.5, 4.5))
    im = ax.imshow(cm, cmap="Blues")
    ax.set_xticks(range(len(class_names)), class_names)
    ax.set_yticks(range(len(class_names)), class_names)
    ax.set_xlabel("Predicted")
    ax.set_ylabel("True")
    ax.set_title(title)
    plt.colorbar(im, ax=ax)
    thresh = cm.max() / 2 if cm.size else 0
    for i in range(cm.shape[0]):
        for j in range(cm.shape[1]):
            ax.text(j, i, f"{cm[i, j]}", ha="center", va="center",
                    color="white" if cm[i, j] > thresh else "black")
    fig.tight_layout()
    if path:
        fig.savefig(path, dpi=150)
    return fig


def plot_class_distribution(
    y: np.ndarray,
    class_names: Sequence[str],
    title: str = "Class Distribution",
    path: str | None = None,
):
    """Bar chart of label counts for a fold."""
    plt = _plt()
    y = np.asarray(y, dtype=np.int64)
    counts = np.bincount(y, minlength=len(class_names))
    fig, ax = plt.subplots(figsize=(5.5, 3.5))
    ax.bar(list(class_names), counts)
    ax.set_ylabel("Samples")
    ax.set_title(title)
    for i, c in enumerate(counts):
        ax.text(i, c + max(counts) * 0.01, str(int(c)), ha="center")
    fig.tight_layout()
    if path:
        fig.savefig(path, dpi=150)
    return fig


def plot_training_history(
    history: dict[str, list[float]],
    title: str = "Training History",
    path: str | None = None,
):
    """Overlay each metric/series recorded in a fit() history dict."""
    plt = _plt()
    fig, ax = plt.subplots(figsize=(6.5, 4))
    for key, values in history.items():
        ax.plot(values, label=key)
    ax.set_xlabel("Epoch")
    ax.set_ylabel("Value")
    ax.set_title(title)
    ax.legend()
    fig.tight_layout()
    if path:
        fig.savefig(path, dpi=150)
    return fig