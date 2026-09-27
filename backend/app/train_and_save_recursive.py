# -*- coding: utf-8 -*-
"""dataset.csv로 XGBoost Recursive H1 모델을 학습하고 저장한다."""
from pathlib import Path
import joblib
from xgboost import XGBRegressor
from predict import load_dataset, build_recursive_training_dataset, WEATHER_COLS, ENERGY_COLS, TARGET

BASE_DIR = Path(__file__).resolve().parent
PROJECT_DIR = BASE_DIR.parent.parent
MODEL_PATH = PROJECT_DIR / "models" / "xgb_recursive_h3.pkl"

def train_recursive_model(df):
    data, features = build_recursive_training_dataset(df)
    if data.empty:
        raise ValueError('학습 가능한 표본이 없습니다.')
    model = XGBRegressor(n_estimators=300, max_depth=3, learning_rate=0.05,
        subsample=0.8, colsample_bytree=0.8, random_state=42, n_jobs=-1,
        tree_method='hist', objective='reg:squarederror')
    model.fit(data[features], data['y_log_h1'])
    defaults = {c: float(df[c].mean()) for c in WEATHER_COLS}
    return model, features, defaults, len(data)


def save_model(model, features, defaults):
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump({'model': model, 'features': features, 'weather_defaults': defaults,
        'strategy': 'Recursive', 'model_name': 'XGBoost', 'horizons': [1,2,3],
        'energy_cols': ENERGY_COLS, 'target': TARGET, 'training_source': 'dataset.csv',
        'weather_condition': 'dataset_monthly_climatology_proxy'}, MODEL_PATH)
    print(f'[저장 완료] {MODEL_PATH}')


if __name__ == '__main__':
    df = load_dataset()
    print(f'CSV: {len(df)}행 / 기업 {df.company_id.nunique()}개')
    model, features, defaults, n = train_recursive_model(df)
    print(f'학습 표본: {n} / 입력 피처: {len(features)}')
    save_model(model, features, defaults)
