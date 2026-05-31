// Backend base URL (relative for local hosting and container environments)
const API_BASE = '/api';

// State Management
let state = {
    symbol: '^NSEI',
    period: 'ytd',
    interval: '1d',
    lookback: 15,
    proximity_pct: 0.015,
    holding_period: 10,
    target_move: 0.015,
    strategy: 'bounce',
    tp_pct: 0.03,
    sl_pct: 0.015
};

// UI Elements
const assetSelect = document.getElementById('assetSelect');
const customTickerGroup = document.getElementById('customTickerGroup');
const customTickerInput = document.getElementById('customTicker');
const applyCustomTickerBtn = document.getElementById('applyCustomTickerBtn');
const runAnalysisBtn = document.getElementById('runAnalysisBtn');
const loader = document.getElementById('loader');

// S/R Engine Inputs
const lookbackInput = document.getElementById('lookback');
const proximityInput = document.getElementById('proximity');
const holdingInput = document.getElementById('holdingPeriod');
const targetMoveInput = document.getElementById('targetMove');

// Backtest Inputs
const strategySelect = document.getElementById('strategy');
const tpInput = document.getElementById('tpPct');
const slInput = document.getElementById('slPct');

// Stat Cards
const supportProbVal = document.getElementById('supportProbVal');
const resistanceProbVal = document.getElementById('resistanceProbVal');
const sidewayProbVal = document.getElementById('sidewayProbVal');
const avgUpMoveVal = document.getElementById('avgUpMoveVal');
const avgUpPtsVal = document.getElementById('avgUpPtsVal');
const avgDownMoveVal = document.getElementById('avgDownMoveVal');
const avgDownPtsVal = document.getElementById('avgDownPtsVal');

// Charts variables
let priceChart = null;
let candlestickSeries = null;
let priceLines = [];

let equityChart = null;
let equitySeries = null;
let latestBacktestData = null;

// Initialize on DOM Load with library loading verification
window.addEventListener('DOMContentLoaded', () => {
    setupEventListeners();
    
    let checks = 0;
    const maxChecks = 50; // Wait up to 5 seconds
    
    function tryInit() {
        if (typeof LightweightCharts !== 'undefined') {
            console.log("LightweightCharts library detected. Initializing...");
            initCharts();
            runAllCalculations();
        } else if (checks < maxChecks) {
            checks++;
            console.log(`Waiting for LightweightCharts CDN (check ${checks})...`);
            setTimeout(tryInit, 100);
        } else {
            alert("Timeout loading TradingView Lightweight Charts library from CDN. Please check your internet connection and refresh.");
            showLoader(false);
        }
    }
    
    tryInit();
});

// Setup charts containers sizes and behaviors
function initCharts() {
    // 1. Price Chart Setup
    const container = document.getElementById('priceChartContainer');
    const initWidth = container.clientWidth || 300;
    const initHeight = container.clientHeight || 420;
    
    priceChart = LightweightCharts.createChart(container, {
        width: initWidth,
        height: initHeight,
        layout: {
            background: { type: 'solid', color: '#0b0f19' },
            textColor: '#8e9bb4',
            fontFamily: "'Inter', sans-serif"
        },
        grid: {
            vertLines: { color: 'rgba(255, 255, 255, 0.03)' },
            horzLines: { color: 'rgba(255, 255, 255, 0.03)' }
        },
        rightPriceScale: {
            borderColor: 'rgba(255, 255, 255, 0.08)',
        },
        timeScale: {
            borderColor: 'rgba(255, 255, 255, 0.08)',
            timeVisible: false,
        },
        crosshair: {
            mode: LightweightCharts.CrosshairMode.Normal,
        }
    });

    candlestickSeries = priceChart.addCandlestickSeries({
        upColor: '#00e676',
        downColor: '#ff3d71',
        borderDownColor: '#ff3d71',
        borderUpColor: '#00e676',
        wickDownColor: '#ff3d71',
        wickUpColor: '#00e676',
    });

    // Use ResizeObserver for robust chart scaling without stretching issues
    const eqContainer = document.getElementById('equityChartContainer');
    
    const resizeObserver = new ResizeObserver(entries => {
        for (let entry of entries) {
            const width = Math.floor(entry.contentRect.width);
            const height = Math.floor(entry.contentRect.height);
            
            if (entry.target === container && priceChart) {
                if (width > 0 && height > 0) {
                    priceChart.resize(width, height);
                }
            } else if (entry.target === eqContainer && equityChart) {
                if (width > 0 && height > 0) {
                    equityChart.resize(width, height);
                }
            }
        }
        // Redraw Option Payoff chart so that SVG scales to new container widths
        updatePayoffAnalysis();
    });
    
    resizeObserver.observe(container);
    if (eqContainer) {
        resizeObserver.observe(eqContainer);
    }
}

function setupEventListeners() {
    // Asset Selector toggles
    assetSelect.addEventListener('change', (e) => {
        if (e.target.value === 'custom') {
            customTickerGroup.classList.remove('hidden');
        } else {
            customTickerGroup.classList.add('hidden');
            state.symbol = e.target.value;
            updateTitleText(e.target.options[e.target.selectedIndex].text);
            runAllCalculations(); // Auto-load calculations when selection changes
        }
    });

    applyCustomTickerBtn.addEventListener('click', () => {
        const value = customTickerInput.value.trim();
        if (value) {
            state.symbol = value;
            updateTitleText(`Custom Ticker: ${value}`);
            runAllCalculations(); // Auto-load calculations for custom symbol!
        }
    });

    // Running calculations manually
    runAnalysisBtn.addEventListener('click', () => {
        syncStateFromUI();
        runAllCalculations();
    });

    // S/R Engine Settings Inputs Auto-calculate
    lookbackInput.addEventListener('change', (e) => {
        state.lookback = parseInt(e.target.value) || 15;
        runAllCalculations();
    });
    proximityInput.addEventListener('change', (e) => {
        state.proximity_pct = (parseFloat(e.target.value) || 1.5) / 100;
        runAllCalculations();
    });
    holdingInput.addEventListener('change', (e) => {
        state.holding_period = parseInt(e.target.value) || 10;
        runAllCalculations();
    });
    targetMoveInput.addEventListener('change', (e) => {
        state.target_move = (parseFloat(e.target.value) || 1.5) / 100;
        runAllCalculations();
    });

    // Backtest Strategy Selector Auto-run backtest
    strategySelect.addEventListener('change', (e) => {
        state.strategy = e.target.value;
        runTradingBacktest();
    });

    tpInput.addEventListener('change', (e) => {
        state.tp_pct = (parseFloat(e.target.value) || 3.0) / 100;
        runTradingBacktest();
    });
    slInput.addEventListener('change', (e) => {
        state.sl_pct = (parseFloat(e.target.value) || 1.5) / 100;
        runTradingBacktest();
    });

    // Timeframe tabs
    const timeframeBtns = document.querySelectorAll('.tf-btn');
    timeframeBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            timeframeBtns.forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
            state.period = e.target.getAttribute('data-period');
            runAllCalculations();
        });
    });

    // Bottom Navigation tab selectors for smooth-scrolling
    const tabBtns = document.querySelectorAll('.tab-btn');
    tabBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const targetId = btn.getAttribute('data-target');
            const targetEl = document.getElementById(targetId);
            if (targetEl) {
                targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        });
    });

    // Setup scroll observer for scroll spy
    setupScrollSpy();

    // Custom Level Predictor
    const testCustomLevelBtn = document.getElementById('testCustomLevelBtn');
    testCustomLevelBtn.addEventListener('click', runCustomLevelPrediction);

    // Candle Interval Selector
    const intervalSelect = document.getElementById('intervalSelect');
    intervalSelect.addEventListener('change', (e) => {
        state.interval = e.target.value;
        
        const btn2y = document.querySelector('.tf-btn[data-period="2y"]');
        const btn1y = document.querySelector('.tf-btn[data-period="1y"]');
        
        if (state.interval === '1h' || state.interval === '4h') {
            btn2y.style.display = 'none';
            btn1y.style.display = 'none';
            
            if (state.period === '2y' || state.period === '1y') {
                state.period = '6m'; // Fallback to 6 Months period
                document.querySelectorAll('.tf-btn').forEach(btn => {
                    if (btn.getAttribute('data-period') === '6m') btn.classList.add('active');
                    else btn.classList.remove('active');
                });
            }
        } else {
            btn2y.style.display = 'inline-block';
            btn1y.style.display = 'inline-block';
        }
        
        runAllCalculations();
    });

    // Options Strategy Templates click listeners
    const templateBtns = document.querySelectorAll('.template-btn');
    templateBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            const strat = e.target.getAttribute('data-strategy');
            applyStrategyTemplate(strat);
        });
    });

    // Option Payoff graph/table toggles
    const payoffToggleBtns = document.querySelectorAll('.payoff-toggle-btn');
    payoffToggleBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            payoffToggleBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            const view = btn.getAttribute('data-view');
            const graph = document.getElementById('payoffGraphContainer');
            const table = document.getElementById('payoffTableContainer');
            
            if (view === 'graph') {
                graph.classList.remove('hidden');
                table.classList.add('hidden');
                updatePayoffAnalysis(); // Redraw graph to match clientWidth
            } else {
                graph.classList.add('hidden');
                table.classList.remove('hidden');
            }
        });
    });

    // Option Legs change listener
    document.getElementById('payoffLegsTable').addEventListener('change', () => {
        updatePayoffAnalysis();
    });

    document.getElementById('recalcPayoffBtn').addEventListener('click', () => {
        updatePayoffAnalysis();
    });
}

