"use client";

import { useEffect, useMemo, useState } from "react";
import * as d3 from "d3";
import { Activity, ArrowDownRight, ArrowUpRight, BarChart3, CandlestickChart, ChevronDown, CircleHelp, Command, Database, Download, Globe2, LayoutDashboard, Menu, Moon, MoreHorizontal, Search, ShieldCheck, Sun, Waves } from "lucide-react";

type Market = { market_id: string; asset_class: string; venue: string; coin: string; observations: number; annualized_volatility: number | null; realized_variance: number | null; eligible_pair_pct: number; unknown_gaps: number };
type Point = { minute: string; close: number; log_return: number | null; gap_minutes: number; status: string };
type Overview = { dataset: { revision: string; start: string; end: string; candles: number; markets: number; venues: number; unknown_gaps: number }; rankings: Market[]; methodology: { return: string; gap_policy: string; annualization: string; confidence: string } };
type SeriesPayload = { market_id: string; policy: string; observations: Point[] };
type VolEvent = { market_id: string; asset_class: string; venue: string; coin: string; start: string; end: string; peak_minute: string; peak_z_score: number; maximum_absolute_return: number; event_annualized_volatility: number | null; prior_annualized_volatility: number | null; baseline_returns: number; abnormal_minutes: number; severity: string };
type CorrelationPair = { market_a: string; market_b: string; paired_observations: number; common_start: string; common_end: string; correlation: number };
type PersistenceResult = { market_id: string; observations: number; max_lag: number; autocorrelation: number[]; partial_autocorrelation: number[]; ljung_box_lag: number; ljung_box_q: number; ljung_box_p: number; arch_lm_lag: number; arch_lm: number; arch_lm_p: number; method_version: string };
type RegimePoint = { market_id: string; hour: string; realized_volatility: number; eligible_returns: number; historical_percentile: number; regime: "low" | "medium" | "high"; baseline_observations: number };
type DailyEstimator = { day: string; observed_candles: number; eligible_returns: number; coverage_gate: boolean; close_to_close_volatility: number | null; downside_realized_volatility: number | null; upside_realized_volatility: number | null; bipower_variation: number | null; jump_variation: number | null; parkinson_variance: number | null; garman_klass_variance: number | null; rogers_satchell_variance: number | null; yang_zhang_volatility: number | null };
type Forecast = { market_id: string; horizon: string; model: string; origin: string; target_start: string; target_end: string; forecast_variance: number; realized_variance: number; training_observations: number; split: string; ewma_lambda: number };
type Evaluation = { market_id: string; horizon: string; model: string; split: string; forecast_count: number; mae: number; rmse: number; qlike: number; forecast_bias: number; train_fraction: number; min_hour_returns: number; ewma_lambda: number };

const nav = [
  { key: "overview", name: "Overview", icon: LayoutDashboard, group: "WORKSPACE" },
  { key: "markets", name: "Markets", icon: Globe2 }, { key: "volatility", name: "Volatility", icon: Waves },
  { key: "compare", name: "Compare", icon: ArrowUpRight }, { key: "heatmap", name: "Heatmap", icon: BarChart3 },
  { key: "events", name: "Events", icon: Activity }, { key: "clustering", name: "Clustering", icon: BarChart3 },
  { key: "regimes", name: "Regimes", icon: CandlestickChart }, { key: "correlations", name: "Correlations", icon: Activity },
  { key: "research", name: "Research lab", icon: Command, group: "RESEARCH" }, { key: "evaluation", name: "Evaluation", icon: BarChart3 },
  { key: "data", name: "Data & coverage", icon: Database, group: "SYSTEM" }, { key: "methodology", name: "Methodology", icon: CircleHelp },
];
const number = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const pct = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? "—" : `${(n * 100).toFixed(1)}%`;
const fmtDate = (s?: string) => s ? new Date(s).toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric", timeZone: "UTC" }) : "—";

