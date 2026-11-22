"""CSV validation, data transformations and audit-friendly inference for XGBoost Recursive."""
from __future__ import annotations
from io import BytesIO
from pathlib import Path
import math
import joblib
import numpy as np
import pandas as pd
from fastapi import HTTPException
from app.recursive_engine import _prepare_base_row, build_recursive_step_input, HORIZONS, WEATHER_COLS, ENERGY_COLS, TARGET

MODEL_PATH = Path(__file__).resolve().parent / 'models' / 'xgb_recursive_h3.pkl'
COLUMN_ALIASES = {
    '년':'year','연도':'year','target_year':'year','year':'year',
    '월':'month_num','target_month':'month_num','month_num':'month_num',
    '기준월':'month','날짜':'month','date':'month','month':'month',
    '도시가스':'city_gas','gas_usage':'city_gas','city_gas':'city_gas',
    '전력':'electricity','elec_usage':'electricity','electricity':'electricity',
    '휘발유':'gasoline','gasline_usage':'gasoline','gasoline':'gasoline',
    '경유':'diesel','diesel_usage':'diesel','diesel':'diesel',
    '열':'heat','heat_usage':'heat','heat':'heat',
    '온실가스배출량':'emission_value','총 온실가스 배출량':'emission_value',
    'total_emission':'emission_value','emission_value':'emission_value',
}
MEASURE_KEYS = ('city_gas','electricity','gasoline','diesel','heat','emission_value')
KOREAN_COLS = {'city_gas':'도시가스','electricity':'전력','gasoline':'휘발유',
               'diesel':'경유','heat':'열','emission_value':TARGET}


def load_model():
    if not MODEL_PATH.is_file():
        raise RuntimeError(f'학습 모델이 없습니다: {MODEL_PATH}')
    bundle = joblib.load(MODEL_PATH)  # only load trusted, locally provided model artifacts
    if bundle.get('strategy') != 'Recursive' or len(bundle.get('features', [])) != 40:
        raise RuntimeError('XGBoost Recursive 40-feature 모델이 아닙니다.')
    return bundle


def _month(v):
    if v is None or pd.isna(v):
        raise ValueError('월 데이터 누락')
    s = str(v).strip()
    if s.endswith('.0') and s[:-2].isdigit(): s = s[:-2]
    try:
        p = pd.Period(s, freq='M')
        if not (2010 <= p.year <= 2100): raise ValueError('지원하지 않는 연도')
        return p.strftime('%Y-%m')
    except Exception as e:
        raise ValueError(f'잘못된 월 형식: {s} (예: 2024-12)') from e


def parse_usage_csv(raw: bytes) -> list[dict]:
    if len(raw) > 5 * 1024 * 1024: raise HTTPException(413, 'CSV 파일은 최대 5MB입니다.')
    try:
        df = pd.read_csv(BytesIO(raw), encoding='utf-8-sig', dtype=str, keep_default_na=False)
    except (UnicodeDecodeError, pd.errors.ParserError) as e:
        raise HTTPException(422, 'UTF-8 CSV를 읽을 수 없습니다.') from e
    if df.empty or len(df) > 3000: raise HTTPException(422, 'CSV는 1~3000행이어야 합니다.')
    df.columns = [c.strip() for c in df.columns]
    df = df.rename(columns={c:COLUMN_ALIASES.get(c,c) for c in df.columns})
    if df.columns.duplicated().any(): raise HTTPException(422, '중복되는 CSV 열 이름이 있습니다.')
    missing = [k for k in MEASURE_KEYS if k not in df.columns]
    if missing: raise HTTPException(422, {'message':'필수 열 누락', 'missing_columns':missing})
    if 'month' not in df and not {'year','month_num'} <= set(df.columns):
        raise HTTPException(422, 'month(YYYY-MM) 또는 년, 월 열이 필요합니다.')
    rows = []
    for n, r in enumerate(df.to_dict('records'), start=2):
        try:
            if 'month' in df:
                month = _month(r['month'])
            else:
                month = _month(f"{int(r['year']):04d}-{int(r['month_num']):02d}")
            parsed = {'month':month}
            for k in MEASURE_KEYS:
                if r[k] == '': raise ValueError(f'{k} 누락')
                v = float(r[k].replace(',', ''))
                if not math.isfinite(v) or v < 0: raise ValueError(f'{k}: 0 이상의 유한한 숫자 필요')
                parsed[k] = v
            rows.append(parsed)
        except (ValueError, TypeError) as e:
            raise HTTPException(422, f'CSV {n}행: {e}') from e
    months = [r['month'] for r in rows]
    if len(set(months)) != len(months): raise HTTPException(422,'CSV에 같은 연월이 두 번 있습니다.')
    return sorted(rows, key=lambda d:d['month'])


