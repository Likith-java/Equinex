"""Download-manager unit tests (Phases 6-8 & 21, tests 8-11).

Uses :class:`FakeProvider` — fully offline, deterministic.
"""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from config.config import Settings, ensure_directories
from data.download_data import (
    UniverseEntry,
    download_with_retry,
    load_universe,
    main,
    process_stock,
    raw_path,
    write_reports,
)
from data.validation import STATUS_FAILED, STATUS_SUCCESS, validate_raw_file
from tests.data.conftest import FakeProvider, make_frame


def _entries(symbols: list[str]) -> list[UniverseEntry]:
    return [UniverseEntry(symbol=s, company_name=f"{s} Corp", exchange="NSE") for s in symbols]


def test_8_existing_valid_raw_file_is_skipped(settings: Settings) -> None:
    """Resume: a valid raw CSV must not be re-downloaded."""
    ensure_directories(settings)
    provider = FakeProvider(rows=120)
    entry = _entries(["SKIP.NS"])[0]

    first = process_stock(entry, provider, settings, force=False, start_date="2015-01-01", end_date="")
    assert first.status == STATUS_SUCCESS
    assert len(provider.calls) == 1

    second = process_stock(entry, provider, settings, force=False, start_date="2015-01-01", end_date="")
    assert len(provider.calls) == 1, "second run must not hit the provider"
    assert second.rows == first.rows
    assert any("skipped" in note for note in second.notes)


def test_9_force_triggers_redownload(settings: Settings) -> None:
    """``--force`` must bypass the skip path and fetch fresh data."""
    ensure_directories(settings)
    provider = FakeProvider(rows=120)
    entry = _entries(["FORCE.NS"])[0]

    process_stock(entry, provider, settings, force=False, start_date="2015-01-01", end_date="")
    assert len(provider.calls) == 1

    process_stock(entry, provider, settings, force=True, start_date="2015-01-01", end_date="")
    assert len(provider.calls) == 2, "--force must redownload"
    assert raw_path(settings, "FORCE.NS").exists()


def test_10_one_failed_stock_does_not_kill_the_batch(settings: Settings, universe_csv: Path) -> None:
    """A permanently broken ticker is recorded as FAILED; the rest proceed."""
    ensure_directories(settings)
    provider = FakeProvider(fail_symbols={"BETA.NS"}, rows=120)

    entries = load_universe(universe_csv)  # ALPHA, BETA, GAMMA
    results = []
    for entry in entries:
        results.append(
            process_stock(entry, provider, settings, force=False, start_date="2015-01-01", end_date="")
        )

    by_symbol = {r.symbol: r for r in results}
    assert set(by_symbol) == {"ALPHA.NS", "BETA.NS", "GAMMA.NS"}
    assert by_symbol["BETA.NS"].status == STATUS_FAILED
    assert "download failed" in by_symbol["BETA.NS"].error_message
    assert by_symbol["ALPHA.NS"].status == STATUS_SUCCESS
    assert by_symbol["GAMMA.NS"].status == STATUS_SUCCESS
    # the failed stock produced no raw file, the others did
    assert not raw_path(settings, "BETA.NS").exists()
    assert raw_path(settings, "ALPHA.NS").exists()
    assert raw_path(settings, "GAMMA.NS").exists()


def test_11_stock_identity_is_preserved(settings: Settings) -> None:
    """Every stored file and report row stays attributable to its symbol."""
    ensure_directories(settings)
    provider = FakeProvider(rows=120)
    entries = _entries(["ID1.NS", "ID2.NS"])

    results = [process_stock(e, provider, settings, False, "2015-01-01", "") for e in entries]

    for entry, result in zip(entries, results):
        assert result.symbol == entry.symbol
        assert result.company_name == entry.company_name
        path = raw_path(settings, entry.symbol)
        assert path.exists()
        assert path.name == f"{entry.symbol}.csv"
        frame = pd.read_csv(path)
        assert list(frame.columns) == ["Date", "Open", "High", "Low", "Close", "Volume"]
        # frames differ per symbol (seeded by symbol length/identity) and no
        # stock's file contains another stock's name anywhere
        assert entry.company_name not in path.read_text(encoding="utf-8")

    # report rows retain identity too
    summary = write_reports(results, settings, provider_name="fake")
    report = pd.read_csv(settings.report_dir / "data_quality_report.csv")
    assert set(report["symbol"]) == {"ID1.NS", "ID2.NS"}
    assert summary["total_stocks"] == 2


