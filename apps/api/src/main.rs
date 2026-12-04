use axum::{
    Json, Router,
    extract::{Query, State},
    http::{HeaderValue, Method, header},
    routing::get,
};
use duckdb::Connection;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{env, path::PathBuf, sync::Arc};
use tower_http::{cors::CorsLayer, limit::RequestBodyLimitLayer, trace::TraceLayer};

#[derive(Clone)]
struct AppState {
    db_path: Arc<PathBuf>,
    available: bool,
}

#[derive(Deserialize)]
struct MarketQuery {
    asset_class: Option<String>,
    venue: Option<String>,
    search: Option<String>,
    market_id: Option<String>,
    limit: Option<u32>,
}

#[derive(Deserialize)]
struct ResearchQuery {
    mode: Option<String>,
    severity: Option<String>,
    market_id: Option<String>,
    limit: Option<u32>,
    offset: Option<u32>,
}

fn connection(state: &AppState) -> Result<Connection, String> {
    if !state.available {
        return Err(
            "No processed dataset is available. Run `make ingest-sample` and `make process` first."
                .into(),
        );
    }
    Connection::open_with_flags(
        state.db_path.as_path(),
        duckdb::Config::default()
            .access_mode(duckdb::AccessMode::ReadOnly)
            .map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())
}

async fn health(State(state): State<AppState>) -> Json<Value> {
    Json(json!({"status":"ok","dataset_ready":state.available,"product":"Volatility Observatory"}))
}

async fn overview(
    State(state): State<AppState>,
) -> Result<Json<Value>, (axum::http::StatusCode, String)> {
    let db = connection(&state).map_err(|e| (axum::http::StatusCode::SERVICE_UNAVAILABLE, e))?;
    let mut stmt = db.prepare("SELECT min(dataset_revision), strftime(min(minute), '%Y-%m-%dT%H:%M:%SZ'), strftime(max(minute), '%Y-%m-%dT%H:%M:%SZ'), count(*), count(DISTINCT market_id), count(DISTINCT dex), count_if(gap_minutes > 1) FROM candles").map_err(internal)?;
    let value = stmt.query_row([], |r| Ok(json!({"revision":r.get::<_,String>(0)?,"start":r.get::<_,String>(1)?,"end":r.get::<_,String>(2)?,"candles":r.get::<_,i64>(3)?,"markets":r.get::<_,i64>(4)?,"venues":r.get::<_,i64>(5)?,"unknown_gaps":r.get::<_,i64>(6)?}))).map_err(internal)?;
    let mut rankings = db.prepare("SELECT market_id, asset_class, venue, coin, observations, annualized_volatility, realized_variance, eligible_pair_pct, unknown_gaps FROM market_metrics WHERE eligible_returns >= 60 AND annualized_volatility IS NOT NULL QUALIFY row_number() OVER (PARTITION BY asset_class ORDER BY annualized_volatility DESC NULLS LAST) <= 20 ORDER BY asset_class, annualized_volatility DESC NULLS LAST").map_err(internal)?;
    let rows = rankings.query_map([], |r| Ok(json!({"market_id":r.get::<_,String>(0)?,"asset_class":r.get::<_,String>(1)?,"venue":r.get::<_,String>(2)?,"coin":r.get::<_,String>(3)?,"observations":r.get::<_,i64>(4)?,"annualized_volatility":r.get::<_,Option<f64>>(5)?,"realized_variance":r.get::<_,Option<f64>>(6)?,"eligible_pair_pct":r.get::<_,f64>(7)?,"unknown_gaps":r.get::<_,i64>(8)?}))).map_err(internal)?.collect::<Result<Vec<_>, _>>().map_err(internal)?;
    Ok(Json(
        json!({"dataset":value,"rankings":rows,"methodology":{"return":"log close-to-close","gap_policy":"strict clock-time: only exact adjacent one-minute observations","annualization":"sqrt(525,600) for eligible Hyperliquid spot/perpetual minute returns only","confidence":"descriptive; market universe restricted to ingested sample"}}),
    ))
}

