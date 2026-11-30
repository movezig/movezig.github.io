"""Daily S&P 500 valuation snapshot for Valuation Space.

Usage: python3 scripts/ingest.py OUT.json [EXTRA_TICKER ...]
Pulls the S&P 500 constituent list (GitHub datasets mirror) plus any extra
tickers, fetches metrics from Yahoo Finance via yfinance, writes one JSON doc:
{asOf, source, universe, count, failed, rows:[{t,n,s,px,mc,fpe,...}]}
  fpe = forward P/E, nm = net profit margin %, eg = EPS growth y/y %,
  egq = 1 when eg fell back to latest-quarter y/y. Also tpe peg ps pb eveb om gm roe rg dy de.
Exits non-zero (and leaves OUT untouched) if fewer than MIN_ROWS names come back.
"""
import csv, io, json, math, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import yfinance as yf

CONSTITUENTS = "https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv"
MIN_ROWS = 400


def num(v, nd=2):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    if math.isnan(f) or math.isinf(f):
        return None
    return round(f, nd)


def ttm_eps_growth(tk, ysym):
    """TTM diluted EPS now vs. TTM ~1 year earlier, from Yahoo's fundamentals timeseries."""
    try:
        now = int(time.time())
        url = f"https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/{ysym}"
        j = tk._data.get_raw_json(url, params={"type": "trailingDilutedEPS", "period1": now - 86400 * 800, "period2": now})
        pts = [(datetime.fromisoformat(x["asOfDate"]), x["reportedValue"]["raw"])
               for x in (j["timeseries"]["result"][0].get("trailingDilutedEPS") or []) if x]
        pts.sort()
        if len(pts) >= 2:
            d1, v1 = pts[-1]
            prior = [v for d, v in pts if abs((d1 - d).days - 365) < 50]
            if prior and prior[0] != 0:
                return (v1 - prior[0]) / abs(prior[0]) * 100
    except Exception:
        pass
    return None


def fetch(item):
    sym, name, sector, extra = item
    ysym = sym.replace(".", "-")
    for attempt in range(3):
        try:
            tk = yf.Ticker(ysym)
            i = tk.info or {}
            if not i.get("marketCap"):
                raise ValueError("no data")
            eg, egq = ttm_eps_growth(tk, ysym), 0
            if eg is None and i.get("earningsGrowth") is not None:
                eg, egq = i["earningsGrowth"] * 100, 1
            pct = lambda k: num(i[k] * 100, 1) if i.get(k) is not None else None
            px = i.get("currentPrice") or i.get("regularMarketPrice")
            dr = i.get("dividendRate")
            de = i.get("debtToEquity")
            return {
                "t": sym, "n": name if sector else (i.get("shortName") or name),
                "s": sector or i.get("sector") or "Other",
                "px": num(px), "mc": num(i.get("marketCap"), 0),
                "fpe": num(i.get("forwardPE"), 1), "tpe": num(i.get("trailingPE"), 1),
                "peg": num(i.get("trailingPegRatio") or i.get("pegRatio")),
                "ps": num(i.get("priceToSalesTrailing12Months"), 1), "pb": num(i.get("priceToBook"), 1),
                "eveb": num(i.get("enterpriseToEbitda"), 1),
                "nm": pct("profitMargins"), "om": pct("operatingMargins"),
                "gm": pct("grossMargins") if i.get("grossMargins") else None,
                "roe": pct("returnOnEquity"), "rg": pct("revenueGrowth"),
                "eg": num(eg, 1), "egq": egq,
                "dy": num(dr / px * 100) if dr and px else 0.0,
                "de": num(de / 100, 1) if de is not None else None,
                "wl": 1 if extra else 0,
            }
        except Exception:
            time.sleep(1.5 * (attempt + 1))
    return {"t": sym, "fail": True}


def main():
    out, extras = sys.argv[1], [t.upper() for t in sys.argv[2:]]
    raw = urllib.request.urlopen(CONSTITUENTS, timeout=30).read().decode()
    items, seen = [], set()
    for r in csv.DictReader(io.StringIO(raw)):
        items.append((r["Symbol"], r["Security"], r["GICS Sector"], False)); seen.add(r["Symbol"])
    for t in extras:
        if t not in seen:
            items.append((t, t, None, True))
    with ThreadPoolExecutor(max_workers=6) as ex:
        res = list(ex.map(fetch, items))
    rows = [r for r in res if not r.get("fail")]
    failed = [r["t"] for r in res if r.get("fail")]
    print(f"rows={len(rows)} failed={len(failed)}")
    if len(rows) < MIN_ROWS:
        print(f"Only {len(rows)} rows (< {MIN_ROWS}); keeping the previous snapshot.", file=sys.stderr)
        sys.exit(1)
    doc = {
        "asOf": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": "Yahoo Finance (yfinance)",
        "universe": "S&P 500",
        "count": len(rows),
        "failed": failed,
        "rows": rows,
    }
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    tmp = out + ".tmp"
    with open(tmp, "w") as f:
        json.dump(doc, f, separators=(",", ":"))
    os.replace(tmp, out)


if __name__ == "__main__":
    main()
