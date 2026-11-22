"""FastAPI serving EcoDB-backed uploads, stored XGBoost Recursive predictions and reports."""
import os
from contextlib import asynccontextmanager
from fastapi import FastAPI, File, Form, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from app import repository as repo
from app import services as svc

MODEL = None

@asynccontextmanager
async def lifespan(app: FastAPI):
    global MODEL
    MODEL=svc.load_model()
    yield

app=FastAPI(title='EcoTrack – EcoDB + XGBoost Recursive', lifespan=lifespan)
app.add_middleware(CORSMiddleware,
    allow_origins=[x.strip() for x in os.getenv('CORS_ORIGINS','http://localhost:5173,http://localhost:3000').split(',') if x.strip()],
    allow_methods=['GET','POST'],allow_headers=['*'])

class PredictRequest(BaseModel):
    company_id:int=Field(gt=0)


def model():
    global MODEL
    if MODEL is None: MODEL=svc.load_model()
    return MODEL


def make_prediction(company_id:int):
    company, history=repo.company_history(company_id)
    station_id = company.get('station_id')
    if not station_id:
        raise HTTPException(422, '기업 관측소가 지정되지 않아 예측할 수 없습니다.')
    weather=repo.station_weather(int(station_id))
    result=svc.run_recursive(model(),history,weather,company_id)
    result['station_id']=int(station_id)
    run_id=repo.store_prediction(company_id,result)
    return {**result,'run_id':run_id,'company_id':company_id}

@app.get('/')
def root():
    return {'message':'EcoTrack FastAPI', 'model':'XGBoost Recursive',
            'database':'EcoDB','docs':'/docs'}

@app.get('/api/companies')
def companies():
    return repo.all_companies()

@app.get('/stations')
def stations():
    return {'stations':repo.all_stations()}

@app.get('/api/stations/resolve')
def resolve_station(region: str):
    """Resolve a same-region representative weather station from the DB."""
    return repo.resolve_region_station(region)

@app.post('/upload-usage')
async def upload_usage(
        company_id:str=Form(...), company_name:str=Form(...),
        industry_code:str=Form(''), region:str=Form(''),
        station_id:int|None=Form(None), file:UploadFile=File(...)):
    if not company_id.strip() or not company_name.strip():
        raise HTTPException(422,'기업 ID와 기업명은 필수입니다.')
    # 신규 프론트에서는 지역만 제출하고 관측소는 서버에서 선택합니다.
    # 예전 Swagger/클라이언트 요청은 station_id만 보내도 계속 지원합니다.
    if region.strip():
        resolved = repo.resolve_region_station(region)
        station_id = resolved['station_id']
        region = resolved['region']
    elif station_id is not None and station_id > 0:
        resolved = {'station_id': station_id, 'station_name': None,
                    'region': None, 'selection_method': 'legacy_station_id'}
    else:
        raise HTTPException(422, '지역은 필수입니다.')
    if len(company_name.strip()) > 200:
        raise HTTPException(422, '기업명은 200자 이하여야 합니다.')
    if not file.filename or not file.filename.lower().endswith('.csv'):
        raise HTTPException(422, 'CSV 파일만 업로드할 수 있습니다.')
    raw=await file.read(5*1024*1024+1)
    rows=svc.parse_usage_csv(raw)
    upload_args=(company_id.strip(), company_name.strip(), industry_code.strip(), station_id, rows)
    if region:
        cid=repo.store_upload(*upload_args, region=region)
    else:
        cid=repo.store_upload(*upload_args)  # 기존 station_id만 보내던 요청과 호환
    _,all_rows=repo.company_history(cid)
    req=svc.required_history(all_rows)
    result={'message':f'{len(rows)}개월 업로드 완료', 'company_id':cid,
            'external_company_id':company_id.strip(),
            'region':resolved['region'], 'station_id':station_id,
            'station_name':resolved['station_name'], 'data':rows,
            'ready':req['ready'],'requirements':req,'forecast':None}
    if req['ready']:
        result['forecast']=make_prediction(cid)
    return result

@app.post('/api/predict')
def predict(request:PredictRequest):
    return make_prediction(request.company_id)

@app.get('/api/companies/{company_id}/requirements')
def requirements(company_id:int):
    _,history=repo.company_history(company_id)
    return svc.required_history(history)