async fn markets(
    State(state): State<AppState>,
    Query(q): Query<MarketQuery>,
) -> Result<Json<Value>, (axum::http::StatusCode, String)> {
    let db = connection(&state).map_err(|e| (axum::http::StatusCode::SERVICE_UNAVAILABLE, e))?;
    let class = q.asset_class.unwrap_or_else(|| "perp".into());
    let venue = q.venue.unwrap_or_default();
    let search = q.search.unwrap_or_default();
    let market_id = q.market_id.unwrap_or_default();
    let limit = q.limit.unwrap_or(100).clamp(1, 500) as i64;
    let mut stmt = db.prepare("SELECT market_id, asset_class, venue, coin, observations, annualized_volatility, realized_variance, eligible_pair_pct, unknown_gaps FROM market_metrics WHERE asset_class = ? AND (? = '' OR venue = ?) AND (? = '' OR market_id = ?) AND (? = '' OR coin ILIKE ? OR venue ILIKE ?) ORDER BY observations DESC LIMIT ?").map_err(internal)?;
    let pattern = format!("%{search}%");
    let rows = stmt.query_map(duckdb::params![class,venue.clone(),venue,market_id.clone(),market_id,search,pattern.clone(),pattern,limit], |r| Ok(json!({"market_id":r.get::<_,String>(0)?,"asset_class":r.get::<_,String>(1)?,"venue":r.get::<_,String>(2)?,"coin":r.get::<_,String>(3)?,"observations":r.get::<_,i64>(4)?,"annualized_volatility":r.get::<_,Option<f64>>(5)?,"realized_variance":r.get::<_,Option<f64>>(6)?,"eligible_pair_pct":r.get::<_,f64>(7)?,"unknown_gaps":r.get::<_,i64>(8)?}))).map_err(internal)?.collect::<Result<Vec<_>, _>>().map_err(internal)?;
    Ok(Json(json!({"markets":rows,"asset_class":class})))
}

async fn series(
    State(state): State<AppState>,
    Query(q): Query<MarketQuery>,
) -> Result<Json<Value>, (axum::http::StatusCode, String)> {
    let db = connection(&state).map_err(|e| (axum::http::StatusCode::SERVICE_UNAVAILABLE, e))?;
    let market_id = q.search.unwrap_or_else(|| "perp|hyperliquid|BTC".into());
    let mut stmt = db.prepare("SELECT strftime(minute, '%Y-%m-%dT%H:%M:%SZ'), close, log_return, gap_minutes, status FROM candles WHERE market_id = ? ORDER BY minute DESC LIMIT ?").map_err(internal)?;
    let mut values = stmt.query_map(duckdb::params![market_id.clone(),q.limit.unwrap_or(300).clamp(1, 2000) as i64], |r| Ok(json!({"minute":r.get::<_,String>(0)?,"close":r.get::<_,f64>(1)?,"log_return":r.get::<_,Option<f64>>(2)?,"gap_minutes":r.get::<_,i64>(3)?,"status":r.get::<_,String>(4)?}))).map_err(internal)?.collect::<Result<Vec<_>, _>>().map_err(internal)?;
    values.reverse();
    Ok(Json(
        json!({"market_id":market_id,"policy":"strict_clock_time","observations":values}),
    ))
}

fn research_table(db: &Connection, table: &str) -> Result<(), (axum::http::StatusCode, String)> {
    let ready = db
        .query_row(
            "SELECT count(*) FROM information_schema.tables WHERE table_name = ?",
            [table],
            |row| row.get::<_, i64>(0),
        )
        .map_err(internal)?;
    if ready == 0 {
        return Err((
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
            format!("Offline {table} results are not built yet. Run `make research`."),
        ));
    }
    Ok(())
}

