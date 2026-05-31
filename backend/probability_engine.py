import pandas as pd
import numpy as np
import math
import datetime

def norm_cdf(x):
    """
    Cumulative distribution function of standard normal distribution using math.erf.
    Ensures zero external dependency (no need for scipy).
    """
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))

def get_next_expiry_dates(base_date, symbol):
    """
    Calculates the next weekly and monthly expiry dates relative to the base_date.
    For Nifty 50 (^NSEI) and standard Indian equities: Weekly options expire on Thursdays.
    Monthly options expire on the last Thursday of the month.
    For Bank Nifty (^NSEBANK): Weekly options expire on Wednesdays.
    Monthly options expire on the last Thursday of the month.
    For Sensex 30 (^BSESN): Weekly options expire on Fridays.
    Monthly options expire on the last Friday of the month.
    """
    is_sensex = "^BSESN" in symbol
    is_banknifty = "^NSEBANK" in symbol
    
    weekly_weekday = 2 if is_banknifty else (4 if is_sensex else 3) # 2 is Wednesday, 3 is Thursday, 4 is Friday
    monthly_weekday = 4 if is_sensex else 3 # 4 is Friday, 3 is Thursday
    
    # 1. Next Weekly Expiry
    days_ahead = weekly_weekday - base_date.weekday()
    if days_ahead <= 0:
        days_ahead += 7
    next_weekly = base_date + datetime.timedelta(days=days_ahead)
    
    # 2. Next Monthly Expiry (Last expiry weekday of the current or next month)
    next_monthly = get_last_expiry_day_of_month(base_date.year, base_date.month, monthly_weekday)
    if next_monthly <= base_date:
        next_month = base_date.month + 1
        year = base_date.year
        if next_month > 12:
            next_month = 1
            year += 1
        next_monthly = get_last_expiry_day_of_month(year, next_month, monthly_weekday)
        
    return next_weekly, next_monthly

def get_last_expiry_day_of_month(year, month, weekday):
    """
    Helper to find the last specific weekday (e.g. Thursday) of a given month/year.
    """
    # Start at the last day of the month and search backwards
    if month == 12:
        last_day = datetime.date(year, 12, 31)
    else:
        last_day = datetime.date(year, month + 1, 1) - datetime.timedelta(days=1)
        
    while last_day.weekday() != weekday:
        last_day -= datetime.timedelta(days=1)
    return last_day

def count_trading_days(start_date, end_date):
    """
    Counts trading days (excluding weekends) between start_date and end_date.
    """
    days = 0
    curr = start_date
    while curr < end_date:
        curr += datetime.timedelta(days=1)
        if curr.weekday() < 5: # Monday to Friday
            days += 1
    return max(1, days)

def calculate_expiry_probabilities(current_price, target_price, volatility_daily, trading_days):
    """
    Calculates:
    1. Probability of closing above/below target price at expiry.
    2. Probability of touching target price at least once before expiry.
    """
    if trading_days <= 0 or volatility_daily <= 0:
        return 0.0, 0.0
        
    # Volatility over the remaining time
    vol_t = volatility_daily * math.sqrt(trading_days)
    
    # Calculate d2 (probability index distance)
    # Under risk-neutral distribution with 0 drift: log(S_T/S_0) ~ N(-0.5*sigma^2*t, sigma^2*t)
    log_return_needed = math.log(target_price / current_price)
    mean_return = -0.5 * (volatility_daily ** 2) * trading_days
    
    z_score = (log_return_needed - mean_return) / vol_t
    
    if target_price >= current_price:
        # Target is above current price: we want probability of closing ABOVE target
        close_prob = 1.0 - norm_cdf(z_score)
        # Touch probability is roughly 2x the close probability (capped at 100%)
        touch_prob = min(1.0, 2.0 * close_prob)
    else:
        # Target is below current price: we want probability of closing BELOW target
        close_prob = norm_cdf(z_score)
        touch_prob = min(1.0, 2.0 * close_prob)
        
    return round(close_prob * 100, 1), round(touch_prob * 100, 1)

