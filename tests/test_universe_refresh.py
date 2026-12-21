"""Offline regression checks for the approved 2026-12 universe refresh.

Parse the updater's literal universe without importing it or touching production.
"""
import ast
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


def universe():
    tree = ast.parse((ROOT / 'scripts/update_sectors.py').read_text())
    return ast.literal_eval(next(n.value for n in tree.body if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'SECTOR_STOCKS' for t in n.targets)))


PRIORITY = {
    'Semiconductors': {'TER', 'SNPS', 'CDNS'},
    'Software & Cloud': {'SAP'},
    'Fintech & Insurtech': {'UPST', 'FISV'},
    'Traditional Finance': {'IBKR'},
    'Real Estate & REITs': {'CBRE'},
    'Homebuilders & Housing': {'RKT'},
    'Pharma & MedTech': {'RMD'},
    'Healthcare Tools & Diagnostics': {'DGX'},
    'Industrials & Materials': {'GNRC', 'CRH'},
    'Mobility & Logistics': {'CP'},
    'Photonics & Optical': {'LASR'},
    'Neoclouds': {'DOCN'},
    'AI Labs': {'BABA'},
    'Space & Satellites': {'GSAT'},
    'Defense & Aerospace': {'ATI'},
    'Power & Data Centers': {'AMSC'},
}


class UniverseRefreshTests(unittest.TestCase):
    def setUp(self):
        self.rows = universe()
        self.sectors = {name: dict(holdings) for name, holdings in self.rows}
        self.symbols = {ticker for _, holdings in self.rows for ticker, _ in holdings}

    def test_expected_population_and_no_duplicate_memberships(self):
        self.assertEqual(len(self.rows), 33)
        self.assertEqual(len(self.sectors), 33)
        self.assertEqual(sum(len(rows) for _, rows in self.rows), 749)
        self.assertEqual(len(self.symbols), 659)
        for sector, rows in self.rows:
            with self.subTest(sector=sector):
                self.assertEqual(len(rows), len(dict(rows)))
                self.assertTrue(all(ticker and name for ticker, name in rows))

    def test_twenty_priority_additions_in_their_approved_sectors(self):
        self.assertEqual(sum(map(len, PRIORITY.values())), 20)
        for sector, tickers in PRIORITY.items():
            with self.subTest(sector=sector):
                self.assertTrue(tickers <= self.sectors[sector].keys())

    def test_completed_or_suspended_old_symbols_are_not_reintroduced(self):
        self.assertFalse({'IRDM', 'ROKU', 'LNW', 'STEM'} & self.symbols)
        self.assertEqual(list(self.sectors['Space & Satellites']).count('RKLB'), 1)
        self.assertEqual(list(self.sectors['Media, Telecom & Entertainment']).count('FOXA'), 1)

    def test_approved_bepc_instrument_replacement_not_duplicate_exposure(self):
        self.assertNotIn('BEP', self.symbols)
        self.assertEqual(self.sectors['Clean Energy & Solar']['BEPC'], 'Brookfield Renewable Corporation')

    def test_deferred_and_optional_memberships_not_silently_added(self):
        for ticker in ('ABTC', 'LULU', 'BYD', 'USB', 'OPEN'):
            self.assertNotIn(ticker, self.symbols)
        self.assertIn('XNDU', self.sectors['Quantum Computing'])
        self.assertNotIn('XNDU', self.sectors['Photonics & Optical'])
        for sector, ticker in [('Cybersecurity', 'SAIL'), ('Cybersecurity', 'VRNS'), ('Fintech & Insurtech', 'HAPN'), ('Travel & Hospitality', 'VIK'), ('Biotech & Genomics', 'VKTX')]:
            self.assertNotIn(ticker, self.sectors[sector])

    def test_pending_deals_and_approved_provider_notation_are_preserved(self):
        self.assertIn('RNW', self.sectors['Clean Energy & Solar'])
        self.assertIn('GSAT', self.sectors['Space & Satellites'])
        self.assertIn('BRK-B', self.sectors['Traditional Finance'])
        self.assertNotIn('BRK.B', self.symbols)

    def test_identity_changes_consistent_where_issuer_overlaps(self):
        expected = {'QFIN': 'Qfin Holdings, Inc.', 'MSTR': 'Strategy Inc.', 'MARA': 'MARA Holdings, Inc.', 'CIFR': 'Cipher Digital Inc.', 'MKSI': 'MKS Inc.', 'JKS': 'Jinko Holdings Limited', 'NXT': 'Nextpower Inc.', 'MOD': 'Modexus Solutions', 'XOM': 'ExxonMobil Holdings Corporation', 'TTE': 'TotalEnergies'}
        for sector, rows in self.rows:
            for ticker, name in rows:
                if ticker in expected:
                    with self.subTest(sector=sector, ticker=ticker):
                        self.assertEqual(name, expected[ticker])

    def test_only_literal_basket_changes_not_updater_algorithms(self):
        source = (ROOT / 'scripts/update_sectors.py').read_text()
        self.assertIn('db.delete_stale_sector_holdings(sector_id, sc.get("active_tickers", []))', source)
        self.assertIn('db.upsert_bulk("sector_holdings", sc["stock_rows"], "sector_id,ticker")', source)
        self.assertIn('db.insert_ignore("sector_snapshots"', source)


if __name__ == '__main__':
    unittest.main()