export default function Home() {
  const [section, setSection] = useState("overview"); const [theme, setTheme] = useState("dark"); const [data, setData] = useState<Overview | null>(null);
  const [points, setPoints] = useState<Point[]>([]); const [marketDetail, setMarketDetail] = useState<Market | null>(null); const [selected, setSelected] = useState("perp|hyperliquid|BTC");
  const [assetClass, setAssetClass] = useState("perp"); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { let active = true; fetch("/api/overview", { cache: "no-store" }).then(async (r) => { if (!r.ok) throw new Error((await r.json()).error || "Analytical API is unavailable"); return r.json() as Promise<Overview>; }).then((v) => { if (active) { setData(v); setError(""); } }).catch((e: Error) => { if (active) setError(e.message); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, []);
  useEffect(() => { if (!data) return; let active = true; fetch(`/api/series?search=${encodeURIComponent(selected)}&limit=2000`, { cache: "no-store" }).then(async (r) => { if (!r.ok) throw new Error((await r.json()).error || "Series unavailable"); return r.json() as Promise<SeriesPayload>; }).then((v) => { if (active) setPoints(v.observations); }).catch(() => { if (active) setPoints([]); }); return () => { active = false; }; }, [data, selected]);
  const markets = useMemo(() => (data?.rankings || []).filter((m) => m.asset_class === assetClass), [data, assetClass]);
  useEffect(() => {
    if (!data || data.rankings.some((m) => m.market_id === selected)) return;
    let active = true;
    const query = new URLSearchParams({ asset_class: assetClass, market_id: selected, limit: "1" });
    fetch("/api/markets?" + query, { cache: "no-store" })
      .then((r) => r.json() as Promise<{ markets: Market[] }>)
      .then((v) => { if (active) setMarketDetail(v.markets[0] || null); })
      .catch(() => { if (active) setMarketDetail(null); });
    return () => { active = false; };
  }, [data, selected, assetClass]);
  const chosen = data?.rankings.find((m) => m.market_id === selected) || (marketDetail?.market_id === selected ? marketDetail : undefined); const title = nav.find((n) => n.key === section)?.name || "Overview";
  const marketOptions = (data?.rankings || []).filter((m) => m.asset_class === assetClass);
  if (chosen?.asset_class === assetClass && !marketOptions.some((m) => m.market_id === selected)) marketOptions.unshift(chosen);
  const go = (key: string) => setSection(key);
  return <div className="app-shell">
    <aside className={`sidebar ${mobileOpen ? "sidebar-open" : ""}`}>
      <div className="brand"><div className="brand-mark"><Activity size={18} strokeWidth={2.3} /></div><div><strong>VOLATILITY</strong><span>OBSERVATORY</span></div><button className="icon-button mobile-close" onClick={() => setMobileOpen(false)} aria-label="Close navigation">×</button></div>
      <div className="workspace-switch"><div className="workspace-icon">R</div><div className="workspace-name"><strong>Research desk</strong><span>Personal workspace</span></div><ChevronDown size={15} /></div>
      <nav aria-label="Primary navigation">{nav.map((item) => <div key={item.key}>{item.group && <div className="nav-group">{item.group}</div>}<button data-nav={item.key} className={`nav-item ${section === item.key ? "active" : ""}`} onClick={() => { go(item.key); setMobileOpen(false); }} aria-current={section === item.key ? "page" : undefined}><item.icon size={17} strokeWidth={1.8} /><span>{item.name}</span>{item.key === "events" && <span className="nav-count">—</span>}</button></div>)}</nav>
      <div className="sidebar-bottom"><div className="system-status"><span className={`status-dot ${data ? "green" : "amber"}`} /><span>{data ? "Local dataset connected" : "Dataset not connected"}</span></div><div className="profile"><div className="avatar">RJ</div><div className="workspace-name"><strong>Researcher</strong><span>Local session</span></div><MoreHorizontal size={18} /></div></div>
    </aside>
    {mobileOpen && <button className="scrim" onClick={() => setMobileOpen(false)} aria-label="Close navigation overlay" />}
    <main className="main-area">
      <header className="topbar"><div className="topbar-left"><button className="icon-button mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><Menu size={19} /></button><div className="breadcrumb"><span>Workspace</span><b>/</b><strong>{title}</strong></div></div><div className="topbar-actions"><button className="search-box" onClick={() => go("markets")}><Search size={15} /><span>Browse markets...</span></button><button className="icon-button" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}>{theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}</button><div className="topbar-avatar">RJ</div></div></header>
      <div className="page-content">
        <div className="page-heading"><div><div className="eyebrow"><span className="pulse-dot" /> MARKET INTELLIGENCE <span className="eyebrow-divider">/</span> HISTORICAL RESEARCH</div><h1>{title === "Overview" ? "Market overview" : title}</h1><p className="subtitle">A research-grade view of volatility across Hyperliquid markets.</p></div><div className="heading-actions"><button className="button-secondary" onClick={() => window.location.reload()}><Activity size={15} /> Refresh data</button><a className="button-primary" href="/api/export"><Download size={15} /> Export</a></div></div>
        {error && <div className="notice notice-error"><Database size={18} /><div><strong>Connect a processed dataset</strong><span>{error}</span></div><button onClick={() => go("methodology")}>Setup guide →</button></div>}
        <div className="filter-bar"><div className="filter-left"><label className="filter-label">ASSET CLASS</label><select aria-label="Asset class" value={assetClass} onChange={(e) => { const next = e.target.value; setAssetClass(next); const first = data?.rankings.find((m) => m.asset_class === next); if (first) setSelected(first.market_id); }}><option value="perp">Perpetuals</option><option value="spot">Spot</option><option value="outcome">Outcomes</option></select><span className="filter-separator" /><label className="filter-label">MARKET</label><select aria-label="Market" value={selected} onChange={(e) => setSelected(e.target.value)}>{marketOptions.map((m) => <option key={m.market_id} value={m.market_id}>{m.coin} · {m.venue}</option>)}</select></div><div className="filter-right"><span className="utc-tag">UTC</span><span className="live-indicator"><span /> HISTORICAL SNAPSHOT</span></div></div>
        {section === "overview" ? <OverviewPage data={data} points={points} chosen={chosen} loading={loading} markets={markets} setSelected={setSelected} assetClass={assetClass} setAssetClass={setAssetClass} go={go} /> : section === "volatility" ? <EstimatorsPage marketId={selected} /> : section === "markets" ? <MarketsPage data={data} setSelected={setSelected} assetClass={assetClass} go={go} /> : section === "compare" ? <ComparePage markets={data?.rankings || []} selected={selected} /> : section === "heatmap" ? <RegimeHeatmapPage /> : section === "events" ? <EventsPage /> : section === "correlations" ? <CorrelationsPage /> : section === "clustering" ? <PersistencePage marketId={selected} /> : section === "regimes" ? <RegimesPage marketId={selected} /> : section === "research" ? <ResearchPage marketId={selected} /> : section === "evaluation" ? <EvaluationPage marketId={selected} /> : section === "data" ? <DataPage data={data} /> : section === "methodology" ? <MethodologyPage /> : <UnavailablePage title={title} go={go} />}
        <footer className="page-footer"><span>VOLATILITY OBSERVATORY <i>·</i> HISTORICAL MARKET RESEARCH</span><span>{data ? `SOURCE REVISION ${data.dataset.revision.slice(0, 8)}` : "AWAITING LOCAL DATASET"}<i>·</i> ALL TIMES UTC</span></footer>
      </div>
    </main>
  </div>;
}

function OverviewPage({ data, points, chosen, loading, markets, setSelected, assetClass, setAssetClass, go }: { data: Overview | null; points: Point[]; chosen?: Market; loading: boolean; markets: Market[]; setSelected: (s: string) => void; assetClass: string; setAssetClass: (s: string) => void; go: (s: string) => void }) {
  const lastPrice = points.at(-1)?.close; const firstPrice = points[0]?.close; const move = firstPrice && lastPrice ? lastPrice / firstPrice - 1 : null; const eligiblePairs = chosen ? Math.round(chosen.observations * chosen.eligible_pair_pct / 100) : 0;
  return <>
    <section className="metric-grid" aria-label="Market summary"><Metric title="Realized volatility" value={pct(chosen?.annualized_volatility)} unit="ANN. · STRICT 1M" delta={chosen?.observations ? `${number.format(chosen.observations)} bars` : "Awaiting data"} icon={<Waves size={17} />} tone="blue" /><Metric title="Realized variance" value={chosen?.realized_variance == null ? "—" : chosen.realized_variance.toExponential(2)} unit="Σ LOG RETURNS²" delta={chosen ? `${number.format(eligiblePairs)} eligible returns` : "No eligible pairs"} icon={<Activity size={17} />} tone="purple" /><Metric title="Observed market move" value={move == null ? "—" : `${move > 0 ? "+" : ""}${(move * 100).toFixed(2)}%`} unit="DISPLAYED WINDOW MOVE" delta={chosen ? `${chosen.coin} · ${chosen.venue}` : "—"} icon={move != null && move >= 0 ? <ArrowUpRight size={18} /> : <ArrowDownRight size={18} />} tone="green" /><Metric title="Unknown gaps" value={chosen ? number.format(chosen.unknown_gaps) : "—"} unit="UNFILLED INTERVALS" delta="Not assumed inactive" icon={<ShieldCheck size={17} />} tone="amber" /></section>
    <section className="chart-card"><div className="card-head"><div><div className="card-title-row"><h2>Observed market price</h2><span className="method-pill">OBSERVED · STRICT 1M</span></div><p>Close price for <b>{chosen?.coin || "selected market"}</b>.</p></div><div className="method-pill">1M SAMPLE</div></div><div className="chart-legend"><span><i className="legend-price" /> CLOSE PRICE <b>{lastPrice ? lastPrice.toLocaleString(undefined, { maximumFractionDigits: 4 }) : "—"}</b></span><span><i className="legend-vol" /> ELIGIBLE 1M RETURNS <b>{number.format(points.filter((p) => p.log_return !== null).length)}</b></span><span className="chart-note">Gaps longer than 1 minute are left blank</span></div><MarketChart points={points} loading={loading} /><div className="chart-footer"><span>{fmtDate(points[0]?.minute)} — {fmtDate(points.at(-1)?.minute)}</span><span className="coverage-note"><i /> PRICE OBSERVED <i className="unknown-swatch" /> UNKNOWN GAP</span></div></section>
    <section className="lower-grid"><div className="panel ranking-panel"><div className="panel-head"><div><div className="card-title-row"><h2>Highest realized volatility</h2><span className="count-pill">{markets.length} MARKETS</span></div><p>Ranked by observed eligible 1-minute return dispersion.</p></div><button className="text-action" onClick={() => setAssetClass(assetClass === "perp" ? "spot" : "perp")}>{assetClass === "perp" ? "View spot" : "View perps"} <span>→</span></button></div><div className="table-wrap"><table><thead><tr><th>MARKET</th><th>VENUE</th><th>ANN. VOL</th><th>OBSERVATIONS</th><th>PAIR SHARE</th></tr></thead><tbody>{loading && <tr><td colSpan={5} className="table-empty">Loading processed data…</td></tr>}{!loading && markets.slice().sort((a, b) => (b.annualized_volatility || -1) - (a.annualized_volatility || -1)).slice(0, 6).map((m, i) => <tr key={m.market_id} onClick={() => setSelected(m.market_id)} className="click-row"><td><div className="market-cell"><span className={`coin-icon coin-${i % 5}`}>{m.coin.slice(0, 1)}</span><div><strong>{m.coin}</strong><small>{m.asset_class.toUpperCase()}</small></div></div></td><td className="muted-cell">{m.venue}</td><td><strong className="vol-value">{pct(m.annualized_volatility)}</strong><div className="mini-bar"><i style={{ width: `${Math.min((m.annualized_volatility || 0) * 100, 100)}%` }} /></div></td><td className="muted-cell">{number.format(m.observations)}</td><td><span className="quality-chip"><i />{m.eligible_pair_pct.toFixed(0)}% paired</span></td></tr>)}{!loading && markets.length === 0 && <tr><td colSpan={5} className="table-empty">No {assetClass} markets in the processed dataset.</td></tr>}</tbody></table></div><div className="panel-bottom"><span>Conditional on exact adjacent-minute observations</span><button className="text-action" onClick={() => go("markets")}>View all markets →</button></div></div>
      <div className="panel coverage-panel"><div className="panel-head"><div><h2>Dataset coverage</h2><p>Discovered from ingested source files.</p></div><span className="icon-button subtle" aria-hidden="true"><CircleHelp size={16} /></span></div><div className="coverage-date"><span>OBSERVATION WINDOW</span><strong>{fmtDate(data?.dataset.start)} <i>→</i> {fmtDate(data?.dataset.end)}</strong><small>{data?.dataset.revision ? `Revision ${data.dataset.revision.slice(0, 10)}` : "No source revision available"}</small></div><div className="coverage-stats"><div><strong>{data ? compact.format(data.dataset.candles) : "—"}</strong><span>VALID CANDLES</span></div><div><strong>{data ? number.format(data.dataset.markets) : "—"}</strong><span>MARKETS</span></div><div><strong>{data ? number.format(data.dataset.venues) : "—"}</strong><span>VENUES</span></div></div><div className="coverage-callout"><ShieldCheck size={15} /><span>Unresolved gaps remain unknown; no prices are forward-filled.</span></div><button className="coverage-link" onClick={() => go("data")}>Explore data quality <span>↗</span></button></div></section>
    <section className="notice notice-info"><div className="notice-icon"><CircleHelp size={16} /></div><div><strong>How to read this view</strong><span>Volatility is an annualized sample standard deviation of exact adjacent-minute log returns. It is conditional on observed one-minute pairs and is not a complete-clock estimate. See <button onClick={() => go("methodology")}>methodology</button>.</span></div></section>
  </>;
}

function Metric({ title, value, unit, delta, icon, tone }: { title: string; value: string; unit: string; delta: string; icon: React.ReactNode; tone: string }) { return <article className="metric-card"><div className="metric-top"><span>{title}</span><i className={`metric-icon ${tone}`}>{icon}</i></div><div className="metric-value">{value}</div><div className="metric-unit">{unit}</div><div className="metric-bottom"><span className="metric-context">{delta}</span></div></article>; }

function MarketChart({ points, loading }: { points: Point[]; loading: boolean }) {
const [tooltip, setTooltip] = useState<{ x: number; y: number; point: Point } | null>(null);
  const rows = useMemo(() => points.filter((p) => Number.isFinite(+p.close)), [points]);
  const view = useMemo(() => { if (!rows.length) return null; const width = 1100, height = 330, margin = { top: 18, right: 22, bottom: 34, left: 72 }; const domain = d3.extent(rows, (d) => new Date(d.minute)) as [Date, Date]; const x = d3.scaleTime().domain(domain).range([margin.left, width - margin.right]); const ext = d3.extent(rows, (d) => d.close) as [number, number]; const pad = (ext[1] - ext[0]) * .1 || ext[1] * .01 || 1; const y = d3.scaleLinear().domain([ext[0] - pad, ext[1] + pad]).nice().range([height - margin.bottom, margin.top]); const line = d3.line<Point>().x((d) => x(new Date(d.minute))).y((d) => y(d.close)).curve(d3.curveMonotoneX); const segments: Point[][] = []; for (const point of rows) { if (!segments.length || point.gap_minutes > 1) segments.push([point]); else segments[segments.length - 1].push(point); } return { width, height, margin, x, y, line, segments }; }, [rows]);
  if (loading) return <div className="chart-placeholder"><div className="chart-skeleton" /><span>Loading historical observations…</span></div>;
  if (!rows.length || !view) return <div className="chart-placeholder no-data"><div className="empty-chart-icon"><Activity size={22} /></div><strong>No historical series available</strong><span>Ingest and process source Parquet files to populate this chart.</span></div>;
  return <div className="chart-wrap" onPointerLeave={() => setTooltip(null)}><svg viewBox={`0 0 ${view.width} ${view.height}`} role="img" aria-label="Historical market close price with unknown source gaps visibly separated" className="price-chart"><defs><linearGradient id="price-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--chart-fill)" stopOpacity=".32" /><stop offset="100%" stopColor="var(--chart-fill)" stopOpacity="0" /></linearGradient><clipPath id="plot-clip"><rect x={view.margin.left} y={view.margin.top} width={view.width - view.margin.left - view.margin.right} height={view.height - view.margin.top - view.margin.bottom} /></clipPath></defs>
    {view.y.ticks(5).map((v) => <g key={v} className="chart-grid"><line x1={view.margin.left} x2={view.width - view.margin.right} y1={view.y(v)} y2={view.y(v)} /><text x={view.margin.left - 12} y={view.y(v) + 4} textAnchor="end">{d3.format("~s")(v)}</text></g>)}{view.x.ticks(6).map((v) => <g key={+v}><line className="x-grid" x1={view.x(v)} x2={view.x(v)} y1={view.margin.top} y2={view.height - view.margin.bottom} /><text className="axis-label" x={view.x(v)} y={view.height - 9} textAnchor="middle">{d3.utcFormat("%b %d · %H:%M")(v)}</text></g>)}
    <g clipPath="url(#plot-clip)">{view.segments.map((segment, i) => <path key={`area-${i}`} d={d3.area<Point>().x((d) => view.x(new Date(d.minute))).y0(view.height - view.margin.bottom).y1((d) => view.y(d.close)).curve(d3.curveMonotoneX)(segment) || ""} fill="url(#price-fill)" />)}{rows.map((d, i) => d.gap_minutes > 1 && i > 0 ? <rect key={`gap-${i}`} className="gap-band" x={view.x(new Date(rows[i - 1].minute))} y={view.margin.top} width={Math.max(2, view.x(new Date(d.minute)) - view.x(new Date(rows[i - 1].minute)))} height={view.height - view.margin.top - view.margin.bottom} /> : null)}{view.segments.map((segment, i) => <path key={`line-${i}`} className="price-line" d={view.line(segment) || ""} />)}{rows.filter((_, i) => i % Math.max(1, Math.floor(rows.length / 200)) === 0).map((p, i) => <circle key={i} className="chart-hit" cx={view.x(new Date(p.minute))} cy={view.y(p.close)} r={4} onPointerEnter={(e) => { const rect = (e.target as SVGCircleElement).ownerSVGElement?.getBoundingClientRect(); if (rect) setTooltip({ x: e.clientX - rect.left, y: e.clientY - rect.top, point: p }); }} />)}</g>
  </svg>{tooltip && <div className="chart-tooltip" style={{ left: Math.min(tooltip.x + 10, 690), top: Math.max(tooltip.y - 46, 10) }}><strong>{new Date(tooltip.point.minute).toLocaleString("en-US", { timeZone: "UTC", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })} UTC</strong><span>Close <b>{tooltip.point.close.toLocaleString(undefined, { maximumFractionDigits: 5 })}</b></span><span>Return <b>{tooltip.point.log_return == null ? "—" : `${(tooltip.point.log_return * 100).toFixed(3)}%`}</b></span></div>}</div>;
}

function MarketsPage({ data, setSelected, assetClass, go }: { data: Overview | null; setSelected: (s: string) => void; assetClass: string; go: (s: string) => void }) {
  const [rows, setRows] = useState<Market[]>([]);
  const [sort, setSort] = useState("observations");
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setBusy(true);
      const query = new URLSearchParams({ asset_class: assetClass, limit: "500" });
      if (search.trim()) query.set("search", search.trim());
      fetch("/api/markets?" + query, { cache: "no-store" })
        .then(async (r) => { if (!r.ok) throw new Error((await r.json()).error || "Market query failed"); return r.json() as Promise<{ markets: Market[] }>; })
        .then((v) => { if (active) { setRows(v.markets); setError(""); setPage(0); } })
        .catch((e: Error) => { if (active) setError(e.message); })
        .finally(() => { if (active) setBusy(false); });
    }, 200);
    return () => { active = false; window.clearTimeout(timer); };
  }, [assetClass, search]);
  const sorted = [...rows].sort((a, b) => sort === "observations" ? b.observations - a.observations : (b.annualized_volatility ?? -Infinity) - (a.annualized_volatility ?? -Infinity));
  const pageSize = 40;
  const pageRows = sorted.slice(page * pageSize, (page + 1) * pageSize);
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  return <section className="panel data-panel">
    <div className="panel-head"><div><h2>Market universe</h2><p>Composite identity preserves asset class, venue, and original market symbol. Results reflect locally ingested files.</p></div><span className="count-pill">{number.format(data?.dataset.markets || 0)} DISCOVERED</span></div>
    <div className="market-tools"><label><Search size={14} /><input aria-label="Search market symbols" placeholder="Search symbols or venue" value={search} onChange={(e) => setSearch(e.target.value)} /></label><span>Up to 500 matching markets · {assetClass.toUpperCase()}</span></div>
    {error && <div className="notice notice-error"><Database size={16} /><span>{error}</span></div>}
    <div className="table-wrap"><table><thead><tr><th>MARKET</th><th>VENUE</th><th>ASSET CLASS</th><th><button onClick={() => setSort(sort === "volatility" ? "observations" : "volatility")}>VOL / OBS. ↕</button></th><th>ADJACENT-PAIR SHARE</th></tr></thead><tbody>
      {pageRows.map((m) => <tr key={m.market_id} onClick={() => { setSelected(m.market_id); go("overview"); }} className="click-row"><td><strong>{m.coin}</strong><small className="market-id">{m.market_id}</small></td><td>{m.venue}</td><td><span className="class-pill">{m.asset_class}</span></td><td>{pct(m.annualized_volatility)} <small>{number.format(m.observations)} bars</small></td><td>{m.eligible_pair_pct.toFixed(1)}%</td></tr>)}
      {busy && <tr><td colSpan={5} className="table-empty">Loading market records…</td></tr>}
      {!busy && !pageRows.length && <tr><td colSpan={5} className="table-empty">No matching market records.</td></tr>}
    </tbody></table></div>
    <div className="market-pagination"><span>Showing {sorted.length ? page * pageSize + 1 : 0}–{Math.min((page + 1) * pageSize, sorted.length)} of {number.format(sorted.length)} returned</span><div><button disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button><span>{page + 1} / {pageCount}</span><button disabled={page + 1 >= pageCount} onClick={() => setPage(page + 1)}>Next</button></div></div>
  </section>;
}