def calculate_touch_probabilities(df, levels, holding_period=10, proximity_pct=0.015, target_pct=0.015, symbol="^NSEI"):
    """
    Calculates the probabilities of price moving up or down after touching support and resistance levels,
    along with expiry reaching probabilities.
    """
    results = []
    n_bars = len(df)
    
    # Calculate historical daily volatility over the last 30 bars
    df_copy = df.copy()
    df_copy['Returns'] = df_copy['Close'].pct_change()
    volatility_daily = float(df_copy['Returns'].tail(30).std())
    if pd.isna(volatility_daily) or volatility_daily <= 0:
        volatility_daily = 0.01 # Fallback to 1% daily vol
        
    current_price = float(df['Close'].iloc[-1])
    current_date = df.index[-1].date() if hasattr(df.index[-1], 'date') else datetime.date.today()
    
    # Get expiry targets
    weekly_expiry, monthly_expiry = get_next_expiry_dates(current_date, symbol)
    weekly_days = count_trading_days(current_date, weekly_expiry)
    monthly_days = count_trading_days(current_date, monthly_expiry)
    
    for lvl in levels:
        price = lvl['price']
        lvl_type = lvl['type']
        
        # Expiry touch probabilities
        w_close_p, w_touch_p = calculate_expiry_probabilities(current_price, price, volatility_daily, weekly_days)
        m_close_p, m_touch_p = calculate_expiry_probabilities(current_price, price, volatility_daily, monthly_days)
        
        # Track touches
        touches = []
        in_zone = False
        
        for i in range(1, n_bars - holding_period):
            close = df['Close'].iloc[i]
            high = df['High'].iloc[i]
            low = df['Low'].iloc[i]
            
            zone_low = price * (1 - proximity_pct)
            zone_high = price * (1 + proximity_pct)
            
            touched = (low <= zone_high) and (high >= zone_low)
            
            if touched:
                if not in_zone:
                    touches.append(i)
                    in_zone = True
            else:
                in_zone = False
                
        if not touches:
            results.append({
                'price': price,
                'type': lvl_type,
                'total_touches': 0,
                'up_prob': 0.0,
                'down_prob': 0.0,
                'sideway_prob': 0.0,
                'avg_up_move_pct': 0.0,
                'avg_down_move_pct': 0.0,
                'avg_up_move_pts': 0.0,
                'avg_down_move_pts': 0.0,
                'weekly_touch_prob': w_touch_p,
                'monthly_touch_prob': m_touch_p
            })
            continue
            
        up_counts = 0
        down_counts = 0
        sideway_counts = 0
        up_moves = []
        down_moves = []
        
        for t in touches:
            entry_close = df['Close'].iloc[t]
            
            future_subdf = df.iloc[t+1 : t+1+holding_period]
            if future_subdf.empty:
                continue
                
            max_high = float(future_subdf['High'].max())
            min_low = float(future_subdf['Low'].min())
            
            pct_change_high = (max_high - entry_close) / entry_close
            pct_change_low = (entry_close - min_low) / entry_close
            
            up_moves.append(pct_change_high)
            down_moves.append(pct_change_low)
            
            # Target and stop thresholds based on target_pct
            up_target = entry_close * (1 + target_pct)
            down_target = entry_close * (1 - target_pct)
            
            # Determine outcome path-dependently
            outcome = 'sideways'
            for idx in range(len(future_subdf)):
                bar_high = future_subdf['High'].iloc[idx]
                bar_low = future_subdf['Low'].iloc[idx]
                
                hit_up = bar_high >= up_target
                hit_down = bar_low <= down_target
                
                if hit_up and hit_down:
                    # Both hit in same candle, determine by level type bias
                    if lvl_type == 'Support' or (lvl_type == 'Mixed' and entry_close >= price):
                        outcome = 'up'
                    else:
                        outcome = 'down'
                    break
                elif hit_up:
                    outcome = 'up'
                    break
                elif hit_down:
                    outcome = 'down'
                    break
                    
            if outcome == 'up':
                up_counts += 1
            elif outcome == 'down':
                down_counts += 1
            else:
                sideway_counts += 1
                        
        total_valid = len(touches)
        if total_valid > 0:
            up_prob = (up_counts / total_valid) * 100
            down_prob = (down_counts / total_valid) * 100
            sideway_prob = (sideway_counts / total_valid) * 100
        else:
            up_prob = 0.0
            down_prob = 0.0
            sideway_prob = 0.0
        
        avg_up_pct = float(np.mean(up_moves)) if up_moves else 0.0
        avg_down_pct = float(np.mean(down_moves)) if down_moves else 0.0
        
        results.append({
            'price': price,
            'type': lvl_type,
            'total_touches': total_valid,
            'up_prob': round(up_prob, 1),
            'down_prob': round(down_prob, 1),
            'sideway_prob': round(sideway_prob, 1),
            'avg_up_move_pct': round(avg_up_pct * 100, 2),
            'avg_down_move_pct': round(avg_down_pct * 100, 2),
            'avg_up_move_pts': round(price * avg_up_pct, 2),
            'avg_down_move_pts': round(price * avg_down_pct, 2),
            'weekly_touch_prob': w_touch_p,
            'monthly_touch_prob': m_touch_p
        })
        
    return results

def calculate_custom_level_probability(df, custom_price, holding_period=10, proximity_pct=0.015, target_pct=0.015, symbol="^NSEI"):
    """
    Calculates up/down probability and expiry probabilities for a custom price level.
    """
    current_price = float(df['Close'].iloc[-1])
    inferred_type = 'Support' if current_price >= custom_price else 'Resistance'
    
    dummy_level = [{
        'price': custom_price,
        'type': inferred_type,
        'strength': 0,
        'formed_dates': []
    }]
    
    probs = calculate_touch_probabilities(df, dummy_level, holding_period, proximity_pct, target_pct, symbol)
    return probs[0]
