# train_and_save.py
import joblib
import os
import pandas as pd
import numpy as np
import holidays
from datetime import date
import mysql.connector
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.ensemble import RandomForestRegressor, VotingRegressor
from xgboost import XGBRegressor
from lightgbm import LGBMRegressor
from sklearn.svm import SVR
from predict import *

# DB 접속 설정 및 상수 정의
from pathlib import Path
from dotenv import load_dotenv
load_dotenv(Path(__file__).resolve().parents[1] / '.env')

db_config = {
    'host': os.getenv('DB_HOST', 'localhost'),
    'port': int(os.getenv('DB_PORT', '3306')),
    'user': os.getenv('DB_USER', 'root'),
    'password': os.environ['DB_PASSWORD'],
    'database': os.getenv('DB_NAME', 'ecodb'),
}

MODEL_PATH = "./models/ensemble_model.pkl"


# ==========================================
# 1. 모델 학습
def train_ensemble_model(df):
    features = ['년', '월', 'elec_gas_ratio', '전력', '휘발유', '경유', '부탄', '도시가스',
                '평균기온', '최고기온평균', '최저기온평균', '평균상대습도', '비조업일수', '명절유무']
    X = df[features]
    y = df['총 온실가스 배출량']

    rf   = RandomForestRegressor(max_depth=7, n_estimators=100, random_state=42)
    xgb  = XGBRegressor(n_estimators=500, learning_rate=0.1, max_depth=3,
                        colsample_bytree=1.0, subsample=1.0, random_state=42,
                        objective='reg:squarederror')
    lgbm = LGBMRegressor(n_estimators=300, learning_rate=0.1, num_leaves=15,
                         max_depth=3, min_child_samples=10, random_state=42, verbose=-1)
    svr  = make_pipeline(StandardScaler(), SVR(kernel='rbf', C=100, epsilon=0.1, gamma='scale'))

    weight_model = VotingRegressor(
        estimators=[('rf', rf), ('xgb', xgb), ('lgbm', lgbm), ('svr', svr)],
        weights=[4, 1, 1, 4]
    )
    weight_model.fit(X, y)
    return weight_model, X.mean()

# ==========================================
# 2. 모델 파일 저장
def save_model(model, feature_defaults):
    os.makedirs("./models", exist_ok=True)
    joblib.dump({
        'model':            model,
        'feature_defaults': feature_defaults,
        'features': ['년', '월', 'elec_gas_ratio', '전력', '휘발유', '경유', '부탄',
                     '도시가스', '평균기온', '최고기온평균', '최저기온평균',
                     '평균상대습도', '비조업일수', '명절유무']
    }, MODEL_PATH)
    print(f"[저장 완료] {MODEL_PATH}")


# ==========================================
# 메인 실행
if __name__ == "__main__":
    print("1. DB 데이터 로드 중...")
    training_data = load_training_data_from_db()

    print("2. 앙상블 모델 학습 중...")
    trained_model, feature_defaults = train_ensemble_model(training_data)

    print("3. 모델 파일 저장 중...")
    save_model(trained_model, feature_defaults)

    print("4. 예측 실행 중...")
    pred_df, future_df = predict_next_6_months(   
        trained_model, training_data, feature_defaults
    )
    print(pred_df)

    print("5. DB 저장 중...")
    save_predictions_to_db(pred_df)