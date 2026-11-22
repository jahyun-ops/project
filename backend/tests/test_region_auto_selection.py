"""Region selection and uploaded-data integrity without a live database."""
from contextlib import contextmanager
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from fastapi import HTTPException
from app import main, repository, services


class StationCursor:
    def __init__(self, rows):
        self.rows = rows
        self.sql = None
        self.params = None
    def execute(self, sql, params):
        self.sql, self.params = sql, params
    def fetchall(self):
        return [r for r in self.rows if r['station_id'] in self.params]
    def close(self):
        pass


class StationConn:
    def __init__(self, rows):
        self.cur = StationCursor(rows)
    def cursor(self, **kwargs):
        return self.cur


def test_all_17_regions_select_existing_same_region_station(monkeypatch):
    stations = [
        {'station_id': ids[0], 'station_name': name, 'months': 48}
        for name, ids in repository.REGION_STATION_PREFERENCES.items()
    ]
    db = StationConn(stations)
    @contextmanager
    def fake_connection():
        yield db
    monkeypatch.setattr(repository, 'connection', fake_connection)
    assert len(stations) == 17
    for region, candidates in repository.REGION_STATION_PREFERENCES.items():
        resolved = repository.resolve_region_station(region)
        assert resolved['station_id'] == candidates[0]
        assert resolved['region'] == region
        assert resolved['months'] == 48


def test_auto_region_upload_keeps_stored_values(monkeypatch):
    captured = {}
    region = '경기도'
    station = {'region':region,'station_id':119,'station_name':'수원','months':60}
    monkeypatch.setattr(main.repo, 'resolve_region_station', lambda r: station)
    def store_upload(external_id, name, industry, station_id, rows, region=None):
        captured.update({'station_id':station_id,'region':region,'rows':rows})
        return 77
    monkeypatch.setattr(main.repo, 'store_upload', store_upload)
    monkeypatch.setattr(main.repo, 'company_history', lambda cid: ({'company_id':cid},captured['rows']))
    monkeypatch.setattr(main, 'make_prediction', lambda cid: {'run_id':12,'station_id':119,
        'base_month':'2024-12','predictions':[{'horizon':h,'target_month':f'2025-0{h}',
        'predicted_emission':1.0} for h in (1,2,3)]})
    raw=(Path(__file__).parents[1] / 'data/sample_USAGE_FAKE_12months.csv').read_bytes()
    response=TestClient(main.app).post('/upload-usage',data={
        'company_id':'external_test','company_name':'테스트 기업',
        'industry_code':'C','region':region},files={'file':('test.csv',raw,'text/csv')})
    assert response.status_code==200, response.text
    assert response.json()['station_id']==119
    assert captured['region']==region
    assert captured['rows'][0]['month']=='2024-01'
    assert captured['rows'][0]['electricity']==120
    assert captured['rows'][0]['emission_value']==32
    assert response.json()['forecast']['run_id']==12


def test_all_72_months_are_returned_without_fabrication():
    rows=[{'month':f'{year}-{month:02d}', 'emission_value': 100+month+year%100}
          for year in range(2019,2025) for month in range(1,13)]
    history=services.score_history(rows)
    assert len(history)==72
    for src, dest in zip(rows, history):
        assert dest['total_emission']==src['emission_value']
        assert dest['target_year']==int(src['month'][:4])
        assert dest['target_month']==int(src['month'][5:])
