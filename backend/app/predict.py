# -*- coding: utf-8 -*-
"""dataset.csv 전용 XGBoost Recursive H1~H3 예측 모듈."""
from pathlib import Path
import numpy as np
import pandas as pd

APP_DIR = Path(__file__).resolve().parent
PROJECT_DIR = APP_DIR.parent.parent
DATA_PATH = PROJECT_DIR / "data" / "dataset.csv"
HORIZONS = [1, 2, 3]
ENERGY_COLS = ['도시가스', '전력', '휘발유', '경유', '열']
WEATHER_COLS = ['평균기온', '최고기온평균', '최저기온평균', '평균상대습도']
ENERGY_LAGS = [1, 2, 3]
Y_LAGS = [0, 1, 2, 3]
ROLLOUT_EXTRA_Y_LAGS = [7, 8]
TARGET = '온실가스배출량'
GROUP_COL = 'company_id'
MAX_H = 3


def load_dataset(path=DATA_PATH):
    df = pd.read_csv(path, encoding='utf-8-sig')
    return clean_base_data(df)


def clean_base_data(df):
    df = df.copy()
    df.columns = df.columns.str.strip()
    required = ['기업명', '년', '월', TARGET] + ENERGY_COLS + WEATHER_COLS
    missing = [c for c in required if c not in df.columns]
    if missing:
        raise ValueError(f'CSV에 필요한 컬럼이 없습니다: {missing}')
    df[GROUP_COL] = df['기업명'].astype(str).str.strip()
    df['date'] = pd.to_datetime(dict(year=pd.to_numeric(df['년']), month=pd.to_numeric(df['월']), day=1))
    numeric = ENERGY_COLS + [TARGET] + WEATHER_COLS
    for c in numeric:
        df[c] = pd.to_numeric(df[c], errors='coerce')
    for c in WEATHER_COLS:
        df[c] = df[c].fillna(df.groupby('월')[c].transform('mean')).fillna(df[c].mean())
    return df.sort_values([GROUP_COL, 'date']).reset_index(drop=True)


def load_company_history(company_id, df=None):
    if df is None:
        df = load_dataset()
    out = df[df[GROUP_COL] == str(company_id)].copy()
    return out.sort_values('date').reset_index(drop=True)


def _lookup(df, col, offset):
    key = pd.MultiIndex.from_arrays([df[GROUP_COL], df['date']])
    s = pd.Series(df[col].values, index=key)
    s = s[~s.index.duplicated(keep='first')]
    dates = df['date'] + pd.DateOffset(months=int(offset))
    target_key = pd.MultiIndex.from_arrays([df[GROUP_COL], dates])
    return s.reindex(target_key).values


def common_feature_cols():
    cols = ['월']
    for c in ENERGY_COLS:
        cols += [c] + [f'{c}_lag{l}' for l in ENERGY_LAGS]
    cols += [f'y_log_lag{l}' for l in Y_LAGS]
    cols += [f'y_log_작년동월_h{h}' for h in HORIZONS]
    cols += [f'{c}_h{h}' for h in HORIZONS for c in WEATHER_COLS]
    return cols


def engineer_training_features(df):
    df = df.copy()
    df['y_log'] = np.log1p(df[TARGET].clip(lower=0))
    for c in ENERGY_COLS:
        for lag in ENERGY_LAGS:
            df[f'{c}_lag{lag}'] = _lookup(df, c, -lag)
    for lag in Y_LAGS:
        df[f'y_log_lag{lag}'] = df['y_log'] if lag == 0 else _lookup(df, 'y_log', -lag)
    for h in HORIZONS:
        df[f'y_log_작년동월_h{h}'] = _lookup(df, 'y_log', h - 12)
        df[f'y_log_h{h}'] = _lookup(df, 'y_log', h)
        for c in WEATHER_COLS:
            df[f'{c}_h{h}'] = _lookup(df, c, h)
    for lag in ROLLOUT_EXTRA_Y_LAGS:
        df[f'y_log_lag{lag}'] = _lookup(df, 'y_log', -lag)
    return df


def build_recursive_training_dataset(df):
    data = engineer_training_features(df)
    features = common_feature_cols()
    needed = features + ['y_log_h1'] + [f'y_log_lag{l}' for l in ROLLOUT_EXTRA_Y_LAGS]
    data = data.dropna(subset=needed).reset_index(drop=True)
    return data, features


def monthly_weather_proxy(all_data, future_dates, weather_defaults):
    monthly = all_data.groupby('월')[WEATHER_COLS].mean()
    result = {}
    for h, dt in enumerate(future_dates, 1):
        result[h] = {}
        for c in WEATHER_COLS:
            value = monthly.loc[dt.month, c] if dt.month in monthly.index else weather_defaults.get(c, 0.0)
            result[h][c] = float(value)
    return result


