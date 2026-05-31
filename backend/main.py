from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import yfinance as yf
import pandas as pd
import numpy as np
import os
import time
from typing import Optional

# Simple in-memory cache for yfinance data
# Format: {(ticker, period, interval): (expiry_timestamp, dataframe)}
DATA_CACHE = {}
CACHE_DURATION = 10  # 10 seconds for real-time data updates

# Import engines
from backend.sr_engine import identify_sr_levels, calculate_volume_profile
from backend.patterns_engine import detect_candlestick_patterns
from backend.probability_engine import (
    calculate_touch_probabilities,
    calculate_custom_level_probability,
    get_next_expiry_dates,
    count_trading_days,
    calculate_expiry_probabilities
)
from concurrent.futures import ThreadPoolExecutor
import datetime
from backend.backtester import run_backtest

app = FastAPI(title="S/R Levels Analyzer & Backtester API")

# Enable CORS for frontend integration
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Popular indices and tickers to suggest
POPULAR_TICKERS = [
    {"symbol": "^NSEI", "name": "Nifty 50 (India)", "type": "Index"},
    {"symbol": "^BSESN", "name": "Sensex 30 (India)", "type": "Index"},
    {"symbol": "RELIANCE.NS", "name": "Reliance Industries", "type": "Stock (NSE)"},
    {"symbol": "TCS.NS", "name": "Tata Consultancy Services", "type": "Stock (NSE)"},
    {"symbol": "INFY.NS", "name": "Infosys Ltd", "type": "Stock (NSE)"},
    {"symbol": "HDFCBANK.NS", "name": "HDFC Bank", "type": "Stock (NSE)"},
    {"symbol": "ICICIBANK.NS", "name": "ICICI Bank", "type": "Stock (NSE)"},
    {"symbol": "AAPL", "name": "Apple Inc. (US)", "type": "Stock (NASDAQ)"},
    {"symbol": "MSFT", "name": "Microsoft Corp. (US)", "type": "Stock (NASDAQ)"},
    {"symbol": "TSLA", "name": "Tesla Inc. (US)", "type": "Stock (NASDAQ)"},
]

def fetch_data(ticker: str, period: str = "1y", interval: str = "1d"):
    """
    Fetches historical stock/index data using yfinance with caching.
    Supports virtual '4h' interval by fetching '1h' data and resampling it.
    """
    cache_key = (ticker, period, interval)
    now = time.time()
    
    if cache_key in DATA_CACHE:
        expiry, cached_df = DATA_CACHE[cache_key]
        if now < expiry:
            print(f"[CACHE HIT] Returning cached data for {ticker} ({period}, {interval})")
            return cached_df.copy()
            
    try:
        t = yf.Ticker(ticker)
        
        # yfinance doesn't support 4h directly; we fetch 1h and resample
        fetch_interval = "1h" if interval == "4h" else interval
        
        df = t.history(period=period, interval=fetch_interval)
        if df.empty:
            raise ValueError(f"No data returned for ticker {ticker}.")
            
        # Make index a timezone-naive datetime or date
        df.index = pd.to_datetime(df.index).tz_localize(None)
        
        # Perform 4h resampling if requested
        if interval == "4h":
            df = df.resample('4h', origin='start').agg({
                'Open': 'first',
                'High': 'max',
                'Low': 'min',
                'Close': 'last',
                'Volume': 'sum'
            }).dropna()
            
        # Cache the dataframe
        DATA_CACHE[cache_key] = (now + CACHE_DURATION, df)
        print(f"[CACHE MISS] Cached new data for {ticker} ({period}, {interval})")
        return df.copy()
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Error fetching data for {ticker}: {str(e)}")

@app.get("/api/tickers")
def get_tickers():
    return POPULAR_TICKERS

@app.get("/api/analyze")
def analyze(
    ticker: str,
    period: str = "1y",
    interval: str = "1d",
    lookback: int = 15,
    proximity_pct: float = 0.015
):
    df = fetch_data(ticker, period, interval)
    
    # Identify S/R Levels
    levels = identify_sr_levels(df, lookback, proximity_pct)
    
    # Calculate Volume Profile
    volume_profile = calculate_volume_profile(df, bins=40)
    
    # Detect Candlestick Patterns
    patterns = detect_candlestick_patterns(df)
    
    # Prepare candlestick chart data
    chart_data = []
    for idx, row in df.iterrows():
        # Using Unix timestamp (seconds) for universal sub-daily / daily compatibility
        ts = int(idx.timestamp()) if hasattr(idx, 'timestamp') else int(pd.Timestamp(idx).timestamp())
        chart_data.append({
            "time": ts,
            "open": round(float(row["Open"]), 2),
            "high": round(float(row["High"]), 2),
            "low": round(float(row["Low"]), 2),
            "close": round(float(row["Close"]), 2),
            "volume": int(row["Volume"]) if not pd.isna(row["Volume"]) else 0
        })
        
    return {
        "ticker": ticker,
        "levels": levels,
        "patterns": patterns,
        "volume_profile": volume_profile,
        "chart_data": chart_data
    }