@app.get('/api/analysis/history/{company_id}')
def analysis_history(company_id:int):
    _,history=repo.company_history(company_id)
    return svc.score_history(history)

@app.get('/api/analysis/forecast/{company_id}')
def analysis_forecast(company_id:int):
    _,history=repo.company_history(company_id)
    run=repo.latest_forecast(company_id)
    if run is None:
        raise HTTPException(404,'저장된 예측 결과가 없습니다. 먼저 업로드하거나 /api/predict를 실행하세요.')
    base=run['base_month']
    actual=[r for r in history if r['month']<=base][-6:]
    actual_rows=[{'date':r['month'][2:].replace('-','.'),
                  'actual':float(r['emission_value']),
                  'target_year':int(r['month'][:4]), 'target_month':int(r['month'][5:7])}
                 for r in actual]
    if not actual_rows: raise HTTPException(404,'기준월의 실측 데이터가 없습니다.')
    last=actual_rows[-1]
    anchor={**last,'predict':last['actual']}
    predict_rows=[{'date':r['target_month'][2:].replace('-','.'),'horizon':int(r['horizon']),
                   'predict':float(r['predicted_emission']),
                   'target_month':r['target_month']}
                  for r in run['predictions']]
    return {'actual':actual_rows[:-1], 'connectionPoint':[anchor], 'predict':predict_rows,
            'base_month':base, 'run_id':run['run_id'], 'weather_method':run['weather_method']}

@app.get('/api/analysis/comparison/{company_id}')
def analysis_comparison(company_id:int):
    _,history=repo.company_history(company_id)
    return svc.comparison_history(history)

@app.get('/api/analysis/energy-insights/{company_id}')
def analysis_energy_insights(company_id: int):
    """Individual H1 model explanation + observed per-energy usage change."""
    _, history = repo.company_history(company_id)
    run = repo.latest_forecast(company_id)
    return {
        'emission_prediction_driver': svc.company_energy_shap_h1(model(), run),
        'largest_usage_change': svc.largest_energy_usage_change(history),
    }


@app.get('/api/analysis/top-feature/{company_id}')
def analysis_top_feature(company_id:int):
    repo.company_history(company_id) # verify ID
    return svc.top_feature_global(model())

@app.get('/api/report/{company_id}')
def report(company_id:int):
    company,history=repo.company_history(company_id)
    run=repo.latest_forecast(company_id)
    if run is None:
        raise HTTPException(404,'저장된 예측이 없습니다.')
    baseline=[float(r['emission_value']) for r in history if r['month']<=run['base_month']][-3:]
    predicted=sum(float(r['predicted_emission']) for r in run['predictions'])
    previous=sum(baseline) if len(baseline)==3 else None
    change_pct=(predicted-previous)/previous*100 if previous and previous>0 else None
    importance=svc.top_feature_global(model())
    summary=(f'향후 3개월 예측 배출량 합계는 {predicted:,.2f}이며 '
             + (f'직전 3개월 실측 합계 대비 {abs(change_pct):.1f}% {"증가" if change_pct>=0 else "감소"}할 것으로 추정됩니다.'
                if change_pct is not None else '비교할 과거 실측 합계가 충분하지 않습니다.'))
    return {'company_id':company_id,'company_name':company['company_name'],'base_month':run['base_month'],
            'model_name':run['model_name'],'predictions':run['predictions'],
            'cumulative_predicted':round(predicted,4),
            'previous_3m_actual':round(previous,4) if previous is not None else None,
            'change_percent':round(change_pct,2) if change_pct is not None else None,
            'top_feature':importance,'summary':summary,
            'recommendations':[
                '실제 월별 사용량과 예측치를 비교해 차이가 큰 달을 점검하세요.',
                '전력과 연료별 사용량을 정기적으로 기록하고 주요 증감 요인을 확인하세요.',
                '예측은 미래 에너지 사용량을 최근 수준으로 가정합니다. 운영 계획 변경 시 재검토하세요.'
            ],'limitations': '이 결과는 통계적 예측입니다. 설비 고장이나 저감 효과를 확정적으로 진단하지 않습니다.',
            'weather_method':run['weather_method']}