async fn correlations(
    State(state): State<AppState>,
    Query(q): Query<ResearchQuery>,
) -> Result<Json<Value>, (axum::http::StatusCode, String)> {
    let db = connection(&state).map_err(|e| (axum::http::StatusCode::SERVICE_UNAVAILABLE, e))?;
    research_table(&db, "correlations")?;
    let mode = q.mode.unwrap_or_else(|| "returns".into());
    let measure = match mode.as_str() {
        "returns" => "return_correlation",
        "absolute" => "absolute_return_correlation",
        "squared" => "squared_return_correlation",
        _ => {
            return Err((
                axum::http::StatusCode::BAD_REQUEST,
                "mode must be returns, absolute, or squared".into(),
            ));
        }
    };
    let limit = q.limit.unwrap_or(1000).clamp(1, 5000) as i64;
    let sql = format!(
        "SELECT market_a, market_b, paired_observations, strftime(common_start, '%Y-%m-%dT%H:%M:%SZ'), strftime(common_end, '%Y-%m-%dT%H:%M:%SZ'), {measure} FROM correlations WHERE {measure} IS NOT NULL ORDER BY abs({measure}) DESC, market_a, market_b LIMIT ?"
    );
    let mut stmt = db.prepare(&sql).map_err(internal)?;
    let pairs = stmt
        .query_map([limit], |r| {
            Ok(json!({
                "market_a":r.get::<_,String>(0)?,"market_b":r.get::<_,String>(1)?,
                "paired_observations":r.get::<_,i64>(2)?,"common_start":r.get::<_,String>(3)?,
                "common_end":r.get::<_,String>(4)?,"correlation":r.get::<_,f64>(5)?
            }))
        })
        .map_err(internal)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(internal)?;
    let markets = pairs
        .iter()
        .flat_map(|p| {
            [
                p["market_a"].as_str().unwrap_or_default(),
                p["market_b"].as_str().unwrap_or_default(),
            ]
        })
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .collect::<Vec<_>>();
    Ok(Json(
        json!({"mode":mode,"markets":markets,"pairs":pairs,"limit":limit}),
    ))
}

async fn events(
    State(state): State<AppState>,
    Query(q): Query<ResearchQuery>,
) -> Result<Json<Value>, (axum::http::StatusCode, String)> {
    let db = connection(&state).map_err(|e| (axum::http::StatusCode::SERVICE_UNAVAILABLE, e))?;
    research_table(&db, "volatility_events")?;
    let severity = q.severity.unwrap_or_default();
    let market_id = q.market_id.unwrap_or_default();
    let limit = q.limit.unwrap_or(100).clamp(1, 500) as i64;
    let offset = q.offset.unwrap_or(0).min(100000) as i64;
    let mut stmt = db.prepare("SELECT market_id, asset_class, venue, coin, strftime(event_start, '%Y-%m-%dT%H:%M:%SZ'), strftime(event_end, '%Y-%m-%dT%H:%M:%SZ'), strftime(peak_minute, '%Y-%m-%dT%H:%M:%SZ'), peak_z_score, maximum_absolute_return, event_annualized_volatility, prior_annualized_volatility, minimum_baseline_returns, abnormal_minutes, severity FROM volatility_events WHERE (? = '' OR severity = ?) AND (? = '' OR market_id = ?) ORDER BY peak_z_score DESC, event_start DESC LIMIT ? OFFSET ?").map_err(internal)?;
    let rows = stmt.query_map(duckdb::params![severity.clone(), severity, market_id.clone(), market_id, limit, offset], |r| Ok(json!({
        "market_id":r.get::<_,String>(0)?,"asset_class":r.get::<_,String>(1)?,
        "venue":r.get::<_,String>(2)?,"coin":r.get::<_,String>(3)?,
        "start":r.get::<_,String>(4)?,"end":r.get::<_,String>(5)?,
        "peak_minute":r.get::<_,String>(6)?,"peak_z_score":r.get::<_,f64>(7)?,
        "maximum_absolute_return":r.get::<_,f64>(8)?,"event_annualized_volatility":r.get::<_,Option<f64>>(9)?,
        "prior_annualized_volatility":r.get::<_,Option<f64>>(10)?,"baseline_returns":r.get::<_,i64>(11)?,
        "abnormal_minutes":r.get::<_,i64>(12)?,"severity":r.get::<_,String>(13)?
    }))).map_err(internal)?.collect::<Result<Vec<_>, _>>().map_err(internal)?;
    let summary = db.query_row(
        "SELECT count(*), count_if(severity IN ('severe','extreme')), count(DISTINCT market_id), max(peak_z_score) FROM volatility_events",
        [],
        |r| Ok(json!({"total_events":r.get::<_,i64>(0)?,"severe_or_extreme":r.get::<_,i64>(1)?,"affected_markets":r.get::<_,i64>(2)?,"largest_score":r.get::<_,Option<f64>>(3)?})),
    ).map_err(internal)?;
    let matching_events = db.query_row(
        "SELECT count(*) FROM volatility_events WHERE (? = '' OR severity = ?) AND (? = '' OR market_id = ?)",
        duckdb::params![severity.clone(), severity, market_id.clone(), market_id],
        |r| r.get::<_, i64>(0),
    ).map_err(internal)?;
    Ok(Json(
        json!({"events":rows,"summary":summary,"matching_events":matching_events,"severity":severity,"market_id":market_id,"limit":limit,"offset":offset,"method":"causal rolling z-score using preceding 24-hour returns; grouped at adjacent abnormal minutes"}),
    ))
}

