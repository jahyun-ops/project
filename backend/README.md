# EcoDB DB 연동 수정본

압축을 새 폴더에 풀고 아래 명령을 **requirements.txt가 있는 폴더**에서 실행합니다. 기존 DB를 삭제하지 않습니다. 기존 EcoDB_setup의 7개 테이블이 있는 DB를 전제로 합니다.

## 1. 설치 및 접속 설정 (PowerShell)

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
$env:DB_HOST = "localhost"
$env:DB_USER = "root"
$env:DB_NAME = "EcoDB"
$secure = Read-Host "MySQL 비밀번호" -AsSecureString
$env:DB_PASSWORD = [System.Net.NetworkCredential]::new("", $secure).Password
```

비밀번호는 입력 중 화면에 글자가 표시되지 않을 수 있습니다. 입력 후 Enter를 누르세요. 환경변수는 현재 PowerShell 창에서만 유지됩니다.

## 2. 계수 저장

MySQL Workbench에서 `migration.sql`을 열고 실행하세요. emission_factors의 에너지원 목록에 부탄만 추가합니다. ALTER TABLE은 자동 커밋됩니다. 기존 행을 삭제하지 않습니다.

```powershell
python -m data_scripts.carbon_factor
python -m data_scripts.carbon_factor --apply
```

첫 명령은 보완 CSV를 생성합니다. 두 번째 명령은 DB에 저장합니다. 원본 35건 + 보완 25건 = 60건입니다. 2014~2018년은 2019년 계수를 사용하고 2019~2025년 원본은 그대로 둡니다. 같은 코드의 가장 가까운 원본 연도를 선택하며 같은 거리면 이전 연도를 선택합니다. 보완된 값으로 다시 보완하지 않습니다.

| 코드 | 새 DB energy_source | 의미 |
|---|---|---|
| E1 | electricity | 전력 |
| C5 | city_gas | 도시가스 |
| C2 | butane | 부탄 |
| B3 | diesel | 경유 |
| B1 | gasoline | 휘발유 |

**원본 CSV에는 단위와 열(heat) 계수가 없습니다.** 단위는 UNCONFIRMED로 저장하며 reference_source에 원래 연도와 보완 여부를 기록합니다. 값을 저장하는 것과 에너지 사용량에 곱해 배출량을 계산하는 것은 다릅니다. 이 버전은 불명확한 계수로 자동 계산하지 않습니다. 과거 emission_value를 직접 입력해야 합니다. 기존 학습용 배출량은 재계산하지 않습니다.

공식 원자료에서 단위를 확인한 뒤 `data/units_template.json`의 빈 문자열을 정확한 단위로 채우고 다시 실행할 수 있습니다.

```powershell
python -m data_scripts.carbon_factor --units data/units_template.json --apply
```

이때 이 스크립트가 생성한 미확정 단위 행만 정리합니다. 다른 출처의 계수는 삭제하지 않습니다. 부탄은 계수 보관만 지원하며 기존 5개 에너지원 모델의 입력으로 추가하지 않습니다. 서비스 입력의 에너지와 배출량 단위는 학습 데이터의 단위에 맞춰야 합니다. 이 코드에는 단위 변환 기능이 없습니다.

조회:

```sql
SELECT energy_source,COUNT(*) AS years,MIN(factor_year),MAX(factor_year)
FROM emission_factors WHERE factor_year BETWEEN 2014 AND 2025
GROUP BY energy_source;
SELECT energy_source,factor_year,factor_value,input_unit,output_unit,reference_source
FROM emission_factors ORDER BY energy_source,factor_year;
```

다른 출처의 기존 계수가 있으면 전체 행 수는 60보다 많을 수 있습니다.

## 3. 기상 자료 (필요할 때만 수집)

기존 weather_monthly 자료는 그대로 사용할 수 있습니다. 추가 수집할 때:

```powershell
$key = Read-Host "기상청 일반 인증키" -AsSecureString
$env:KMA_SERVICE_KEY = [System.Net.NetworkCredential]::new("", $key).Password
python -m data_scripts.weather_data --start 2014-01 --end 2025-12
```

Weather_Data 대신 weather_monthly에 월 단위로 저장합니다. 같은 관측소·월은 갱신합니다. 빈 자료는 건너뛰고 오류는 중단하므로 실패한 월부터 다시 실행하세요. 인증키와 비밀번호를 파일에 넣지 않았습니다. 실제 인증 API 호출은 이 작업 환경에서 검증하지 않았습니다.

## 4. 앱 실행 및 DB 입력 → 예측

```powershell
python -m uvicorn app.main:app --reload
```

브라우저: http://127.0.0.1:8000/docs

1. `GET /stations`: DB에 저장된 기상 관측소 목록 확인.
2. `POST /api/companies`: 기업 생성. 예: `{"company_name":"새 기업","station_id":108}`. 응답의 숫자 company_id를 사용.
3. `PUT /api/companies/{company_id}/monthly`: 월별 값 저장. 예시는 아래 참고.
4. `GET /api/companies/{company_id}/requirements`: 부족한 년월·항목을 확인.
5. `POST /api/predict`: `{"company_id":1}`처럼 실제 기업 ID 입력. 최근 입력월 이후 3개월 예측과 DB 저장을 함께 수행.
6. `GET /api/analysis/forecast/{company_id}`: 마지막으로 저장된 예측 조회. 새로운 데이터를 입력했다면 5번을 다시 실행.

월별 저장 요청 예시(단위 문자열은 실제 학습 데이터와 동일하게 교체):

```json
{
  "emission_unit":"학습데이터와동일한단위",
  "monthly":[
    {"month":"2024-12","city_gas":100,"electricity":1000,"gasoline":0,"diesel":0,"heat":0,"emission_value":10}
  ]
}
```

예시 수치는 테스트용이며 실제 값으로 교체합니다. 여러 월은 monthly 배열에 추가합니다. 최신 월 t 기준 t,t-1,t-2,t-3은 에너지 5항목과 배출량이 필요합니다. t-7~t-11은 배출량이 필요합니다. 연속 12개월 입력을 권장합니다. 결측(null)은 기존 값을 지우지 않습니다. 사용하지 않는 에너지원은 실제 미사용이 확인될 때 0으로 입력합니다.

학습/시연 기업은 입력 API로 변경할 수 없습니다. 새 기업 등록 및 예측 기록 저장은 실제 DB 쓰기 작업입니다. 실행 시점을 사용자가 선택합니다.

## 기존 파일과 달라진 점

- 기존 CSV 기반 app/main.py → companies, monthly_energy_usage, monthly_emissions 조회.
- 모델: 앞서 만든 원본 16개 기업(한국가스기술공사 포함) XGBoost Recursive JSON 모델 포함. 이 작업에서 재학습하지 않았습니다. 모델은 app/results에 보관합니다.
- startup 자동학습과 /api/train 제거. app/train_original16.py는 원본 모델을 읽기 위한 보조 코드입니다. 재학습은 기존 EcoDB_service_v2의 원본 데이터와 학습 명령을 사용하세요.
- POST /api/predict는 기존 Form 기업명이 아닌 JSON 숫자 company_id입니다.
- history와 forecast 응답 구조가 바뀌었습니다. 프론트는 /docs에서 새 스키마를 확인해야 합니다.
- 근거 없는 비교 점수 /api/analysis/comparison 및 전체 중요도를 기업별 설명처럼 보여주는 top-feature는 포함하지 않았습니다.
- 업종 코드·업종 통계 3개 스크립트는 새 7개 테이블에 대응하지 않아 실행 대상에서 제외했습니다. 새 업종 테이블을 임의로 만들지 않습니다.
- `/` 화면과 `/forecast`는 입력 미리보기용이고 DB에 저장하지 않습니다. **저장은 /docs의 /api 경로**를 이용하세요.
- 서비스 기상은 선택 관측소의 기준월 2개월 전까지 수집된 과거 동일 월 평균입니다. 원본 실험은 미래 실제 기상을 사용하므로 실험 R²가 서비스에서 보장되지 않습니다.

## 확인 범위

계수 보완·원본 보존·중복 처리와 API의 예측 저장 흐름을 로컬 테스트합니다. 사용자 MySQL 접속 및 실제 기상청 호출은 실행하지 않았습니다. 이 앱은 로컬 개발용이며 외부 공개 전 인증과 접근 제어가 필요합니다.

검증 결과: 로컬 자동 테스트 13개 통과. 포함된 모델 추론, 미래 기상 제외, 부족한 입력 안내, 계수 원본 보존, SQL 매개변수 수, 저장 실패 시 롤백을 확인했습니다. DB는 모의 연결로 검사했습니다.