def required_history(rows: list[dict]) -> dict:
    if not rows: return {'ready':False,'base_month':None,'missing_months':['최소 12개월 데이터 필요']}
    latest = pd.Period(max(r['month'] for r in rows),freq='M')
    present = {r['month'] for r in rows}
    required = [(latest - i).strftime('%Y-%m') for i in range(11,-1,-1)]
    missing = [m for m in required if m not in present]
    return {'ready':not missing,'base_month':str(latest),'missing_months':missing,
            'required_months':required, 'target_months':[str(latest+i) for i in [1,2,3]]}


def db_rows_to_history(rows: list[dict], company_id: int) -> pd.DataFrame:
    payload=[]
    for r in rows:
        dt = pd.Timestamp(r['month'])
        d={'년':dt.year,'월':dt.month,'date':dt,'company_id':str(company_id)}
        for k,kor in KOREAN_COLS.items(): d[kor]=float(r[k])
        payload.append(d)
    return pd.DataFrame(payload).sort_values('date').reset_index(drop=True)


def weather_proxy(weather_rows: list[dict], base_month: str, bundle: dict) -> tuple[dict,str]:
    """Use only weather observations <= base month, never actual future months."""
    base = pd.Period(base_month, freq='M')
    defaults = bundle.get('weather_defaults', {})
    past = [w for w in weather_rows if pd.Period(w['weather_month'],freq='M') <= base]
    mapping={'평균기온':'avg_temp','최고기온평균':'avg_max_temp',
             '최저기온평균':'avg_min_temp','평균상대습도':'avg_humidity'}
    result={}; used_proxy=False
    for h in HORIZONS:
        dt=base+h
        same=[w for w in past if pd.Period(w['weather_month'],freq='M').month==dt.month]
        result[h]={}
        for kor,key in mapping.items():
            values = [float(w[key]) for w in same if w.get(key) is not None and math.isfinite(float(w[key]))]
            if values: result[h][kor] = sum(values)/len(values)
            else:
                result[h][kor] = float(defaults.get(kor,0.0));used_proxy=True
    return result, ('station_same_month_historical_average_with_model_defaults' if used_proxy
                    else 'station_same_month_historical_average')