async fn persistence(
    State(state): State<AppState>,
    Query(q): Query<ResearchQuery>,
) -> Result<Json<Value>, (axum::http::StatusCode, String)> {
    let db = connection(&state).map_err(|e| (axum::http::StatusCode::SERVICE_UNAVAILABLE, e))?;
    research_table(&db, "volatility_persistence")?;
    let market_id = q.market_id.unwrap_or_default();
    let measure = q.mode.unwrap_or_else(|| "absolute_returns".into());
    if !["returns", "absolute_returns", "squared_returns"].contains(&measure.as_str()) {
        return Err((
            axum::http::StatusCode::BAD_REQUEST,
            "mode must be returns, absolute_returns, or squared_returns".into(),
        ));
    }
    let limit = q.limit.unwrap_or(100).clamp(1, 500) as i64;
    let mut stmt = db.prepare("SELECT market_id, observations, max_lag, autocorrelation::VARCHAR, partial_autocorrelation::VARCHAR, ljung_box_lag, ljung_box_q, ljung_box_p, arch_lm_lag, arch_lm, arch_lm_p, dataset_revision, method_version FROM volatility_persistence WHERE measure = ? AND (? = '' OR market_id = ?) ORDER BY market_id LIMIT ?").map_err(internal)?;
    let rows = stmt.query_map(duckdb::params![measure, market_id.clone(), market_id, limit], |r| {
        let acf: String = r.get(3)?;
        let pacf: String = r.get(4)?;
        Ok(json!({
            "market_id":r.get::<_,String>(0)?,"observations":r.get::<_,i64>(1)?,"max_lag":r.get::<_,i32>(2)?,
            "autocorrelation":serde_json::from_str::<Value>(&acf).unwrap_or(Value::Null),
            "partial_autocorrelation":serde_json::from_str::<Value>(&pacf).unwrap_or(Value::Null),
            "ljung_box_lag":r.get::<_,i32>(5)?,"ljung_box_q":r.get::<_,f64>(6)?,"ljung_box_p":r.get::<_,f64>(7)?,
            "arch_lm_lag":r.get::<_,i32>(8)?,"arch_lm":r.get::<_,f64>(9)?,"arch_lm_p":r.get::<_,f64>(10)?,
            "dataset_revision":r.get::<_,Option<String>>(11)?,"method_version":r.get::<_,String>(12)?
        }))
    }).map_err(internal)?.collect::<Result<Vec<_>, _>>().map_err(internal)?;
    Ok(Json(
        json!({"measure":measure,"market_id":market_id,"results":rows,"limit":limit,"interpretation":"Serial dependence is descriptive and does not establish causation. Confidence bands for ACF use the approximate 1.96/sqrt(n) rule; Ljung-Box and ARCH LM p-values are asymptotic."}),
    ))
}

