# -*- coding: utf-8 -*-
"""DB 없이 dataset.csv만 사용하는 FastAPI 데모 서버."""
from pathlib import Path
import joblib
import numpy as np
from fastapi import FastAPI, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from predict import load_dataset, load_company_history, predict_next_3_months, GROUP_COL, TARGET
from train_and_save_recursive import MODEL_PATH, train_recursive_model, save_model

app = FastAPI(title='GHG Recursive CSV Demo')
app.add_middleware(CORSMiddleware, allow_origins=['*'], allow_methods=['*'], allow_headers=['*'])
all_data = None
model_bundle = None
prediction_cache = {}


def ensure_model():
    global model_bundle
    if model_bundle is None:
        if not Path(MODEL_PATH).exists():
            model, features, defaults, _ = train_recursive_model(all_data)
            save_model(model, features, defaults)
        model_bundle = joblib.load(MODEL_PATH)


@app.on_event('startup')
def startup():
    global all_data, model_bundle
    all_data = load_dataset()
    ensure_model()
    print(f'[CSV 로드] {len(all_data)}행 / 기업 {all_data[GROUP_COL].nunique()}개')


@app.get('/')
def root():
    return {'message': 'dataset.csv 기반 FastAPI 서버 정상 작동', 'rows': len(all_data), 'companies': all_data[GROUP_COL].nunique()}


@app.get('/api/companies')
def companies():
    cols = [GROUP_COL]
    if '산업구분' in all_data.columns: cols.append('산업구분')
    out = all_data[cols].drop_duplicates(GROUP_COL).sort_values(GROUP_COL)
    return [{'company_id': r[GROUP_COL], 'company_name': r[GROUP_COL],
             'industry': r.get('산업구분', '')} for _, r in out.iterrows()]


@app.get('/api/analysis/history/{company_id}')
def history(company_id: str):
    df = load_company_history(company_id, all_data)
    if df.empty: raise HTTPException(404, f'{company_id} 데이터 없음')
    cutoff = df['date'].max() - __import__('pandas').DateOffset(months=23)
    df = df[df['date'] >= cutoff].copy()
    mean, std = df[TARGET].mean(), df[TARGET].std(ddof=0)
    return [{'target_year': int(r['년']), 'target_month': int(r['월']),
             'total_emission': float(r[TARGET]),
             'is_anomaly': int(r[TARGET] > mean + 2*std) if np.isfinite(std) else 0}
            for _, r in df.iterrows()]


def get_prediction(company_id):
    ensure_model()
    if company_id not in prediction_cache:
        hist = load_company_history(company_id, all_data)
        if hist.empty: raise HTTPException(404, f'{company_id} 데이터 없음')
        prediction_cache[company_id] = predict_next_3_months(model_bundle, hist, all_data)
    return prediction_cache[company_id]


@app.get('/api/analysis/forecast/{company_id}')
def forecast(company_id: str):
    hist = load_company_history(company_id, all_data)
    if hist.empty: raise HTTPException(404, f'{company_id} 데이터 없음')
    actual = hist.tail(6).copy()
    pred = get_prediction(company_id)
    actual_rows = [{'date': f"{int(r['년'])%100:02d}.{int(r['월']):02d}", 'actual': float(r[TARGET]),
                    'target_year': int(r['년']), 'target_month': int(r['월'])} for _, r in actual.iterrows()]
    last = actual_rows[-1]
    connection = {'date': last['date'], 'actual': last['actual']}
    pred_rows = [{'date': f"{int(r['년'])%100:02d}.{int(r['월']):02d}", 'predict': float(r['pred_emission']),
                  'input_avg_temp': float(r['input_avg_temp']), 'off_days': int(r['off_days']),
                  'horizon': int(r['horizon'])} for _, r in pred.iterrows()]
    return {'actual': actual_rows[:-1], 'connectionPoint': [connection], 'predict': pred_rows}


@app.get('/api/analysis/comparison/{company_id}')
def comparison(company_id: str):
    df = load_company_history(company_id, all_data)
    if df.empty: raise HTTPException(404, f'{company_id} 데이터 없음')
    recent = df.tail(12)
    if '산업구분' in all_data.columns:
        industry = df['산업구분'].iloc[-1]
        peer = all_data[all_data['산업구분'] == industry]
    else:
        peer = all_data
    def score(a, b):
        if not np.isfinite(b) or b == 0: return 50.0
        return round(max(0, min(100, (2-a/b)*50)), 1)
    return [
        {'subject':'전력 효율','company':score(recent['전력'].mean(), peer['전력'].mean()),'average':50},
        {'subject':'가스 가성비','company':score(recent['도시가스'].mean(), peer['도시가스'].mean()),'average':50},
        {'subject':'유류 최적화','company':score((recent['휘발유']+recent['경유']).mean(), (peer['휘발유']+peer['경유']).mean()),'average':50},
        {'subject':'열 효율','company':score(recent['열'].mean(), peer['열'].mean()),'average':50},
    ]


@app.get('/api/analysis/top-feature/{company_id}')
def top_feature(company_id: str):
    ensure_model()
    imp = getattr(model_bundle['model'], 'feature_importances_', None)
    if imp is None: return {'top_feature_name':'feature_importance_unavailable','top_feature_importance':0}
    i = int(np.argmax(imp))
    return {'top_feature_name': model_bundle['features'][i], 'top_feature_importance': round(float(imp[i])*100, 1)}


@app.post('/api/predict')
def predict(company_id: str = Form(...)):
    pred = get_prediction(company_id)
    return {'company_id': company_id, 'strategy':'XGBoost Recursive',
            'predictions': pred[['년','월','horizon','pred_emission']].to_dict(orient='records')}


@app.post('/api/train')
def train():
    global model_bundle, prediction_cache
    model, features, defaults, n = train_recursive_model(all_data)
    save_model(model, features, defaults)
    model_bundle = joblib.load(MODEL_PATH)
    prediction_cache = {}
    return {'message':'dataset.csv 재학습 완료', 'training_samples':n, 'features':len(features)}


if __name__ == '__main__':
    import uvicorn
    uvicorn.run(app, host='127.0.0.1', port=8000)
