# mini-bb (Mini Browser Board)

정리광(Neat Freaks)을 위한 시작페이지 대시보드. (c.f. Start.me, Chrome Start Tab, Google Keep)

- 스택: Vanilla TypeScript, Gridstack.js, Supabase + Vercel
- 기능: 여러 PC와 브라우저에 흩어진 북마크, 임베드 위젯, 마크다운 메모(수식·다이어그램), 데이터 차트, 첨부파일, RSS 피드 리더를 한 화면의 12컬럼 그리드에서 관리한다.
- 실행 모드: 환경 변수 없이 실행하면 브라우저 로컬 저장소(`localStorage`, `IndexedDB`) 모드로 동작하며, Supabase와 Vercel을 연결하면 Google 로그인 기반 실시간 동기화 모드로 사용할 수 있다.

---

## 빠른 시작 (로컬 전용 모드)

```bash
npm install
npm run dev
```

브라우저에서 `http://localhost:5173`을 열면 별도 서버나 데이터베이스 설정 없이 바로 위젯을 추가하고 사용할 수 있다.

---

## 클라우드 동기화 설정 순서 (GitHub -> Supabase -> GCP -> Vercel)

아래 순서대로 진행하면 각 단계에서 발급되는 URL과 키를 다음 단계에 바로 입력할 수 있다.

### 1. GitHub 저장소 생성 및 코드 푸시

1. GitHub에서 새 저장소를 생성한다.
   - 해시 형식(hash algorithm)은 반드시 기본값인 SHA-1으로 생성한다. SHA-256 실험 옵션을 켜면 Vercel 배포 시 클론 오류가 발생한다.
   - Public 저장소로 만들 경우 개인 이메일이 커밋되지 않도록 `supabase/schema.sql`과 `.env.example`의 더미 값을 그대로 유지한다.
2. 로컬 저장소를 연결하고 코드를 푸시한다. (`.env.local`은 `.gitignore`에 의해 자동 제외된다.)

### 2. Supabase 프로젝트 생성 및 SQL 스키마 실행

1. Supabase에서 새 프로젝트를 생성한다.
   - GitHub (optional): 연결하지 않고 건너뛴다.
   - Database password: 강력한 비밀번호를 생성해 별도 보관한다. (프론트엔드 환경 변수에는 사용하지 않는다.)
   - Region: 한국과 가까운 `Northeast Asia (Seoul)` 또는 `Northeast Asia (Tokyo)`를 선택한다.
   - Data access:
     - Enable Data API: 켜기
     - Enable RLS on new tables automatically: 켜기
     - Grant API access to new tables automatically: 끄기(권장) 또는 켜기 (`supabase/schema.sql`에 `authenticated` 권한 부여 구문이 포함되어 있다.)
2. 프로젝트 생성 후 Project Settings -> API 메뉴에서 아래 두 값을 확인한다.
   - Project URL (`https://<project-ref>.supabase.co`)
   - Publishable key (`sb_publishable_...`) 또는 anon public key
3. Supabase Dashboard -> SQL Editor에 `supabase/schema.sql` 내용을 붙여넣는다.
4. 최상단 `public.is_allowed_user()` 함수 안의 이메일 배열(`'user1@example.com'`, `'user2@example.com'`)만 실제 로그인을 허용할 Google 이메일로 바꾼 뒤 Run으로 실행한다.

### 3. GCP(Google Cloud Console) OAuth 2.0 설정

1. Google Cloud Console에서 프로젝트를 선택하거나 새로 만든다.
2. API 및 서비스 -> OAuth 동의 화면에서 User Type을 외부(External)로 설정하고, 테스트 사용자에 로그인을 허용할 Google 이메일을 등록한다.
3. API 및 서비스 -> 사용자 인증 정보 -> 사용자 인증 정보 만들기 -> OAuth 클라이언트 ID(웹 애플리케이션)를 생성한다.
   - 승인된 자바스크립트 원본: `http://localhost:5173` (Vercel 배포 후 `https://<your-app>.vercel.app` 추가)
   - 승인된 리디렉션 URI: `https://<project-ref>.supabase.co/auth/v1/callback`
4. 발급된 Client ID와 Client Secret을 복사한다.

### 4. Supabase Google 로그인 연결

1. Supabase Dashboard -> Authentication -> Providers -> Google을 켜고, 3단계에서 발급받은 Client ID와 Client Secret을 입력해 저장한다.
2. Authentication -> URL Configuration -> Redirect URLs에 `http://localhost:5173/**`를 추가한다.

### 5. 로컬 환경 변수 연결 및 확인

1. `.env.example`을 복사해 프로젝트 루트에 `.env.local` 파일을 만든다.

```env
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<publishable-or-anon-key>
VITE_ALLOWED_EMAILS=user1@gmail.com,user2@gmail.com
```

   - `SUPABASE_SECRET_KEY`(`sb_secret_...`)는 서버 전용 비밀키이므로 `.env.local`이나 Vercel 환경 변수에 넣지 않는다.
2. `npm run dev` 실행 후 `http://localhost:5173`에서 Google 로그인, 보드 조회, 위젯 추가가 정상 동작하는지 확인한다.

### 6. Vercel 배포 및 도메인 반영

1. Vercel에서 Add New -> Project를 선택하고 1단계에서 만든 GitHub 저장소를 연결한다. (`Framework Preset: Vite`)
2. Environment Variables에 `.env.local`과 동일한 3개 변수(`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_ALLOWED_EMAILS`)를 등록하고 Deploy를 실행한다.
3. 배포 완료 후 발급된 도메인(`https://<your-app>.vercel.app`)을 아래 두 곳에 등록한다.
   - Supabase Dashboard -> Authentication -> URL Configuration: Site URL에 `https://<your-app>.vercel.app` 입력, Redirect URLs에 `https://<your-app>.vercel.app/**` 추가
   - GCP -> OAuth 2.0 클라이언트 ID -> 승인된 자바스크립트 원본에 `https://<your-app>.vercel.app` 추가
4. RSS 위젯용 프록시(`api/rss.ts`)는 별도 Vercel 설정 없이 푸시 시 `/api/rss` Serverless Function으로 자동 배포된다. (기존 DB에 `'rss'` 타입을 추가할 때는 Supabase SQL Editor에서 `widgets_type_check` 제약 조건을 갱신해야 한다.)

---

## 문제 해결 참고

- Vercel 빌드 중 클론 실패 (`There was a permanent problem cloning the repo`): GitHub 저장소가 SHA-256으로 생성된 경우 발생한다. SHA-1 기본값으로 새 저장소를 생성한 뒤 다시 연결해야 한다.
- 로그인 후 위젯/보드 조회 시 403 오류 (`permission denied for table boards`): Supabase SQL Editor에서 `grant usage on schema public to authenticated;`, `grant all on table public.boards, public.widgets to authenticated;` 구문이 실행되었는지 확인한다.
- 로그인 직후 차단 화면 표시: `.env.local`(또는 Vercel 환경 변수)의 `VITE_ALLOWED_EMAILS`와 Supabase `public.is_allowed_user()` 목록에 해당 Google 이메일이 포함되어 있는지 확인한다.