function setupScrollSpy() {
    const sections = [
        { id: 'srLevelsSection', btnId: 'btn-srLevels' },
        { id: 'payoffSection', btnId: 'btn-payoff' },
        { id: 'constituentsSection', btnId: 'btn-constituents' },
        { id: 'backtestSection', btnId: 'btn-backtest' },
        { id: 'tradeLogSection', btnId: 'btn-tradeLog' }
    ];

    const observerOptions = {
        root: document.querySelector('.main-content'),
        rootMargin: '-50px 0px -60% 0px',
        threshold: 0
    };

    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            // Only scroll spy if section is visible (not hidden via dynamic hide class)
            if (entry.isIntersecting && !entry.target.classList.contains('hidden')) {
                document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                const sec = sections.find(s => s.id === entry.target.id);
                if (sec) {
                    const activeBtn = document.getElementById(sec.btnId);
                    if (activeBtn) activeBtn.classList.add('active');
                }
            }
        });
    }, observerOptions);

    sections.forEach(s => {
        const el = document.getElementById(s.id);
        if (el) observer.observe(el);
    });
}

function updateTitleText(text) {
    document.getElementById('chartSymbolTitle').textContent = text;
}

function syncStateFromUI() {
    state.lookback = parseInt(lookbackInput.value) || 15;
    state.proximity_pct = (parseFloat(proximityInput.value) || 1.5) / 100;
    state.holding_period = parseInt(holdingInput.value) || 10;
    state.target_move = (parseFloat(targetMoveInput.value) || 1.5) / 100;
    
    state.strategy = strategySelect.value;
    state.tp_pct = (parseFloat(tpInput.value) || 3.0) / 100;
    state.sl_pct = (parseFloat(slInput.value) || 1.5) / 100;
}

async function runAllCalculations() {
    showLoader(true);
    try {
        await Promise.all([
            loadChartAndSRData(),
            loadProbabilityAnalytics(),
            runTradingBacktest(),
            loadConstituentsAnalytics()
        ]);
    } catch (err) {
        console.error("Error in API calculations:", err);
        alert(err.message || "An error occurred during calculation. Verify ticker symbols.");
    } finally {
        showLoader(false);
    }
}

function showLoader(show) {
    if (show) {
        loader.classList.remove('hidden');
    } else {
        loader.classList.add('hidden');
    }
}

// 1. Fetch Chart, S/R Levels, Candlestick patterns, Volume profile
async function loadChartAndSRData() {
    if (!candlestickSeries || !priceChart) {
        console.warn("priceChart or candlestickSeries is not initialized.");
        return;
    }

    const url = `${API_BASE}/analyze?ticker=${encodeURIComponent(state.symbol)}&period=${state.period}&interval=${state.interval}&lookback=${state.lookback}&proximity_pct=${state.proximity_pct}`;
    const res = await fetch(url);
    if (!res.ok) {
        const errorText = await res.text();
        throw new Error(errorText || "Failed to load analyzer data.");
    }
    const data = await res.json();
    
    // RENDER CANDLESTICKS
    candlestickSeries.setData(data.chart_data);
    
    // Dynamically show time scale clock for hourly/4-hourly data, hide for daily
    priceChart.applyOptions({
        timeScale: {
            timeVisible: state.interval === '1h' || state.interval === '4h'
        }
    });
    priceChart.timeScale().fitContent();

    // RENDER S/R PRICE LINES
    // Remove old lines
    priceLines.forEach(line => candlestickSeries.removePriceLine(line));
    priceLines = [];

    data.levels.forEach(lvl => {
        let color = '#ffaa00'; // Mixed
        if (lvl.type === 'Support') color = '#00e676';
        else if (lvl.type === 'Resistance') color = '#ff3d71';
        
        const pl = candlestickSeries.createPriceLine({
            price: lvl.price,
            color: color,
            lineWidth: lvl.strength > 10 ? 2 : 1,
            lineStyle: lvl.strength > 10 ? LightweightCharts.LineStyle.Solid : LightweightCharts.LineStyle.Dashed,
            axisLabelVisible: true,
            title: `${lvl.type} (${lvl.strength} touches)`,
        });
        priceLines.push(pl);
    });

    // RENDER VOLUME PROFILE OVERLAY
    renderVolumeProfile(data.volume_profile);

    // RENDER CANDLESTICK MARKERS
    renderChartMarkers(data.patterns);
}

function renderVolumeProfile(profile) {
    const overlay = document.getElementById('volumeProfileOverlay');
    overlay.innerHTML = '';
    
    if (!profile || profile.length === 0) return;
    
    const maxVol = Math.max(...profile.map(p => p.volume));
    
    profile.forEach(p => {
        const bar = document.createElement('div');
        bar.className = 'vol-profile-bar';
        const widthPct = (p.volume / maxVol) * 100;
        bar.style.width = `${widthPct}%`;
        bar.title = `Price range: ${p.price_low} - ${p.price_high}\nVolume: ${p.volume.toLocaleString()}`;
        overlay.appendChild(bar);
    });
}

