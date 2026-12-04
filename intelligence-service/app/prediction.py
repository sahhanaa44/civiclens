"""Complaint volume trend forecasting with Linear Regression (scikit-learn)."""
import math
from datetime import datetime, timezone
import numpy as np
import pandas as pd
from sklearn.linear_model import LinearRegression

META = {
    "algorithm": "Linear Regression on time-indexed complaint counts (+ weekday effect for daily data)",
    "formula": "y_t = b0 + b1.t (+ weekday dummies);  MAE = mean|y - y_hat|;  RMSE = sqrt(mean (y - y_hat)^2);  interval = y_hat +/- 1.96 x residual std",
    "complexity": "Fitting: O(n.p^2) for n periods and p features (p <= 8). Forecasting: O(h.p).",
    "limitations": [
        "A straight line cannot capture seasonality (monsoon, festivals) or sudden events; forecasts are indicative, not guaranteed.",
        "Metrics come from one chronological hold-out (last 20%); with short histories they are noisy.",
        "Prediction intervals assume roughly constant, normally distributed errors, which count data only approximates.",
        "The first and last periods are excluded when they are incomplete, so that partial counts do not bias the slope.",
    ],
}
FREQ = {"daily": "D", "weekly": "W-MON", "monthly": "MS"}

def _series(dates, granularity, now):
    s = pd.Series(1, index=pd.DatetimeIndex(dates).tz_convert(None))
    if granularity == "daily":
        g = s.resample("D").sum()
    elif granularity == "weekly":
        g = s.resample("W-MON", label="left", closed="left").sum()
    else:
        g = s.resample("MS").sum()
    now = pd.Timestamp(now).tz_convert(None) if pd.Timestamp(now).tzinfo else pd.Timestamp(now)
    period_end = {"daily": g.index + pd.Timedelta(days=1), "weekly": g.index + pd.Timedelta(days=7), "monthly": g.index + pd.offsets.MonthBegin(1)}[granularity]
    g = g[period_end <= now + pd.Timedelta(seconds=1)]   # drop incomplete trailing period
    first = pd.DatetimeIndex(dates).tz_convert(None).min()
    if granularity != "daily" and len(g) and first > g.index[0] + pd.Timedelta(hours=23):
        g = g.iloc[1:]   # drop incomplete leading period (history starts mid-period)
    return g

def _features(idx, t0, granularity):
    t = np.arange(t0, t0 + len(idx)).reshape(-1, 1).astype(float)
    if granularity == "daily":
        dow = np.eye(7)[idx.dayofweek][:, 1:]
        return np.hstack([t, dow])
    return t

def _fit_forecast(g, granularity, horizon):
    n = len(g)
    X, y = _features(g.index, 0, granularity), g.values.astype(float)
    metrics = None
    n_test = max(3, int(round(n * 0.2)))
    min_train = 8 if granularity == "daily" else 4
    if n - n_test >= min_train:
        m = LinearRegression().fit(X[:-n_test], y[:-n_test])
        pred = np.clip(m.predict(X[-n_test:]), 0, None)
        naive = np.full(n_test, y[:-n_test].mean())
        err = y[-n_test:] - pred
        metrics = {"test_periods": int(n_test), "mae": round(float(np.abs(err).mean()), 3), "rmse": round(float(math.sqrt((err ** 2).mean())), 3),
                   "baseline_mae_mean_model": round(float(np.abs(y[-n_test:] - naive).mean()), 3)}
        metrics["beats_baseline"] = metrics["mae"] < metrics["baseline_mae_mean_model"]
    model = LinearRegression().fit(X, y)
    fitted = np.clip(model.predict(X), 0, None)
    resid = y - fitted
    sd = float(resid.std(ddof=min(X.shape[1] + 1, max(0, n - 1)))) if n > X.shape[1] + 1 else float(resid.std())
    step = {"daily": pd.Timedelta(days=1), "weekly": pd.Timedelta(days=7)}.get(granularity)
    fidx = pd.DatetimeIndex([g.index[-1] + (step * (i + 1) if step else pd.offsets.MonthBegin(i + 1)) for i in range(horizon)])
    fp = np.clip(model.predict(_features(fidx, n, granularity)), 0, None)
    slope = float(model.coef_[0])
    mean = float(y.mean()) or 1.0
    rel = slope / mean
    direction = "increasing" if rel > 0.02 else "decreasing" if rel < -0.02 else "stable"
    return model, fitted, fp, fidx, sd, slope, direction, metrics

