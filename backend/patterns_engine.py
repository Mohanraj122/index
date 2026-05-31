import pandas as pd
import numpy as np

def get_timestamp(idx):
    if hasattr(idx, 'timestamp'):
        try:
            return int(idx.timestamp())
        except Exception:
            pass
    return int(pd.Timestamp(idx).timestamp())

def detect_candlestick_patterns(df):
    """
    Scans historical data for candlestick patterns.
    Returns a list of dicts with detected patterns.
    """
    patterns = []
    if len(df) < 2:
        return []
        
    for i in range(1, len(df)):
        open_curr = df['Open'].iloc[i]
        high_curr = df['High'].iloc[i]
        low_curr = df['Low'].iloc[i]
        close_curr = df['Close'].iloc[i]
        
        open_prev = df['Open'].iloc[i-1]
        close_prev = df['Close'].iloc[i-1]
        
        # Helper metrics
        body_curr = abs(close_curr - open_curr)
        range_curr = high_curr - low_curr
        if range_curr == 0:
            range_curr = 0.0001
            
        body_prev = abs(close_prev - open_prev)
        
        # 1. DOJI
        is_doji = body_curr <= (range_curr * 0.1)
        if is_doji:
            patterns.append({
                'date': get_timestamp(df.index[i]),
                'index': i,
                'price': float(close_curr),
                'type': 'Doji',
                'description': 'Market indecision',
                'signal': 'Neutral'
            })
            continue
            
        # 2. HAMMER or HANGING MAN
        lower_shadow = min(open_curr, close_curr) - low_curr
        upper_shadow = high_curr - max(open_curr, close_curr)
        
        is_hammer = (lower_shadow >= 2 * body_curr) and (upper_shadow <= body_curr * 0.5) and (body_curr > range_curr * 0.05)
        if is_hammer:
            is_bullish = True
            if i >= 5:
                is_bullish = close_curr < df['Close'].iloc[i-5]
                
            patterns.append({
                'date': get_timestamp(df.index[i]),
                'index': i,
                'price': float(close_curr),
                'type': 'Hammer' if is_bullish else 'Hanging Man',
                'description': 'Long lower shadow indicating price rejection at lows',
                'signal': 'Bullish' if is_bullish else 'Bearish'
            })
            continue
            
        # 3. SHOOTING STAR
        is_shooting_star = (upper_shadow >= 2 * body_curr) and (lower_shadow <= body_curr * 0.5) and (body_curr > range_curr * 0.05)
        if is_shooting_star:
            patterns.append({
                'date': get_timestamp(df.index[i]),
                'index': i,
                'price': float(close_curr),
                'type': 'Shooting Star',
                'description': 'Long upper shadow indicating price rejection at highs',
                'signal': 'Bearish'
            })
            continue
            
        # 4. BULLISH/BEARISH ENGULFING
        is_prev_red = close_prev < open_prev
        is_prev_green = close_prev > open_prev
        is_curr_green = close_curr > open_curr
        is_curr_red = close_curr < open_curr
        
        # Bullish Engulfing: Green engulfs red
        if is_prev_red and is_curr_green and (open_curr <= close_prev) and (close_curr >= open_prev) and (body_curr > body_prev):
            patterns.append({
                'date': get_timestamp(df.index[i]),
                'index': i,
                'price': float(close_curr),
                'type': 'Bullish Engulfing',
                'description': 'Green candle body completely engulfs previous red candle body',
                'signal': 'Bullish'
            })
            continue
            
        # Bearish Engulfing: Red engulfs green
        if is_prev_green and is_curr_red and (open_curr >= close_prev) and (close_curr <= open_prev) and (body_curr > body_prev):
            patterns.append({
                'date': get_timestamp(df.index[i]),
                'index': i,
                'price': float(close_curr),
                'type': 'Bearish Engulfing',
                'description': 'Red candle body completely engulfs previous green candle body',
                'signal': 'Bearish'
            })
            continue
            
    return patterns