function renderChartMarkers(patterns) {
    const markers = [];
    patterns.forEach(pat => {
        let shape = 'circle';
        let color = '#ffaa00';
        let pos = 'aboveBar';
        
        if (pat.signal === 'Bullish') {
            shape = 'arrowUp';
            color = '#00e676';
            pos = 'belowBar';
        } else if (pat.signal === 'Bearish') {
            shape = 'arrowDown';
            color = '#ff3d71';
            pos = 'aboveBar';
        }
        
        markers.push({
            time: pat.date,
            position: pos,
            color: color,
            shape: shape,
            text: pat.type,
        });
    });
    
    // Sort markers by time
    markers.sort((a, b) => new Date(a.time) - new Date(b.time));
    candlestickSeries.setMarkers(markers);
}

// 2. Fetch Probability Statistics & Levels Info
async function loadProbabilityAnalytics() {
    const url = `${API_BASE}/probability?ticker=${encodeURIComponent(state.symbol)}&period=${state.period}&interval=${state.interval}&lookback=${state.lookback}&proximity_pct=${state.proximity_pct}&holding_period=${state.holding_period}&target_pct=${state.target_move}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error("Failed to load probabilities.");
    const data = await res.json();
    
    // Populate header metrics
    supportProbVal.textContent = `${data.summary.avg_support_bounce_prob}%`;
    resistanceProbVal.textContent = `${data.summary.avg_resistance_reversal_prob}%`;
    sidewayProbVal.textContent = `${data.summary.avg_sideway_prob}%`;
    avgUpMoveVal.textContent = `+${data.summary.avg_up_move_pct}%`;
    avgDownMoveVal.textContent = `-${data.summary.avg_down_move_pct}%`;
    
    // Estimate expected points from current level
    let lastPrice = 1;
    if (candlestickSeries && candlestickSeries.data().length > 0) {
        const lastCandle = candlestickSeries.dataByIndex(candlestickSeries.data().length - 1);
        lastPrice = lastCandle ? lastCandle.close : 1;
    }
    avgUpPtsVal.textContent = `+${(lastPrice * (data.summary.avg_up_move_pct / 100)).toFixed(1)} pts`;
    avgDownPtsVal.textContent = `-${(lastPrice * (data.summary.avg_down_move_pct / 100)).toFixed(1)} pts`;
    
    // Update headers and predictor labels with actual expiry dates
    const headers = document.querySelectorAll('#levelsTable thead th');
    if (headers.length >= 8) {
        headers[6].textContent = `Weekly Expiry Reach (${formatDateStr(data.weekly_expiry)})`;
        headers[7].textContent = `Monthly Expiry Reach (${formatDateStr(data.monthly_expiry)})`;
    }
    const lblWeekly = document.getElementById('lblWeeklyExpiry');
    if (lblWeekly) lblWeekly.textContent = `Weekly Expiry Reach (${formatDateStr(data.weekly_expiry)})`;
    const lblMonthly = document.getElementById('lblMonthlyExpiry');
    if (lblMonthly) lblMonthly.textContent = `Monthly Expiry Reach (${formatDateStr(data.monthly_expiry)})`;

    state.volatility_daily = data.summary.volatility_daily;
    state.weekly_days = data.weekly_days;
    state.monthly_days = data.monthly_days;

    if (state.loadedSymbol !== state.symbol) {
        state.loadedSymbol = state.symbol;
        initializePayoffStrikes(lastPrice);
    } else {
        updatePayoffAnalysis();
    }
    
    // Populate S/R Levels table
    const tableBody = document.querySelector('#levelsTable tbody');
    tableBody.innerHTML = '';
    
    if (data.levels_probabilities.length === 0) {
        tableBody.innerHTML = '<tr><td colspan="10" class="text-center">No distinct levels found. Adjust settings.</td></tr>';
        return;
    }
    
    // Sort S/R Levels by price descending (highest resistance on top)
    const sortedProbs = [...data.levels_probabilities].sort((a, b) => b.price - a.price);
    
    sortedProbs.forEach(item => {
        const row = document.createElement('tr');
        
        let typeBadge = '';
        if (item.type === 'Support') typeBadge = `<span class="badge support">Support</span>`;
        else if (item.type === 'Resistance') typeBadge = `<span class="badge resistance">Resistance</span>`;
        else typeBadge = `<span class="badge" style="background-color: var(--mixed-glow); color: var(--mixed-color);">Mixed</span>`;
        
        row.innerHTML = `
            <td><strong>${item.price.toFixed(2)}</strong></td>
            <td>${typeBadge}</td>
            <td>${item.total_touches} touches</td>
            <td><span class="profit-color">${item.up_prob}%</span></td>
            <td><span class="loss-color">${item.down_prob}%</span></td>
            <td><span style="color: var(--mixed-color); font-weight: 600;">${item.sideway_prob}%</span></td>
            <td><span style="color: var(--accent); font-weight: 600;">${item.weekly_touch_prob}%</span></td>
            <td><span style="color: var(--accent); font-weight: 600;">${item.monthly_touch_prob}%</span></td>
            <td>+${item.avg_up_move_pct.toFixed(2)}%</td>
            <td>-${item.avg_down_move_pct.toFixed(2)}%</td>
        `;
        tableBody.appendChild(row);
    });
}

// 3. Evaluate User Custom Price Level
async function runCustomLevelPrediction() {
    const inputVal = parseFloat(document.getElementById('customPriceLevel').value);
    if (!inputVal || isNaN(inputVal)) {
        alert("Please enter a valid price level.");
        return;
    }
    
    const url = `${API_BASE}/probability?ticker=${encodeURIComponent(state.symbol)}&period=${state.period}&interval=${state.interval}&holding_period=${state.holding_period}&target_pct=${state.target_move}&custom_level=${inputVal}`;
    try {
        const res = await fetch(url);
        if (!res.ok) throw new Error("Failed evaluating level.");
        const data = await res.json();
        const stat = data.custom_level_stat;
        
        // Show result card
        const resultPanel = document.getElementById('predictorResult');
        resultPanel.classList.remove('hidden');
        
        // Populate result details
        const typeBadge = document.getElementById('lvlTypeBadge');
        typeBadge.textContent = stat.type;
        typeBadge.className = `badge ${stat.type.toLowerCase()}`;
        
        document.getElementById('resPrice').textContent = stat.price.toFixed(2);
        document.getElementById('resUpProb').textContent = `${stat.up_prob}%`;
        document.getElementById('resSidewayProb').textContent = `${stat.sideway_prob}%`;
        document.getElementById('resDownProb').textContent = `${stat.down_prob}%`;
        
        // Gauge visualization (Up, Sideways, Down)
        document.getElementById('gaugeUp').style.width = `${stat.up_prob}%`;
        document.getElementById('gaugeSideway').style.width = `${stat.sideway_prob}%`;
        document.getElementById('gaugeDown').style.width = `${stat.down_prob}%`;
        
        document.getElementById('resUpMove').textContent = `+${stat.avg_up_move_pct}% (+${stat.avg_up_move_pts} pts)`;
        document.getElementById('resDownMove').textContent = `-${stat.avg_down_move_pct}% (-${stat.avg_down_move_pts} pts)`;
        document.getElementById('resTouches').textContent = stat.total_touches;
        
        // Expiry fields
        document.getElementById('resWeeklyExpiryProb').textContent = `${stat.weekly_touch_prob}%`;
        document.getElementById('resMonthlyExpiryProb').textContent = `${stat.monthly_touch_prob}%`;
    } catch (err) {
        alert("Error evaluating level: " + err.message);
    }
}

// Lazy render the equity chart when its tab becomes active
function renderEquityChart() {
    if (!latestBacktestData) return;
    
    const eqContainer = document.getElementById('equityChartContainer');
    if (eqContainer.clientWidth === 0) return; // Container is hidden, do not initialize yet
    
    if (!equityChart) {
        equityChart = LightweightCharts.createChart(eqContainer, {
            width: eqContainer.clientWidth || 500,
            height: eqContainer.clientHeight || 250,
            layout: {
                background: { type: 'solid', color: '#0b0f19' },
                textColor: '#8e9bb4',
                fontFamily: "'Inter', sans-serif"
            },
            grid: {
                vertLines: { color: 'rgba(255, 255, 255, 0.03)' },
                horzLines: { color: 'rgba(255, 255, 255, 0.03)' }
            },
            rightPriceScale: {
                borderColor: 'rgba(255, 255, 255, 0.08)',
            },
            timeScale: {
                borderColor: 'rgba(255, 255, 255, 0.08)',
            }
        });

        equitySeries = equityChart.addLineSeries({
            color: '#00f2fe',
            lineWidth: 2
        });
    } else {
        equityChart.resize(eqContainer.clientWidth, eqContainer.clientHeight);
    }
    
    const eqData = latestBacktestData.equity_curve.map(e => ({
        time: e.date,
        value: e.equity
    }));
    equitySeries.setData(eqData);
    equityChart.timeScale().fitContent();
}

// 4. Run Backtesting Strategy
async function runTradingBacktest() {
    const url = `${API_BASE}/backtest?ticker=${encodeURIComponent(state.symbol)}&period=${state.period}&interval=${state.interval}&lookback=${state.lookback}&proximity_pct=${state.proximity_pct}&strategy=${state.strategy}&tp_pct=${state.tp_pct}&sl_pct=${state.sl_pct}&holding_period=${state.holding_period}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error("Failed to load backtest simulation.");
    const data = await res.json();
    
    // Save to global state
    latestBacktestData = data;
    
    // Render the equity curve chart immediately
    renderEquityChart();
    
    // Populate KPIs
    const m = data.metrics;
    
    const profitEl = document.getElementById('btNetProfit');
    profitEl.textContent = `₹/💵 ${m.net_profit.toLocaleString()}`;
    profitEl.className = m.net_profit >= 0 ? 'profit-color' : 'loss-color';
    
    const retEl = document.getElementById('btTotalReturn');
    retEl.textContent = `${m.total_return_pct >= 0 ? '+' : ''}${m.total_return_pct}%`;
    retEl.className = m.total_return_pct >= 0 ? 'profit-color' : 'loss-color';
    
    document.getElementById('btTotalTrades').textContent = m.total_trades;
    document.getElementById('btWinRate').textContent = `${m.win_rate}%`;
    document.getElementById('btWinLoss').textContent = `${m.winning_trades} W / ${m.losing_trades} L`;
    document.getElementById('btMaxDrawdown').textContent = `${m.max_drawdown_pct.toFixed(2)}%`;
    
    // Populate Trade Log table
    const tableBody = document.querySelector('#tradesTable tbody');
    tableBody.innerHTML = '';
    
    if (data.trades.length === 0) {
        tableBody.innerHTML = '<tr><td colspan="9" class="text-center">No trades taken during period with current parameters.</td></tr>';
        return;
    }
    
    data.trades.forEach(trade => {
        const row = document.createElement('tr');
        const pnlClass = trade.pnl_pct >= 0 ? 'profit-color' : 'loss-color';
        
        row.innerHTML = `
            <td><span class="badge ${trade.type.toLowerCase() === 'long' ? 'support' : 'resistance'}">${trade.type}</span></td>
            <td>${trade.entry_date}</td>
            <td><strong>${trade.entry_price.toFixed(2)}</strong></td>
            <td>${trade.exit_date}</td>
            <td><strong>${trade.exit_price.toFixed(2)}</strong></td>
            <td><span class="${pnlClass}">${trade.pnl_pct >= 0 ? '+' : ''}${trade.pnl_pct}%</span></td>
            <td><span class="${pnlClass}">${trade.pnl_val >= 0 ? '+' : ''}${trade.pnl_val.toFixed(2)}</span></td>
            <td>${trade.duration_days} days</td>
            <td>${trade.exit_reason}</td>
        `;
        tableBody.appendChild(row);
    });
}

