import os,unittest
from pathlib import Path
from unittest.mock import patch
import numpy as np
import pandas as pd
from fastapi.testclient import TestClient
from app import predict as app

class ServiceTests(unittest.TestCase):
    def setUp(self):
        self.client=TestClient(app.app)
        self.rows=[dict(month=str(p),city_gas=0,electricity=100,gasoline=0,diesel=0,heat=0,emission_value=10)
                   for p in pd.period_range('2024-01','2024-12',freq='M')]
        self.body=dict(company_name='신규 테스트 기업',station_id=108,monthly=self.rows)
        self.weather=pd.DataFrame([dict(station_id=108,station_name='서울',weather_month=t,
             avg_temp=10,avg_max_temp=15,avg_min_temp=5,avg_humidity=60)
             for t in pd.date_range('2018-01-01','2024-10-01',freq='MS')])
    def test_dates_and_minimum_requirements(self):
        r=self.client.post('/requirements',json=self.body).json()
        self.assertTrue(r['ready']);self.assertEqual(r['target_months'],['2025-01','2025-02','2025-03'])
        self.assertEqual(len(r['required_months']),9)
    def test_exact_missing_fields(self):
        self.body['monthly']=self.rows[-1:]
        r=self.client.post('/forecast',json=self.body)
        self.assertEqual(r.status_code,422)
        d=r.json()['detail'];self.assertEqual(d['code'],'INSUFFICIENT_HISTORY')
        self.assertEqual(d['missing'][0],{'month':'2024-01','fields':['emission_value']})
    def test_duplicate_month(self):
        self.body['monthly'].append(self.rows[-1])
        self.assertEqual(self.client.post('/requirements',json=self.body).status_code,422)
    def test_station_dedup_and_no_weather_future_leak(self):
        with patch.object(app,'weather_data',return_value=self.weather):
            self.assertEqual(len(self.client.get('/stations').json()['stations']),1)
            a=self.client.post('/forecast',json=self.body)
        self.assertEqual(a.status_code,200,a.text)
        bad=self.weather.iloc[[-1]].copy();bad['weather_month']=pd.Timestamp('2025-01-01');bad['avg_temp']=1000
        with patch.object(app,'weather_data',return_value=pd.concat([self.weather,bad])):
            b=self.client.post('/forecast',json=self.body)
        self.assertEqual(a.json()['predictions'],b.json()['predictions'])
        self.assertTrue(all(x['predicted_emission']>=0 for x in a.json()['predictions']))
    def test_weather_shortage(self):
        with patch.object(app,'weather_data',return_value=self.weather.iloc[[-1]]):
            r=self.client.post('/forecast',json=self.body)
        self.assertEqual(r.json()['detail']['code'],'INSUFFICIENT_WEATHER_HISTORY')
    def test_negative_input(self):
        self.rows[-1]['electricity']=-1
        self.assertEqual(self.client.post('/requirements',json=self.body).status_code,422)

if __name__=='__main__':unittest.main()
