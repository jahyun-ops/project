import os
from contextlib import contextmanager
from dotenv import load_dotenv
load_dotenv()

@contextmanager
def connection():
    import mysql.connector
    conn = mysql.connector.connect(host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", "3306")), user=os.getenv("DB_USER", "root"),
        password=os.environ["DB_PASSWORD"], database=os.getenv("DB_NAME", "EcoDB"))
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
