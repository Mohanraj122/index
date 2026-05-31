import pandas as pd
import numpy as np

def identify_sr_levels(df, lookback=15, proximity_pct=0.015):
    """
    Identifies Support and Resistance levels using a vectorized rolling window approach.
    df: DataFrame containing Nifty/Sensex daily data ('High', 'Low', 'Close')
    lookback: Number of candles to check on either side of the pivot
    proximity_pct: Group levels within proximity threshold to avoid clutter
    """
    if len(df) < 2 * lookback + 1:
        return []
        
    window_size = 2 * lookback + 1
    
    # 1. Rolling Min/Max for Swing Lows/Highs
    rolling_min = df['Low'].rolling(window=window_size, center=True).min()
    rolling_max = df['High'].rolling(window=window_size, center=True).max()
    
    levels = []
    
    # Identify indices where the low is equal to the rolling minimum (support pivot)
    min_mask = (df['Low'] == rolling_min)
    min_indices = df.index[min_mask]
    
    # Identify indices where the high is equal to the rolling maximum (resistance pivot)
    max_mask = (df['High'] == rolling_max)
    max_indices = df.index[max_mask]
    
    for idx in min_indices:
        price = df.loc[idx, 'Low']
        levels.append({
            'price': float(price),
            'type': 'Support',
            'date': str(idx.date()) if hasattr(idx, 'date') else str(idx)
        })
        
    for idx in max_indices:
        price = df.loc[idx, 'High']
        levels.append({
            'price': float(price),
            'type': 'Resistance',
            'date': str(idx.date()) if hasattr(idx, 'date') else str(idx)
        })
        
    if not levels:
        return []

    # 2. Group/Merge levels that are close to each other
    sorted_levels = sorted(levels, key=lambda x: x['price'])
    
    merged_groups = []
    for lvl in sorted_levels:
        if not merged_groups:
            merged_groups.append([lvl])
        else:
            last_group = merged_groups[-1]
            group_avg = np.mean([x['price'] for x in last_group])
            # If current price is within proximity_pct of the group average, add to it
            if (lvl['price'] - group_avg) / group_avg <= proximity_pct:
                last_group.append(lvl)
            else:
                merged_groups.append([lvl])
                
    # 3. Form final levels with Type, Strength, and Touches Count
    final_levels = []
    for group in merged_groups:
        avg_price = float(np.mean([x['price'] for x in group]))
        
        types = [x['type'] for x in group]
        if 'Support' in types and 'Resistance' in types:
            lvl_type = 'Mixed'
        else:
            lvl_type = types[0]
            
        dates = [x['date'] for x in group]
        
        # Calculate historical strength (how many times price has touched/approached this level)
        # We look at how many times daily highs/lows come within proximity_pct of this level
        touches = 0
        for i in range(len(df)):
            high = df['High'].iloc[i]
            low = df['Low'].iloc[i]
            # Level is touched if it is inside the bar or within proximity_pct of the bar bounds
            if (low * (1 - proximity_pct * 0.5)) <= avg_price <= (high * (1 + proximity_pct * 0.5)):
                touches += 1
                
        final_levels.append({
            'price': round(avg_price, 2),
            'type': lvl_type,
            'strength': touches,
            'formed_dates': dates
        })
        
    return final_levels

def calculate_volume_profile(df, bins=40):
    """
    Calculates Volume Profile (total volume traded at specific price ranges).
    """
    if len(df) == 0:
        return []
        
    min_price = float(df['Low'].min())
    max_price = float(df['High'].max())
    
    if max_price == min_price:
        return []
        
    bin_edges = np.linspace(min_price, max_price, bins + 1)
    bin_volumes = np.zeros(bins)
    
    # Distribute volume of each day to the bins it spanned
    for i in range(len(df)):
        low = df['Low'].iloc[i]
        high = df['High'].iloc[i]
        vol = df['Volume'].iloc[i]
        
        if pd.isna(vol) or vol <= 0:
            continue
            
        # Find which bins overlap with the candle range [low, high]
        overlap_bins = []
        for b in range(bins):
            b_low = bin_edges[b]
            b_high = bin_edges[b+1]
            # Overlap check
            if max(low, b_low) <= min(high, b_high):
                overlap_bins.append(b)
                
        if overlap_bins:
            vol_per_bin = vol / len(overlap_bins)
            for b in overlap_bins:
                bin_volumes[b] += vol_per_bin
                
    profile = []
    for b in range(bins):
        profile.append({
            'price_low': round(float(bin_edges[b]), 2),
            'price_high': round(float(bin_edges[b+1]), 2),
            'price_mid': round(float((bin_edges[b] + bin_edges[b+1]) / 2), 2),
            'volume': int(bin_volumes[b])
        })
        
    return profile