// 5. Fetch and Render constituents data
async function loadConstituentsAnalytics() {
    const tableBody = document.querySelector('#constituentsTable tbody');
    const constituentsSection = document.getElementById('constituentsSection');
    const constituentsBtn = document.getElementById('btn-constituents');
    
    if (state.symbol !== '^NSEI' && state.symbol !== '^BSESN' && state.symbol !== '^NSEBANK') {
        if (constituentsSection) constituentsSection.classList.add('hidden');
        if (constituentsBtn) constituentsBtn.classList.add('hidden');
        return;
    } else {
        if (constituentsSection) constituentsSection.classList.remove('hidden');
        if (constituentsBtn) constituentsBtn.classList.remove('hidden');
    }
    
    const url = `${API_BASE}/constituents?index=${encodeURIComponent(state.symbol)}`;
    const res = await fetch(url);
    if (!res.ok) {
        tableBody.innerHTML = '<tr><td colspan="9" class="text-center">Failed to load constituent data.</td></tr>';
        return;
    }
    const data = await res.json();
    
    const expInfo = document.getElementById('constituentsExpiryInfo');
    if (expInfo && data.expiry_date) {
        expInfo.textContent = `Monthly Expiry: ${formatDateStr(data.expiry_date)} (${data.days_remaining} trading days left)`;
    }
    
    tableBody.innerHTML = '';
    
    if (data.constituents.length === 0) {
        tableBody.innerHTML = '<tr><td colspan="9" class="text-center">No constituent details available.</td></tr>';
        return;
    }
    
    data.constituents.forEach(c => {
        const row = document.createElement('tr');
        
        const suppReach = c.support_price ? `<span class="loss-color">${c.support_reach_prob}%</span>` : 'N/A';
        const resReach = c.resistance_price ? `<span class="profit-color">${c.resistance_reach_prob}%</span>` : 'N/A';
        
        row.innerHTML = `
            <td><strong>${c.name}</strong></td>
            <td><code>${c.symbol}</code></td>
            <td>${c.weight}</td>
            <td><strong>${c.current_price.toFixed(2)}</strong></td>
            <td>${c.support_price ? c.support_price.toFixed(2) : 'N/A'}</td>
            <td>${suppReach}</td>
            <td>${c.resistance_price ? c.resistance_price.toFixed(2) : 'N/A'}</td>
            <td>${resReach}</td>
            <td>
                <button class="secondary-btn view-stock-btn" data-symbol="${c.symbol}" data-name="${c.name}" style="padding: 4px 8px; font-size: 11px; margin: 0; width: auto;">
                    <i class="fa-solid fa-chart-line"></i> View
                </button>
            </td>
        `;
        tableBody.appendChild(row);
    });
    
    // Add click listeners to view constituent stocks on the main chart
    document.querySelectorAll('.view-stock-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const btnEl = e.currentTarget;
            const sym = btnEl.getAttribute('data-symbol');
            const name = btnEl.getAttribute('data-name');
            
            // Set state to this constituent stock
            state.symbol = sym;
            updateTitleText(`${name} (${sym})`);
            
            // Set dropdown value to custom or just update title
            assetSelect.value = 'custom';
            customTickerGroup.classList.remove('hidden');
            customTickerInput.value = sym;
            
            // Scroll to the S/R levels section
            const srSec = document.getElementById('srLevelsSection');
            if (srSec) {
                srSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
            
            // Trigger calculations for this stock
            runAllCalculations();
        });
    });
}