def run_recursive(bundle: dict, history_rows: list[dict], weather_rows: list[dict], company_id: int) -> dict:
    requirement = required_history(history_rows)
    if not requirement['ready']:
        raise HTTPException(422, {'code':'INSUFFICIENT_HISTORY', **requirement})
    hist = db_rows_to_history(history_rows, company_id)
    weather,method = weather_proxy(weather_rows,requirement['base_month'],bundle)
    try:
        base = _prepare_base_row(hist,weather)
        pred_log={}
        feature_snapshots={}
        for h in HORIZONS:
            X = build_recursive_step_input(base, h, pred_log, bundle['features'])
            feature_snapshots[str(h)]={k:float(X.iloc[0][k]) for k in bundle['features']}
            pred_log[h] = np.asarray(bundle['model'].predict(X),dtype=float)
            if not np.isfinite(pred_log[h]).all(): raise ValueError('모델의 비유한 예측값')
    except (ValueError,KeyError,IndexError) as e:
        raise HTTPException(422, {'code':'INVALID_HISTORY','message':str(e)}) from e
    forecasts = []
    for h in HORIZONS:
        forecasts.append({'horizon':h,'target_month':str(pd.Period(requirement['base_month'],freq='M')+h),
                          'predicted_emission':float(max(np.expm1(pred_log[h][0]),0.0))})
    # Snapshot of exact model inputs and assumed future weather, to satisfy
    # forecast_runs.input_snapshot JSON NOT NULL in supplied EcoDB.
    snapshot = {
        'schema_version': 1,
        'base_month': requirement['base_month'],
        'source': 'stored_monthly_energy_usage_and_monthly_emissions',
        'history_recent_12': [
            {'month': row['month'], **{key: float(row[key]) for key in MEASURE_KEYS}}
            for row in history_rows[-12:]
        ],
        'future_weather': {str(h): weather[h] for h in HORIZONS},
        'weather_details': method,
        'future_energy_assumption': 'latest_month_persistence',
        'features_by_horizon': feature_snapshots,
    }
    return {'base_month':requirement['base_month'], 'model_name':'XGBoost Recursive',
            'model_version':'xgb_recursive_h3.pkl',
            'weather_method':'historical_average', 'weather_details':method,
            'station_id':None, 'input_snapshot':snapshot, 'predictions':forecasts}


def score_history(series: list[dict]) -> list[dict]:
    # Fig.01에는 업로드 후 DB에 저장된 전체 월별 실측 이력을 전달합니다.
    recent = series
    if not recent:
        return []
    x = np.asarray([float(r['emission_value']) for r in recent], dtype=float)
    m, sd = float(x.mean()),float(x.std())
    return [{'target_year':int(r['month'][:4]),'target_month':int(r['month'][5:7]),
             'total_emission':float(r['emission_value']),
             'is_anomaly':int(sd>0 and abs(float(r['emission_value'])-m)>2*sd)}
            for r in recent]


def comparison_history(series: list[dict]) -> list[dict]:
    # A self-to-self historical consumption index, not energy efficiency or peer ranking.
    if len(series)<24: return []
    period = [pd.Period(r['month'], freq='M') for r in series[-24:]]
    if any(period[i].ordinal-period[i-1].ordinal != 1 for i in range(1,len(period))): return []
    previous,current=series[-24:-12],series[-12:]
    mapping=[('전력 사용량','electricity'),('도시가스 사용량','city_gas'),
             ('휘발유 사용량','gasoline'),('경유 사용량','diesel'),('열 사용량','heat')]
    results=[]
    for label,key in mapping:
        old=sum(float(x[key]) for x in previous)
        if old<=0: continue
        curr=sum(float(x[key]) for x in current)
        results.append({'subject':label,'company':round(curr/old*100,1), 'average':100.0})
    return results


def top_feature_global(bundle:dict)->dict:
    importance=getattr(bundle['model'],'feature_importances_',None)
    if importance is None or len(importance)!=len(bundle['features']):
        return {'top_feature_name':None,'top_feature_importance':None,'scope':'global_model'}
    i=int(np.argmax(importance))
    val=float(importance[i])
    denom=float(sum(importance))
    return {'top_feature_name':bundle['features'][i], 'top_feature_importance':round(100*val/denom,1) if denom>0 else 0.0,
            'scope':'global_model', 'metric':'normalized_xgboost_feature_importance'}


ENERGY_SOURCE_NAMES = {
    '도시가스': '도시가스', '전력': '전력', '휘발유': '휘발유',
    '경유': '경유', '열': '열',
}


