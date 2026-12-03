"""Supabase 연동: Storage(고객 데이터 받기, 올리기)와 Postgres 문법 변환.

Storage는 같은 경로 규칙을 흉내 낸 로컬 HTTP 서버로 검증합니다. 실제 Postgres 검증은
IEUM_DATABASE_URL을 넣고 `make demo` 결과가 SQLite와 같은지 비교합니다 (docs/deploy-vercel-supabase.md).
"""

import json
import threading
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from ieum.connectors.customer_files import require_data
from ieum.connectors import supabase_storage as ss
from ieum.storage.store import _to_pg


class FakeStorage(BaseHTTPRequestHandler):
    objects: dict[str, bytes] = {}
    seen: list[tuple[str, str, str | None]] = []
    failed_download: str | None = None

    def log_message(self, *a):
        pass

    def _auth_ok(self):
        # 실제 Supabase처럼: 새 sb_secret_ 키는 apikey 헤더만, Bearer로 보내면 JWS 오류
        key = self.headers.get("apikey")
        bearer = self.headers.get("Authorization")
        if key == "sb_secret_svc":
            return bearer is None
        return key == "svc.jwt.sig" and bearer == "Bearer svc.jwt.sig"

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        path = urllib.parse.unquote(self.path)
        self.seen.append(("POST", path, self.headers.get("x-upsert")))
        if not self._auth_ok():
            return self._send(401, b'{"error":"unauthorized"}')
        if path == "/storage/v1/object/list/bucket":
            items = [{"name": k.split("/", 1)[1], "id": "x"} for k in self.objects] + [{"name": "folder", "id": None}]
            return self._send(200, json.dumps(items).encode())
        key = path.removeprefix("/storage/v1/object/")
        if not key.isascii():                                     # 실제 Storage는 한글 키를 InvalidKey로 거절
            return self._send(400, b'{"error":"InvalidKey"}')
        self.objects[key] = body
        self._send(200, b'{"Key":"ok"}')

    def do_GET(self):
        path = urllib.parse.unquote(self.path).removeprefix("/storage/v1/object/")
        self.seen.append(("GET", path, None))
        if not self._auth_ok() or path not in self.objects:
            return self._send(404, b'{"error":"not found"}')
        if path == self.failed_download:
            return self._send(503, b'{"error":"unavailable"}')
        self._send(200, self.objects[path])

    def _send(self, code, body):
        self.send_response(code)
        self.end_headers()
        self.wfile.write(body)


@pytest.fixture
def storage(monkeypatch):
    FakeStorage.objects, FakeStorage.seen = {}, []
    FakeStorage.failed_download = None
    server = ThreadingHTTPServer(("127.0.0.1", 0), FakeStorage)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setenv("SUPABASE_URL", f"http://127.0.0.1:{server.server_port}")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "svc.jwt.sig")
    monkeypatch.setenv("IEUM_DATA_BUCKET", "bucket")
    yield server
    server.shutdown()
    server.server_close()


def test_upload_then_download_roundtrip(storage, tmp_path):
    src = tmp_path / "src"
    src.mkdir()
    (src / ss.MARKER).write_bytes(b"events")
    (src / "01_참가자명단_E01.xlsx").write_bytes(b"roster")
    (src / "notes.txt").write_text("올리지 않음")
    assert ss.upload(src) == sorted([ss.MARKER, "01_참가자명단_E01.xlsx"])
    assert all(h == "true" for m, p, h in FakeStorage.seen if m == "POST")    # 덮어쓰기 허용
    dst = tmp_path / "dst"
    assert ss.ensure_customer_data(dst) is True
    assert (dst / ss.MARKER).read_bytes() == b"events" and (dst / "01_참가자명단_E01.xlsx").read_bytes() == b"roster"
    assert not (dst / "folder").exists()
    assert ss.ensure_customer_data(dst) is False                                # 이미 있으면 다시 받지 않음


def test_new_secret_key_and_korean_names(storage, tmp_path, monkeypatch):
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_svc")
    src = tmp_path / "src"
    src.mkdir()
    (src / ss.MARKER).write_bytes(b"events")
    (src / "00_자료설명서.docx").write_bytes(b"doc")
    ss.upload(src)
    assert all(k.isascii() for k in FakeStorage.objects)
    assert sorted(ss.list_files()) == sorted([ss.MARKER, "00_자료설명서.docx"])
    dst = tmp_path / "dst"
    assert ss.ensure_customer_data(dst) is True
    assert (dst / "00_자료설명서.docx").read_bytes() == b"doc"


def test_missing_marker_and_bad_key_are_explained(storage, tmp_path, monkeypatch):
    with pytest.raises(ss.StorageError, match="upload-data"):
        ss.ensure_customer_data(tmp_path / "empty")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "wrong")
    with pytest.raises(ss.StorageError, match="401"):
        ss.list_files()


def test_failed_download_can_retry_without_publishing_partial_files(storage, tmp_path):
    roster = "01_참가자명단_E01.xlsx"
    roster_key = f"bucket/{ss._to_key(roster)}"
    FakeStorage.objects = {f"bucket/{ss._to_key(ss.MARKER)}": b"events", roster_key: b"roster"}
    FakeStorage.failed_download = roster_key

    with pytest.raises(ss.StorageError, match="503"):
        ss.ensure_customer_data(tmp_path)
    assert list(tmp_path.iterdir()) == []

    FakeStorage.failed_download = None
    assert ss.ensure_customer_data(tmp_path)
    assert (tmp_path / ss.MARKER).read_bytes() == b"events"
    assert (tmp_path / roster).read_bytes() == b"roster"


def test_concurrent_readers_share_a_single_download(storage, tmp_path):
    names = [ss.MARKER, "01_참가자명단_E01.xlsx"]
    FakeStorage.objects = {f"bucket/{ss._to_key(name)}": b"data" for name in names}
    started = threading.Barrier(2)

    def read() -> None:
        started.wait(timeout=5)
        require_data(tmp_path)
        assert all((tmp_path / name).exists() for name in names)

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = [pool.submit(read) for _ in range(2)]
        for result in results:
            result.result()

    assert [path for method, path, _ in FakeStorage.seen if method == "POST"] == ["/storage/v1/object/list/bucket"]
    assert sorted(path for method, path, _ in FakeStorage.seen if method == "GET") == sorted(FakeStorage.objects)


def test_not_configured_means_local_files(tmp_path, monkeypatch):
    for k in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "IEUM_DATA_BUCKET"):
        monkeypatch.delenv(k, raising=False)
    assert ss.ensure_customer_data(tmp_path) is False


def test_placeholders_are_translated_for_postgres():
    assert _to_pg("SELECT * FROM t WHERE a = ? AND b LIKE '50%'") == "SELECT * FROM t WHERE a = %s AND b LIKE '50%%'"