def run(records, granularity="weekly", horizon=4, category=None, group_by=None, now=None):
    granularity = granularity if granularity in FREQ else "weekly"
    horizon = max(1, min(int(horizon), 60))
    now = now or datetime.now(timezone.utc).isoformat()
    now_ts = pd.Timestamp(now)
    now_ts = now_ts.tz_localize("UTC") if now_ts.tzinfo is None else now_ts.tz_convert("UTC")
    recs = [r for r in records if r.get("created_at") and (not category or r.get("category") == category)]
    out = {"meta": META, "granularity": granularity, "horizon": horizon, "category": category, "n_records": len(recs)}
    if len(recs) < 5:
        out["error"] = "Not enough complaints to fit a trend (need at least 5)."
        return out
    dates = pd.to_datetime([r["created_at"] for r in recs], utc=True)
    g = _series(dates, granularity, now_ts)
    min_pts = 14 if granularity == "daily" else 5 if granularity == "weekly" else 3
    if len(g) < min_pts:
        out["error"] = f"Only {len(g)} complete {granularity} periods available; at least {min_pts} are required."
        out["history"] = [{"period": i.strftime("%Y-%m-%d"), "count": int(v)} for i, v in g.items()]
        return out
    model, fitted, fp, fidx, sd, slope, direction, metrics = _fit_forecast(g, granularity, horizon)
    out["history"] = [{"period": i.strftime("%Y-%m-%d"), "count": int(v), "fitted": round(float(f), 2)} for (i, v), f in zip(g.items(), fitted)]
    out["forecast"] = [{"period": i.strftime("%Y-%m-%d"), "predicted": round(float(v), 1),
                        "lower": round(max(0.0, float(v) - 1.96 * sd), 1), "upper": round(float(v) + 1.96 * sd, 1)} for i, v in zip(fidx, fp)]
    out["model"] = {"slope_per_period": round(slope, 4), "intercept": round(float(model.intercept_), 3), "residual_std": round(sd, 3),
                    "direction": direction, "n_training_periods": int(len(g))}
    out["metrics"] = metrics if metrics else {"note": "History too short for a meaningful hold-out evaluation."}
    out["interpretation"] = (f"Complaint volume is {direction} ({slope:+.2f} per {granularity[:-2] if granularity != 'daily' else 'day'} on average). "
                             f"Expected next period: {out['forecast'][0]['predicted']} (range {out['forecast'][0]['lower']}-{out['forecast'][0]['upper']}). "
                             "This is a statistical extrapolation, not a guarantee.")
    groups = group_by if group_by in ("category", "area") else None
    if groups:
        key = "category" if groups == "category" else "area"
        by = []
        for val in sorted({r.get(key) for r in recs if r.get(key)}):
            sub = [r for r in recs if r.get(key) == val]
            if len(sub) < 5:
                by.append({key: val, "n": len(sub), "direction": "insufficient data"})
                continue
            gs = _series(pd.to_datetime([r["created_at"] for r in sub], utc=True), "weekly", now_ts)
            if len(gs) < 5:
                by.append({key: val, "n": len(sub), "direction": "insufficient data"})
                continue
            _, _, f2, _, _, sl, d2, _ = _fit_forecast(gs, "weekly", 1)
            by.append({key: val, "n": len(sub), "slope_per_week": round(sl, 3), "direction": d2,
                       "next_week_forecast": round(float(f2[0]), 1), "recent_weekly_avg": round(float(gs.tail(4).mean()), 1)})
        out["groups"] = {"by": key, "items": by}
    return out
