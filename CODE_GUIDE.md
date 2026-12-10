# 코드 설명

## 1. 서비스 처리 구조

`Dashboard.jsx`에서 기업정보와 CSV를 입력받습니다. `csv.js`가 파일 형식을 검사하고 `api.js`가 `/upload-usage`로 전송합니다. 백엔드는 CSV 검증과 DB 저장 후 최근 12개월 이력 및 관측소 기상자료를 조회합니다. 저장된 XGBoost Recursive 모델로 H1~H3을 예측한 뒤 예측 결과와 입력 스냅샷을 저장합니다. 분석 화면과 리포트는 이 저장 결과를 사용합니다.

## 2. 백엔드 주요 파일

- `app/main.py`: FastAPI 시작 시 모델 로드, 업로드·예측·조회·리포트 API 연결 
- `app/services.py`: CSV 정규화 및 검증, 12개월 이력 확인, 기상 대체값 구성, Recursive 예측, 분석값 계산 
- `app/recursive_engine.py`: 40개 입력 정의, 날짜 기반 이력 조회, Recursive 단계별 입력 재구성 
- `app/repository.py`: 기업·월별 사용량·배출량·예측 결과의 MySQL 조회 및 저장, 관측소 연결 
- `app/report_builder.py`: 누적 예측과 이전 기간 비교, 관리 월 및 체크리스트 생성, 선택적 AI 문장 보완 
- `db.py`: 환경변수 기반 MySQL 연결과 연결 컨텍스트 관리 
- `app/train_and_save_recursive.py`: 데이터셋으로 1개월 XGBoost 모델을 학습하고 3개월 반복 예측용 번들 저장 
- `app/predict.py`: 학습 스크립트가 참조하는 데이터 로드·입력 생성 및 별도 예측 함수 
- `app/train_and_save.py`: 별도 학습 구현. 현재 서비스의 Recursive 모델 경로와 구분 필요 
- `app/models/xgb_recursive_h3.pkl`: 서비스 시작 시 읽는 저장 모델 번들 


### 주요 함수

- `parse_usage_csv()`: 열 별칭을 내부 키로 변환하고 월·수치·중복·파일 크기 검사
- `required_history()`: 가장 최근 월부터 12개월이 모두 존재하는지 검사
- `weather_proxy()`: 기준월 이하 관측 중 대상월과 같은 달의 기상 평균 계산
- `build_recursive_step_input()`: 예측 단계별 월·에너지·배출량·전년도 동월·기상 입력 갱신
- `run_recursive()`: H1~H3 순차 예측, 원척도 복원, 입력 스냅샷 구성
- `store_prediction()`: 예측 실행과 월별 결과를 DB에 저장
- `make_report()`: 저장된 결과를 기반으로 기본 리포트 구성
- `maybe_ai_enrich()`: 유효한 AI 응답의 설명 문장만 기본 리포트에 반영

### Recursive 입력 갱신

H1은 기준월의 관측값으로 예측합니다. H2와 H3은 가상 기준월을 한 달씩 이동시키고 예측된 배출량을 이후 단계의 현재값 또는 시차값으로 사용합니다. 미래 에너지 사용량은 최초 기준월 값으로 유지합니다. 전년도 동월 배출량과 월 변수는 단계에 맞게 이동합니다. 기상 입력 중 제공 범위를 넘는 값은 H3 값을 유지합니다.

## 3. 프론트엔드 주요 파일

- `Dashboard.jsx`: 기업정보·관측소 선택, CSV 업로드, 검증 결과와 진행 상태 표시
- `Analysis.jsx`: 과거 배출량, 미래 예측 및 비교 분석 시각화
- `Report.jsx`: 리포트 조회·표시 및 PDF 다운로드
- `AppIntegrationExample.jsx`: Dashboard·Analysis·Report 연결 예시
- `api.js`: API 기본 주소, HTTP 오류 처리, 응답 형태 변환, 실제·목업 모드 분기
- `csv.js`: 인코딩 처리, CSV 파싱, 유효성 검사, 업로드 템플릿 생성
- `constants.js`: 에너지원 매핑, 12개월 이력·3개월 예측 상수, 날짜·숫자 서식
- `ui.jsx`: 공통 화면 구성요소
- `tailwind.config.js`, `postcss.config.js`: 스타일 빌드 설정
- `package.json`, `package-lock.json`: 프론트엔드 의존성과 실행 명령

`api.js`는 기본적으로 실제 API를 사용합니다. 화면의 지역 선택지는 DB에 존재하는 관측소 목록을 기반으로 하며 12개월 미만 자료를 가진 관측소는 제외합니다. 사업장 좌표를 이용한 최단거리 관측소 탐색은 구현되어 있지 않습니다.