@app.get("/api/probability")
def get_probability(
    ticker: str,
    period: str = "1y",
    interval: str = "1d",
    lookback: int = 15,
    proximity_pct: float = 0.015,
    holding_period: int = 10,
    target_pct: float = 0.015,
    custom_level: Optional[float] = None
):
    df = fetch_data(ticker, period, interval)
    
    current_date = df.index[-1].date() if hasattr(df.index[-1], 'date') else datetime.date.today()
    weekly_expiry, monthly_expiry = get_next_expiry_dates(current_date, symbol=ticker)
    weekly_days = count_trading_days(current_date, weekly_expiry)
    monthly_days = count_trading_days(current_date, monthly_expiry)
    
    if custom_level is not None:
        custom_result = calculate_custom_level_probability(
            df, custom_level, holding_period, proximity_pct, target_pct, symbol=ticker
        )
        custom_result["weekly_expiry"] = str(weekly_expiry)
        custom_result["monthly_expiry"] = str(monthly_expiry)
        return {"custom_level_stat": custom_result}
        
    # Standard S/R probabilities
    levels = identify_sr_levels(df, lookback, proximity_pct)
    probabilities = calculate_touch_probabilities(
        df, levels, holding_period, proximity_pct, target_pct, symbol=ticker
    )
    
    # Calculate historical daily volatility over the last 30 bars
    df_copy = df.copy()
    df_copy['Returns'] = df_copy['Close'].pct_change()
    volatility_daily = float(df_copy['Returns'].tail(30).std())
    if pd.isna(volatility_daily) or volatility_daily <= 0:
        volatility_daily = 0.015
        
    # Aggregate general statistics for Index Bounce/Breakout
    support_lvls = [p for p in probabilities if p['type'] == 'Support']
    resistance_lvls = [p for p in probabilities if p['type'] == 'Resistance']
    
    avg_support_bounce_prob = np.mean([p['up_prob'] for p in support_lvls]) if support_lvls else 0.0
    avg_resistance_reversal_prob = np.mean([p['down_prob'] for p in resistance_lvls]) if resistance_lvls else 0.0
    avg_sideway_prob = np.mean([p['sideway_prob'] for p in probabilities]) if probabilities else 0.0
    
    # Calculate overall average moves
    avg_up_move_pct = np.mean([p['avg_up_move_pct'] for p in probabilities]) if probabilities else 0.0
    avg_down_move_pct = np.mean([p['avg_down_move_pct'] for p in probabilities]) if probabilities else 0.0
    
    return {
        "ticker": ticker,
        "weekly_expiry": str(weekly_expiry),
        "monthly_expiry": str(monthly_expiry),
        "weekly_days": weekly_days,
        "monthly_days": monthly_days,
        "levels_probabilities": probabilities,
        "summary": {
            "avg_support_bounce_prob": round(float(avg_support_bounce_prob), 1),
            "avg_resistance_reversal_prob": round(float(avg_resistance_reversal_prob), 1),
            "avg_sideway_prob": round(float(avg_sideway_prob), 1),
            "avg_up_move_pct": round(float(avg_up_move_pct), 2),
            "avg_down_move_pct": round(float(avg_down_move_pct), 2),
            "volatility_daily": round(float(volatility_daily), 5)
        }
    }

@app.get("/api/backtest")
def backtest(
    ticker: str,
    period: str = "1y",
    interval: str = "1d",
    lookback: int = 15,
    proximity_pct: float = 0.015,
    strategy: str = "bounce",
    tp_pct: float = 0.03,
    sl_pct: float = 0.015,
    holding_period: int = 10,
    initial_capital: float = 100000.0
):
    df = fetch_data(ticker, period, interval)
    levels = identify_sr_levels(df, lookback, proximity_pct)
    
    results = run_backtest(
        df, levels, strategy, tp_pct, sl_pct, holding_period, proximity_pct, initial_capital
    )
    return results