// ==========================================
// OPTIONS PAYOFF AND MATHEMATICAL UTILITIES
// ==========================================

function formatDateStr(dateStr) {
    if (!dateStr) return '';
    try {
        const parts = dateStr.split('-');
        if (parts.length === 3) {
            const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
            const year = parts[0];
            const monthIdx = parseInt(parts[1], 10) - 1;
            const day = parseInt(parts[2], 10);
            if (monthIdx >= 0 && monthIdx < 12) {
                return `${day} ${months[monthIdx]}`;
            }
        }
        const d = new Date(dateStr);
        if (!isNaN(d.getTime())) {
            return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
        }
    } catch (e) {
        console.error(e);
    }
    return dateStr;
}

// Math error function approximation (Abramowitz & Stegun 7.1.26)
function erf(x) {
    const a1 =  0.254829592;
    const a2 = -0.284496736;
    const a3 =  1.421413741;
    const a4 = -1.453152027;
    const a5 =  1.061405429;
    const p  =  0.3275911;

    const sign = x < 0 ? -1 : 1;
    const absX = Math.abs(x);

    const t = 1.0 / (1.0 + p * absX);
    const y = 1.0 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-absX * absX);

    return sign * y;
}

// Standard normal cumulative distribution function
function normCdf(x) {
    return 0.5 * (1.0 + erf(x / Math.sqrt(2.0)));
}

// Calculate touch probability of price by expiry using standard daily volatility and trading days left
function calculateOptionExpiryReachProb(currentPrice, targetPrice, volatilityDaily, tradingDays) {
    if (tradingDays <= 0 || volatilityDaily <= 0 || currentPrice <= 0 || targetPrice <= 0) {
        return 0;
    }
    // Handle exact current price case
    if (Math.abs(targetPrice - currentPrice) < 0.001 * currentPrice) {
        return 100.0;
    }
    const vol_t = volatilityDaily * Math.sqrt(tradingDays);
    const log_return_needed = Math.log(targetPrice / currentPrice);
    const mean_return = -0.5 * (volatilityDaily ** 2) * tradingDays;
    
    const z_score = (log_return_needed - mean_return) / vol_t;
    
    let close_prob;
    if (targetPrice >= currentPrice) {
        close_prob = 1.0 - normCdf(z_score);
    } else {
        close_prob = normCdf(z_score);
    }
    const touch_prob = Math.min(1.0, 2.0 * close_prob);
    return Math.round(touch_prob * 1000) / 10;
}

// Determine strike price increment based on stock or index price levels
function getStrikeIncrement(spotPrice) {
    if (state.symbol === '^NSEI') return 50;
    if (state.symbol === '^BSESN' || state.symbol === '^NSEBANK') return 100;
    
    // Auto-resolve reasonable increment for custom symbols based on order of magnitude
    const rawStep = spotPrice * 0.01;
    if (rawStep < 1) return 0.5;
    if (rawStep < 5) return 2.5;
    if (rawStep < 10) return 5;
    if (rawStep < 25) return 10;
    if (rawStep < 75) return 20;
    if (rawStep < 150) return 50;
    if (rawStep < 400) return 100;
    return 500;
}

// Get standard contract size (lot size) for indices or stocks
function getLotSize(symbol) {
    if (symbol === '^NSEI') return 50;
    if (symbol === '^NSEBANK') return 15;
    if (symbol === '^BSESN') return 10;
    if (symbol.endsWith('.NS')) return 100; // standard NSE stock lot size (assumed)
    return 1; // Standard US stock lot size
}

// Estimate realistic option premium using analytical Black-Scholes ATM approximation
function estimatePremium(strike, spotPrice, optionType, volatilityDaily, tradingDays) {
    if (tradingDays <= 0 || volatilityDaily <= 0) return Math.round(spotPrice * 0.01 * 10) / 10;
    
    const vol_t = volatilityDaily * Math.sqrt(tradingDays);
    const atmPremium = spotPrice * 0.4 * vol_t; // ATM Black-Scholes estimate
    
    const distance_sd = Math.log(strike / spotPrice) / vol_t;
    
    let intrinsic = 0;
    if (optionType === 'CE') {
        intrinsic = Math.max(0, spotPrice - strike);
    } else {
        intrinsic = Math.max(0, strike - spotPrice);
    }
    
    // Extrinsic time-value decay curve centered around spot
    const extrinsic = atmPremium * Math.exp(-0.5 * distance_sd * distance_sd);
    
    const premium = intrinsic + extrinsic;
    return Math.round(Math.max(premium, spotPrice * 0.0005) * 10) / 10;
}

// Auto-populate custom strike prices, lot sizes, and estimated premiums
function initializePayoffStrikes(spotPrice) {
    const step = getStrikeIncrement(spotPrice);
    const atmStrike = Math.round(spotPrice / step) * step;
    
    const volatilityDaily = state.volatility_daily || 0.015;
    const tradingDays = state.monthly_days || 20;
    const lotSize = getLotSize(state.symbol);
    
    const rows = document.querySelectorAll('#payoffLegsTable tbody tr.leg-row');
    if (rows.length === 0) return;
    
    const defaultLegs = [
        { dir: 'buy', strike: atmStrike, type: 'CE', active: true },
        { dir: 'sell', strike: atmStrike + step, type: 'CE', active: false },
        { dir: 'buy', strike: atmStrike - step, type: 'PE', active: false },
        { dir: 'sell', strike: atmStrike - 2 * step, type: 'PE', active: false }
    ];
    
    rows.forEach((row, i) => {
        const leg = defaultLegs[i];
        if (!leg) return;
        
        const activeCheckbox = row.querySelector('.leg-active');
        const dirSelect = row.querySelector('.leg-dir');
        const strikeInput = row.querySelector('.leg-strike');
        const typeSelect = row.querySelector('.leg-type');
        const premiumInput = row.querySelector('.leg-premium');
        const qtyInput = row.querySelector('.leg-qty');
        
        if (activeCheckbox) activeCheckbox.checked = leg.active;
        if (dirSelect) dirSelect.value = leg.dir;
        if (strikeInput) {
            strikeInput.value = leg.strike;
            strikeInput.step = step;
        }
        if (typeSelect) typeSelect.value = leg.type;
        if (qtyInput) qtyInput.value = lotSize;
        
        const estimatedPrem = estimatePremium(leg.strike, spotPrice, leg.type, volatilityDaily, tradingDays);
        if (premiumInput) premiumInput.value = estimatedPrem;
    });
    
    updatePayoffAnalysis();
}