## 4. 주요 API

- `GET/`: 서비스 상태 응답
- `GET/stations`: DB 관측소 목록
- `GET/api/stations/resolve`: 지역 또는 관측소명으로 관측소 연결
- `GET/api/companies`: 기업 목록
- `POST/api/predict`: 기업 ID로 예측 실행
- `GET/api/companies/{company_id}/requirements`: 예측 이력 요건 확인
- `GET/api/analysis/history/{company_id}`: 저장된 과거 월별 배출량
- `GET/api/analysis/forecast/{company_id}`: 최신 예측 결과
- `GET/api/analysis/comparison/{company_id}`: 과거 기간 대비 에너지 사용량 비교
- `GET/api/analysis/energy-insights/{company_id}`: 에너지 분석 정보
- `GET/api/analysis/top-feature/{company_id}`: 모델 전역 중요변수 정보
- `GET/api/report/{company_id}`: 리포트 생성 및 조회

`/upload-usage`는 파일과 폼 필드를 함께 받습니다. 외부 기업 ID와 업종 코드는 호환용으로 받지만 현재 repository 구현에서는 해당 값을 기업 테이블에 저장하지 않습니다. 서버가 반환한 내부 `company_id`를 이후 조회에 사용합니다.

## 5. 비교 실험 v6

- 데이터 로드 | `load_and_clean`: CSV 정렬과 날짜 생성
- 기업 분할 | `build_fixed_fold_map`: 시드 42로 기업별 5-fold 배정
- 기상 결측 대체 | `fill_weather_train_only`: 해당 fold의 학습 기업 통계만 사용
- 파생변수 | `engineer_features`: 시차·전년도 동월·미래 기상·목표값 생성
- 공통 표본 | `build_common_dataset`: 모든 전략에 필요한 입력과 목표가 있는 표본 선택
- Direct | `run_direct_single_fold`: 시점별 독립 모델 학습
- Recursive | `run_recursive_single_fold`: 1개월 모델 학습 후 입력 갱신과 반복 예측
- Multi-output | `run_multioutput_single_fold`: 모델별 공동 학습 구현
- LightGBM stacked | `_fit_predict_stacked`: 표본×3의 긴 형식과 horizon 변수로 단일 모델 학습
- 평가 | `horizon_wise_metrics`, `integrated_metrics`: OOF 예측을 합쳐 시점별·경로·누적 지표 계산
- 검증 | `check_paired_samples`, `sanity_check_equivalences`: 공통 표본 및 구현 간 예측 동치 점검

### 지표

오차는 `예측값 − 실제값`으로 정의합니다.

- R²: 시점별 결정계수
- MAE: 시점별 평균 절대오차
- RMSE: 시점별 평균 제곱오차의 제곱근
- Path_MAE: 모든 기준시점과 H1~H3의 절대오차 평균
- Path_RMSE: 모든 기준시점과 H1~H3의 제곱오차 평균의 제곱근
- Cumulative_3M_MAE: 기준시점별 3개월 누적 예측값과 누적 실제값 차이의 절대값 평균
- Cumulative_3M_Bias: 기준시점별 3개월 누적 오차 평균. 음수는 과소예측
- Mean_MaxAE: 기준시점별 3개월 중 최대 절대오차의 평균

### 출력 파일

공통 접두사: `final_ml_multihorizon_oracle_weather_month_raw`

- `_fold.csv`: fold별 시점별 성능 
- `_horizon_oof.csv`: OOF 통합 시점별 R²·MAE·RMSE
- `_integrated.csv`: 주 비교용 경로·누적 지표
- `_integrated_fold.csv`: fold별 경로·누적 지표
- `_per_sample_path.csv`: 기준시점별 경로오차와 누적오차
- `_raw_predictions.csv`: 기업·기준월·대상월별 실제값과 예측값
- `_equivalence_check.csv`: Recursive H1 및 독립 출력 래퍼 동치 점검
- `_experimentA.csv`: Direct와 MultiOutputRegressor 비교
- `_lgbm_stacked_diag.csv`: horizon 분할 사용 비중 등 진단

v6는 통계 검정에 사용할 fold별·표본별 결과를 저장하지만 Nadeau–Bengio 검정, Wilcoxon 검정, Cluster Bootstrap과 논문용 SHAP 전체 분석은 별도 코드가 필요합니다.

## 6. 테스트와 재현 시 확인 사항

- `test_integration.py`: 모델·예측, 기상 미래값 배제, CSV, 이력, API 연결
- `test_ecodb_repository.py`: 모의 DB 기반 저장 계약, 학습 기업 보호, 스키마 관련 조건
- `test_region_auto_selection.py`: 지역별 관측소 선택, 업로드, 전체 이력 반환