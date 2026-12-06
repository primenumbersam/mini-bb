# mini-bb 환경 설정 및 배포 가이드

GitHub, Supabase, Google Cloud Console(GCP), 로컬 환경, Vercel 순으로 설정하면 각 단계에서 발급되는 URL과 키를 다음 단계에 바로 입력할 수 있어 재작업이 없다.

## 전체 설정 순서 요약

1. GitHub 저장소 생성 및 코드 푸시 (Private 저장소 권장)
2. Supabase 프로젝트 생성 및 SQL 스키마(`supabase/schema.sql`) 실행
3. GCP(Google Cloud Console)에서 OAuth 2.0 클라이언트 ID 발급
4. Supabase에 Google Auth Provider 연결
5. 로컬 `.env.local` 작성 및 로그인 동작 확인
6. Vercel 배포 및 도메인(Redirect URL) 최종 등록

---

## 1. GitHub 저장소 생성 및 푸시

1. GitHub에서 새 저장소를 생성한다. 개인 이메일이나 내부 설정이 섞이지 않도록 Private 저장소를 권장한다.
2. 프로젝트 루트(`/home/sam/github/mini-bb`)에서 원격 저장소를 연결하고 초기 코드를 푸시한다.
3. `.env.local`은 `.gitignore`에 포함되어 있어 커밋되지 않는다. `supabase/schema.sql`에 실제 이메일을 입력할 때는 커밋하지 않거나 Private 저장소에서만 관리한다.

---

## 2. Supabase 프로젝트 생성 및 스키마 실행

### 2-1. 프로젝트 생성 화면 설정값

- Organization: `primenumbersam's homeFree` (무료 티어) 선택
- GitHub (optional) - Connect GitHub: 연결하지 않음. 이 프로젝트는 `supabase/migrations` 기반 자동 브랜칭 대신 `supabase/schema.sql`을 SQL Editor에서 직접 실행하는 구조다.
- Project name: `mini-bb` 등 식별 가능한 이름 입력
- Database password: `Generate a password`로 강력한 비밀번호를 생성해 비밀번호 관리자에 별도 보관한다. 앱의 `.env.local`에는 들어가지 않으나 DB 직접 접속 시 필요하다.
- Region: `Asia-Pacific` 선택 후 `Need a specific region?`을 눌러 한국과 가장 가까운 `Northeast Asia (Seoul)` 또는 `Northeast Asia (Tokyo)`를 지정한다.
- Data access:
  - Enable Data API: 켜기(체크). 프론트엔드(`@supabase/supabase-js`)가 REST API로 `boards`, `widgets` 테이블을 읽고 쓰기 위해 필요하다.
  - Grant API access to new tables automatically: 끄기(권장) 또는 켜기. 끄기 상태로 두면 테이블 생성 후 API 접근 권한을 직접 허용해야 하므로, `schema.sql` 실행 뒤 Table Editor 또는 SQL에서 `authenticated` 역할 접근이 막히지 않았는지 확인한다. `schema.sql`은 생성 즉시 RLS를 활성화하므로 켜 두어도 화이트리스트 외 접근은 차단된다.
  - Enable RLS on new tables automatically: 켜기(체크). 새 테이블 생성 시 Row Level Security를 기본 활성화해 미인가 접근을 막는다.

### 2-2. API 키 확인 및 SQL 스키마 실행

1. 프로젝트 생성 완료 후 Project Settings -> API 메뉴에서 아래 두 값을 복사해 둔다.
   - Project URL (`https://<project-ref>.supabase.co`)
   - anon public key
2. 로컬의 `supabase/schema.sql` 내용을 복사한 뒤 최상단 `public.is_allowed_user()` 함수 안의 `'user1@example.com'`, `'user2@example.com'` 한 곳만 실제 사용할 부부 2인의 Google 이메일로 바꾼다.
3. Supabase Dashboard -> SQL Editor에서 수정한 SQL을 붙여넣고 Run으로 실행한다. 실행 후 `boards`, `widgets` 테이블과 `bases` private storage 버킷이 생성된다.


---

## 3. GCP(Google Cloud Console) OAuth 2.0 설정

1. Google Cloud Console에 접속해 새 프로젝트를 생성하거나 기존 프로젝트를 선택한다.
2. API 및 서비스 -> OAuth 동의 화면(Google Auth Platform)을 구성한다.
   - User Type: 외부(External) 선택
   - 앱 이름, 사용자 지원 이메일, 개발자 연락처 정보 입력
   - 테스트 사용자(또는 게시 상태)에 부부 2인의 Google 이메일을 등록한다.
3. API 및 서비스 -> 사용자 인증 정보 -> 사용자 인증 정보 만들기 -> OAuth 클라이언트 ID를 선택한다.
   - 애플리케이션 유형: 웹 애플리케이션
   - 승인된 자바스크립트 원본:
     - `http://localhost:5173` (로컬 개발용)
     - Vercel 배포 후 생성될 `https://<your-app>.vercel.app` (배포 단계에서 추가 가능)
   - 승인된 리디렉션 URI:
     - `https://<project-ref>.supabase.co/auth/v1/callback` (`<project-ref>`는 2-2에서 확인한 Supabase 프로젝트 ID)
4. 생성된 클라이언트 ID(Client ID)와 클라이언트 보안 비밀번호(Client Secret)를 복사한다.

---

## 4. Supabase에 Google 로그인 연결

1. Supabase Dashboard -> Authentication -> Providers -> Google로 이동한다.
2. Google Enabled 스위치를 켠다.
3. 3단계에서 발급받은 Client ID와 Client Secret을 입력하고 Save를 누른다.

---

## 5. 로컬 환경 변수 연결 및 테스트

1. 프로젝트 루트에 `.env.example`을 복사해 `.env.local` 파일을 만든다.

```env
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon-public-key>
VITE_ALLOWED_EMAILS=user1@gmail.com,user2@gmail.com
```

2. Supabase Dashboard -> Authentication -> URL Configuration에서 Redirect URLs에 `http://localhost:5173/**`를 추가한다.
3. 터미널에서 `npm run dev`를 실행하고 브라우저에서 `http://localhost:5173`에 접속해 Google 로그인 및 보드 생성이 동작하는지 확인한다.

---

## 6. Vercel 배포 및 도메인 최종 반영

1. Vercel 대시보드에서 Add New -> Project를 선택하고 1단계에서 만든 GitHub 저장소를 연결한다.
2. Framework Preset은 `Vite`로 유지한다.
3. Environment Variables 항목에 `.env.local`과 동일한 3개 변수를 등록한다.
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_ALLOWED_EMAILS`
4. Deploy를 실행해 배포 도메인(`https://<your-app>.vercel.app`)을 발급받는다.
5. 발급받은 Vercel 도메인을 아래 두 곳에 등록한다.
   - Supabase Dashboard -> Authentication -> URL Configuration:
     - Site URL: `https://<your-app>.vercel.app`
     - Redirect URLs: `https://<your-app>.vercel.app/**` 추가
   - GCP -> 사용자 인증 정보 -> OAuth 2.0 클라이언트 ID -> 승인된 자바스크립트 원본에 `https://<your-app>.vercel.app` 추가