def company_energy_shap_h1(bundle: dict, run: dict | None) -> dict:
    """Company/H1-specific XGBoost TreeSHAP contribution, ENERGY feature groups only.

    This is NOT observed CO2 source attribution or causal impact. The trained model
    predicts log1p(emissions); contribution magnitudes are in model log-output space.
    """
    unavailable = {'status': 'unavailable', 'reason': '저장된 예측 입력이 없어 분석할 수 없습니다.'}
    if not run:
        return unavailable
    snapshot = run.get('input_snapshot')
    if isinstance(snapshot, str):
        import json
        try:
            snapshot = json.loads(snapshot)
        except (ValueError, TypeError):
            return unavailable
    if not isinstance(snapshot, dict):
        return unavailable
    inputs = snapshot.get('features_by_horizon', {}).get('1')
    features = bundle.get('features', [])
    if not isinstance(inputs, dict) or not features or any(f not in inputs for f in features):
        return unavailable

    import xgboost as xgb
    X = pd.DataFrame([{f: float(inputs[f]) for f in features}], columns=features)
    if not np.isfinite(X.to_numpy(dtype=float)).all():
        return unavailable
    try:
        booster = bundle['model'].get_booster()
        shap_values = booster.predict(xgb.DMatrix(X, feature_names=features), pred_contribs=True)
    except (ValueError, TypeError, xgb.core.XGBoostError):
        return {'status': 'unavailable', 'reason': '현재 저장된 예측 기록의 SHAP 설명을 생성할 수 없습니다.'}
    if shap_values.shape != (1, len(features) + 1):
        return unavailable
    groups = []
    for name in ENERGY_SOURCE_NAMES:
        indexes = [i for i, f in enumerate(features) if f == name or f.startswith(name + '_lag')]
        values = shap_values[0, indexes]
        groups.append({'energy_source': name, 'absolute_shap': float(np.abs(values).sum()),
                       'signed_shap': float(values.sum())})
    total = sum(g['absolute_shap'] for g in groups)
    if total <= 0:
        return {'status': 'unavailable', 'reason': '에너지원 변수의 SHAP 기여도가 모두 0입니다.'}
    winner = max(groups, key=lambda g: g['absolute_shap'])
    return {'status': 'available', 'energy_source': winner['energy_source'],
            'relative_importance_percent': round(winner['absolute_shap'] / total * 100, 1),
            'horizon': 1, 'base_month': run.get('base_month'),
            'metric': 'sum_absolute_tree_shap_energy_features',
            'value_space': 'log1p_predicted_emission',
            'explanation': '해당 기업 H1 예측의 에너지원별 SHAP 절댓값 합 중 가장 큰 항목입니다. 실제 배출량 비중이나 감축 효과를 나타내지 않습니다.'}


def largest_energy_usage_change(series: list[dict]) -> dict:
    """Largest absolute percent change within the same energy source; last vs prior 12m."""
    if len(series) < 24:
        return {'status': 'unavailable', 'reason': '최근 연속 24개월의 사용량 데이터가 필요합니다.'}
    recent = series[-24:]
    dates = [pd.Period(row['month'], freq='M') for row in recent]
    if any(dates[i].ordinal - dates[i-1].ordinal != 1 for i in range(1, 24)):
        return {'status': 'unavailable', 'reason': '최근 24개월 사용량에 누락된 월이 있습니다.'}
    columns = [('전력', 'electricity'), ('도시가스', 'city_gas'),
               ('휘발유', 'gasoline'), ('경유', 'diesel'), ('열', 'heat')]
    compared = []
    new_usage = []
    for name, key in columns:
        before = sum(float(r[key]) for r in recent[:12])
        after = sum(float(r[key]) for r in recent[12:])
        if before > 0:
            compared.append((name, (after-before)/before * 100, before, after))
        elif after > 0:
            new_usage.append(name)
    if not compared:
        return {'status': 'unavailable', 'reason': '이전 12개월에 사용한 에너지원이 없어 증감률을 비교할 수 없습니다.',
                'new_usage': new_usage}
    name, pct, before, after = max(compared, key=lambda x: abs(x[1]))
    return {'status': 'available', 'energy_source': name,
            'change_percent': round(pct, 1),
            'previous_total': round(before, 6), 'recent_total': round(after, 6),
            'previous_period': [str(dates[0]), str(dates[11])],
            'recent_period': [str(dates[12]), str(dates[23])],
            'new_usage': new_usage,
            'explanation': '최근 12개월 합계와 그 이전 12개월 합계의 증감률 절댓값 기준입니다.'}
