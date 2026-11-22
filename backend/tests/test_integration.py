from io import BytesIO
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from app import services as s
from app import main as m


def dataset(n=12):
    return [dict(month=str(period),city_gas=20.0,electricity=100.0,gasoline=1.0,
                 diesel=2.0,heat=5.0,emission_value=40.0+idx)
            for idx,period in enumerate(pd.period_range('2024-01',periods=n,freq='M'))]


def test_model_and_prediction():
    model=s.load_model()
    assert len(model['features'])==40
    pred=s.run_recursive(model,dataset(),[],1)
    assert len(pred['predictions'])==3
    assert [r['horizon'] for r in pred['predictions']]==[1,2,3]
    assert all(r['predicted_emission']>=0 for r in pred['predictions'])
    assert pred['weather_method']=='historical_average'
    assert pred['input_snapshot']['weather_details'].endswith('model_defaults')
    assert len(pred['input_snapshot']['features_by_horizon']) == 3
    assert pred['predictions'][0]['target_month']=='2025-01'


def test_historical_weather_no_future_leak():
    b=s.load_model()
    observed=[{'weather_month':'2022-01','avg_temp':5,'avg_max_temp':10,'avg_min_temp':-1,'avg_humidity':55}]
    later=[{'weather_month':'2025-01','avg_temp':999,'avg_max_temp':999,'avg_min_temp':999,'avg_humidity':99}]
    a,_=s.weather_proxy(observed,'2024-12',b)
    c,_=s.weather_proxy(observed+later,'2024-12',b)
    assert a==c
    assert a[1]['평균기온']==5


def test_input_csv_and_duplicates():
    raw='년,월,도시가스,전력,휘발유,경유,열,온실가스배출량\n2024,1,1,2,3,4,5,6\n'
    parsed=s.parse_usage_csv(raw.encode('utf-8-sig'))
    assert parsed[0]['month']=='2024-01'
    with pytest.raises(Exception): s.parse_usage_csv((raw+raw.splitlines()[-1]+'\n').encode())
    with pytest.raises(Exception): s.parse_usage_csv(raw.replace('1,2,3,4,5,6','-1,2,3,4,5,6').encode())


def test_requirements():
    assert s.required_history(dataset())['ready']
    short=s.required_history(dataset()[:-1])
    assert not short['ready']


def test_comparison_only_when_real_history():
    assert s.comparison_history(dataset())==[]
    result=s.comparison_history(dataset(24))
    assert len(result)==5
    assert all(x['company']==100 and x['average']==100 for x in result)


def test_http_upload_and_consumers(monkeypatch):
    store={'id':0, 'data':[], 'runs':[]}
    def upload(external_id,name,industry,station,rows):
        store['id']=12;store['data']=rows
        return 12
    def history(company_id):
        assert company_id==12
        return ({'company_id':12,'company_name':'시험 기업','station_id':108,'industry_code':'123'},store['data'])
    def weather(station_id):return []
    def save(company_id,forecast):
        store['runs'].append(forecast)
        return len(store['runs'])
    def latest(cid):
        if not store['runs']:return None
        return {**store['runs'][-1], 'run_id':len(store['runs'])}
    monkeypatch.setattr(m.repo,'store_upload',upload)
    monkeypatch.setattr(m.repo,'company_history',history)
    monkeypatch.setattr(m.repo,'station_weather',weather)
    monkeypatch.setattr(m.repo,'store_prediction',save)
    monkeypatch.setattr(m.repo,'latest_forecast',latest)
    client=TestClient(m.app)
    raw=pd.DataFrame(dataset()).to_csv(index=False).encode('utf-8-sig')
    response=client.post('/upload-usage',data={'company_id':'test123','company_name':'시험 기업',
            'industry_code':'123','station_id':'108'},files={'file':('usage.csv',BytesIO(raw),'text/csv')})
    assert response.status_code==200,response.text
    assert response.json()['company_id']==12
    assert response.json()['ready']
    assert len(store['runs'])==1
    assert len(client.get('/api/analysis/history/12').json())==12
    forecast=client.get('/api/analysis/forecast/12')
    assert forecast.status_code==200
    f=forecast.json()
    assert len(f['actual'])==5 and len(f['connectionPoint'])==1 and len(f['predict'])==3
    assert f['connectionPoint'][0]['predict']==f['connectionPoint'][0]['actual']
    report=client.get('/api/report/12')
    assert report.status_code==200
    assert 'summary' in report.json()
    feat=client.get('/api/analysis/top-feature/12')
    assert feat.status_code==200
    assert feat.json()['scope']=='global_model'


def test_upload_incomplete_stays_saved_without_prediction(monkeypatch):
    data=[]
    monkeypatch.setattr(m.repo,'store_upload',lambda external_id,name,industry,station,rows:data.extend(rows) or 42)
    monkeypatch.setattr(m.repo,'company_history',lambda cid: ({'station_id':108},data))
    client=TestClient(m.app)
    raw=pd.DataFrame(dataset()[:3]).to_csv(index=False).encode()
    result=client.post('/upload-usage',data={'company_id':'x','company_name':'기업',
                       'industry_code':'1','station_id':'108'},files={'file':('a.csv',raw)})
    assert result.status_code==200
    assert result.json()['ready'] is False
    assert result.json()['forecast'] is None
