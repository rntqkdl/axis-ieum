"""고객 데이터를 Supabase Storage 비공개 버킷에서 받습니다 (ADR D35).

고객 데이터는 업체 제공 자료라 공개 저장소에 두지 않습니다. 서버리스 배포(Vercel)에는 볼륨이 없으므로,
서버가 처음 뜰 때 비공개 버킷에서 data 폴더로 받아 둡니다. 로컬에 파일이 이미 있으면 아무것도 하지 않습니다.

필요한 환경 변수 (서버에만 두고 화면 코드에는 절대 넣지 않음):
  SUPABASE_URL                 https://<프로젝트>.supabase.co
  SUPABASE_SERVICE_ROLE_KEY    서비스 키. 버킷이 비공개라 이 키로만 읽힙니다
  IEUM_DATA_BUCKET             버킷 이름 (예: ieum-customer)

올리기: python -m ieum upload-data   (로컬 data/customer의 파일 14개를 버킷에 올림)
표준 라이브러리 urllib만 씁니다.
"""

import base64
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock

MARKER = "00_행사목록_2026년3분기.xlsx"
_DOWNLOAD_LOCK = Lock()
_DOWNLOAD_WORKERS = 6


class StorageError(RuntimeError):
    pass


def configured() -> bool:
    return all(os.environ.get(k) for k in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "IEUM_DATA_BUCKET"))


def _request(method: str, path: str, body: bytes | None = None, headers: dict | None = None, timeout: int = 60) -> bytes:
    base = os.environ["SUPABASE_URL"].rstrip("/")
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    auth = {"apikey": key}
    if key.count(".") == 2:  # 예전 JWT 형식 service_role 키. 새 sb_secret_ 키는 apikey 헤더만 받습니다.
        auth["Authorization"] = f"Bearer {key}"
    req = urllib.request.Request(f"{base}/storage/v1/{path}", data=body, method=method,
                                 headers={**auth, **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read()
    except urllib.error.HTTPError as e:
        raise StorageError(f"Supabase Storage {method} {path}: HTTP {e.code} {e.read()[:200]!r}") from e
    except urllib.error.URLError as e:
        raise StorageError(f"Supabase Storage에 연결할 수 없습니다: {e.reason}") from e


def _to_key(name: str) -> str:
    """Supabase Storage는 객체 키에 한글을 받지 않아(InvalidKey) 파일 이름을 base64url로 바꿔 저장합니다."""
    stem = base64.urlsafe_b64encode(name.encode()).decode().rstrip("=")
    return f"f_{stem}{Path(name).suffix}"


def _from_key(key: str) -> str:
    stem = key[2:].rsplit(".", 1)[0]
    return base64.urlsafe_b64decode(stem + "=" * (-len(stem) % 4)).decode()


def _object_path(name: str) -> str:
    return urllib.parse.quote(f"{os.environ['IEUM_DATA_BUCKET']}/{_to_key(name)}")


def list_files() -> list[str]:
    body = json.dumps({"prefix": "", "limit": 100, "sortBy": {"column": "name", "order": "asc"}}).encode()
    out = _request("POST", f"object/list/{urllib.parse.quote(os.environ['IEUM_DATA_BUCKET'])}", body,
                   {"Content-Type": "application/json"})
    keys = [o["name"] for o in json.loads(out) if o.get("id")]       # 폴더 항목은 id가 없음
    return [_from_key(k) for k in keys if k.startswith("f_")]


def ensure_customer_data(data_dir: Path) -> bool:
    """data_dir에 고객 데이터가 없고 Supabase가 설정되어 있으면 받습니다. 받았으면 True."""
    marker = data_dir / MARKER
    if marker.exists() or not configured():
        return False
    with _DOWNLOAD_LOCK:
        if marker.exists():
            return False
        names = list_files()
        if MARKER not in names:
            raise StorageError(f"버킷 {os.environ['IEUM_DATA_BUCKET']}에 {MARKER}가 없습니다. python -m ieum upload-data로 올리세요.")
        data_dir.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=data_dir) as folder:
            staging = Path(folder)

            def download(name: str) -> None:
                (staging / name).write_bytes(_request("GET", f"object/{_object_path(name)}"))

            with ThreadPoolExecutor(max_workers=_DOWNLOAD_WORKERS) as pool:
                list(pool.map(download, names))

            # 행사 목록을 마지막에 옮기면 다른 요청은 모든 파일이 준비된 뒤에만 읽습니다.
            for name in names:
                if name != MARKER:
                    (staging / name).replace(data_dir / name)
            (staging / MARKER).replace(marker)
        return True


def upload(data_dir: Path) -> list[str]:
    """로컬 고객 데이터를 비공개 버킷에 올립니다. 같은 이름은 덮어씁니다."""
    if not configured():
        raise StorageError("SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, IEUM_DATA_BUCKET을 .env에 넣으세요.")
    files = sorted(p for p in data_dir.iterdir() if p.suffix in (".xlsx", ".docx"))
    if not files:
        raise StorageError(f"{data_dir}에 올릴 파일이 없습니다.")
    for p in files:
        kind = ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" if p.suffix == ".xlsx"
                else "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
        _request("POST", f"object/{_object_path(p.name)}", p.read_bytes(),
                 {"Content-Type": kind, "x-upsert": "true"}, timeout=120)
    return [p.name for p in files]