function EventsPage() {
  const [events, setEvents] = useState<VolEvent[]>([]);
  const [summary, setSummary] = useState({ total_events: 0, severe_or_extreme: 0, affected_markets: 0, largest_score: null as number | null });
  const [selected, setSelected] = useState<VolEvent | null>(null);
  const [severity, setSeverity] = useState("all");
  const [page, setPage] = useState(0);
  const pageSize = 25;
  const [matchingEvents, setMatchingEvents] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ limit: String(pageSize), offset: String(page * pageSize) });
    if (severity !== "all") query.set("severity", severity);
    fetch(`/api/events?${query}`, { cache: "no-store" })
      .then(async (r) => { if (!r.ok) throw new Error((await r.json()).error || "Event query failed"); return r.json() as Promise<{ events: VolEvent[]; summary: typeof summary; matching_events: number; method: string }>; })
      .then((v) => { if (active) { setEvents(v.events); setSummary(v.summary); setMatchingEvents(v.matching_events); setError(""); } })
      .catch((e: Error) => { if (active) setError(e.message); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [severity, page]);
  return <div className="research-grid">
    <section className="metric-grid event-metrics" aria-label="Volatility event summary">
      <Metric title="Detected events" value={busy ? "…" : number.format(summary.total_events)} unit="IN COMPUTED SAMPLE" delta="Causal rolling z-score" icon={<Activity size={17} />} tone="blue" />
      <Metric title="Severe or extreme" value={number.format(summary.severe_or_extreme)} unit="ALL COMPUTED EVENTS" delta="Configurable score thresholds" icon={<ShieldCheck size={17} />} tone="amber" />
      <Metric title="Markets affected" value={number.format(summary.affected_markets)} unit="IN COMPUTED SAMPLE" delta="40 highest-observation markets" icon={<Globe2 size={17} />} tone="green" />
      <Metric title="Largest score" value={summary.largest_score == null ? "—" : `${summary.largest_score.toFixed(1)}σ`} unit="ABSOLUTE Z-SCORE" delta="Prior 24-hour baseline" icon={<Waves size={17} />} tone="purple" />
    </section>
    <section className="panel data-panel"><div className="panel-head"><div><h2>Historical volatility events</h2><p>Grouped consecutive abnormal minutes. Baselines use only earlier returns.</p></div><label className="severity-filter">SEVERITY<select aria-label="Filter event severity" value={severity} onChange={(e) => { setSeverity(e.target.value); setPage(0); setSelected(null); }}><option value="all">All severities</option><option value="minor">Minor</option><option value="elevated">Elevated</option><option value="severe">Severe</option><option value="extreme">Extreme</option></select></label></div>
      {error && <div className="notice notice-error"><Database size={16} /><span>{error}</span></div>}
      <div className="table-wrap"><table><thead><tr><th>SEVERITY</th><th>MARKET</th><th>PEAK TIME (UTC)</th><th>PEAK SCORE</th><th>MAX RETURN</th><th>BASELINE N</th><th>DURATION</th></tr></thead><tbody>
        {events.map((event) => <tr key={`${event.market_id}:${event.start}`} onClick={() => setSelected(selected?.start === event.start && selected?.market_id === event.market_id ? null : event)} className="click-row"><td><span className={`severity-pill severity-${event.severity}`}>{event.severity}</span></td><td><strong>{event.coin}</strong><small className="market-id">{event.venue}</small></td><td>{new Date(event.peak_minute).toLocaleString("en-US", { timeZone: "UTC", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}</td><td>{event.peak_z_score.toFixed(1)}σ</td><td>{(event.maximum_absolute_return * 100).toFixed(2)}%</td><td>{number.format(event.baseline_returns)}</td><td>{event.abnormal_minutes} min</td></tr>)}
        {busy && <tr><td colSpan={7} className="table-empty">Loading causal event results…</td></tr>}
        {!busy && !error && !events.length && <tr><td colSpan={7} className="table-empty">No events meet the configured history and threshold requirements.</td></tr>}
      </tbody></table></div>
      <div className="market-pagination"><span>Showing {matchingEvents ? page * pageSize + 1 : 0}–{Math.min((page + 1) * pageSize, matchingEvents)} of {number.format(matchingEvents)} matching events</span><div><button disabled={page === 0 || busy} onClick={() => setPage(page - 1)}>Previous</button><span>{page + 1} / {Math.max(1, Math.ceil(matchingEvents / pageSize))}</span><button disabled={(page + 1) * pageSize >= matchingEvents || busy} onClick={() => setPage(page + 1)}>Next</button></div></div>
      {selected && <div className="event-detail"><div><span className={`severity-pill severity-${selected.severity}`}>{selected.severity}</span><h3>{selected.coin} · {selected.venue}</h3><p>{selected.start} to {selected.end} UTC · peak at {selected.peak_minute} UTC</p></div><dl><div><dt>Peak z-score</dt><dd>{selected.peak_z_score.toFixed(2)}σ</dd></div><div><dt>Prior annualized volatility</dt><dd>{pct(selected.prior_annualized_volatility)}</dd></div><div><dt>Event annualized volatility</dt><dd>{pct(selected.event_annualized_volatility)}</dd></div><div><dt>Baseline returns</dt><dd>{number.format(selected.baseline_returns)}</dd></div></dl><small>The event detector compares each eligible return with the prior 24 hours, requires at least 600 baseline returns, flags |z| ≥ 4, and joins adjacent abnormal minutes. Annualized fields are descriptive; this event view is retrospective.</small></div>}
      <div className="methodology-footnote">Detection is causal at each event timestamp. Severity thresholds: minor ≥4σ, elevated ≥6σ, severe ≥8σ, extreme ≥10σ. Coverage is limited to the 40 markets with the most observations in the selected data build.</div>
    </section>
  </div>;
}

function CorrelationsPage() {
  const [mode, setMode] = useState("returns");
  const [payload, setPayload] = useState<{ markets: string[]; pairs: CorrelationPair[] } | null>(null);
  const [loadedMode, setLoadedMode] = useState("");
  const [error, setError] = useState("");
  const busy = loadedMode !== mode;
  useEffect(() => {
    let active = true;
    fetch(`/api/correlations?mode=${mode}&limit=5000`, { cache: "no-store" })
      .then(async (r) => { if (!r.ok) throw new Error((await r.json()).error || "Correlation query failed"); return r.json() as Promise<{ markets: string[]; pairs: CorrelationPair[] }>; })
      .then((v) => { if (active) { setPayload(v); setLoadedMode(mode); setError(""); } })
      .catch((e: Error) => { if (active) { setError(e.message); setLoadedMode(mode); } });
    return () => { active = false; };
  }, [mode]);
  const labels = payload?.markets || [];
  const pairs = payload?.pairs || [];
  const pairMap = new Map(pairs.map((p) => [JSON.stringify([p.market_a, p.market_b]), p]));
  const size = Math.max(360, labels.length * 18 + 130);
  const cell = labels.length ? (size - 112) / labels.length : 0;
  const color = d3.scaleDiverging([-1, 0, 1], d3.interpolateRdBu);
  return <div className="research-grid">
    <section className="panel data-panel"><div className="panel-head"><div><h2>Aligned market relationships</h2><p>Only same-minute pairs of observed, eligible returns are compared.</p></div><label className="severity-filter">MEASURE<select aria-label="Correlation measure" value={mode} onChange={(e) => setMode(e.target.value)}><option value="returns">Signed returns</option><option value="absolute">Absolute returns</option><option value="squared">Squared returns</option></select></label></div>
      {error && <div className="notice notice-error"><Database size={16} /><span>{error}</span></div>}
      {busy ? <div className="table-empty">Loading precomputed aligned pairs…</div> : labels.length ? <><div className="matrix-legend"><span>−1 negative</span><i /><span>0</span><i /><span>+1 positive</span><span>{number.format(pairs.length)} observed pairs</span></div><div className="matrix-scroll"><svg className="correlation-matrix" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${mode} correlation matrix for ${labels.length} sampled markets`}>
        {labels.map((id, i) => { const label = id.split("|").at(-1) || id; const at = 100 + i * cell; return <g key={`label-${id}`}><text className="matrix-y-label" x="96" y={at + cell * .72} textAnchor="end">{label}</text><text className="matrix-x-label" transform={`translate(${at + cell * .72}, 96) rotate(-55)`}>{label}</text></g>; })}
        {labels.flatMap((a, row) => labels.map((b, column) => {
          const atX = 100 + column * cell; const atY = 100 + row * cell;
          const same = a === b;
          const ordered = a < b ? [a, b] : [b, a];
          const pair = pairMap.get(JSON.stringify(ordered));
          const value = same ? 1 : pair?.correlation;
          return <rect key={`${row}:${column}`} x={atX} y={atY} width={Math.max(1, cell - 1)} height={Math.max(1, cell - 1)} rx="2" fill={value == null ? "var(--matrix-missing)" : color(value)}><title>{a} × {b}: {value == null ? "insufficient paired data" : `r=${value.toFixed(3)}, n=${number.format(pair?.paired_observations || 0)}`}</title></rect>;
        }))}
      </svg></div><div className="methodology-footnote">Markets are selected from the 40 most-observed non-outcome series. Pair counts and common timestamp spans accompany each cell; null cells mean no qualifying aligned estimate. Correlation does not imply causation. This sample is descriptive and may not represent the full market universe.</div><details className="accessible-data"><summary>View correlation values as a table</summary><div className="table-wrap"><table><thead><tr><th>MARKET A</th><th>MARKET B</th><th>r</th><th>PAIRED OBSERVATIONS</th><th>COMMON WINDOW</th></tr></thead><tbody>{pairs.map((p) => <tr key={`${p.market_a}:${p.market_b}`}><td>{p.market_a}</td><td>{p.market_b}</td><td>{p.correlation.toFixed(4)}</td><td>{number.format(p.paired_observations)}</td><td>{fmtDate(p.common_start)} — {fmtDate(p.common_end)}</td></tr>)}</tbody></table></div></details></> : <div className="table-empty">No aligned pairs meet the minimum observation threshold.</div>}
    </section>
  </div>;
}

function PersistencePage({ marketId }: { marketId: string }) {
  const [measure, setMeasure] = useState("absolute_returns");
  const [result, setResult] = useState<PersistenceResult | null>(null);
  const [error, setError] = useState("");
  const requestKey = `${measure}:${marketId}`;
  const [loadedKey, setLoadedKey] = useState("");
  const busy = loadedKey !== requestKey;
  useEffect(() => {
    let active = true;
    fetch(`/api/persistence?mode=${measure}&market_id=${encodeURIComponent(marketId)}&limit=1`, { cache: "no-store" })
      .then(async (r) => { if (!r.ok) throw new Error((await r.json()).error || "Persistence results are unavailable"); return r.json() as Promise<{ results: PersistenceResult[] }>; })
      .then((v) => { if (active) { setResult(v.results[0] || null); setError(""); setLoadedKey(requestKey); } })
      .catch((e: Error) => { if (active) { setError(e.message); setResult(null); setLoadedKey(requestKey); } });
    return () => { active = false; };
  }, [measure, marketId, requestKey]);
  const values = result?.autocorrelation || [];
  const height = 220, width = 900, zero = 104;
  const barWidth = values.length ? (width - 80) / values.length : 0;
  const maxValue = Math.max(0.05, ...values.map(Math.abs));
  return <div className="research-grid"><section className="panel data-panel persistence-panel"><div className="panel-head"><div><h2>Volatility persistence</h2><p>Serial dependence in observed returns. Selected market: <code>{marketId}</code></p></div><label className="severity-filter">SERIES<select aria-label="Persistence series" value={measure} onChange={(e) => setMeasure(e.target.value)}><option value="absolute_returns">Absolute returns</option><option value="squared_returns">Squared returns</option><option value="returns">Signed returns</option></select></label></div>
    {error && <div className="notice notice-error"><Database size={16} /><span>{error}</span></div>}{busy && <div className="table-empty">Loading precomputed serial-dependence results…</div>}
    {!busy && result && <><div className="persistence-stats"><div><small>OBSERVATIONS</small><strong>{number.format(result.observations)}</strong></div><div><small>LJUNG–BOX Q ({result.ljung_box_lag} LAGS)</small><strong>{result.ljung_box_q.toFixed(2)}</strong><em>p = {result.ljung_box_p.toExponential(2)}</em></div><div><small>ARCH LM ({result.arch_lm_lag} LAGS)</small><strong>{result.arch_lm.toFixed(2)}</strong><em>p = {result.arch_lm_p.toExponential(2)}</em></div></div><h3 className="subsection-title">Autocorrelation by lag</h3><div className="persistence-chart"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Autocorrelation bars for ${measure}, ${values.length} lags`}><line x1="40" x2={width - 20} y1={zero} y2={zero} className="persistence-zero"/>{values.map((value, i) => { const x = 44 + i * barWidth; const h = value / maxValue * 72; return <g key={i}><rect x={x + 2} y={h >= 0 ? zero - h : zero} width={Math.max(2, barWidth - 4)} height={Math.max(1, Math.abs(h))} rx="2" className="persistence-bar"><title>Lag {i + 1}: {value.toFixed(4)}</title></rect><text x={x + barWidth / 2} y={height - 16} textAnchor="middle">{i + 1}</text></g>; })}<text x="40" y="18">95% white-noise reference band ±{(1.96 / Math.sqrt(result.observations)).toFixed(3)}</text><line x1="40" x2={width - 20} y1={zero - 72 * (1.96 / Math.sqrt(result.observations)) / maxValue} y2={zero - 72 * (1.96 / Math.sqrt(result.observations)) / maxValue} className="persistence-bound"/><line x1="40" x2={width - 20} y1={zero + 72 * (1.96 / Math.sqrt(result.observations)) / maxValue} y2={zero + 72 * (1.96 / Math.sqrt(result.observations)) / maxValue} className="persistence-bound"/></svg></div><div className="methodology-footnote">The Ljung–Box test checks joint autocorrelation through its listed lag. ARCH LM checks conditional heteroskedasticity. P-values are asymptotic; ACF reference bands use ±1.96/√n. Results indicate statistical dependence in this sample and do not establish causality.</div></>}
    {!busy && !error && !result && <div className="table-empty">This market has insufficient eligible history or a constant series for this statistic.</div>}</section></div>;
}

function RegimesPage({ marketId }: { marketId: string }) {
  const [points, setPoints] = useState<RegimePoint[]>([]);
  const [error, setError] = useState("");
  const [loadedMarket, setLoadedMarket] = useState("");
  const busy = loadedMarket !== marketId;
  useEffect(() => {
    let active = true;
    fetch(`/api/regimes?market_id=${encodeURIComponent(marketId)}&limit=1000`, { cache: "no-store" })
      .then(async (r) => { if (!r.ok) throw new Error((await r.json()).error || "Regime results are unavailable"); return r.json() as Promise<{ observations: RegimePoint[] }>; })
      .then((v) => { if (active) { setPoints(v.observations); setError(""); setLoadedMarket(marketId); } })
      .catch((e: Error) => { if (active) { setError(e.message); setPoints([]); setLoadedMarket(marketId); } });
    return () => { active = false; };
  }, [marketId]);
  const latest = points.at(-1);
  const width = 1000, height = 300, margin = { left: 58, right: 18, top: 22, bottom: 42 };
  const x = d3.scaleTime().domain(d3.extent(points, (d) => new Date(d.hour)) as [Date, Date]).range([margin.left, width - margin.right]);
  const y = d3.scaleLinear().domain([0, d3.max(points, (d) => d.realized_volatility) || 1]).nice().range([height - margin.bottom, margin.top]);
  const line = d3.line<RegimePoint>().x((d) => x(new Date(d.hour))).y((d) => y(d.realized_volatility)).curve(d3.curveMonotoneX);
  return <div className="research-grid"><section className="panel data-panel regime-panel"><div className="panel-head"><div><h2>Historical volatility regimes</h2><p>Causal trailing-percentile baseline for <code>{marketId}</code>.</p></div><span className={`regime-pill regime-${latest?.regime || "medium"}`}>{latest?.regime || "WARMING UP"}</span></div>
    {error && <div className="notice notice-error"><Database size={16} /><span>{error}</span></div>}{busy && <div className="table-empty">Loading historical regime classifications…</div>}
    {!busy && points.length > 0 && <><div className="persistence-stats"><div><small>CLASSIFIED HOURS</small><strong>{number.format(points.length)}</strong></div><div><small>LATEST HISTORICAL PERCENTILE</small><strong>{latest ? `${(latest.historical_percentile * 100).toFixed(1)}%` : "—"}</strong></div><div><small>ELIGIBLE RETURNS · LAST HOUR</small><strong>{latest ? number.format(latest.eligible_returns) : "—"}</strong></div></div><div className="regime-legend"><span className="regime-dot low"/>Low · &lt;33rd percentile<span className="regime-dot medium"/>Medium · 33rd–67th<span className="regime-dot high"/>High · &gt;67th</div><div className="regime-chart"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Hourly realized volatility and historical percentile regimes for ${marketId}`}><rect x={margin.left} y={margin.top} width={width - margin.left - margin.right} height={height - margin.top - margin.bottom} className="regime-chart-bg"/>{points.map((p, i) => <rect key={`${p.hour}:${i}`} x={x(new Date(p.hour))} y={margin.top} width={Math.max(2, points.length > 1 ? (width - margin.left - margin.right) / (points.length - 1) : 4)} height={height - margin.top - margin.bottom} className={`regime-band regime-${p.regime}`}><title>{p.hour} UTC · {p.regime}, {(p.historical_percentile * 100).toFixed(0)}th prior percentile</title></rect>)}{y.ticks(4).map((v) => <g key={v}><line x1={margin.left} x2={width - margin.right} y1={y(v)} y2={y(v)} className="persistence-grid"/><text x={margin.left - 8} y={y(v) + 4} textAnchor="end">{v.toPrecision(2)}</text></g>)}<path d={line(points) || ""} className="regime-vol-line"/><text x={margin.left} y={height - 12}>{fmtDate(points[0]?.hour)}</text><text x={width - margin.right} y={height - 12} textAnchor="end">{fmtDate(points.at(-1)?.hour)}</text></svg></div><div className="methodology-footnote">Each hourly point uses the square root of summed squared eligible one-minute log returns, with at least 30 observed returns in that hour. Its regime rank uses only the preceding eligible hours (up to 168); the first 24 eligible hours are omitted. This is a descriptive percentile classifier, not a Markov model or a real-time signal. Incomplete trading coverage remains possible.</div><details className="accessible-data"><summary>View classified hourly values</summary><div className="table-wrap"><table><thead><tr><th>HOUR UTC</th><th>REALIZED VOL.</th><th>PRIOR PERCENTILE</th><th>REGIME</th><th>ELIGIBLE RETURNS</th><th>BASELINE HOURS</th></tr></thead><tbody>{points.map((p) => <tr key={p.hour}><td>{p.hour}</td><td>{p.realized_volatility.toExponential(3)}</td><td>{(p.historical_percentile * 100).toFixed(1)}%</td><td>{p.regime}</td><td>{p.eligible_returns}</td><td>{p.baseline_observations}</td></tr>)}</tbody></table></div></details></>}
    {!busy && !error && !points.length && <div className="table-empty">No hourly observations have enough history for causal percentile classification. Run <code>make research</code>.</div>}</section></div>;
}

function EstimatorsPage({ marketId }: { marketId: string }) {
  const [rows, setRows] = useState<DailyEstimator[]>([]);
  const [error, setError] = useState("");
  const [loadedMarket, setLoadedMarket] = useState("");
  const busy = loadedMarket !== marketId;
  useEffect(() => {
    let active = true;
    fetch(`/api/estimators?market_id=${encodeURIComponent(marketId)}&limit=100`, { cache: "no-store" })
      .then(async (r) => { if (!r.ok) throw new Error((await r.json()).error || "Estimator results are unavailable"); return r.json() as Promise<{ observations: DailyEstimator[] }>; })
      .then((v) => { if (active) { setRows(v.observations); setError(""); setLoadedMarket(marketId); } })
      .catch((e: Error) => { if (active) { setRows([]); setError(e.message); setLoadedMarket(marketId); } });
    return () => { active = false; };
  }, [marketId]);
  const show = (v: number | null, kind: "vol" | "variance" = "variance") => v == null || !Number.isFinite(v) ? "—" : kind === "vol" ? `${(v * 100).toFixed(2)}%` : v.toExponential(2);
  return <div className="research-grid"><section className="panel data-panel estimator-panel"><div className="panel-head"><div><h2>Observed volatility estimators</h2><p>Daily measures for <code>{marketId}</code>. No synthetic candles or interpolated prices.</p></div><span className="method-pill">UTC DAILY</span></div>
    {error && <div className="notice notice-error"><Database size={16} /><span>{error}</span></div>}{busy && <div className="table-empty">Loading observed OHLC estimator results…</div>}
    {!busy && rows.length > 0 && <><div className="coverage-callout"><ShieldCheck size={15}/><span>The estimator gate requires ≥1,200 eligible adjacent-minute returns per UTC day. Values marked unavailable did not pass that gate.</span></div><div className="table-wrap estimator-table"><table><thead><tr><th>UTC DAY</th><th>ELIGIBLE N</th><th>GATE</th><th>1M RETURN SD</th><th>DOWNSIDE RV</th><th>UPSIDE RV</th><th>BIPOWER VAR.</th><th>JUMP VAR.</th><th>PARKINSON VAR.</th><th>GARMAN–KLASS</th><th>ROGERS–SATCHELL</th><th>YANG–ZHANG 5D</th></tr></thead><tbody>{rows.map((r) => <tr key={r.day}><td>{r.day}</td><td>{number.format(r.eligible_returns)}</td><td><span className={`class-pill ${r.coverage_gate ? "gate-pass" : ""}`}>{r.coverage_gate ? "PASS" : "PARTIAL"}</span></td><td>{show(r.close_to_close_volatility, "vol")}</td><td>{show(r.downside_realized_volatility, "vol")}</td><td>{show(r.upside_realized_volatility, "vol")}</td><td>{show(r.bipower_variation)}</td><td>{show(r.jump_variation)}</td><td>{show(r.parkinson_variance)}</td><td>{show(r.garman_klass_variance)}</td><td>{show(r.rogers_satchell_variance)}</td><td>{show(r.yang_zhang_volatility, "vol")}</td></tr>)}</tbody></table></div><div className="methodology-footnote">Parkinson, Garman–Klass and Rogers–Satchell columns are variance estimators derived from the observed UTC-day OHLC range. Bipower and jump variation are computed only across consecutive eligible one-minute returns. Yang–Zhang is a five-day non-annualized volatility estimate and appears only after five gated days plus the preceding close. Estimator assumptions and session completeness still limit interpretation.</div></>}
    {!busy && !error && rows.length === 0 && <div className="table-empty">No selected-market daily estimator rows were built. Run <code>make research</code> after processing the dataset.</div>}</section></div>;
}

function ComparePage({ markets, selected }: { markets: Market[]; selected: string }) {
  const [comparison, setComparison] = useState("perp|hyperliquid|ETH");
  const [payload, setPayload] = useState<{ a: Point[]; b: Point[] } | null>(null);
  const [error, setError] = useState("");
  const [loadedKey, setLoadedKey] = useState("");
  const fallback = markets.find((m) => m.market_id !== selected)?.market_id || "";
  const compareId = markets.some((m) => m.market_id === comparison && comparison !== selected) ? comparison : fallback;
  const requestKey = `${selected}:${compareId}`;
  const busy = loadedKey !== requestKey;
  useEffect(() => {
    if (!selected || !compareId) return;
    let active = true;
    const read = async (id: string) => {
      const response = await fetch(`/api/series?search=${encodeURIComponent(id)}&limit=2000`, { cache: "no-store" });
      if (!response.ok) throw new Error((await response.json()).error || "Market series unavailable");
      return (await response.json() as SeriesPayload).observations;
    };
    Promise.all([read(selected), read(compareId)])
      .then(([a, b]) => { if (active) { setPayload({ a, b }); setError(""); setLoadedKey(requestKey); } })
      .catch((e: Error) => { if (active) { setPayload(null); setError(e.message); setLoadedKey(requestKey); } });
    return () => { active = false; };
  }, [selected, compareId, requestKey]);
  const normalize = (rows: Point[]) => rows.length && rows[0].close > 0 ? rows.map((p) => ({ ...p, close: p.close / rows[0].close * 100 })) : [];
  const a = normalize(payload?.a || []), b = normalize(payload?.b || []);
  const all = [...a, ...b];
  const width = 1000, height = 340, margin = { left: 64, right: 20, top: 22, bottom: 40 };
  const times = d3.extent(all, (p) => new Date(p.minute)) as [Date, Date];
  const x = d3.scaleTime().domain(times).range([margin.left, width - margin.right]);
  const extent = d3.extent(all, (p) => p.close) as [number, number];
  const pad = (extent[1] - extent[0]) * .08 || 1;
  const y = d3.scaleLinear().domain([extent[0] - pad, extent[1] + pad]).nice().range([height - margin.bottom, margin.top]);
  const segments = (rows: Point[]) => { const groups: Point[][] = []; for (const point of rows) { if (!groups.length || point.gap_minutes > 1) groups.push([point]); else groups[groups.length - 1].push(point); } return groups; };
  const line = d3.line<Point>().x((p) => x(new Date(p.minute))).y((p) => y(p.close)).curve(d3.curveMonotoneX);
  const label = (id: string) => markets.find((m) => m.market_id === id)?.coin || id;
  return <div className="research-grid"><section className="panel data-panel compare-panel"><div className="panel-head"><div><h2>Normalized market performance</h2><p>Observed close prices rebased to 100 at each series start. Missing intervals break the lines.</p></div><label className="severity-filter">COMPARE WITH<select aria-label="Comparison market" value={compareId} onChange={(e) => setComparison(e.target.value)}>{markets.filter((m) => m.market_id !== selected).map((m) => <option key={m.market_id} value={m.market_id}>{m.coin} · {m.venue}</option>)}</select></label></div>
    {error && <div className="notice notice-error"><Database size={16}/><span>{error}</span></div>}{busy && <div className="table-empty">Loading aligned observed market series…</div>}
    {!busy && all.length > 0 && <><div className="forecast-legend"><span><i className="compare-line-a"/>{label(selected)}</span><span><i className="compare-line-b"/>{label(compareId)}</span><span>Start-of-window rebasing</span></div><div className="compare-chart"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Normalized close-price comparison for ${label(selected)} and ${label(compareId)}`}>
      {y.ticks(5).map((v) => <g key={v}><line x1={margin.left} x2={width - margin.right} y1={y(v)} y2={y(v)} className="persistence-grid"/><text x={margin.left - 8} y={y(v) + 4} textAnchor="end">{v.toFixed(0)}</text></g>)}
      {x.ticks(6).map((v) => <g key={+v}><line x1={x(v)} x2={x(v)} y1={margin.top} y2={height - margin.bottom} className="persistence-grid"/><text x={x(v)} y={height - 12} textAnchor="middle">{d3.utcFormat("%b %d")(v)}</text></g>)}
      {segments(a).map((s, i) => <path key={`a${i}`} d={line(s) || ""} className="compare-path-a"/>)}{segments(b).map((s, i) => <path key={`b${i}`} d={line(s) || ""} className="compare-path-b"/>)}
    </svg></div><div className="methodology-footnote">Both series are independently normalized to 100 at their first displayed observation. Coverage windows can differ and the plot does not estimate a portfolio return. Select another pair from the ingested ranking set above.</div><div className="table-wrap"><table><thead><tr><th>MARKET</th><th>FIRST OBSERVED</th><th>LAST OBSERVED</th><th>FIRST CLOSE</th><th>LAST CLOSE</th><th>WINDOW MOVE</th><th>OBSERVATIONS</th></tr></thead><tbody>{[[selected, a], [compareId, b]].map(([id, series]) => { const points = series as Point[]; const first = points[0], last = points.at(-1); const move = first && last ? (last.close / first.close - 1) * 100 : null; return <tr key={id as string}><td>{label(id as string)}</td><td>{first?.minute || "—"}</td><td>{last?.minute || "—"}</td><td>{first?.close.toPrecision(7) || "—"}</td><td>{last?.close.toPrecision(7) || "—"}</td><td>{move == null ? "—" : `${move > 0 ? "+" : ""}${move.toFixed(2)}%`}</td><td>{number.format(points.length)}</td></tr>; })}</tbody></table></div></>}
    {!busy && !error && !all.length && <div className="table-empty">No selected market pair has a processed series.</div>}</section></div>;
}

