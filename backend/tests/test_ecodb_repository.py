"""Contract tests using scripted DB responses; no external MySQL connection required."""
import json
from contextlib import contextmanager
from decimal import Decimal
from pathlib import Path
import re
import pytest
from fastapi import HTTPException
from app import repository as repo
from app import services


class Cursor:
    def __init__(self, replies):
        self.replies = list(replies)
        self.queries = []
        self.lastrowid = 41
        self.closed = False
    def execute(self, statement, params=None):
        self.queries.append((statement,params))
    def fetchone(self):
        return self.replies.pop(0) if self.replies else None
    def fetchall(self):
        return self.replies.pop(0) if self.replies else []
    def executemany(self, statement, params):
        self.queries.append((statement,params))
    def close(self):
        self.closed = True


class Db:
    def __init__(self, replies):
        self.cursor_obj = Cursor(replies)
        self.committed = False
        self.rolled_back = False
    def cursor(self, **kwargs):return self.cursor_obj


def patch_connection(monkeypatch, db):
    @contextmanager
    def mock_connection():
        try:
            yield db
            db.committed = True
        except Exception:
            db.rolled_back = True
            raise
    monkeypatch.setattr(repo, 'connection', mock_connection)


def row():
    return {'month':'2024-01','city_gas':1.0,'electricity':2.0,
            'gasoline':3.0,'diesel':4.0,'heat':5.0,'emission_value':6.0}


def test_new_company_writes_only_actual_columns(monkeypatch):
    db=Db([{'station_name':'서울'},None])
    patch_connection(monkeypatch, db)
    cid=repo.store_upload('external-user-ID','테스트 기관','28123',108,[row()])
    assert cid==41 and db.committed and not db.rolled_back
    queries=db.cursor_obj.queries
    assert 'INSERT INTO companies' in queries[2][0]
    assert queries[2][1] == ('테스트 기관','서울',108)
    assert 'data_purpose' in queries[2][0] and "'service'" in queries[2][0]
    assert 'external_company_id' not in '\n'.join(q for q,_ in queries)
    assert 'industry_code' not in '\n'.join(q for q,_ in queries)
    assert 'service_upload' in queries[3][0]
    assert 'service_upload' in queries[4][0]


def test_training_company_cannot_be_modified(monkeypatch):
    db=Db([{'station_name':'서울'}, {'company_id':17,'company_name':'광명시 시청',
                                 'station_id':108,'data_purpose':'training'}])
    patch_connection(monkeypatch, db)
    with pytest.raises(HTTPException) as error:
        repo.store_upload('x','광명시 시청','',108,[row()])
    assert error.value.status_code==409
    assert db.rolled_back and not db.committed
    assert len(db.cursor_obj.queries)==2


def test_service_upsert_and_station_mismatch(monkeypatch):
    same={'company_id':39,'company_name':'기업 A','station_id':108,'data_purpose':'service'}
    db=Db([{'station_name':'서울'},same])
    patch_connection(monkeypatch,db)
    cid=repo.store_upload('x','기업 A','',108,[row()])
    assert cid==39 and db.committed
    assert all('INSERT INTO companies' not in sql for sql,_ in db.cursor_obj.queries)
    mismatch=Db([{'station_name':'부산'},same])
    patch_connection(monkeypatch,mismatch)
    with pytest.raises(HTTPException) as e:
        repo.store_upload('y','기업 A','',159,[row()])
    assert e.value.status_code==409 and mismatch.rolled_back


def test_station_unknown_rejected_without_writing(monkeypatch):
    db=Db([None])
    patch_connection(monkeypatch,db)
    with pytest.raises(HTTPException) as e:
        repo.store_upload('x','새 기업','',999,[row()])
    assert e.value.status_code==422 and db.rolled_back


def test_forecast_run_uses_required_enum_and_json(monkeypatch):
    db=Db([])
    patch_connection(monkeypatch, db)
    history=[{**row(), 'month':f'2024-{i:02d}',
              'emission_value':Decimal('12.35')} for i in range(1,13)]
    run=services.run_recursive(services.load_model(),history,[],41)
    run['station_id']=108
    run_id=repo.store_prediction(41,run)
    assert run_id==41 and db.committed
    sql, params=db.cursor_obj.queries[0]
    assert 'input_snapshot' in sql and 'station_id' in sql and "'completed'" in sql
    assert 'model_name' not in sql
    assert params[3]=='historical_average'
    snapshot=json.loads(params[-1])
    assert len(snapshot['history_recent_12'])==12
    assert len(snapshot['features_by_horizon'])==3
    assert snapshot['weather_details'].endswith('model_defaults')
    inserted=db.cursor_obj.queries[1][1]
    assert len(inserted)==3
    assert [r[1] for r in inserted]==[1,2,3]
    assert [r[2] for r in inserted]==['2025-01-01','2025-02-01','2025-03-01']


def test_local_schema_matches_7_tables_and_is_non_destructive():
    script=(Path(__file__).resolve().parents[1]/'db/schema.sql').read_text()
    assert 'DROP TABLE' not in '\n'.join(x for x in script.splitlines() if not x.startswith('--'))
    assert not re.search(r'^\s*ALTER\s+TABLE\b',script,re.M|re.I)
    assert len(re.findall(r'^CREATE TABLE IF NOT EXISTS',script,re.M))==7
    companies=script.split('CREATE TABLE IF NOT EXISTS `companies`')[1].split('CREATE TABLE IF NOT EXISTS')[0]
    assert '`region` varchar(100)' in companies
    assert '`data_purpose` enum' in companies
    assert '`external_company_id`' not in companies
    runs=script.split('CREATE TABLE IF NOT EXISTS `forecast_runs`')[1].split('CREATE TABLE IF NOT EXISTS')[0]
    assert '`input_snapshot` json NOT NULL' in runs
    assert '`weather_method` enum' in runs