async fn regimes(
    State(state): State<AppState>,
    Query(q): Query<ResearchQuery>,
) -> Result<Json<Value>, (axum::http::StatusCode, String)> {
    let db = connection(&state).map_err(|e| (axum::http::StatusCode::SERVICE_UNAVAILABLE, e))?;
    research_table(&db, "regime_probabilities")?;
    let market_id = q.market_id.unwrap_or_default();
    let limit = q.limit.unwrap_or(1000).clamp(1, 20_000) as i64;
    let mut stmt = db.prepare("SELECT market_id, strftime(hour, '%Y-%m-%dT%H:%M:%SZ'), realized_volatility, eligible_returns, historical_percentile, regime, baseline_observations, lookback_hours, low_boundary, high_boundary, dataset_revision, method_version FROM regime_probabilities WHERE (? = '' OR market_id = ?) ORDER BY hour DESC, market_id LIMIT ?").map_err(internal)?;
    let mut rows = stmt.query_map(duckdb::params![market_id.clone(), market_id, limit], |r| Ok(json!({
        "market_id":r.get::<_,String>(0)?,"hour":r.get::<_,String>(1)?,"realized_volatility":r.get::<_,f64>(2)?,
        "eligible_returns":r.get::<_,i32>(3)?,"historical_percentile":r.get::<_,f64>(4)?,"regime":r.get::<_,String>(5)?,
        "baseline_observations":r.get::<_,i32>(6)?,"lookback_hours":r.get::<_,i32>(7)?,
        "low_boundary":r.get::<_,f64>(8)?,"high_boundary":r.get::<_,f64>(9)?,
        "dataset_revision":r.get::<_,Option<String>>(10)?,"method_version":r.get::<_,String>(11)?
    }))).map_err(internal)?.collect::<Result<Vec<_>, _>>().map_err(internal)?;
    rows.reverse();
    Ok(Json(
        json!({"model":"causal_historical_percentile","market_id":market_id,"observations":rows,"limit":limit,"interpretation":"Each hourly realized-volatility value is ranked only against earlier eligible hours. Hours with fewer than the configured observed-return threshold and the initial warm-up period are omitted. This baseline is not a Markov or probabilistic regime model."}),
    ))
}

async fn estimators(
    State(state): State<AppState>,
    Query(q): Query<MarketQuery>,
) -> Result<Json<Value>, (axum::http::StatusCode, String)> {
    let db = connection(&state).map_err(|e| (axum::http::StatusCode::SERVICE_UNAVAILABLE, e))?;
    research_table(&db, "daily_volatility_estimators")?;
    let market_id = q.market_id.unwrap_or_default();
    let limit = q.limit.unwrap_or(100).clamp(1, 1000) as i64;
    let mut stmt = db.prepare("SELECT market_id, CAST(day AS VARCHAR), observed_candles, eligible_returns, coverage_gate, close_to_close_volatility, downside_realized_volatility, upside_realized_volatility, bipower_variation, jump_variation, parkinson_variance, garman_klass_variance, rogers_satchell_variance, yang_zhang_volatility, yang_zhang_window_days, dataset_revision, method_version FROM daily_volatility_estimators WHERE (? = '' OR market_id = ?) ORDER BY day LIMIT ?").map_err(internal)?;
    let rows = stmt.query_map(duckdb::params![market_id.clone(), market_id, limit], |r| Ok(json!({
        "market_id":r.get::<_,String>(0)?,"day":r.get::<_,String>(1)?,"observed_candles":r.get::<_,i32>(2)?,
        "eligible_returns":r.get::<_,i32>(3)?,"coverage_gate":r.get::<_,bool>(4)?,
        "close_to_close_volatility":r.get::<_,Option<f64>>(5)?,"downside_realized_volatility":r.get::<_,Option<f64>>(6)?,
        "upside_realized_volatility":r.get::<_,Option<f64>>(7)?,"bipower_variation":r.get::<_,Option<f64>>(8)?,
        "jump_variation":r.get::<_,Option<f64>>(9)?,"parkinson_variance":r.get::<_,Option<f64>>(10)?,
        "garman_klass_variance":r.get::<_,Option<f64>>(11)?,"rogers_satchell_variance":r.get::<_,Option<f64>>(12)?,
        "yang_zhang_volatility":r.get::<_,Option<f64>>(13)?,"yang_zhang_window_days":r.get::<_,i32>(14)?,
        "dataset_revision":r.get::<_,Option<String>>(15)?,"method_version":r.get::<_,String>(16)?
    }))).map_err(internal)?.collect::<Result<Vec<_>, _>>().map_err(internal)?;
    Ok(Json(
        json!({"market_id":market_id,"observations":rows,"minimum_eligible_returns_per_day":1200,"interpretation":"OHLC range estimators use source-observed UTC-day highs/lows and are suppressed when fewer than the configured minimum eligible one-minute returns exist. Partial days are retained with null estimator outputs. Variance estimates are not annualized; downside/upside and Yang-Zhang volatility are also non-annualized. No synthetic candles are used."}),
    ))
}