// Apply pre-built options templates
function applyStrategyTemplate(stratName) {
    let spotPrice = 1;
    if (candlestickSeries && candlestickSeries.data().length > 0) {
        const lastCandle = candlestickSeries.dataByIndex(candlestickSeries.data().length - 1);
        spotPrice = lastCandle ? lastCandle.close : 1;
    } else {
        return;
    }
    
    const step = getStrikeIncrement(spotPrice);
    const atmStrike = Math.round(spotPrice / step) * step;
    
    const volatilityDaily = state.volatility_daily || 0.015;
    const tradingDays = state.monthly_days || 20;
    const lotSize = getLotSize(state.symbol);
    
    const rows = document.querySelectorAll('#payoffLegsTable tbody tr.leg-row');
    if (rows.length === 0) return;
    
    let configs = [];
    if (stratName === 'buy_call') {
        configs = [
            { dir: 'buy', strike: atmStrike, type: 'CE', active: true },
            { active: false }, { active: false }, { active: false }
        ];
    } else if (stratName === 'sell_call') {
        configs = [
            { dir: 'sell', strike: atmStrike, type: 'CE', active: true },
            { active: false }, { active: false }, { active: false }
        ];
    } else if (stratName === 'buy_put') {
        configs = [
            { dir: 'buy', strike: atmStrike, type: 'PE', active: true },
            { active: false }, { active: false }, { active: false }
        ];
    } else if (stratName === 'bull_call_spread') {
        configs = [
            { dir: 'buy', strike: atmStrike, type: 'CE', active: true },
            { dir: 'sell', strike: atmStrike + step, type: 'CE', active: true },
            { active: false }, { active: false }
        ];
    } else if (stratName === 'bear_put_spread') {
        configs = [
            { dir: 'buy', strike: atmStrike, type: 'PE', active: true },
            { dir: 'sell', strike: atmStrike - step, type: 'PE', active: true },
            { active: false }, { active: false }
        ];
    }
    
    rows.forEach((row, i) => {
        const cfg = configs[i] || { active: false };
        
        const activeCheckbox = row.querySelector('.leg-active');
        const dirSelect = row.querySelector('.leg-dir');
        const strikeInput = row.querySelector('.leg-strike');
        const typeSelect = row.querySelector('.leg-type');
        const premiumInput = row.querySelector('.leg-premium');
        const qtyInput = row.querySelector('.leg-qty');
        
        if (activeCheckbox) activeCheckbox.checked = cfg.active;
        if (cfg.active) {
            if (dirSelect) dirSelect.value = cfg.dir;
            if (strikeInput) {
                strikeInput.value = cfg.strike;
                strikeInput.step = step;
            }
            if (typeSelect) typeSelect.value = cfg.type;
            if (qtyInput) qtyInput.value = lotSize;
            
            const estimatedPrem = estimatePremium(cfg.strike, spotPrice, cfg.type, volatilityDaily, tradingDays);
            if (premiumInput) premiumInput.value = estimatedPrem;
        }
    });
    
    updatePayoffAnalysis();
}

// Parse DOM for active option legs
function getActiveLegs() {
    const legs = [];
    const rows = document.querySelectorAll('#payoffLegsTable tbody tr.leg-row');
    rows.forEach(row => {
        const activeCheckbox = row.querySelector('.leg-active');
        if (activeCheckbox && activeCheckbox.checked) {
            const dirSelect = row.querySelector('.leg-dir');
            const strikeInput = row.querySelector('.leg-strike');
            const typeSelect = row.querySelector('.leg-type');
            const premiumInput = row.querySelector('.leg-premium');
            const qtyInput = row.querySelector('.leg-qty');
            
            legs.push({
                dir: dirSelect.value,
                strike: parseFloat(strikeInput.value) || 0,
                type: typeSelect.value,
                premium: parseFloat(premiumInput.value) || 0,
                qty: parseFloat(qtyInput.value) || 0
            });
        }
    });
    return legs;
}

// Compute strategy payoff at expiry for a given stock price (sT)
function calculateNetPnL(legs, sT) {
    let totalPnL = 0;
    legs.forEach(leg => {
        let legPnL = 0;
        if (leg.type === 'CE') {
            if (leg.dir === 'buy') {
                legPnL = Math.max(0, sT - leg.strike) - leg.premium;
            } else {
                legPnL = leg.premium - Math.max(0, sT - leg.strike);
            }
        } else { // PE
            if (leg.dir === 'buy') {
                legPnL = Math.max(0, leg.strike - sT) - leg.premium;
            } else {
                legPnL = leg.premium - Math.max(0, leg.strike - sT);
            }
        }
        totalPnL += legPnL * leg.qty;
    });
    return totalPnL;
}

// Core execution method: recalculates strategy payoff table, statistics, and redraws SVG payoff graph
function updatePayoffAnalysis() {
    const legs = getActiveLegs();
    
    let spotPrice = 1;
    if (candlestickSeries && candlestickSeries.data().length > 0) {
        const lastCandle = candlestickSeries.dataByIndex(candlestickSeries.data().length - 1);
        spotPrice = lastCandle ? lastCandle.close : 1;
    }
    
    if (legs.length === 0) {
        document.getElementById('payoffMaxProfit').textContent = '--';
        document.getElementById('payoffMaxLoss').textContent = '--';
        document.getElementById('payoffBreakEven').textContent = '--';
        document.getElementById('payoffGraphContainer').innerHTML = '<div style="display:flex; align-items:center; justify-content:center; height:100%; color:var(--text-muted);">Please select or configure at least one active option leg.</div>';
        document.querySelector('#payoffTable tbody').innerHTML = '<tr><td colspan="5" class="text-center">No active options legs configured.</td></tr>';
        return;
    }
    
    // Evaluate Max Profit, Max Loss, and Break-evens
    const minPrice = 0;
    const maxPrice = spotPrice * 2.0;
    const scanStep = spotPrice * 0.0005; // 2000 steps for high precision
    
    let maxProfit = -Infinity;
    let maxLoss = Infinity;
    const breakEvens = [];
    
    let prevPnl = calculateNetPnL(legs, 0);
    let prevP = 0;
    
    for (let p = scanStep; p <= maxPrice; p += scanStep) {
        const pnl = calculateNetPnL(legs, p);
        if (pnl > maxProfit) maxProfit = pnl;
        if (pnl < maxLoss) maxLoss = pnl;
        
        // Zero-crossing check for break-evens
        if ((prevPnl < 0 && pnl >= 0) || (prevPnl >= 0 && pnl < 0)) {
            const fraction = Math.abs(prevPnl) / (Math.abs(prevPnl) + Math.abs(pnl));
            const exactZeroPrice = prevP + fraction * (p - prevP);
            breakEvens.push(exactZeroPrice);
        }
        
        prevPnl = pnl;
        prevP = p;
    }
    
    // Slope checks at boundary for infinite metrics
    const edgePnl1 = calculateNetPnL(legs, maxPrice);
    const edgePnl2 = calculateNetPnL(legs, maxPrice * 1.1);
    
    let maxProfitStr = '';
    let maxLossStr = '';
    
    if (edgePnl2 > edgePnl1 + 1) {
        maxProfitStr = 'Unlimited';
    } else {
        maxProfitStr = '₹/💵 ' + Math.round(maxProfit).toLocaleString();
    }
    
    if (edgePnl2 < edgePnl1 - 1) {
        maxLossStr = 'Unlimited';
    } else {
        // Capped downside at 0 price
        const zeroPricePnl = calculateNetPnL(legs, 0);
        const minObserved = Math.min(maxLoss, zeroPricePnl);
        maxLossStr = '₹/💵 ' + Math.round(Math.abs(minObserved)).toLocaleString();
    }
    
    let breakEvenStr = 'None';
    if (breakEvens.length > 0) {
        breakEvenStr = breakEvens.map(be => Math.round(be).toString()).join(', ');
    }
    
    document.getElementById('payoffMaxProfit').textContent = maxProfitStr;
    document.getElementById('payoffMaxLoss').textContent = maxLossStr;
    document.getElementById('payoffBreakEven').textContent = breakEvenStr;
    
    // Draw SVG Payoff
    drawPayoffSVG(legs, spotPrice, breakEvens);
    
    // Fill table
    populatePayoffTable(legs, spotPrice);
}