def _history_value(hist, date, col):
    rows = hist.loc[hist['date'] == pd.Timestamp(date), col]
    if rows.empty:
        raise ValueError(f'필요한 연속 과거값이 없습니다: {pd.Timestamp(date):%Y-%m}, {col}')
    return float(rows.iloc[-1])


def _prepare_base_row(history, future_weather):
    history = history.sort_values('date').copy()
    if len(history) < 12:
        raise ValueError('Recursive H1~H3 예측에는 최소 12개월의 연속 과거 데이터가 필요합니다.')
    t = history.iloc[-1]
    tdate = pd.Timestamp(t['date'])
    row = {'date': tdate, '월': int(t['월'])}
    for c in ENERGY_COLS:
        row[c] = float(t[c])
        for lag in ENERGY_LAGS:
            row[f'{c}_lag{lag}'] = _history_value(history, tdate-pd.DateOffset(months=lag), c)
    for lag in sorted(set(Y_LAGS + ROLLOUT_EXTRA_Y_LAGS)):
        v = float(t[TARGET]) if lag == 0 else _history_value(history, tdate-pd.DateOffset(months=lag), TARGET)
        row[f'y_log_lag{lag}'] = np.log1p(max(v, 0.0))
    for h in HORIZONS:
        v = _history_value(history, tdate+pd.DateOffset(months=h-12), TARGET)
        row[f'y_log_작년동월_h{h}'] = np.log1p(max(v, 0.0))
        for c in WEATHER_COLS:
            row[f'{c}_h{h}'] = future_weather[h][c]
    return pd.DataFrame([row])


def _y_at(base, offset, pred_log_by_h):
    if offset > 0:
        return pred_log_by_h[offset]
    lag = -offset
    key = f'y_log_lag{lag}'
    if key in base.columns:
        return base[key].values
    if 9 <= lag <= 11:
        return base[f'y_log_작년동월_h{12-lag}'].values
    raise KeyError(f'롤아웃에 필요한 y lag{lag}가 없습니다.')


def _energy_at(base, col, offset):
    if offset >= 0:
        return base[col].values  # 미래 에너지는 최신값 유지(persistence)
    return base[f'{col}_lag{-offset}'].values


def build_recursive_step_input(base, h, pred_log_by_h, features):
    k = h - 1
    X = pd.DataFrame(index=base.index)
    X['월'] = (base['date'] + pd.DateOffset(months=k)).dt.month.values
    for c in ENERGY_COLS:
        X[c] = _energy_at(base, c, k)
        for lag in ENERGY_LAGS:
            X[f'{c}_lag{lag}'] = _energy_at(base, c, k-lag)
    for lag in Y_LAGS:
        X[f'y_log_lag{lag}'] = _y_at(base, k-lag, pred_log_by_h)
    for m in HORIZONS:
        X[f'y_log_작년동월_h{m}'] = _y_at(base, k+m-12, pred_log_by_h)
    for m in HORIZONS:
        original_h = k + m
        for c in WEATHER_COLS:
            src = f'{c}_h{original_h}'
            X[f'{c}_h{m}'] = base[src].values if src in base.columns else base[f'{c}_h{MAX_H}'].values
    return X[features]


def predict_next_3_months(model_bundle, history, all_data):
    model, features = model_bundle['model'], model_bundle['features']
    defaults = model_bundle.get('weather_defaults', {})
    last = history.sort_values('date').iloc[-1]
    last_date = pd.Timestamp(last['date'])
    future_dates = [last_date + pd.DateOffset(months=h) for h in HORIZONS]
    future_weather = monthly_weather_proxy(all_data, future_dates, defaults)
    base = _prepare_base_row(history, future_weather)
    pred_log = {}
    for h in HORIZONS:
        X = build_recursive_step_input(base, h, pred_log, features)
        pred_log[h] = np.asarray(model.predict(X), dtype=float)
    return pd.DataFrame([{
        'company_id': str(last[GROUP_COL]), '년': int(dt.year), '월': int(dt.month), 'horizon': h,
        'pred_emission': float(max(np.expm1(pred_log[h][0]), 0.0)),
        'input_elec': float(last['전력']), 'input_gas': float(last['도시가스']),
        'input_avg_temp': float(future_weather[h]['평균기온']),
        'off_days': 0, 'is_holiday': 0, 'weather_source': 'dataset_monthly_climatology_proxy'
    } for h, dt in zip(HORIZONS, future_dates)])
