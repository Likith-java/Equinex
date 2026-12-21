# Data Acquisition & Dataset Preparation

This directory builds the **trustworthy historical OHLCV foundation** for the
AI-based Stock Trend and Risk Analysis System. It downloads, validates, and
stores per-stock daily market data — **no feature engineering, no target
generation, no model training** here. Those belong to later pipeline stages.

---

## 1. Dataset source

* **Provider:** Yahoo Finance via the `yfinance` package (abstracted behind
  `MarketDataProvider`; see `providers/`).
* **Provider-native symbols** are used directly (e.g. `RELIANCE.NS`). Adding
  a new vendor means implementing `MarketDataProvider.download()` — the
  download manager, validation, and reporting code do not change.
* Data is downloaded as-is from the source. **The pipeline never fabricates
  financial data.**

## 2. Stock universe format

`stock_universe.csv` — plain CSV, one row per stock:

```text
symbol,company_name,exchange
RELIANCE.NS,Reliance Industries,NSE
TCS.NS,Tata Consultancy Services,NSE
```

The stock list is **never hardcoded in Python**. The downloader reads this
file and processes every symbol. Expanding the universe (200 → 300 stocks) is
simply editing this CSV and rerunning the downloader (resumable).

## 3. Download process

```bash
python data/download_data.py                                      # full universe
python data/download_data.py --limit 20                           # smoke test
python data/download_data.py --force                              # redownload all
python data/download_data.py --start 2018-01-01 --end 2025-01-01  # custom range
python data/download_data.py --universe path/to/other.csv         # alternate universe
```

Behavior:

* One stock per `data/raw/<symbol>.csv`.
* **Failure isolation:** a delisted ticker / network error marks that stock
  `FAILED` and processing continues — a bad stock never aborts the batch.
* **Bounded retries:** `MAX_RETRIES` attempts with exponential backoff
  (`RETRY_DELAY * 2^(attempt-1)` seconds). No infinite loops.
* **Resumable:** if a valid raw CSV already exists it is skipped (see §6);
  `--force` bypasses the skip.

## 4. Date range configuration

Centralized in `config/config.py` (env overrides supported):

| Setting | Env var | Default |
|---|---|---|
| `DATA_START_DATE` | `ML_DATA_START_DATE` | `2014-01-01` |
| `DATA_END_DATE` | `ML_DATA_END_DATE` | empty → "most recent data" |

`--start` / `--end` CLI flags override these per run.

## 5. Raw data schema

Every stored CSV uses exactly the canonical columns:

```text
Date,Open,High,Low,Close,Volume
```

`Date` is `YYYY-MM-DD`, sorted ascending, unique. Providers are normalized in
`providers/yfinance_provider.py` (`Datetime` indexes, multi-index headers,
`Adj Close`, mixed casing are all handled). Stocks are stored **separately**
— raw files are deliberately not concatenated, so no fake cross-stock
temporal relationships can ever appear inside a sequence.

## 6. Validation rules (`validation.py`)

Per stock, before writing:

1. **Schema** — all canonical columns present.
2. **Dates** — parse cleanly, no impossible dates, sorted, no duplicates.
3. **OHLC invariants** — `High >= max(Open, Close, Low)` and
   `Low <= min(Open, Close, High)` (small float tolerance).
4. **Numerics** — NaN / ±inf / non-numeric / negative prices / invalid
   volume detected and counted.
5. **Missing values** — per-column and per-row missing counts + percentages.

*Nothing suspicious is silently deleted.* Violations are **counted and
reported**; the raw file is still written (unless the frame is unusable) so a
human can inspect it. The only deterministic mutation is duplicate-date
resolution (see §8).

## 7. Missing-value policy

**Raw OHLCV is never forward-filled, interpolated, or imputed.** Raw data
stays as close to the source as possible; gaps are counted in the quality
report and their handling belongs to the cleaning/feature stage. Missing data
is always visible in `data_quality_report.csv`.

## 8. Duplicate handling

A repeated trading date is **detected, counted, and resolved by a
deterministic rule**: keep the **last** occurrence in source order, then sort
ascending. The number resolved is recorded in `duplicate_rows` for every
stock. Prefer over silently keeping both duplicates.

## 9. Price adjustment policy

