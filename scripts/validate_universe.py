#!/usr/bin/env python3
"""Read-only release gate; official listing, identity, policy and quote freshness.

No updater import, database writes or network in fixture tests. Calendar support
is optional: without pandas_market_calendars a cohort bar-date reference is used,
explicitly WARNed, never presented as an independently verified exchange session.
"""
from __future__ import annotations

import argparse
import ast
import csv
import io
import json
import math
import re
import statistics
import time
import unicodedata
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
UPDATE_SECTORS = ROOT / 'scripts/update_sectors.py'
REGISTRY_PATH = ROOT / 'scripts/universe_status.json'
HEADERS = {'User-Agent': 'Mozilla/5.0 EagleView universe validator'}
YAHOO_CHART_URL = 'https://query1.finance.yahoo.com/v8/finance/chart/{symbol}'
DIRECTORY_URLS = ['https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt',
                  'https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt']
ET = ZoneInfo('America/New_York')
RANK = {'PASS': 0, 'APPROVED_EXCEPTION': 1, 'WARN': 2, 'INCONCLUSIVE': 3, 'FAIL': 4}


def load_registry():
    registry = json.loads(REGISTRY_PATH.read_text())
    for entry in registry['exclusions'].values():
        date.fromisoformat(entry['event_date'])
        if not entry['source_url'].startswith('https://') or not entry['reason']:
            raise ValueError('Exclusions require dated primary evidence')
    return registry


def load_sector_stocks():
    for node in ast.parse(UPDATE_SECTORS.read_text()).body:
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'SECTOR_STOCKS' for t in node.targets):
            return ast.literal_eval(node.value)
    raise RuntimeError('SECTOR_STOCKS not found')


def collect_universe():
    names, sectors = {}, defaultdict(list)
    for sector, holdings in load_sector_stocks():
        for symbol, company in holdings:
            # Preserve original tokens: a malformed token must fail, not be repaired.
            names.setdefault(symbol, company)
            sectors[symbol].append(sector)
    return names, sectors


def fetch_chart(symbol, *, range_='1mo', interval='1d'):
    params = urlencode({'range': range_, 'interval': interval, 'includePrePost': 'false'})
    url = YAHOO_CHART_URL.format(symbol=quote(symbol, safe='')) + '?' + params
    with urlopen(Request(url, headers=HEADERS), timeout=20) as response:
        return json.loads(response.read().decode('utf-8'))


def parse_directory(text):
    rows = {}
    reader = csv.DictReader(io.StringIO(text), delimiter='|')
    if not reader.fieldnames or 'Security Name' not in reader.fieldnames:
        raise ValueError('Invalid official directory header')
    key = 'Symbol' if 'Symbol' in reader.fieldnames else 'ACT Symbol'
    for row in reader:
        symbol = row.get(key, '')
        if symbol and not symbol.startswith('File Creation Time:') and row.get('Test Issue') != 'Y':
            rows[symbol] = row
    if not rows:
        raise ValueError('Empty official directory')
    return rows


def fetch_directories():
    rows, sources, errors = {}, [], []
    for url in DIRECTORY_URLS:  # exactly once per directory per run
        try:
            with urlopen(Request(url, headers=HEADERS), timeout=20) as response:
                text = response.read().decode('utf-8-sig')
            parsed = parse_directory(text)
            rows.update(parsed)
            sources.append({'url': url, 'rows': len(parsed), 'retrieved_at': datetime.now(timezone.utc).isoformat(),
                            'creation_line': next((s for s in text.splitlines() if s.startswith('File Creation Time:')), None)})
        except (OSError, ValueError) as exc:
            errors.append(f'{url}: {type(exc).__name__}: {exc}')
    return (None if errors else rows), sources, errors