def test_retry_recovers_from_transient_failures(settings: Settings) -> None:
    """Flaky provider: succeeds within MAX_RETRIES without giving up."""
    provider = FakeProvider(flaky_counts={"FLAKY.NS": 2}, rows=120)
    outcome = download_with_retry(provider, "FLAKY.NS", "2015-01-01", "", settings)
    assert outcome.ok
    assert provider.calls.count("FLAKY.NS") == 3  # 2 failures + 1 success


def test_retry_is_bounded(settings: Settings) -> None:
    """Permanent failures stop after MAX_RETRIES — no infinite loop."""
    provider = FakeProvider(fail_symbols={"DEAD.NS"})
    outcome = download_with_retry(provider, "DEAD.NS", "2015-01-01", "", settings)
    assert not outcome.ok
    assert len(provider.calls) == settings.max_retries + 1


def test_failed_redownload_keeps_existing_raw_file(settings: Settings) -> None:
    """If a forced redownload fails, prior valid raw data is never deleted."""
    ensure_directories(settings)
    good = FakeProvider(rows=120)
    entry = _entries(["KEEP.NS"])[0]
    process_stock(entry, good, settings, force=False, start_date="2015-01-01", end_date="")

    path = raw_path(settings, "KEEP.NS")
    bytes_before = path.read_bytes()

    broken = FakeProvider(fail_symbols={"KEEP.NS"})
    result = process_stock(entry, broken, settings, force=True, start_date="2015-01-01", end_date="")

    assert path.exists() and path.read_bytes() == bytes_before
    assert result.is_usable, "kept file should still report usable status"
    assert "kept existing raw file" in result.error_message


def test_corrupt_existing_file_triggers_redownload(settings: Settings) -> None:
    """An invalid leftover CSV is detected by the resume check and replaced."""
    ensure_directories(settings)
    path = raw_path(settings, "CORRUPT.NS")
    path.write_text("Garbage,not,a,valid,schema\n1,2,3,4,5\n", encoding="utf-8")

    provider = FakeProvider(rows=120)
    entry = _entries(["CORRUPT.NS"])[0]
    result = process_stock(entry, provider, settings, force=False, start_date="2015-01-01", end_date="")

    assert len(provider.calls) == 1, "invalid file must not be trusted"
    assert result.status == STATUS_SUCCESS
    _, check = validate_raw_file(path, settings, "CORRUPT.NS")
    assert check.is_usable


def test_cli_end_to_end_smoke(settings: Settings, universe_csv: Path, monkeypatch) -> None:
    """CLI runs offline against a fake provider and writes all four reports."""
    from data import download_data as dd

    ensure_directories(settings)
    monkeypatch.setattr(dd, "get_settings", lambda: replace_universe(settings, universe_csv))
    monkeypatch.setattr(
        dd,
        "create_provider",
        lambda name, s: FakeProvider(fail_symbols={"BETA.NS"}, rows=120),
    )

    exit_code = main(["--limit", "3", "--log-level", "WARNING"])

    assert exit_code == 0  # 2 usable of 3, batch completed
    report_dir = settings.report_dir
    for name in (
        "data_quality_report.csv",
        "data_quality_summary.json",
        "dataset_statistics.json",
        "dataset_metadata.json",
    ):
        assert (report_dir / name).exists(), f"missing report: {name}"

    report = pd.read_csv(report_dir / "data_quality_report.csv")
    assert len(report) == 3
    statuses = dict(zip(report["symbol"], report["status"]))
    assert statuses["BETA.NS"] == STATUS_FAILED
    assert statuses["ALPHA.NS"] == STATUS_SUCCESS


def replace_universe(settings: Settings, universe: Path) -> Settings:
    from dataclasses import replace as _replace

    return _replace(settings, universe_path=universe)