async fn forecasts(
    State(state): State<AppState>,
    Query(q): Query<ResearchQuery>,
) -> Result<Json<Value>, (axum::http::StatusCode, String)> {
    let db = connection(&state).map_err(|e| (axum::http::StatusCode::SERVICE_UNAVAILABLE, e))?;
    research_table(&db, "volatility_forecasts")?;
    let market_id = q.market_id.unwrap_or_default();
    let horizon = q.mode.unwrap_or_else(|| "next_hour".into());
    if !["next_hour", "next_day"].contains(&horizon.as_str()) {
        return Err((
            axum::http::StatusCode::BAD_REQUEST,
            "horizon must be next_hour or next_day".into(),
        ));
    }
    let limit = q.limit.unwrap_or(100).clamp(1, 1000) as i64;
    let offset = q.offset.unwrap_or(0).min(100000) as i64;
    let mut stmt = db.prepare("SELECT market_id, horizon, model, strftime(forecast_origin, '%Y-%m-%dT%H:%M:%SZ'), strftime(target_start, '%Y-%m-%dT%H:%M:%SZ'), strftime(target_end, '%Y-%m-%dT%H:%M:%SZ'), forecast_variance, realized_variance, training_observations, split, ewma_lambda, dataset_revision, method_version FROM volatility_forecasts WHERE horizon = ? AND (? = '' OR market_id = ?) ORDER BY target_start DESC, market_id, model LIMIT ? OFFSET ?").map_err(internal)?;
    let rows = stmt.query_map(duckdb::params![horizon, market_id.clone(), market_id, limit, offset], |r| Ok(json!({
        "market_id":r.get::<_,String>(0)?,"horizon":r.get::<_,String>(1)?,"model":r.get::<_,String>(2)?,
        "origin":r.get::<_,String>(3)?,"target_start":r.get::<_,String>(4)?,"target_end":r.get::<_,String>(5)?,
        "forecast_variance":r.get::<_,f64>(6)?,"realized_variance":r.get::<_,f64>(7)?,"training_observations":r.get::<_,i32>(8)?,
        "split":r.get::<_,String>(9)?,"ewma_lambda":r.get::<_,f64>(10)?,"dataset_revision":r.get::<_,Option<String>>(11)?,
        "method_version":r.get::<_,String>(12)?
    }))).map_err(internal)?.collect::<Result<Vec<_>, _>>().map_err(internal)?;
    Ok(Json(
        json!({"market_id":market_id,"horizon":horizon,"forecasts":rows,"limit":limit,"offset":offset,"interpretation":"Historical-mean and EWMA variance baselines use only prior eligible hourly realized variances. Outputs are chronological holdout forecasts; windows crossing the train/test boundary are purged. They are research baselines, not trading signals."}),
    ))
}