function RegimeHeatmapPage() {
  const [points, setPoints] = useState<RegimePoint[]>([]);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    fetch("/api/regimes?limit=20000", { cache: "no-store" })
      .then(async (r) => { if (!r.ok) throw new Error((await r.json()).error || "Regime heatmap is unavailable"); return r.json() as Promise<{ observations: RegimePoint[] }>; })
      .then((v) => { if (active) { setPoints(v.observations); setError(""); setLoaded(true); } })
      .catch((e: Error) => { if (active) { setError(e.message); setPoints([]); setLoaded(true); } });
    return () => { active = false; };
  }, []);
  const marketOrder = [...new Set(points.map((p) => p.market_id))].sort((a, b) => points.filter((p) => p.market_id === b).length - points.filter((p) => p.market_id === a).length).slice(0, 40);
  const hours = [...new Set(points.map((p) => p.hour))].sort();
  const map = new Map(points.map((p) => [`${p.market_id}:${p.hour}`, p]));
  const cellWidth = hours.length ? Math.max(2, Math.min(11, 980 / hours.length)) : 8;
  const width = 184 + hours.length * cellWidth;
  const height = 52 + marketOrder.length * 20;
  const fill = (regime?: string) => regime === "low" ? "#32c98d" : regime === "medium" ? "#e9b949" : regime === "high" ? "#f16e6e" : "var(--matrix-missing)";
  return <div className="research-grid"><section className="panel data-panel heatmap-panel"><div className="panel-head"><div><h2>Historical regime matrix</h2><p>Rows are sampled markets; columns are eligible classified UTC hours.</p></div><span className="method-pill">PERCENTILE MODEL</span></div>
    {error && <div className="notice notice-error"><Database size={16}/><span>{error}</span></div>}{!loaded && <div className="table-empty">Loading computed regime observations…</div>}
    {loaded && points.length > 0 && <><div className="regime-legend"><span className="regime-dot low"/>Low<span className="regime-dot medium"/>Medium<span className="regime-dot high"/>High<span className="heatmap-missing"/>No classified observation</div><div className="heatmap-scroll"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Regime heatmap for ${marketOrder.length} markets and ${hours.length} UTC hours`}>
      {marketOrder.map((market, row) => <g key={market}><text x="174" y={42 + row * 20} textAnchor="end">{market.split("|").at(-1)}</text>{hours.map((hour, column) => { const point = map.get(`${market}:${hour}`); return <rect key={`${market}:${hour}`} x={180 + column * cellWidth} y={28 + row * 20} width={Math.max(1, cellWidth - 1)} height="14" rx="1" fill={fill(point?.regime)}><title>{market} · {hour} UTC · {point ? `${point.regime} (${(point.historical_percentile * 100).toFixed(0)}th prior percentile)` : "no classified observation"}</title></rect>; })}</g>)}
      {hours.filter((_, i) => i % Math.max(1, Math.floor(hours.length / 8)) === 0).map((hour) => <text key={hour} transform={`translate(${180 + hours.indexOf(hour) * cellWidth}, 20) rotate(-50)`}>{new Date(hour).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}</text>)}
    </svg></div><div className="methodology-footnote">This view colors computed causal percentile regimes only. Blank cells mean no hourly classification was stored (including under-covered hours and each market’s warm-up period); they do not mean low volatility or market inactivity. The dataset is a one-week sample and the matrix is limited to its 40-market research selection.</div><details className="accessible-data"><summary>View regime counts by market</summary><div className="table-wrap"><table><thead><tr><th>MARKET</th><th>CLASSIFIED HOURS</th><th>LOW</th><th>MEDIUM</th><th>HIGH</th></tr></thead><tbody>{marketOrder.map((market) => { const series = points.filter((p) => p.market_id === market); return <tr key={market}><td>{market}</td><td>{series.length}</td><td>{series.filter((p) => p.regime === "low").length}</td><td>{series.filter((p) => p.regime === "medium").length}</td><td>{series.filter((p) => p.regime === "high").length}</td></tr>; })}</tbody></table></div></details></>}
    {loaded && !error && !points.length && <div className="table-empty">No causal percentile regime observations were computed for this dataset.</div>}</section></div>;
}

function ResearchPage({ marketId }: { marketId: string }) {
  const [horizon, setHorizon] = useState("next_hour");
  const [rows, setRows] = useState<Forecast[]>([]);
  const [error, setError] = useState("");
  const [loadedKey, setLoadedKey] = useState("");
  const requestKey = `${horizon}:${marketId}`;
  const busy = loadedKey !== requestKey;
  useEffect(() => {
    let active = true;
    fetch(`/api/forecasts?mode=${horizon}&market_id=${encodeURIComponent(marketId)}&limit=200`, { cache: "no-store" })
      .then(async (r) => { if (!r.ok) throw new Error((await r.json()).error || "Forecast results are unavailable"); return r.json() as Promise<{ forecasts: Forecast[] }>; })
      .then((v) => { if (active) { setRows(v.forecasts.reverse()); setError(""); setLoadedKey(requestKey); } })
      .catch((e: Error) => { if (active) { setRows([]); setError(e.message); setLoadedKey(requestKey); } });
    return () => { active = false; };
  }, [horizon, marketId, requestKey]);
  const scale = d3.scaleLinear().domain([0, d3.max(rows.flatMap((r) => [r.forecast_variance, r.realized_variance])) || 1]).nice().range([300, 0]);
  const sample = rows.slice(-48);
  return <div className="research-grid"><section className="panel data-panel forecast-panel"><div className="panel-head"><div><h2>Baseline forecast research</h2><p>Precomputed variance forecasts for <code>{marketId}</code>. This read-only workspace does not train arbitrary user models.</p></div><label className="severity-filter">TARGET<select aria-label="Forecast target horizon" value={horizon} onChange={(e) => setHorizon(e.target.value)}><option value="next_hour">Next-hour realized variance</option><option value="next_day">Next-day realized variance</option></select></label></div>
    {error && <div className="notice notice-error"><Database size={16}/><span>{error}</span></div>}{busy && <div className="table-empty">Loading held-out baseline forecasts…</div>}
    {!busy && sample.length > 0 && <><div className="methodology-footnote forecast-note">Historical mean and EWMA (λ = 0.94) use only prior eligible hourly realized variance. The chronological holdout and target-window purge are recorded with each forecast. Variance forecasts are secondary research outputs, not trading signals.</div><div className="forecast-chart"><svg viewBox="0 0 1000 350" role="img" aria-label={`Observed and baseline forecast variance for ${horizon}`}><text x="58" y="18">REALIZED VARIANCE</text>{scale.ticks(4).map((v) => <g key={v}><line x1="58" x2="982" y1={scale(v) + 40} y2={scale(v) + 40} className="persistence-grid"/><text x="50" y={scale(v) + 44} textAnchor="end">{v.toExponential(1)}</text></g>)}{sample.map((r, i) => { const x = 64 + (i * 914) / Math.max(1, sample.length - 1); return <g key={`${r.target_start}:${r.model}`}><circle cx={x} cy={scale(r.realized_variance) + 40} r={r.model === "historical" ? 3 : 0} className="forecast-actual"/><circle cx={x} cy={scale(r.forecast_variance) + 40} r={r.model === "historical" ? 2.5 : 0} className="forecast-historical"/><circle cx={x} cy={scale(r.forecast_variance) + 40} r={r.model === "ewma" ? 2.5 : 0} className="forecast-ewma"/></g>; })}<text x="64" y="338">{sample[0]?.target_start}</text><text x="982" y="338" textAnchor="end">{sample.at(-1)?.target_start}</text></svg></div><div className="forecast-legend"><span><i className="forecast-actual"/>Observed target</span><span><i className="forecast-historical"/>Historical mean</span><span><i className="forecast-ewma"/>EWMA</span><span>{number.format(rows.filter((r) => r.model === "historical").length)} total forecast targets</span></div><div className="table-wrap"><table><thead><tr><th>ORIGIN UTC</th><th>TARGET WINDOW</th><th>MODEL</th><th>FORECAST VAR.</th><th>REALIZED VAR.</th><th>PRIOR OBS.</th><th>SPLIT</th></tr></thead><tbody>{rows.slice(-40).reverse().map((r) => <tr key={`${r.target_start}:${r.model}`}><td>{r.origin}</td><td>{r.target_start} – {r.target_end}</td><td>{r.model}</td><td>{r.forecast_variance.toExponential(4)}</td><td>{r.realized_variance.toExponential(4)}</td><td>{number.format(r.training_observations)}</td><td>{r.split}</td></tr>)}</tbody></table></div></>}
    {!busy && !error && rows.length === 0 && <div className="table-empty">No baseline forecasts met the minimum history and hourly coverage requirements. Run <code>make research</code>.</div>}</section></div>;
}

function EvaluationPage({ marketId }: { marketId: string }) {
  const [horizon, setHorizon] = useState("next_hour");
  const [rows, setRows] = useState<Evaluation[]>([]);
  const [error, setError] = useState("");
  const [loadedKey, setLoadedKey] = useState("");
  const requestKey = `${horizon}:${marketId}`;
  const busy = loadedKey !== requestKey;
  useEffect(() => {
    let active = true;
    fetch(`/api/evaluation?mode=${horizon}&market_id=${encodeURIComponent(marketId)}&limit=100`, { cache: "no-store" })
      .then(async (r) => { if (!r.ok) throw new Error((await r.json()).error || "Evaluation results are unavailable"); return r.json() as Promise<{ results: Evaluation[] }>; })
      .then((v) => { if (active) { setRows(v.results); setError(""); setLoadedKey(requestKey); } })
      .catch((e: Error) => { if (active) { setRows([]); setError(e.message); setLoadedKey(requestKey); } });
    return () => { active = false; };
  }, [horizon, marketId, requestKey]);
  return <div className="research-grid"><section className="panel data-panel forecast-panel"><div className="panel-head"><div><h2>Held-out model evaluation</h2><p>Chronological test-period metrics for <code>{marketId}</code>. Lower MAE, RMSE and QLIKE indicate smaller variance forecast loss.</p></div><label className="severity-filter">HORIZON<select aria-label="Evaluation horizon" value={horizon} onChange={(e) => setHorizon(e.target.value)}><option value="next_hour">Next hour</option><option value="next_day">Next day</option></select></label></div>
    {error && <div className="notice notice-error"><Database size={16}/><span>{error}</span></div>}{busy && <div className="table-empty">Loading out-of-sample evaluation results…</div>}
    {!busy && rows.length > 0 && <><div className="coverage-callout"><ShieldCheck size={15}/><span>Test split only · 70/30 chronological split · overlapping target windows across the split boundary are purged · ≥54 eligible returns per hour.</span></div><div className="table-wrap"><table><thead><tr><th>MODEL</th><th>TEST N</th><th>MAE</th><th>RMSE</th><th>QLIKE</th><th>FORECAST BIAS</th><th>EWMA λ</th></tr></thead><tbody>{rows.map((r) => <tr key={`${r.market_id}:${r.horizon}:${r.model}`}><td><strong>{r.model}</strong></td><td>{number.format(r.forecast_count)}</td><td>{r.mae.toExponential(4)}</td><td>{r.rmse.toExponential(4)}</td><td>{r.qlike.toFixed(4)}</td><td>{r.forecast_bias.toExponential(3)}</td><td>{r.ewma_lambda}</td></tr>)}</tbody></table></div><div className="methodology-footnote">Only simple historical-mean and EWMA variance baselines are evaluated here. This sample has one training/test split; rolling/expanding-window validation and advanced ARCH/GARCH-family models are not included. No performance improvement is implied.</div></>}
    {!busy && !error && !rows.length && <div className="table-empty">No eligible held-out observations were produced for this market and horizon.</div>}</section></div>;
}

function DataPage({ data }: { data: Overview | null }) { return <div className="research-grid"><section className="panel research-panel"><div className="panel-head"><div><h2>Source snapshot</h2><p>Discovered coverage from locally ingested Parquet files.</p></div><Database size={18} /></div><dl className="detail-list"><div><dt>Dataset</dt><dd>Hydromancer / hyperliquid-reservoir</dd></div><div><dt>Configuration</dt><dd>candles_1m</dd></div><div><dt>Revision</dt><dd className="mono">{data?.dataset.revision || "Not available"}</dd></div><div><dt>Observed start</dt><dd>{fmtDate(data?.dataset.start)}</dd></div><div><dt>Observed end</dt><dd>{fmtDate(data?.dataset.end)}</dd></div><div><dt>Valid candles</dt><dd>{number.format(data?.dataset.candles || 0)}</dd></div><div><dt>Markets / venues</dt><dd>{number.format(data?.dataset.markets || 0)} / {number.format(data?.dataset.venues || 0)}</dd></div><div><dt>Unknown gaps</dt><dd>{number.format(data?.dataset.unknown_gaps || 0)} (never filled)</dd></div></dl></section><section className="panel research-panel"><div className="panel-head"><div><h2>Quality policy</h2><p>Observed evidence and data limitations.</p></div><ShieldCheck size={18} /></div><ul className="quality-list"><li><i className="quality-observed" /><span><b>Observed</b><small>Valid source OHLCV record.</small></span></li><li><i className="quality-unknown" /><span><b>Unknown gap</b><small>No candle and no reliable evidence for the reason.</small></span></li><li><i className="quality-invalid" /><span><b>Invalid</b><small>Fails positivity, finiteness, volume, or OHLC checks; quarantined.</small></span></li></ul><div className="coverage-callout"><ShieldCheck size={15} /><span>Missing source candles are never automatically called inactive.</span></div></section></div>; }

function MethodologyPage() { return <div className="methodology-list"><section className="panel method-card"><span className="method-index">01</span><div><h2>Return construction</h2><p>For eligible adjacent minute observations, <code>rₜ = ln(closeₜ / closeₜ₋₁)</code>. If elapsed time differs from one minute, the return is omitted and the gap remains unknown. There is no forward fill, backward fill, or interpolation.</p><div className="formula">rₜ = ln(Pₜ / Pₜ₋₁) <span>only when Δt = 1 minute</span></div></div></section><section className="panel method-card"><span className="method-index">02</span><div><h2>Realized variance & volatility</h2><p>The processed variance is the sum of eligible squared returns. The annualized field is sample standard deviation times √525,600, conditional on eligible observed minute pairs. It is descriptive and is not a coverage-adjusted whole-clock estimator.</p><div className="formula">RV = Σ rᵢ² <span>eligible pairs only</span></div></div></section><section className="panel method-card"><span className="method-index">03</span><div><h2>Market identity and asset class</h2><p>Market keys preserve <code>asset_class|venue|coin</code>. Perpetuals, spot pairs and bounded-price outcomes remain separate. Outcomes are not assigned conventional crypto annualized volatility.</p></div></section><section className="panel method-card"><span className="method-index">04</span><div><h2>Correlation, event and persistence methods</h2><p>Pairwise return, absolute-return, and squared-return correlations use exactly aligned timestamps, with at least 60 common eligible returns. Event scores compare each return with a rolling 24-hour baseline containing only earlier observations; at least 600 are required, and absolute z-scores ≥4 are grouped when consecutive. Persistence summaries include ACF/PACF, Ljung–Box, and ARCH LM results for signed, absolute, and squared returns. These tests are descriptive, use asymptotic p-values, and do not establish causality.</p></div></section><section className="panel method-card"><span className="method-index">05</span><div><h2>Causal percentile regimes</h2><p>Hourly realized volatility is the square root of summed squared eligible one-minute returns, requiring at least 30 such returns in an hour. Each value is ranked against up to 168 earlier eligible hours, with the first 24 eligible hours omitted. Ranks below 33% are low, 33–67% medium, and above 67% high. This is a historical percentile baseline, not a Markov or probabilistic regime model.</p></div></section><section className="panel method-card"><span className="method-index">06</span><div><h2>Source and reproducibility</h2><p>Source: Hydromancer&apos;s dated Reservoir snapshot, <code>candles_1m</code>. The ingestion manifest captures its immutable revision and per-file SHA-256 hashes. The dataset card describes the snapshot as ending on 17 November 2026; this is historical data, not live market data.</p><p>License: CC BY 4.0. Attribute Hydromancer, link <a href="https://hydromancer.xyz">hydromancer.xyz</a> and the <a href="https://creativecommons.org/licenses/by/4.0/">license</a>.</p></div></section><section className="panel method-card method-limit"><span className="method-index">!</span><div><h2>Methods not available in this build</h2><p>Inactivity inference, previous-tick sampling, resampling sensitivity, multi-test adjustments, volatility decay, K-means and Gaussian mixture regimes, Markov switching, advanced ARCH/GARCH/HAR-RV forecast models, rolling/expanding validation, full-universe analyses, and production ingestion controls do not yet have validated result tables or workflows. Historical-mean and EWMA variance baselines have a separate purged chronological holdout evaluation. Daily OHLC variance estimators, downside/upside realized volatility, bipower variation and jump variation are available only for UTC days passing the observed-return coverage gate; Yang–Zhang uses a five-day window plus the preceding close. The dashboard leaves them unavailable instead of inventing outputs.</p></div></section></div>; }

function UnavailablePage({ title, go }: { title: string; go: (s: string) => void }) { return <section className="panel unavailable-panel"><div className="unavailable-icon"><Waves size={22} /></div><div className="eyebrow">RESEARCH MODULE</div><h2>{title} requires a computed research result</h2><p>This local build does not yet include a validated result table for this module. It will not display synthetic metrics or placeholder charts. Review the implementation status and methodology to see which methods are currently available.</p><div className="unavailable-actions"><button onClick={() => go("methodology")}>Read methodology <span>→</span></button><a href="https://huggingface.co/datasets/Hydromancer/hyperliquid-reservoir" target="_blank" rel="noreferrer">Dataset source ↗</a></div></section>; }