// Renders interactive SVG line graph with gradient fills and tooltips
function drawPayoffSVG(legs, spotPrice, breakEvens) {
    const container = document.getElementById('payoffGraphContainer');
    container.innerHTML = '';
    
    const width = container.clientWidth || 600;
    const height = container.clientHeight || 260;
    
    // Bounds for X-axis
    let xMin, xMax;
    const strikes = legs.map(l => l.strike);
    const minS = Math.min(...strikes, spotPrice);
    const maxS = Math.max(...strikes, spotPrice);
    const w = maxS - minS;
    xMin = minS - Math.max(w * 0.25, spotPrice * 0.04);
    xMax = maxS + Math.max(w * 0.25, spotPrice * 0.04);
    xMin = Math.max(0.1, xMin); // Stock price can't be <= 0
    
    // Evaluate curve points
    const steps = 120;
    const dataPoints = [];
    let yMinVal = Infinity;
    let yMaxVal = -Infinity;
    
    for (let i = 0; i <= steps; i++) {
        const price = xMin + (xMax - xMin) * (i / steps);
        const pnl = calculateNetPnL(legs, price);
        if (pnl < yMinVal) yMinVal = pnl;
        if (pnl > yMaxVal) yMaxVal = pnl;
        dataPoints.push({ price, pnl });
    }
    
    // Include zero line in Y axis limits
    if (yMinVal > 0) yMinVal = -yMaxVal * 0.1;
    if (yMaxVal < 0) yMaxVal = -yMinVal * 0.1;
    
    // Add vertical paddings
    const yRange = yMaxVal - yMinVal;
    yMinVal -= yRange * 0.12;
    yMaxVal += yRange * 0.12;
    
    const padding = { top: 30, right: 30, bottom: 40, left: 65 };
    
    const mapX = (price) => padding.left + ((price - xMin) / (xMax - xMin)) * (width - padding.left - padding.right);
    const mapY = (pnl) => padding.top + (1 - (pnl - yMinVal) / (yMaxVal - yMinVal)) * (height - padding.top - padding.bottom);
    
    const zeroY = mapY(0);
    
    // Build path strings
    let linePath = `M ${mapX(dataPoints[0].price)} ${mapY(dataPoints[0].pnl)} `;
    for (let i = 1; i < dataPoints.length; i++) {
        linePath += `L ${mapX(dataPoints[i].price)} ${mapY(dataPoints[i].pnl)} `;
    }
    
    let areaPath = `M ${mapX(xMin)} ${zeroY} `;
    dataPoints.forEach(pt => {
        areaPath += `L ${mapX(pt.price)} ${mapY(pt.pnl)} `;
    });
    areaPath += `L ${mapX(xMax)} ${zeroY} Z`;
    
    // Horizontal Zero line
    let zeroLineHtml = '';
    if (zeroY >= padding.top && zeroY <= height - padding.bottom) {
        zeroLineHtml = `<line x1="${padding.left}" y1="${zeroY}" x2="${width - padding.right}" y2="${zeroY}" stroke="rgba(255, 255, 255, 0.18)" stroke-width="1.5" stroke-dasharray="4" />`;
    }
    
    // Spot indicator
    const spotX = mapX(spotPrice);
    let spotLineHtml = '';
    if (spotX >= padding.left && spotX <= width - padding.right) {
        const spotPnl = calculateNetPnL(legs, spotPrice);
        spotLineHtml = `
            <line x1="${spotX}" y1="${padding.top}" x2="${spotX}" y2="${height - padding.bottom}" stroke="rgba(255, 170, 0, 0.5)" stroke-width="1.5" stroke-dasharray="2" />
            <circle cx="${spotX}" cy="${mapY(spotPnl)}" r="5.5" fill="#ffaa00" filter="url(#glow-spot)" />
            <text x="${spotX}" y="${padding.top - 10}" fill="#ffaa00" font-size="10" font-family="var(--font-heading)" text-anchor="middle" font-weight="600">Spot: ${Math.round(spotPrice)}</text>
        `;
    }
    
    // Break-even markers
    let breakEvenHtml = '';
    breakEvens.forEach(be => {
        const beX = mapX(be);
        if (beX >= padding.left && beX <= width - padding.right) {
            breakEvenHtml += `
                <circle cx="${beX}" cy="${zeroY}" r="4" fill="var(--accent)" />
                <text x="${beX}" y="${zeroY + 16}" fill="var(--accent)" font-size="9.5" text-anchor="middle" font-weight="600">${Math.round(be)}</text>
            `;
        }
    });
    
    // Grid Lines (X-axis ticks and labels)
    let gridLinesHtml = '';
    const numTicksX = 5;
    for (let i = 0; i <= numTicksX; i++) {
        const tickPrice = xMin + (xMax - xMin) * (i / numTicksX);
        const tx = mapX(tickPrice);
        gridLinesHtml += `
            <line x1="${tx}" y1="${padding.top}" x2="${tx}" y2="${height - padding.bottom}" stroke="rgba(255, 255, 255, 0.03)" stroke-width="1" />
            <text x="${tx}" y="${height - padding.bottom + 18}" fill="var(--text-secondary)" font-size="9" text-anchor="middle">${Math.round(tickPrice)}</text>
        `;
    }
    
    // Grid Lines (Y-axis ticks and labels)
    const numTicksY = 4;
    for (let i = 0; i <= numTicksY; i++) {
        const tickPnl = yMinVal + (yMaxVal - yMinVal) * (i / numTicksY);
        const ty = mapY(tickPnl);
        gridLinesHtml += `
            <line x1="${padding.left}" y1="${ty}" x2="${width - padding.right}" y2="${ty}" stroke="rgba(255, 255, 255, 0.03)" stroke-width="1" />
            <text x="${padding.left - 10}" y="${ty + 3.5}" fill="var(--text-secondary)" font-size="9" text-anchor="end">${Math.round(tickPnl).toLocaleString()}</text>
        `;
    }
    
    // SVG Assembly
    const svgContent = `
        <defs>
            <clipPath id="clip-profit">
                <rect x="0" y="0" width="${width}" height="${zeroY}" />
            </clipPath>
            <clipPath id="clip-loss">
                <rect x="0" y="${zeroY}" width="${width}" height="${height - zeroY}" />
            </clipPath>
            
            <linearGradient id="grad-profit" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stop-color="#00e676" stop-opacity="0.25" />
                <stop offset="100%" stop-color="#00e676" stop-opacity="0.0" />
            </linearGradient>
            
            <linearGradient id="grad-loss" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stop-color="#ff3d71" stop-opacity="0.0" />
                <stop offset="100%" stop-color="#ff3d71" stop-opacity="0.25" />
            </linearGradient>
            
            <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="3.5" result="blur" />
                <feComposite in="SourceGraphic" in2="blur" operator="over" />
            </filter>
            <filter id="glow-spot" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="4.5" result="blur" />
                <feComposite in="SourceGraphic" in2="blur" operator="over" />
            </filter>
        </defs>
        
        <!-- Grid and Axes -->
        ${gridLinesHtml}
        ${zeroLineHtml}
        
        <!-- Glow areas clipped at zero-line -->
        <path d="${areaPath}" fill="url(#grad-profit)" clip-path="url(#clip-profit)" />
        <path d="${areaPath}" fill="url(#grad-loss)" clip-path="url(#clip-loss)" />
        
        <!-- Payoff line -->
        <path d="${linePath}" fill="none" stroke="var(--accent)" stroke-width="2.5" filter="url(#glow)" />
        
        <!-- Overlays -->
        ${spotLineHtml}
        ${breakEvenHtml}
        
        <!-- Interactive crosshair and dots -->
        <line id="payoffCrosshair" x1="0" y1="${padding.top}" x2="0" y2="${height - padding.bottom}" stroke="rgba(0, 242, 254, 0.45)" stroke-width="1.2" stroke-dasharray="3" style="display: none;" />
        <circle id="payoffCrosshairDot" cx="0" cy="0" r="5" fill="var(--accent)" filter="url(#glow)" style="display: none;" />
        
        <!-- Transparent interactive overlay rectangle -->
        <rect id="payoffOverlay" x="${padding.left}" y="${padding.top}" width="${width - padding.left - padding.right}" height="${height - padding.top - padding.bottom}" fill="transparent" style="cursor: crosshair;" />
    `;
    
    container.innerHTML = `
        <svg width="100%" height="100%" viewBox="0 0 ${width} ${height}" style="overflow: visible;">
            ${svgContent}
        </svg>
    `;
    
    // Register Tooltip events
    const svgEl = container.querySelector('svg');
    let tooltip = container.querySelector('.payoff-tooltip');
    if (!tooltip) {
        tooltip = document.createElement('div');
        tooltip.className = 'payoff-tooltip';
        tooltip.style.position = 'absolute';
        tooltip.style.backgroundColor = 'rgba(11, 15, 25, 0.94)';
        tooltip.style.border = '1px solid var(--glass-border)';
        tooltip.style.padding = '8px 12px';
        tooltip.style.borderRadius = '8px';
        tooltip.style.color = '#fff';
        tooltip.style.fontSize = '12px';
        tooltip.style.pointerEvents = 'none';
        tooltip.style.display = 'none';
        tooltip.style.zIndex = '100';
        tooltip.style.boxShadow = '0 4px 25px rgba(0,0,0,0.6)';
        tooltip.style.backdropFilter = 'blur(6px)';
        container.style.position = 'relative';
        container.appendChild(tooltip);
    }
    
    const overlay = svgEl.getElementById('payoffOverlay');
    const crosshair = svgEl.getElementById('payoffCrosshair');
    const crosshairDot = svgEl.getElementById('payoffCrosshairDot');
    
    overlay.addEventListener('mousemove', (e) => {
        const rect = svgEl.getBoundingClientRect();
        const scaleX = width / rect.width;
        const scaleY = height / rect.height;
        const mouseX = (e.clientX - rect.left) * scaleX;
        const mouseY = (e.clientY - rect.top) * scaleY;
        
        const activeLeft = padding.left;
        const activeRight = width - padding.right;
        if (mouseX < activeLeft || mouseX > activeRight) {
            tooltip.style.display = 'none';
            if (crosshair) crosshair.style.display = 'none';
            if (crosshairDot) crosshairDot.style.display = 'none';
            return;
        }
        
        const fraction = (mouseX - activeLeft) / (activeRight - activeLeft);
        const p = xMin + fraction * (xMax - xMin);
        const pnl = calculateNetPnL(legs, p);
        const pctChange = ((p - spotPrice) / spotPrice) * 100;
        const reachProb = calculateOptionExpiryReachProb(spotPrice, p, state.volatility_daily || 0.015, state.monthly_days || 20);
        
        if (crosshair) {
            crosshair.setAttribute('x1', mouseX);
            crosshair.setAttribute('x2', mouseX);
            crosshair.style.display = 'block';
        }
        if (crosshairDot) {
            const cy = mapY(pnl);
            crosshairDot.setAttribute('cx', mouseX);
            crosshairDot.setAttribute('cy', cy);
            crosshairDot.style.display = 'block';
        }
        
        tooltip.style.display = 'block';
        tooltip.style.left = `${(mouseX / scaleX) + 15}px`;
        tooltip.style.top = `${(mouseY / scaleY) - 55}px`;
        
        const pnlColor = pnl >= 0 ? 'var(--support-color)' : 'var(--resistance-color)';
        const sign = pnl >= 0 ? '+' : '';
        
        tooltip.innerHTML = `
            <div style="font-weight:600; margin-bottom:4px; color:#ffaa00; font-family:var(--font-heading);">Price: ${p.toFixed(2)} (${pctChange >= 0 ? '+' : ''}${pctChange.toFixed(2)}%)</div>
            <div style="color:${pnlColor}; font-weight:bold; margin-bottom:4px;">PnL: ${sign}${Math.round(pnl).toLocaleString()}</div>
            <div style="color:var(--accent);">Reach Prob: <span style="font-weight:bold;">${reachProb}%</span></div>
        `;
    });
    
    overlay.addEventListener('mouseleave', () => {
        tooltip.style.display = 'none';
        if (crosshair) crosshair.style.display = 'none';
        if (crosshairDot) crosshairDot.style.display = 'none';
    });
}