CONSTITUENTS_MAP = {
    "^NSEI": [
        {"symbol": "RELIANCE.NS", "name": "Reliance Industries", "weight": "9.2%"},
        {"symbol": "HDFCBANK.NS", "name": "HDFC Bank", "weight": "8.8%"},
        {"symbol": "ICICIBANK.NS", "name": "ICICI Bank", "weight": "7.5%"},
        {"symbol": "INFY.NS", "name": "Infosys", "weight": "5.8%"},
        {"symbol": "TCS.NS", "name": "TCS", "weight": "4.2%"},
        {"symbol": "ITC.NS", "name": "ITC", "weight": "4.1%"},
        {"symbol": "LT.NS", "name": "Larsen & Toubro", "weight": "3.9%"},
        {"symbol": "SBIN.NS", "name": "State Bank of India", "weight": "3.4%"},
        {"symbol": "BHARTARTL.NS", "name": "Bharti Airtel", "weight": "3.2%"},
        {"symbol": "HINDUNILVR.NS", "name": "Hindustan Unilever", "weight": "2.8%"},
    ],
    "^NSEBANK": [
        {"symbol": "HDFCBANK.NS", "name": "HDFC Bank", "weight": "29.1%"},
        {"symbol": "ICICIBANK.NS", "name": "ICICI Bank", "weight": "23.2%"},
        {"symbol": "SBIN.NS", "name": "SBI", "weight": "10.5%"},
        {"symbol": "AXISBANK.NS", "name": "Axis Bank", "weight": "9.8%"},
        {"symbol": "KOTAKBANK.NS", "name": "Kotak Mahindra Bank", "weight": "8.7%"},
        {"symbol": "INDUSINDBK.NS", "name": "IndusInd Bank", "weight": "5.4%"},
        {"symbol": "FEDERALBNK.NS", "name": "Federal Bank", "weight": "2.6%"},
        {"symbol": "BANKBARODA.NS", "name": "Bank of Baroda", "weight": "2.2%"},
        {"symbol": "PNB.NS", "name": "PNB", "weight": "1.8%"},
        {"symbol": "AUBANK.NS", "name": "AU Small Finance Bank", "weight": "1.5%"},
    ],
    "^BSESN": [
        {"symbol": "RELIANCE.NS", "name": "Reliance Industries", "weight": "11.8%"},
        {"symbol": "HDFCBANK.NS", "name": "HDFC Bank", "weight": "11.2%"},
        {"symbol": "ICICIBANK.NS", "name": "ICICI Bank", "weight": "9.6%"},
        {"symbol": "INFY.NS", "name": "Infosys", "weight": "7.4%"},
        {"symbol": "TCS.NS", "name": "TCS", "weight": "5.4%"},
        {"symbol": "ITC.NS", "name": "ITC", "weight": "5.2%"},
        {"symbol": "LT.NS", "name": "Larsen & Toubro", "weight": "5.0%"},
        {"symbol": "SBIN.NS", "name": "State Bank of India", "weight": "4.3%"},
        {"symbol": "BHARTARTL.NS", "name": "Bharti Airtel", "weight": "4.1%"},
        {"symbol": "AXISBANK.NS", "name": "Axis Bank", "weight": "3.8%"},
    ]
}

def analyze_constituent(symbol_info, expiry_date, monthly_days):
    symbol = symbol_info["symbol"]
    try:
        # Shorter period to keep constituent scans super fast
        df = fetch_data(symbol, period="6m", interval="1d")
        if df.empty:
            return None
            
        current_price = float(df['Close'].iloc[-1])
        levels = identify_sr_levels(df, lookback=10, proximity_pct=0.015)
        
        df_copy = df.copy()
        df_copy['Returns'] = df_copy['Close'].pct_change()
        volatility_daily = float(df_copy['Returns'].tail(30).std())
        if pd.isna(volatility_daily) or volatility_daily <= 0:
            volatility_daily = 0.015
            
        support_levels = [l for l in levels if l['type'] in ['Support', 'Mixed'] and l['price'] < current_price]
        resistance_levels = [l for l in levels if l['type'] in ['Resistance', 'Mixed'] and l['price'] > current_price]
        
        nearest_support = max(support_levels, key=lambda x: x['price']) if support_levels else None
        nearest_resistance = min(resistance_levels, key=lambda x: x['price']) if resistance_levels else None
        
        support_price = nearest_support['price'] if nearest_support else None
        resistance_price = nearest_resistance['price'] if nearest_resistance else None
        
        support_prob = 0.0
        resistance_prob = 0.0
        
        if support_price:
            _, support_prob = calculate_expiry_probabilities(current_price, support_price, volatility_daily, monthly_days)
        if resistance_price:
            _, resistance_prob = calculate_expiry_probabilities(current_price, resistance_price, volatility_daily, monthly_days)
            
        return {
            "symbol": symbol,
            "name": symbol_info["name"],
            "weight": symbol_info["weight"],
            "current_price": round(current_price, 2),
            "support_price": round(support_price, 2) if support_price else None,
            "resistance_price": round(resistance_price, 2) if resistance_price else None,
            "support_reach_prob": support_prob,
            "resistance_reach_prob": resistance_prob,
        }
    except Exception as e:
        print(f"Error analyzing constituent {symbol}: {e}")
        return None

@app.get("/api/constituents")
def get_constituents_analysis(index: str = "^NSEI"):
    constituents = CONSTITUENTS_MAP.get(index, CONSTITUENTS_MAP["^NSEI"])
    
    current_date = datetime.date.today()
    _, monthly_expiry = get_next_expiry_dates(current_date, symbol=index)
    monthly_days = count_trading_days(current_date, monthly_expiry)
    
    results = []
    with ThreadPoolExecutor(max_workers=10) as executor:
        futures = [executor.submit(analyze_constituent, c, monthly_expiry, monthly_days) for c in constituents]
        for f in futures:
            res = f.result()
            if res:
                results.append(res)
                
    return {
        "index": index,
        "expiry_date": str(monthly_expiry),
        "days_remaining": monthly_days,
        "constituents": results
    }

# Expose build folder in production, we will serve static files from /frontend
frontend_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "../frontend"))
if os.path.exists(frontend_path):
    app.mount("/", StaticFiles(directory=frontend_path, html=True), name="static")