def positive(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value > 0


def timestamp_date(value, now):
    if not positive(value):
        return None
    try:
        instant = datetime.fromtimestamp(value, timezone.utc)
        if instant > now + timedelta(minutes=10):
            return None
        return instant.astimezone(ET).date()
    except (ValueError, OverflowError, OSError):
        return None


def extract(data, now):
    result = data['chart']['result'][0]
    meta = result.get('meta') or {}
    if not isinstance(meta, dict):
        raise ValueError('Provider metadata must be an object')
    closes = result['indicators']['quote'][0].get('close') or []
    stamps = result.get('timestamp') or []
    if not isinstance(closes, list) or not isinstance(stamps, list):
        raise ValueError('Provider timestamps/closes must be arrays')
    bars = [(stamp, close) for stamp, close in zip(stamps, closes)
            if positive(close) and timestamp_date(stamp, now) is not None]
    return meta, bars


def session_schedule(start, end):
    """Optional updater-proven calendar, isolated for offline boundary tests."""
    import importlib
    mcal = importlib.import_module('pandas_market_calendars')
    schedule = mcal.get_calendar('NYSE').schedule(start_date=start, end_date=end)
    return [(index.date(), close.to_pydatetime()) for index, close in schedule['market_close'].items()]


def completed_session(now):
    """Same NYSE calendar as updater, including actual early-close schedule."""
    try:
        completed = [day for day, close in session_schedule((now - timedelta(days=20)).date(), now.date()) if close <= now]
        return completed[-1], True
    except (ImportError, ValueError, IndexError, RuntimeError):
        return None, False


def session_lag(actual, reference):
    return len(session_schedule(actual + timedelta(days=1), reference))


def identity_tokens(name):
    ignored = {'inc', 'incorporated', 'corp', 'corporation', 'company', 'co', 'limited', 'ltd', 'plc', 'the', 'common', 'stock', 'ordinary', 'shares', 'class', 'american', 'depositary', 'holdings', 'group'}
    return {s for s in re.findall(r'[a-z0-9]+', name.lower()) if len(s) > 1 and s not in ignored}


def names_match(left, right):
    def normalized(name):
        return ''.join(c for c in unicodedata.normalize('NFKD', name) if not unicodedata.combining(c))
    left, right = normalized(left), normalized(right)
    a, b = identity_tokens(left), identity_tokens(right)
    def acronyms(name):
        words = [word for word in re.findall(r'[a-z]+', name.lower()) if word not in {'common', 'stock', 'shares', 's', 'a', 'y'}]
        return {''.join(word[0] for word in words), ''.join(word[0] for word in words if word not in {'corporation', 'corp', 'inc'})}
    return (bool(a & b) or not a or not b or bool(acronyms(right) & a) or bool(acronyms(left) & b)
            or ''.join(sorted(a)) == ''.join(sorted(b)))


def share_class(name):
    match = re.search(r'\bclass\s+([a-z0-9]+)\b', name, re.I)
    return match.group(1).upper() if match else None


def validate_symbol(symbol, company, sectors, *, min_rows=5, data=None, directory=None,
                    now=None, reference=None, calendar_verified=False, registry=None, unit_exceptions=None):
    now = now or datetime.now(timezone.utc)
    registry = load_registry() if registry is None else registry
    row: dict[str, Any] = {'symbol': symbol, 'company': company, 'sectors': sectors, 'status': 'PASS', 'issues': []}

    def issue(status, reason):
        if RANK[status] > RANK[row['status']]:
            row['status'] = status
        row['issues'].append(reason)

    if not re.fullmatch(r'[A-Z][A-Z0-9]*(?:-[A-Z])?', symbol):
        issue('FAIL', 'Malformed provider ticker token; no normalization applied')
        return row
    exclusion = registry.get('exclusions', {}).get(symbol)
    if exclusion and date.fromisoformat(exclusion['event_date']) <= now.astimezone(ET).date():
        row['exclusion'] = exclusion
        issue('FAIL', f"Dated exclusion {exclusion['status']} effective {exclusion['event_date']}: {exclusion['reason']} ({exclusion['source_url']})")

    alias = registry.get('directory_aliases', {}).get(symbol, {})
    official = alias.get('official_symbol', symbol)
    row['officialSymbol'] = official
    listed = directory.get(official) if directory is not None else None
    exceptions = registry.get('unit_exceptions', {}) if unit_exceptions is None else unit_exceptions
    if symbol == 'BEP' and symbol not in exceptions:
        issue('FAIL', 'BEP is known partnership units; excluded by common-equity policy, BEPC is a separate instrument')
    if directory is None:
        issue('INCONCLUSIVE', 'Official directory fetch unavailable; listing eligibility unverified')
    elif listed is None:
        issue('INCONCLUSIVE', 'Absent from current official directory: admission requires manual review, not proof of delisting')
    else:
        name = listed['Security Name']
        row['officialName'] = name
        if listed.get('ETF') == 'Y' or re.search(r'\b(preferred|preference|warrants?|rights?|ETF|ETN|notes?|debentures?)\b', name, re.I):
            issue('FAIL', 'Official directory instrument is not common equity/ordinary/ADS')
        identity_alias = registry.get('issuer_name_aliases', {}).get(symbol, {})
        alias_matches = (company == identity_alias.get('expected_label') and name.startswith(identity_alias.get('official_name_prefix', '\0')))
        if not names_match(company, name) and not alias_matches:
            issue('FAIL', f'Issuer identity mismatch: expected {company!r}, official {name!r}')
        if share_class(company) and share_class(name) and share_class(company) != share_class(name):
            issue('FAIL', 'Official directory share-class mismatch')
        if re.search(r'\bunits?\b', name, re.I) or symbol in registry.get('policy_pending', {}):
            exceptions = registry.get('unit_exceptions', {}) if unit_exceptions is None else unit_exceptions
            if symbol in exceptions:
                issue('APPROVED_EXCEPTION', f'Explicit units policy exception: {exceptions[symbol]}')
            elif symbol in registry.get('policy_pending', {}):
                issue('FAIL', 'Partnership units are excluded by current common-equity policy')
            else:
                issue('FAIL', 'Official directory units are not approved common equity')

    try:
        data = fetch_chart(symbol) if data is None else data
        meta, bars = extract(data, now)
    except (OSError, ValueError, TypeError, KeyError, IndexError, AttributeError) as exc:
        issue('INCONCLUSIVE', f'Provider fetch/payload error: {type(exc).__name__}: {exc}; not evidence of delisting')
        return row
    row.update({'instrumentType': meta.get('instrumentType'), 'currency': meta.get('currency'),
                'exchange': meta.get('exchangeName') or meta.get('fullExchangeName'), 'rows': len(bars),
                'resolvedName': meta.get('longName') or meta.get('shortName'), 'providerSymbol': meta.get('symbol')})
    if meta.get('symbol') != symbol:
        issue('FAIL', f"Provider exact ticker identity mismatch: {meta.get('symbol')!r} != {symbol!r}")
    if meta.get('instrumentType') != 'EQUITY' or meta.get('currency') != 'USD':
        issue('FAIL', 'Provider instrument/currency must be EQUITY/USD')
    if listed:
        expected_exchange = ({'NMS', 'NGM', 'NCM', 'NAS', 'NASDAQ'}
                             if 'Market Category' in listed else
                             {'N': {'NYQ', 'NYE', 'NYSE'}, 'A': {'ASE', 'AMEX'},
                              'P': {'PCX', 'ARCA'}, 'Z': {'BTS', 'BATS'},
                              'V': {'IEX'}}.get(listed.get('Exchange')))
        provider_exchange = meta.get('exchangeName')
        if expected_exchange and not provider_exchange:
            issue('INCONCLUSIVE', 'Provider exchange unavailable for official-listing reconciliation')
        elif expected_exchange and provider_exchange not in expected_exchange:
            issue('FAIL', f'Provider/official exchange mismatch: {provider_exchange!r} not in {sorted(expected_exchange)!r}')
    provider_name = row['resolvedName']
    if not isinstance(provider_name, str) or not provider_name:
        issue('INCONCLUSIVE', 'Provider issuer name unavailable')
    elif not names_match(provider_name, listed['Security Name'] if listed else company):
        issue('FAIL', 'Provider issuer identity mismatch')
    elif share_class(provider_name) and listed and share_class(listed['Security Name']) and share_class(provider_name) != share_class(listed['Security Name']):
        issue('FAIL', 'Provider share-class mismatch')
    if not bars:
        issue('FAIL', 'No usable finite positive timestamped price bars (not a delisting determination)')
    elif len(bars) < min_rows:
        issue('WARN', f'Limited history/new IPO possible: {len(bars)} valid rows < {min_rows}; not proof of delisting')
    latest = max((timestamp_date(t, now) for t, _ in bars), default=None)
    market = timestamp_date(meta.get('regularMarketTime'), now)
    row.update({'lastBarDate': str(latest) if latest else None, 'regularMarketDate': str(market) if market else None,
                'referenceSession': str(reference) if reference else None, 'calendarVerified': calendar_verified})
    if market is None:
        issue('FAIL', 'Missing/invalid regularMarketTime; quote freshness unusable')
    if not calendar_verified:
        issue('WARN', 'Exchange calendar unavailable; cohort actual healthy-bar reference only, holiday/early-close coverage unverified')
    if reference is None:
        issue('INCONCLUSIVE', 'No completed-session or healthy-bar reference available')
    else:
        for label, actual in [('bar', latest), ('regularMarketTime', market)]:
            if actual and actual < reference:
                # One-session lag is only a warning. With no calendar, do not
                # infer exchange sessions from weekdays (holidays would misfire).
                if calendar_verified:
                    try:
                        lag = session_lag(actual, reference)
                    except (ImportError, ValueError, RuntimeError):
                        issue('WARN', f'{label} behind reference; session calendar unavailable for lag verification')
                        continue
                    issue('FAIL' if lag > 1 else 'WARN', f'{label} stale by {lag} completed session(s)')
                else:
                    issue('WARN', f'{label} older than cohort reference; manual freshness review required')
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--min-rows', type=int, default=5)
    parser.add_argument('--workers', type=int, default=6)
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args()
    if args.min_rows < 1 or not 1 <= args.workers <= 6:
        parser.error('--min-rows must be positive; --workers must be 1..6')
    start = time.time()
    names, sectors = collect_universe()
    registry = load_registry()
    directory, sources, directory_errors = fetch_directories()
    now = datetime.now(timezone.utc)
    reference, verified = completed_session(now)
    payloads, errors = {}, {}
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(fetch_chart, s): s for s in names if re.fullmatch(r'[A-Z][A-Z0-9]*(?:-[A-Z])?', s)}
        for future in as_completed(futures):
            symbol = futures[future]
            try:
                payloads[symbol] = future.result()
            except Exception as exc:
                errors[symbol] = f'{type(exc).__name__}: {exc}'
    if reference is None:
        dates = []
        for symbol, payload in payloads.items():
            try:
                meta, bars = extract(payload, now)
                if bars and meta.get('symbol') == symbol and meta.get('currency') == 'USD' and meta.get('instrumentType') == 'EQUITY' and symbol not in registry['exclusions']:
                    dates.append(max(timestamp_date(t, now) for t, _ in bars).toordinal())
            except (TypeError, KeyError, IndexError, AttributeError, ValueError):
                pass
        reference = date.fromordinal(int(statistics.median(dates))) if dates else None
    results = []
    for symbol in sorted(names):
        # Failed transports become malformed payloads for assessment, not retries.
        row = validate_symbol(symbol, names[symbol], sectors[symbol], min_rows=args.min_rows,
                              data=payloads.get(symbol, {}), directory=directory, now=now,
                              reference=reference, calendar_verified=verified, registry=registry)
        if symbol in errors:
            row['issues'].append('Provider transport error: ' + errors[symbol])
        results.append(row)
    report = {'total': len(results), 'failures': [r for r in results if r['status'] == 'FAIL'],
              'warnings': [r for r in results if r['status'] == 'WARN'],
              'inconclusive': [r for r in results if r['status'] == 'INCONCLUSIVE'],
              'approved_exceptions': [r for r in results if r['status'] == 'APPROVED_EXCEPTION'],
              'results': results, 'directory_sources': sources, 'directory_errors': directory_errors,
              'calendar_verified': verified, 'reference_session': str(reference) if reference else None,
              'elapsed_sec': round(time.time() - start, 2)}
    if args.json:
        print(json.dumps(report, indent=2, allow_nan=False))
    else:
        print(f"Universe symbols checked: {len(results)}")
        for category in ('failures', 'inconclusive', 'warnings', 'approved_exceptions'):
            print(f'{category}: {len(report[category])}')
            for row in report[category]:
                print(f"  {row['symbol']}: {'; '.join(row['issues'])}")
    return 1 if report['failures'] or report['inconclusive'] else 0


if __name__ == '__main__':
    raise SystemExit(main())