`PRICE_MODE` in `config/config.py`, recorded in dataset metadata:

* `adjusted` (default) — Yahoo `auto_adjust=True`: **split- AND
  dividend-adjusted** prices applied consistently to Open/High/Low/Close, so
  OHLC invariants hold and a decade of prices is comparable across corporate
  actions. Recommended for technical-indicator ML.
* `unadjusted` — raw traded prices; `Adj Close` is dropped, never mixed with
  raw OHLC.

The pipeline never mixes adjusted Close with unadjusted Open/High/Low.
Every stock uses the same mode (config-wide), so no silent mix across stocks
either.

## 10. Minimum-history threshold

`MIN_REQUIRED_ROWS` (default `1000` daily rows):

* below threshold → `WARNING` (kept in the dataset) by default;
* `strict_min_history=True` → `FAILED` and the raw file is not written.

Recent IPOs (Jio Finance, Honasa, Senco, …) legitimately trigger `WARNING`.

## 11. Retry behavior

`MAX_RETRIES` (default 3 additional attempts = up to 4 tries), exponential
backoff with base `RETRY_DELAY`. Exhausted attempts → stock is marked
`FAILED`, next stock proceeds. If a forced redownload fails but a valid older
raw file exists, the old file is **kept** and the report says so.

## 12. Directory structure

```text
ml-service/
├── config/config.py          # ALL settings (single source of truth)
├── data/
│   ├── stock_universe.csv    # editable stock list
│   ├── download_data.py      # CLI orchestrator
│   ├── validation.py         # pure validation logic
│   ├── providers/            # data-source abstraction
│   ├── raw/                  # per-stock OHLCV CSVs (never overwritten by processed data)
│   ├── processed/            # reserved for cleaned data (next stage)
│   └── reports/              # data_quality_report.csv, data_quality_summary.json,
│                             # dataset_statistics.json, dataset_metadata.json
├── tests/data/               # offline unit tests
```

## 13. CLI commands

| Command | Purpose |
|---|---|
| `python data/download_data.py` | download/validate whole universe |
| `python data/download_data.py --limit 20` | smoke test |
| `python data/download_data.py --force` | redownload everything |
| `python data/download_data.py --start D --end E` | override date range |
| `python data/download_data.py --universe U` | different universe CSV |
| `python data/download_data.py --provider yfinance` | provider selection |
| `python data/download_data.py --log-level DEBUG` | verbose logging |

Reports are written under `data/reports/` at the end of every run. Note: a
`--limit N` run regenerates reports for only those N stocks (reports reflect
the last batch).

## 14. How to add another stock

1. Append a row to `data/stock_universe.csv`:
   `SYMBOL.NS,Company Name,NSE`
2. Rerun `python data/download_data.py`. Existing valid files are skipped;
   only the new symbol is fetched, validated, and reported.

## 15. How to rerun downloads

* Skip valid files (default): just rerun the script.
* Force a refresh: `--force` (re-downloads all; also use for date-range changes).
* After changing `PRICE_MODE` or date config, use `--force` so old-mode raw
  files are replaced (the price mode is recorded in metadata to catch mixes).

## 16. Known limitations

* **Survivorship bias:** the universe is built from *currently listed*,
  currently prominent NSE names. Delisted/halted companies that existed during
  the historical window are not represented. Historical index-constituent
  datasets could be added later (the universe format supports it) but are not
  reconstructed now.
* Free-tier provider data is a snapshot fetched on-demand; reruns update it.
* `--limit` runs regenerate the reports for the limited subset only.
* **Data leakage guard (for later stages):** splits must be **chronological**
  (train → validation → test). Preprocessing statistics (scaler mean/std) may
  be fit on training data ONLY, never on the full dataset. Random shuffling of
  the raw chronological series is forbidden.

## Cross-stock sequence rule (applies to later stages)

**Never** concatenate all stocks, sort by date, and roll a window over the
result — that can create sequences like `RELIANCE → TCS → INFY` which are
meaningless. Correct pattern:

```text
for each stock:
    load that stock's data
    build that stock's windows / sequences
    append the finished sequences
```

Sequences may be *combined* only after per-stock generation. `symbol` identity
must be preserved on every sequence so models can attribute predictions.