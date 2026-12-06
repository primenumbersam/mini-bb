## mini-bb (browser board) 프로젝트 기술 명세서 (SPEC.md)

### 1. 프로젝트 개요

* **프로젝트명:** mini-bb (browser board)
* **콘셉트:** Browser Widget Board (브라우저 위젯 보드)
* **목적:** 여러 PC와 브라우저에 흩어진 북마크 그룹, 임베드 위젯, 마크다운 메모(수식·다이어그램), 데이터 차트 및 이미지 갤러리를 한 화면의 모듈형 그리드에서 정리하고, 부부 2인 계정 간 실시간으로 동기화하는 개인용 워크스페이스 웹 애플리케이션.
* **핵심 원칙:**
  * 무거운 UI 프레임워크(React, Vue, Angular 등) 배제, **순수 TypeScript(Vanilla TS)** 기반 개발.
  * Gridstack.js 기반 12컬럼 드래그·리사이즈 및 자동 정렬(Auto-align).
  * `StorageAdapter` 추상화를 통한 로컬(`localStorage`) 우선 개발 후 Supabase(Google OAuth, RLS, Realtime, Storage) + Vercel 정적 호스팅 확장.

### 2. 기술 스택 및 의존성

* **런타임 및 빌드:** Node.js, Vite (`vanilla-ts`), TypeScript (Strict mode)
* **그리드 레이아웃 엔진:** `gridstack` (v11+)
* **콘텐츠 렌더링 및 보안:**
  * `marked` (Markdown 파싱)
  * `dompurify` (XSS 방지)
  * `katex` (LaTeX 수식 렌더링, 동적 로딩)
  * `mermaid` (다이어그램 렌더링, 동적 로딩)
* **BaaS (Phase 2):** `@supabase/supabase-js` (Google OAuth, Postgres, Realtime, Storage)
* **확장 위젯 라이브러리 (Phase 3):**
  * `papaparse`, `tabulator-tables`, `echarts`, `lightweight-charts` (`visuals` 위젯)
  * `IndexedDB` / Supabase Storage (`bases` 위젯)

### 3. 계층 구조 및 디렉터리 구조

```text
Workspace (인증, 테마)
 └── Board (공용 is_shared=true / 개인 비공개 is_shared=false)
      └── Widget Shell (Gridstack 좌표, 공통 헤더, 삭제/설정)
           ├── bookmarks  (URL 그룹 관리, 파비콘, 메모)
           ├── iframes    (URL 임베드 & HTML/JS 위젯 스니펫 srcdoc 격리)
           ├── markdown   (마크다운 메모 + KaTeX + Mermaid)
           ├── visuals    (Phase 3: Tidy data -> Table / Chart 시각화)
           └── bases      (Phase 3: 첨부파일 Object Storage + Table / Gallery 뷰)
```

```text
mini-bb/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── public/
│   └── favicon.svg
├── supabase/
│   └── schema.sql
└── src/
    ├── main.ts
    ├── style.css
    ├── vite-env.d.ts
    ├── types.ts
    ├── grid.ts
    ├── adapter_storage.ts
    ├── adapter_local.ts
    ├── adapter_blob.ts
    ├── sample_fred.ts
    └── widgets/
        ├── index.ts
        ├── bookmarks.ts
        ├── iframes.ts
        ├── markdown.ts
        ├── visuals.ts
        └── bases.ts
```

### 4. 데이터베이스 스키마 (`supabase/schema.sql`)

```sql
-- 1. 보드 테이블
create table if not exists public.boards (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  owner_id uuid references auth.users(id) on delete cascade,
  is_shared boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

-- 2. 위젯 테이블
create table if not exists public.widgets (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards(id) on delete cascade,
  type text not null check (type in ('bookmarks', 'iframes', 'markdown', 'visuals', 'bases')),
  x int not null default 0,
  y int not null default 0,
  w int not null default 4,
  h int not null default 4,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 3. Realtime 활성화
alter publication supabase_realtime add table public.boards;
alter publication supabase_realtime add table public.widgets;

-- 4. RLS 활성화 (부부 2인 화이트리스트 + 비공개 개인 보드 분리)
alter table public.boards enable row level security;
alter table public.widgets enable row level security;

create policy "Allow whitelisted couple on boards"
on public.boards for all
using (
  auth.jwt() ->> 'email' in ('user1@example.com', 'user2@example.com')
  and (is_shared = true or owner_id = auth.uid())
)
with check (
  auth.jwt() ->> 'email' in ('user1@example.com', 'user2@example.com')
  and (is_shared = true or owner_id = auth.uid())
);

create policy "Allow whitelisted couple on widgets"
on public.widgets for all
using (
  exists (
    select 1 from public.boards b
    where b.id = widgets.board_id
      and auth.jwt() ->> 'email' in ('user1@example.com', 'user2@example.com')
      and (b.is_shared = true or b.owner_id = auth.uid())
  )
)
with check (
  exists (
    select 1 from public.boards b
    where b.id = widgets.board_id
      and auth.jwt() ->> 'email' in ('user1@example.com', 'user2@example.com')
      and (b.is_shared = true or b.owner_id = auth.uid())
  )
);
```

### 5. 핵심 기능 요구사항

1. **보드 관리 및 격리:** 공용 보드(`is_shared = true`)와 개인 비공개 보드(`is_shared = false`)를 전환·생성·복제할 수 있다.
2. **그리드 조작:** 드래그/리사이즈 중 모든 `iframe`에 `pointer-events: none`을 적용해 마우스 이벤트 유실을 방지하며, 변경 좌표는 300ms 디바운스 후 저장한다.
3. **위젯 명세:**
   * **Bookmarks (`bookmarks`):** 여러 줄 URL 일괄 붙여넣기, 개별 링크 제목/URL/메모 관리, Google Favicon API 아이콘 표시.
   * **iFrames (`iframes`):** `url` 모드(`<iframe src>`)와 `embed` 모드(`<iframe srcdoc>` 기반 TradingView/Investing.com 등 HTML/JS 스니펫 격리 실행) 지원.
   * **Markdown (`markdown`):** `marked` + `DOMPurify` 렌더링 후 KaTeX 수식(`$...$`, `$$...$$`) 및 `mermaid` 코드 블록 동적 렌더링.
   * **Visuals (`visuals`, Phase 3):** Tidy data(Long-format CSV) 기반 Table(`Tabulator`) 및 Chart(`ECharts` / `Lightweight Charts`) 시각화.
   * **Bases (`bases`, Phase 3):** 이미지·PDF·DOC·HTML 등 첨부파일 대량 드래그 앤 드롭, Object Storage 상대경로 저장, Table 및 Gallery 뷰(이미지 프리뷰 분기) 지원.
   * **RSS (보류):** 추후 확장 항목으로 보류.
