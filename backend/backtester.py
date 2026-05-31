import pandas as pd
import numpy as np

def run_backtest(df, levels, strategy='bounce', tp_pct=0.03, sl_pct=0.015, holding_period=10, proximity_pct=0.015, initial_capital=100000):
    """
    Simulates a trading strategy based on S/R levels.
    strategy: 'bounce' or 'breakout'
    tp_pct: Take Profit percentage (e.g., 0.03 = 3%)
    sl_pct: Stop Loss percentage (e.g., 0.015 = 1.5%)
    """
    trades = []
    capital = initial_capital
    position = None # None, 'LONG', 'SHORT'
    entry_price = 0
    entry_date = None
    entry_index = 0
    
    # Store equity curve
    equity_curve = []
    
    # To quickly check proximity, extract level prices
    support_prices = [l['price'] for l in levels if l['type'] in ['Support', 'Mixed']]
    resistance_prices = [l['price'] for l in levels if l['type'] in ['Resistance', 'Mixed']]
    
    for i in range(1, len(df)):
        current_date = df.index[i]
        current_close = df['Close'].iloc[i]
        current_high = df['High'].iloc[i]
        current_low = df['Low'].iloc[i]
        
        # 1. Manage active position
        if position is not None:
            # Check Stop Loss / Take Profit
            pnl_pct = 0
            exited = False
            exit_reason = ""
            
            if position == 'LONG':
                # Did we hit SL?
                sl_price = entry_price * (1 - sl_pct)
                tp_price = entry_price * (1 + tp_pct)
                
                if current_low <= sl_price:
                    # SL hit
                    exit_price = sl_price
                    pnl_pct = -sl_pct
                    exited = True
                    exit_reason = "Stop Loss"
                elif current_high >= tp_price:
                    # TP hit
                    exit_price = tp_price
                    pnl_pct = tp_pct
                    exited = True
                    exit_reason = "Take Profit"
                elif (i - entry_index) >= holding_period:
                    # Holding period expired
                    exit_price = current_close
                    pnl_pct = (exit_price - entry_price) / entry_price
                    exited = True
                    exit_reason = "Time Exit"
                    
            elif position == 'SHORT':
                sl_price = entry_price * (1 + sl_pct)
                tp_price = entry_price * (1 - tp_pct)
                
                if current_high >= sl_price:
                    exit_price = sl_price
                    pnl_pct = -sl_pct
                    exited = True
                    exit_reason = "Stop Loss"
                elif current_low <= tp_price:
                    exit_price = tp_price
                    pnl_pct = tp_pct
                    exited = True
                    exit_reason = "Take Profit"
                elif (i - entry_index) >= holding_period:
                    exit_price = current_close
                    pnl_pct = (entry_price - exit_price) / entry_price
                    exited = True
                    exit_reason = "Time Exit"
            
            if exited:
                trade_capital_diff = capital * pnl_pct
                capital += trade_capital_diff
                
                trades.append({
                    'type': position,
                    'entry_date': str(entry_date.date()) if hasattr(entry_date, 'date') else str(entry_date),
                    'entry_price': round(float(entry_price), 2),
                    'exit_date': str(current_date.date()) if hasattr(current_date, 'date') else str(current_date),
                    'exit_price': round(float(exit_price), 2),
                    'pnl_pct': round(pnl_pct * 100, 2),
                    'pnl_val': round(trade_capital_diff, 2),
                    'exit_reason': exit_reason,
                    'duration_days': i - entry_index
                })
                position = None
                
        # 2. Entry Logic (Only if not in a position)
        if position is None:
            # Check Support touches
            is_near_support = False
            support_price = 0
            for sp in support_prices:
                if (current_low <= sp * (1 + proximity_pct)) and (current_close >= sp * (1 - 0.005)):
                    is_near_support = True
                    support_price = sp
                    break
                    
            # Check Resistance touches
            is_near_resistance = False
            resistance_price = 0
            for rp in resistance_prices:
                if (current_high >= rp * (1 - proximity_pct)) and (current_close <= rp * (1 + 0.005)):
                    is_near_resistance = True
                    resistance_price = rp
                    break
            
            if strategy == 'bounce':
                # Bounce Strategy:
                # Long at Support when close is above support (bounce confirmation)
                if is_near_support and current_close > support_price:
                    position = 'LONG'
                    entry_price = current_close
                    entry_date = current_date
                    entry_index = i
                # Short at Resistance when close is below resistance (reversal confirmation)
                elif is_near_resistance and current_close < resistance_price:
                    position = 'SHORT'
                    entry_price = current_close
                    entry_date = current_date
                    entry_index = i
                    
            elif strategy == 'breakout':
                # Breakout Strategy:
                # Long when price closes ABOVE resistance
                is_breaking_resistance = False
                for rp in resistance_prices:
                    if df['Close'].iloc[i-1] <= rp and current_close > rp * (1 + 0.002):
                        is_breaking_resistance = True
                        break
                        
                # Short when price closes BELOW support
                is_breaking_support = False
                for sp in support_prices:
                    if df['Close'].iloc[i-1] >= sp and current_close < sp * (1 - 0.002):
                        is_breaking_support = True
                        break
                        
                if is_breaking_resistance:
                    position = 'LONG'
                    entry_price = current_close
                    entry_date = current_date
                    entry_index = i
                elif is_breaking_support:
                    position = 'SHORT'
                    entry_price = current_close
                    entry_date = current_date
                    entry_index = i
                    
        equity_curve.append({
            'date': str(current_date.date()) if hasattr(current_date, 'date') else str(current_date),
            'equity': round(float(capital), 2)
        })
        
    # Calculate performance metrics
    total_trades = len(trades)
    winning_trades = [t for t in trades if t['pnl_pct'] > 0]
    win_rate = (len(winning_trades) / total_trades * 100) if total_trades > 0 else 0.0
    
    total_return_pct = ((capital - initial_capital) / initial_capital) * 100
    
    # Calculate Max Drawdown
    equity_values = [e['equity'] for e in equity_curve]
    max_drawdown = 0.0
    if equity_values:
        peak = equity_values[0]
        for val in equity_values:
            if val > peak:
                peak = val
            drawdown = (peak - val) / peak * 100
            if drawdown > max_drawdown:
                max_drawdown = drawdown
                
    return {
        'trades': trades,
        'equity_curve': equity_curve,
        'metrics': {
            'total_trades': total_trades,
            'winning_trades': len(winning_trades),
            'losing_trades': total_trades - len(winning_trades),
            'win_rate': round(win_rate, 2),
            'final_equity': round(capital, 2),
            'total_return_pct': round(total_return_pct, 2),
            'max_drawdown_pct': round(max_drawdown, 2),
            'net_profit': round(capital - initial_capital, 2)
        }
    }
