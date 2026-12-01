# Vercel + Supabase 배포

화면(React)은 Vercel 정적 파일, API(FastAPI)는 Vercel Python 함수, 상태는 Supabase Postgres, 고객 데이터는
Supabase Storage 비공개 버킷에 둡니다. 로컬과 Docker는 지금처럼 SQLite와 `data/customer/`를 씁니다 (ADR D34~D36).

```
브라우저 ──> Vercel  ├─ web/dist (정적)
                     └─ /api/* → api/index.py (FastAPI)
                                   ├─ Supabase Postgres   승인, 체크인, 메모, 리드, 감사 기록
                                   └─ Supabase Storage    고객 데이터 14개 (비공개 버킷, 첫 요청 때 /tmp로 받음)
```

## 팀 PR과 운영 배포

운영 프로젝트는 [rntqkdl/axis-ieum](https://github.com/rntqkdl/axis-ieum)의 `main`을 추적합니다.

1. 저장소 초대를 수락한 팀원은 최신 `main`에서 `feat/<작업명>` 브랜치를 만들어 올리고, `main`으로 PR을 엽니다.
2. PR의 **Frontend build**와 **Backend checks**가 통과하면 변경을 검토합니다. 검사는 운영 비밀값 없이 진행하며, 백엔드 검사는 테스트용 SQLite와 가짜 Storage를 사용합니다.
3. 저장소 소유자 `rntqkdl`이 GitHub에서 **Merge pull request**로 병합합니다. 팀원의 원본 커밋과 작성자 정보는 병합 이력에 보존됩니다.
4. Vercel **Deployments**에서 해당 `main` 병합 커밋의 Production 배포가 **Ready**인지 확인한 뒤 [운영 주소](https://axis-ieum.vercel.app/)를 엽니다.

팀 작업은 PR로 올리고 `main` 직접 푸시는 피합니다. 현재 비공개 저장소의 플랜에서는 이 규칙을 팀이 지킵니다. 운영 주소에는 Vercel 로그인이 필요합니다.

## 1. Supabase 준비 (한 번)

1. 프로젝트를 만듭니다. 지역은 `Northeast Asia (Seoul)`.
2. Storage에서 버킷 `ieum-customer`를 **Private**으로 만듭니다.
3. 값 세 개를 적어 둡니다.
   - Project Settings > API: `Project URL`, `service_role` 키
   - Connect > Transaction pooler: 연결 주소 (포트 6543). 비밀번호를 넣어 완성합니다.
4. 로컬 `.env`에 넣습니다 (`.env`는 git에 올라가지 않음).

```bash
IEUM_DATABASE_URL=postgresql://postgres.<프로젝트>:<비밀번호>@aws-0-ap-northeast-2.pooler.supabase.com:6543/postgres
SUPABASE_URL=https://<프로젝트>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service_role 키>
IEUM_DATA_BUCKET=ieum-customer
```

5. 새 데모 DB에만 데이터를 초기화합니다. `make demo`는 기존 앱 테이블을 삭제합니다.

```bash
.venv/bin/pip install -e ".[dev,supabase]"
.venv/bin/python -m ieum upload-data      # data/customer 14개 → 비공개 버킷
make demo                                 # 테이블 생성 + 데모 상태를 Supabase에 기록
```

`make demo`가 끝나면 Supabase의 Table Editor에 테이블 10개가 보이고, 모두 RLS가 켜져 있어야 합니다.
마지막 줄 숫자가 SQLite로 돌렸을 때와 같아야 합니다 (승인 대기 46통, 발송 기록 313통, 영업 전달 41건).

## 2. Vercel 배포

1. Vercel `axis-ieum` 프로젝트의 Git 저장소는 `rntqkdl/axis-ieum`, Production Branch Tracking은 `main`입니다. Framework Preset은 `Other`이고 빌드 설정은 `vercel.json`에서 관리합니다.
2. 위 네 환경 변수는 Production의 서버용 Secret으로 저장합니다. 미리보기에서 API가 필요하면 별도 테스트 데이터와 자격 증명을 사용합니다.
3. `main`이 업데이트되면 Vercel이 운영 배포를 자동으로 시작합니다.
4. **Vercel Authentication의 All Deployments** 설정을 유지합니다. 화면에 가상 참가자 이름과 이메일이 표시됩니다.

CLI로 올릴 때는 `.vercelignore`가 `data/customer/`와 `.env`를 빼 줍니다.

```bash
npm i -g vercel
vercel link
vercel env add IEUM_DATABASE_URL production     # 네 값 모두
vercel --prod
```

## 3. 확인

- `https://<배포 주소>/api/meta`가 JSON을 돌려줍니다. 첫 요청은 데이터를 받고 엑셀을 읽어 10초 넘게 걸릴 수 있습니다.
- `/api/agents`의 `llm.mode`가 키를 넣었으면 `llm`, 아니면 `rule`.
- 화면에서 승인을 누르고 새로 고침해도 남아 있으면 Postgres에 저장되는 것입니다.

## 주의

| 항목 | 내용 |
|---|---|
| 첫 요청 지연 | 서버리스는 새로 뜰 때마다 고객 데이터를 받고 엑셀 14개를 다시 읽습니다. 데모 직전에 한 번 열어 데워 둡니다. |
| 연결 | 서버리스는 Transaction pooler(6543)를 씁니다. 코드에서 준비된 문장을 꺼 두었습니다(`prepare_threshold=None`). |
| 키 | `service_role` 키는 RLS를 건너뜁니다. Vercel 환경 변수에만 두고 화면 코드(`web/`)에는 절대 넣지 않습니다. |
| 데모 날짜 | 화면 기준일은 2026-09-30(데모)입니다. 초기화는 로컬에서 `make demo`를 다시 돌리면 됩니다. |
| 검증 범위 | Postgres 문법은 로컬 PostgreSQL 16으로, Storage는 같은 경로를 흉내 낸 서버로 확인했습니다. 실제 Supabase와 Vercel에서는 위 3번으로 확인해야 합니다. |
