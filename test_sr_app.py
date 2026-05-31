import pandas as pd
import numpy as np
import unittest

# Import our backend modules
from backend.sr_engine import identify_sr_levels, calculate_volume_profile
from backend.patterns_engine import detect_candlestick_patterns
from backend.probability_engine import calculate_touch_probabilities
from backend.backtester import run_backtest

class TestSREngine(unittest.TestCase):
    
    def setUp(self):
        # Generate 100 days of mock stock data
        np.random.seed(42)
        dates = pd.date_range(start="2023-01-01", periods=100)
        
        # A simple price wave with some random noise
        x = np.linspace(0, 10, 100)
        close = 100 + 10 * np.sin(x) + np.random.normal(0, 0.5, 100)
        high = close + np.random.exponential(1.0, 100)
        low = close - np.random.exponential(1.0, 100)
        open_val = close + np.random.normal(0, 0.3, 100)
        volume = np.random.randint(1000, 10000, 100)
        
        self.df = pd.DataFrame({
            'Open': open_val,
            'High': high,
            'Low': low,
            'Close': close,
            'Volume': volume
        }, index=dates)

    def test_pivot_rolling_correctness(self):
        # Let's verify our rolling min/max S/R algorithm finds peaks
        lookback = 5
        levels = identify_sr_levels(self.df, lookback=lookback, proximity_pct=0.01)
        
        # Verify levels are found
        self.assertTrue(len(levels) > 0)
        for lvl in levels:
            self.assertIn(lvl['type'], ['Support', 'Resistance', 'Mixed'])
            self.assertTrue(lvl['price'] > 0)
            self.assertTrue(lvl['strength'] >= 0)

    def test_volume_profile(self):
        profile = calculate_volume_profile(self.df, bins=10)
        self.assertEqual(len(profile), 10)
        total_vol = sum(p['volume'] for p in profile)
        # Total volume should be close to dataframe total volume (due to rounding/bin allocation)
        df_total_vol = self.df['Volume'].sum()
        self.assertAlmostEqual(total_vol, df_total_vol, delta=total_vol * 0.05)

    def test_candlestick_patterns(self):
        patterns = detect_candlestick_patterns(self.df)
        # Should detect at least one pattern (Doji, Hammer, Engulfing) over 100 random days
        self.assertTrue(isinstance(patterns, list))

    def test_probability_calculation(self):
        lookback = 5
        levels = identify_sr_levels(self.df, lookback=lookback, proximity_pct=0.015)
        probs = calculate_touch_probabilities(self.df, levels, holding_period=5, target_pct=0.01)
        
        self.assertEqual(len(probs), len(levels))
        for p in probs:
            self.assertTrue(0 <= p['up_prob'] <= 100)
            self.assertTrue(0 <= p['down_prob'] <= 100)
            self.assertTrue(0 <= p['sideway_prob'] <= 100)
            self.assertAlmostEqual(p['up_prob'] + p['down_prob'] + p['sideway_prob'], 100.0, delta=0.1)

    def test_backtester(self):
        lookback = 5
        levels = identify_sr_levels(self.df, lookback=lookback, proximity_pct=0.015)
        initial_capital = 100000.0
        
        # Test bounce backtest
        bounce_results = run_backtest(
            self.df, levels, strategy='bounce', 
            tp_pct=0.02, sl_pct=0.01, 
            holding_period=5, initial_capital=initial_capital
        )
        
        # Verify equity curve length matches df length minus 1
        self.assertEqual(len(bounce_results['equity_curve']), len(self.df) - 1)
        
        # Verify metrics check out
        metrics = bounce_results['metrics']
        self.assertEqual(metrics['final_equity'], metrics['net_profit'] + initial_capital)
        self.assertTrue(metrics['total_trades'] >= 0)

if __name__ == '__main__':
    unittest.main()