async fn evaluation(
    State(state): State<AppState>,
    Query(q): Query<ResearchQuery>,
) -> Result<Json<Value>, (axum::http::StatusCode, String)> {
    let db = connection(&state).map_err(|e| (axum::http::StatusCode::SERVICE_UNAVAILABLE, e))?;
    research_table(&db, "model_evaluations")?;
    let market_id = q.market_id.unwrap_or_default();
    let horizon = q.mode.unwrap_or_default();
    if !horizon.is_empty() && !["next_hour", "next_day"].contains(&horizon.as_str()) {
        return Err((
            axum::http::StatusCode::BAD_REQUEST,
            "horizon must be next_hour or next_day".into(),
        ));
    }
    let limit = q.limit.unwrap_or(500).clamp(1, 1000) as i64;
    let mut stmt = db.prepare("SELECT market_id, horizon, model, split, forecast_count, mae, rmse, qlike, forecast_bias, train_fraction, min_hour_returns, ewma_lambda, dataset_revision, method_version FROM model_evaluations WHERE (? = '' OR horizon = ?) AND (? = '' OR market_id = ?) ORDER BY horizon, market_id, mae LIMIT ?").map_err(internal)?;
    let rows = stmt.query_map(duckdb::params![horizon.clone(), horizon, market_id.clone(), market_id, limit], |r| Ok(json!({
        "market_id":r.get::<_,String>(0)?,"horizon":r.get::<_,String>(1)?,"model":r.get::<_,String>(2)?,"split":r.get::<_,String>(3)?,
        "forecast_count":r.get::<_,i64>(4)?,"mae":r.get::<_,f64>(5)?,"rmse":r.get::<_,f64>(6)?,"qlike":r.get::<_,f64>(7)?,
        "forecast_bias":r.get::<_,f64>(8)?,"train_fraction":r.get::<_,f64>(9)?,"min_hour_returns":r.get::<_,i32>(10)?,
        "ewma_lambda":r.get::<_,f64>(11)?,"dataset_revision":r.get::<_,Option<String>>(12)?,"method_version":r.get::<_,String>(13)?
    }))).map_err(internal)?.collect::<Result<Vec<_>, _>>().map_err(internal)?;
    Ok(Json(
        json!({"evaluation_split":"test","results":rows,"interpretation":"Metrics are computed only on the chronological test split. Overlapping target windows at the train/test boundary are removed. MAE/RMSE/QLIKE are variance-target metrics; no claim of model improvement is implied."}),
    ))
}

fn internal(e: impl std::fmt::Display) -> (axum::http::StatusCode, String) {
    (axum::http::StatusCode::INTERNAL_SERVER_ERROR, e.to_string())
}

#[tokio::main]
async fn main() {
    let path =
        env::var("OBSERVATORY_DB").unwrap_or_else(|_| "data/processed/observatory.duckdb".into());
    let available = PathBuf::from(&path).exists();
    let state = AppState {
        db_path: Arc::new(PathBuf::from(path)),
        available,
    };
    let origin = env::var("WEB_ORIGIN").unwrap_or_else(|_| "http://localhost:3000".into());
    let cors = CorsLayer::new()
        .allow_origin(
            origin
                .parse::<HeaderValue>()
                .expect("WEB_ORIGIN must be a valid origin"),
        )
        .allow_methods([Method::GET, Method::OPTIONS])
        .allow_headers([header::CONTENT_TYPE]);
    let app = Router::new()
        .route("/health", get(health))
        .route("/v1/overview", get(overview))
        .route("/v1/markets", get(markets))
        .route("/v1/series", get(series))
        .route("/v1/correlations", get(correlations))
        .route("/v1/events", get(events))
        .route("/v1/persistence", get(persistence))
        .route("/v1/regimes", get(regimes))
        .route("/v1/estimators", get(estimators))
        .route("/v1/forecasts", get(forecasts))
        .route("/v1/evaluation", get(evaluation))
        .with_state(state)
        .layer(RequestBodyLimitLayer::new(1024 * 1024))
        .layer(cors)
        .layer(TraceLayer::new_for_http());
    let listener = tokio::net::TcpListener::bind(
        env::var("API_BIND").unwrap_or_else(|_| "127.0.0.1:8080".into()),
    )
    .await
    .expect("bind API listener");
    axum::serve(listener, app)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
        .expect("serve API");
}
