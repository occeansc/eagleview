"""Offline admission-gate regressions: never make network requests."""
import importlib.util
import unittest
from datetime import date, datetime, timezone
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('validator', Path(__file__).resolve().parents[1] / 'scripts/validate_universe.py')
v = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v)
NOW = datetime(2026, 12, 21, 12, tzinfo=timezone.utc)
STAMP = int(datetime(2026, 12, 18, 21, tzinfo=timezone.utc).timestamp())


def chart(symbol='ACME', name='Acme Inc.', closes=None, stamp=STAMP):
    closes = [10.0] * 6 if closes is None else closes
    return {'chart': {'result': [{'meta': {'symbol': symbol, 'longName': name, 'currency': 'USD', 'instrumentType': 'EQUITY', 'regularMarketTime': stamp}, 'timestamp': [stamp] * len(closes), 'indicators': {'quote': [{'close': closes}]}}]}}


class ValidationTests(unittest.TestCase):
    def check(self, symbol='ACME', company='Acme', payload=None, directory=None, **kwargs):
        directory = {symbol: {'Security Name': company + ' - Common Stock', 'ETF': 'N'}} if directory is None else directory
        return v.validate_symbol(symbol, company, [], min_rows=5, data=chart(symbol, company) if payload is None else payload, directory=directory, now=NOW, reference=date(2026, 12, 18), calendar_verified=True, **kwargs)

    def test_ordinary(self):
        self.assertEqual(self.check()['status'], 'PASS')

    def test_stopped_fresh_history_never_overrides_registry(self):
        for symbol in ('STEM', 'IRDM', 'LNW', 'ROKU'):
            with self.subTest(symbol=symbol):
                row = self.check(symbol, symbol)
                self.assertEqual(row['status'], 'FAIL')
                self.assertIn('exclusion', ' '.join(row['issues']))

    def test_new_ipo_warn_not_fail(self):
        self.assertEqual(self.check(payload=chart(closes=[1]))['status'], 'WARN')

    def test_unusable_prices(self):
        for values in ([], [None], [float('nan')], [float('inf')], [0], [-1], [True]):
            with self.subTest(values=values):
                self.assertEqual(self.check(payload=chart(closes=values))['status'], 'FAIL')

    def test_provider_identity_exact(self):
        self.assertEqual(self.check(payload=chart('WRONG'))['status'], 'FAIL')
        self.assertEqual(self.check('acme')['status'], 'FAIL')
        self.assertEqual(self.check(' ACME')['status'], 'FAIL')

    def test_directory_absence_review(self):
        self.assertEqual(self.check(directory={})['status'], 'INCONCLUSIVE')

    def test_provider_and_official_exchange_must_agree(self):
        directory = {'ACME': {'Security Name': 'Acme Common Stock', 'ETF': 'N', 'Exchange': 'N'}}
        payload = chart()
        payload['chart']['result'][0]['meta']['exchangeName'] = 'PNK'
        self.assertEqual(self.check(payload=payload, directory=directory)['status'], 'FAIL')
        payload['chart']['result'][0]['meta']['exchangeName'] = 'NYQ'
        self.assertEqual(self.check(payload=payload, directory=directory)['status'], 'PASS')
        directory['ACME'] = {'Security Name': 'Acme Common Stock', 'ETF': 'N', 'Market Category': 'Q'}
        payload['chart']['result'][0]['meta']['exchangeName'] = 'NMS'
        self.assertEqual(self.check(payload=payload, directory=directory)['status'], 'PASS')
        del payload['chart']['result'][0]['meta']['exchangeName']
        self.assertEqual(self.check(payload=payload, directory=directory)['status'], 'INCONCLUSIVE')

    def test_directory_failure_inconclusive(self):
        row = v.validate_symbol('ACME', 'Acme', [], min_rows=5, data=chart(), directory=None, now=NOW, reference=date(2026,12,18), calendar_verified=True)
        self.assertEqual(row['status'], 'INCONCLUSIVE')

    def test_invalid_instruments(self):
        for name in ('Acme Preferred Stock', 'Acme Warrants', 'Acme Units', 'Acme ETF'):
            self.assertEqual(self.check(directory={'ACME': {'Security Name': name, 'ETF': 'N'}})['status'], 'FAIL')
        self.assertEqual(self.check(directory={'ACME': {'Security Name': 'Acme Common Stock', 'ETF': 'Y'}})['status'], 'FAIL')

    def test_ads_reit_ordinary_allowed(self):
        for name in ('Acme American Depositary Shares', 'Acme Ordinary Shares', 'Acme REIT Common Stock'):
            self.assertEqual(self.check(directory={'ACME': {'Security Name': name, 'ETF': 'N'}})['status'], 'PASS')

    def test_bep_policy(self):
        directory = {'BEP': {'Security Name': 'Brookfield Renewable Partners L.P. Units', 'ETF': 'N'}}
        self.assertEqual(self.check('BEP', 'Brookfield Renewable', directory=directory)['status'], 'FAIL')
        self.assertEqual(self.check('BEP', 'Brookfield Renewable', directory={})['status'], 'FAIL')
        bepc = {'BEPC': {'Security Name': 'Brookfield Renewable Corporation Class A Subordinate Voting Shares', 'ETF': 'N'}}
        self.assertEqual(self.check('BEPC', 'Brookfield Renewable Corporation', directory=bepc)['status'], 'PASS')
        self.assertEqual(self.check('BEP', 'Brookfield Renewable', directory=directory, unit_exceptions={'BEP': 'approved policy test'})['status'], 'APPROVED_EXCEPTION')

    def test_berkshire_observed_alias_only(self):
        directory = {'BRK.B': {'Security Name': 'Berkshire Hathaway Class B Common Stock', 'ETF': 'N'}}
        self.assertEqual(self.check('BRK-B', 'Berkshire Hathaway', directory=directory)['status'], 'PASS')
        self.assertEqual(self.check('BRK-B', 'Berkshire Hathaway', directory=directory, payload=chart('BRK.B', 'Berkshire Hathaway'))['status'], 'FAIL')
        self.assertEqual(self.check('BRK--B', 'Berkshire Hathaway', directory=directory)['status'], 'FAIL')

    def test_issuer_and_shareclass_mismatch(self):
        self.assertEqual(self.check(directory={'ACME': {'Security Name': 'Unrelated Industries Common Stock', 'ETF': 'N'}})['status'], 'FAIL')
        self.assertEqual(self.check(payload=chart(name='Unrelated Industries'))['status'], 'FAIL')
        self.assertEqual(self.check(company='Acme Class A', directory={'ACME': {'Security Name': 'Acme Class B Common Stock', 'ETF': 'N'}})['status'], 'FAIL')

    def test_missing_and_stale_timestamps(self):
        self.assertEqual(self.check(payload=chart(stamp=None))['status'], 'FAIL')
        stale = int(datetime(2026,12,14,21,tzinfo=timezone.utc).timestamp())
        with patch.object(v, 'session_lag', return_value=4):
            self.assertEqual(self.check(payload=chart(stamp=stale))['status'], 'FAIL')
        lag = int(datetime(2026,12,17,21,tzinfo=timezone.utc).timestamp())
        with patch.object(v, 'session_lag', return_value=1):
            self.assertEqual(self.check(payload=chart(stamp=lag))['status'], 'WARN')

    def test_calendar_weekend_holiday_and_early_close(self):
        # Thanksgiving holiday omitted; Black Friday closes at 13:00 Eastern.
        sessions = [(date(2026,11,25), datetime(2026,11,25,21,tzinfo=timezone.utc)),
                    (date(2026,11,27), datetime(2026,11,27,18,tzinfo=timezone.utc))]
        with patch.object(v, 'session_schedule', return_value=sessions):
            self.assertEqual(v.completed_session(datetime(2026,11,27,17,tzinfo=timezone.utc)), (date(2026,11,25), True))
            self.assertEqual(v.completed_session(datetime(2026,11,27,18,tzinfo=timezone.utc)), (date(2026,11,27), True))
            self.assertEqual(v.completed_session(datetime(2026,11,29,12,tzinfo=timezone.utc)), (date(2026,11,27), True))
        with patch.object(v, 'session_schedule', side_effect=ImportError):
            self.assertEqual(v.completed_session(NOW), (None, False))

    def test_malformed_payload_inconclusive(self):
        for payload in ({}, {'chart': {'result': None}}, {'chart': {'result': [42]}}):
            self.assertEqual(self.check(payload=payload)['status'], 'INCONCLUSIVE')

    def test_http_error_is_not_delisted(self):
        with patch.object(v, 'fetch_chart', side_effect=OSError('offline')):
            row = v.validate_symbol('ACME', 'Acme', [], min_rows=5, directory={})
        self.assertEqual(row['status'], 'INCONCLUSIVE')
        self.assertNotIn('delisted', ' '.join(row['issues']))

    def test_directory_parser(self):
        text = 'ACT Symbol|Security Name|ETF|Test Issue\nACME|Acme Common Stock|N|N\nTEST|Test Common Stock|N|Y\nFile Creation Time: 1220202621:31|||\n'
        self.assertEqual(list(v.parse_directory(text)), ['ACME'])

    def test_common_identity_spellings(self):
        for left, right in [('IBM', 'International Business Machines Corporation Common Stock'),
                            ('SAIC', 'Science Applications International Corporation Common Stock'),
                            ('SQM', 'Sociedad Quimica y Minera S.A. Common Stock'),
                            ('Sirius XM', 'SiriusXM Holdings Inc.'), ('Schrodinger', 'Schrödinger, Inc.')]:
            self.assertTrue(v.names_match(left, right), (left, right))

    def test_cli_json_nonzero_inconclusive_and_one_fetch_per_symbol(self):
        import contextlib
        import io
        import json
        with patch.object(v, 'collect_universe', return_value=({'ACME': 'Acme'}, {'ACME': []})), \
             patch.object(v, 'fetch_directories', return_value=(None, [], ['offline'])) as directories, \
             patch.object(v, 'fetch_chart', return_value=chart()) as charts, \
             patch.object(v, 'completed_session', return_value=(date(2026,12,18), True)), \
             patch.object(v, 'datetime') as clock, \
             patch('sys.argv', ['validator', '--json']):
            clock.now.return_value = NOW
            clock.fromtimestamp.side_effect = datetime.fromtimestamp
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                self.assertEqual(v.main(), 1)
            report = json.loads(output.getvalue())
            self.assertEqual(report['total'], 1)
            self.assertEqual(len(report['inconclusive']), 1)
            self.assertEqual(charts.call_count, 1)
            self.assertEqual(directories.call_count, 1)

    def test_fallback_never_claims_calendar_verified(self):
        row = v.validate_symbol('ACME', 'Acme', [], min_rows=5, data=chart(), directory={'ACME': {'Security Name': 'Acme Common Stock','ETF':'N'}}, now=NOW, reference=date(2026,12,18), calendar_verified=False)
        self.assertEqual(row['status'], 'WARN')
        self.assertIn('calendar', ' '.join(row['issues']))


if __name__ == '__main__':
    unittest.main()