// Populates target prices payoff table with reach probabilities
function populatePayoffTable(legs, spotPrice) {
    const tableBody = document.querySelector('#payoffTable tbody');
    tableBody.innerHTML = '';
    
    const pctSteps = [-8, -6, -4, -2, -1, 0, 1, 2, 4, 6, 8];
    const volatilityDaily = state.volatility_daily || 0.015;
    const tradingDays = state.monthly_days || 20;
    
    pctSteps.forEach(pct => {
        const targetPrice = spotPrice * (1 + pct / 100);
        const pnl = calculateNetPnL(legs, targetPrice);
        const reachProb = calculateOptionExpiryReachProb(spotPrice, targetPrice, volatilityDaily, tradingDays);
        
        const row = document.createElement('tr');
        
        const changeSign = pct > 0 ? '+' : '';
        const pnlSign = pnl >= 0 ? '+' : '';
        const pnlClass = pnl >= 0 ? 'profit-color' : 'loss-color';
        
        let outcomeBadge = '';
        if (pnl > 0.01) {
            outcomeBadge = '<span class="badge support">Profit</span>';
        } else if (pnl < -0.01) {
            outcomeBadge = '<span class="badge resistance">Loss</span>';
        } else {
            outcomeBadge = '<span class="badge" style="background-color: var(--mixed-glow); color: var(--mixed-color); border: 1px solid rgba(255, 170, 0, 0.3);">BE</span>';
        }
        
        row.innerHTML = `
            <td><strong>${targetPrice.toFixed(2)}</strong></td>
            <td>${changeSign}${pct}%</td>
            <td><span class="${pnlClass}"><strong>${pnlSign}${Math.round(pnl).toLocaleString()}</strong></span></td>
            <td><span style="color: var(--accent); font-weight:700;">${reachProb}%</span></td>
            <td>${outcomeBadge}</td>
        `;
        tableBody.appendChild(row);
    });
}
