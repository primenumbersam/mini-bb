import './style.css';
import { GridManager } from './grid';
import { createWidgetCard } from './widgets';
import { LocalStorageAdapter } from './adapter_local';
import { setBlobAdapter } from './adapter_blob';
import { SupabaseBlobAdapter, SupabaseStorageAdapter } from './adapter_supabase';
import type { StorageAdapter } from './adapter_storage';
import { isAllowedEmail, isSupabaseConfigured, supabase } from './supabase_client';
import type { RealtimeChannel, Session } from '@supabase/supabase-js';
import type { Board, Widget, WidgetPayload, WorkspaceSnapshot } from './types';
import { extractDomain, normalizeUrl, parseUrlsFromText } from './widgets/bookmarks';
import { parseRssSourcesText } from './rss_parser';
import { FRED_SAMPLE_CSV } from './sample_fred';

const THEME_KEY = 'mini_bb_theme';
const ACTIVE_BOARD_KEY = 'mini_bb_active_board';

let adapter: StorageAdapter = new LocalStorageAdapter();
let workspaceInitialized = false;
let currentUserId: string | null = null;
let realtimeChannel: RealtimeChannel | null = null;
let realtimeSyncTimer: number | null = null;

let boards: Board[] = [];
let activeBoardId = '';
let gridManager: GridManager;

const boardTabsEl = document.getElementById('board-tabs') as HTMLElement;
const boardMetaLeftEl = document.getElementById('board-meta-left') as HTMLElement;
const gridEl = document.getElementById('masonry-grid') as HTMLElement;

const modalBackdrop = document.getElementById('modal-backdrop') as HTMLElement;
const modalTitleEl = document.getElementById('modal-title') as HTMLElement;
const modalBodyEl = document.getElementById('modal-body') as HTMLElement;
const modalCloseBtn = document.getElementById('modal-close') as HTMLButtonElement;

function openModal(title: string, renderBody: (container: HTMLElement) => void): void {
  modalTitleEl.textContent = title;
  modalBodyEl.innerHTML = '';
  renderBody(modalBodyEl);
  modalBackdrop.classList.remove('hidden');
}

function closeModal(): void {
  modalBackdrop.classList.add('hidden');
  modalBodyEl.innerHTML = '';
}

modalCloseBtn.addEventListener('click', closeModal);
modalBackdrop.addEventListener('click', (e) => {
  if (e.target === modalBackdrop) closeModal();
});

const MOON_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
const SUN_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>`;

function applyTheme(theme: 'light' | 'dark'): void {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(THEME_KEY, theme);
  const btn = document.getElementById('btn-theme-toggle');
  if (btn) {
    btn.innerHTML = theme === 'dark' ? MOON_SVG : SUN_SVG;
    btn.title = theme === 'dark' ? '다크 모드 (클릭 시 라이트 전환)' : '라이트 모드 (클릭 시 다크 전환)';
  }
}

function initTheme(): void {
  const saved = localStorage.getItem(THEME_KEY);
  const initial: 'light' | 'dark' =
    saved === 'dark' || saved === 'light'
      ? saved
      : window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
  applyTheme(initial);
}

function renderBoardTabs(): void {
  boardTabsEl.innerHTML = '';
  for (const board of boards) {
    const btn = document.createElement('button');
    btn.className = `board-tab ${board.id === activeBoardId ? 'active' : ''}`;
    btn.textContent = board.is_shared ? board.title : `🔒 ${board.title}`;
    btn.title = board.is_shared ? '공용 보드' : '비공개 개인 보드';
    btn.addEventListener('click', () => {
      if (board.id !== activeBoardId) {
        void selectBoard(board.id);
      }
    });
    boardTabsEl.appendChild(btn);
  }
}

function renderBoardMetaBar(board: Board): void {
  boardMetaLeftEl.innerHTML = '';

  const info = document.createElement('div');
  info.className = 'board-meta-info';

  const nameSpan = document.createElement('span');
  nameSpan.className = 'board-meta-title';
  nameSpan.textContent = board.title;

  const badge = document.createElement('span');
  badge.className = `visibility-badge ${board.is_shared ? 'shared' : 'private'}`;
  badge.textContent = board.is_shared ? '공용 보드' : '비공개 개인 보드';

  info.appendChild(nameSpan);
  info.appendChild(badge);

  const controls = document.createElement('div');
  controls.className = 'board-meta-controls desktop-only';

  const openRenameBoardModal = (): void => {
    openModal('보드 이름 변경', (container) => {
      const form = document.createElement('form');
      form.className = 'modal-form';

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'input';
      input.value = board.title;
      input.required = true;

      const submit = document.createElement('button');
      submit.type = 'submit';
      submit.className = 'btn btn-primary';
      submit.textContent = '저장';

      form.appendChild(input);
      form.appendChild(submit);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const updated = await adapter.updateBoard(board.id, {
          title: input.value.trim() || board.title,
        });
        boards = boards.map((b) => (b.id === updated.id ? updated : b));
        renderBoardTabs();
        renderBoardMetaBar(updated);
        closeModal();
      });

      container.appendChild(form);
      input.focus();
    });
  };

  const openCloneBoardModal = (): void => {
    openModal('현재 보드 복제', (container) => {
      const form = document.createElement('form');
      form.className = 'modal-form';

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'input';
      titleInput.value = `${board.title} (사본)`;
      titleInput.required = true;

      const submit = document.createElement('button');
      submit.type = 'submit';
      submit.className = 'btn btn-primary';
      submit.textContent = '복제';

      form.appendChild(titleInput);
      form.appendChild(submit);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const cloned = await adapter.cloneBoard(board.id, titleInput.value);
        boards = await adapter.getBoards();
        closeModal();
        await selectBoard(cloned.id);
      });

      container.appendChild(form);
      titleInput.focus();
    });
  };

  const toggleVisibility = async (): Promise<void> => {
    const updated = await adapter.updateBoard(board.id, { is_shared: !board.is_shared });
    boards = boards.map((b) => (b.id === updated.id ? updated : b));
    renderBoardTabs();
    renderBoardMetaBar(updated);
  };

  const deleteCurrentBoard = async (): Promise<void> => {
    if (!confirm(`"${board.title}" 보드와 내부 위젯을 모두 삭제할까요?`)) return;
    await adapter.deleteBoard(board.id);
    boards = await adapter.getBoards();
    await selectBoard(boards[0].id);
  };

  const toggleVisBtn = document.createElement('button');
  toggleVisBtn.className = 'btn btn-ghost btn-sm';
  toggleVisBtn.textContent = board.is_shared ? '비공개로 전환' : '공용으로 전환';
  toggleVisBtn.addEventListener('click', () => {
    void toggleVisibility();
  });

  const renameBtn = document.createElement('button');
  renameBtn.className = 'btn btn-ghost btn-sm';
  renameBtn.textContent = '이름 변경';
  renameBtn.addEventListener('click', openRenameBoardModal);

  const cloneBtn = document.createElement('button');
  cloneBtn.className = 'btn btn-ghost btn-sm';
  cloneBtn.textContent = '복제';
  cloneBtn.addEventListener('click', openCloneBoardModal);

  controls.appendChild(toggleVisBtn);
  controls.appendChild(renameBtn);
  controls.appendChild(cloneBtn);

  if (boards.length > 1) {
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'btn btn-ghost btn-sm text-danger';
    deleteBtn.textContent = '보드 삭제';
    deleteBtn.addEventListener('click', () => {
      void deleteCurrentBoard();
    });
    controls.appendChild(deleteBtn);
  }

  const mobileSettingsBtn = document.createElement('button');
  mobileSettingsBtn.className = 'btn btn-ghost btn-sm mobile-only';
  mobileSettingsBtn.textContent = '보드 설정';
  mobileSettingsBtn.addEventListener('click', () => {
    openModal(`${board.title} 설정`, (container) => {
      const list = document.createElement('div');
      list.className = 'mobile-action-list';

      const makeItem = (
        label: string,
        onClick: () => void,
        isDanger = false,
      ): HTMLButtonElement => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `btn btn-ghost ${isDanger ? 'text-danger' : ''}`;
        btn.textContent = label;
        btn.addEventListener('click', () => {
          closeModal();
          onClick();
        });
        return btn;
      };

      list.appendChild(
        makeItem(board.is_shared ? '비공개로 전환' : '공용으로 전환', () => {
          void toggleVisibility();
        }),
      );
      list.appendChild(makeItem('보드 이름 변경', openRenameBoardModal));
      list.appendChild(makeItem('현재 보드 복제', openCloneBoardModal));
      if (boards.length > 1) {
        list.appendChild(
          makeItem(
            '보드 삭제',
            () => {
              void deleteCurrentBoard();
            },
            true,
          ),
        );
      }

      const sep = document.createElement('div');
      sep.className = 'mobile-menu-sep';
      list.appendChild(sep);

      list.appendChild(
        makeItem('워크스페이스 JSON 내보내기', () => {
          document.getElementById('btn-export-json')?.click();
        }),
      );
      list.appendChild(
        makeItem('워크스페이스 JSON 가져오기', () => {
          document.getElementById('btn-import-json')?.click();
        }),
      );

      container.appendChild(list);
    });
  });

  boardMetaLeftEl.appendChild(info);
  boardMetaLeftEl.appendChild(controls);
  boardMetaLeftEl.appendChild(mobileSettingsBtn);
}

function buildWidgetElement(widget: Widget): HTMLElement {
  return createWidgetCard(widget, {
    onUpdatePayload: async (id: string, payload: WidgetPayload) => {
      await adapter.updateWidgetPayload(id, payload);
    },
    onDuplicate: async (source: Widget) => {
      const clonedPayload = structuredClone(source.payload);
      if ('title' in clonedPayload) {
        clonedPayload.title = clonedPayload.title
          ? `${clonedPayload.title} (사본)`
          : `${source.type} (사본)`;
      }
      const created = await adapter.createWidget({
        board_id: source.board_id,
        type: source.type,
        w: source.w,
        h: source.h,
        payload: clonedPayload,
      });
      gridManager.addWidget(created, buildWidgetElement(created), true);
    },
    onDelete: async (id: string) => {
      await adapter.deleteWidget(id);
      gridManager.removeWidget(id);
    },
  });
}

async function selectBoard(boardId: string): Promise<void> {
  activeBoardId = boardId;
  localStorage.setItem(ACTIVE_BOARD_KEY, boardId);

  const currentBoard = boards.find((b) => b.id === boardId) ?? boards[0];
  if (!currentBoard) return;

  renderBoardTabs();
  renderBoardMetaBar(currentBoard);

  const widgets = await adapter.getWidgets(currentBoard.id);
  gridManager.loadWidgets(widgets, buildWidgetElement);
}

function bindToolbarActions(): void {
  document.getElementById('btn-theme-toggle')?.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });

  document.getElementById('btn-new-board')?.addEventListener('click', () => {
    openModal('새 보드 만들기', (container) => {
      const form = document.createElement('form');
      form.className = 'modal-form';

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'input';
      titleInput.placeholder = '보드 이름 (예: 남편 보드)';
      titleInput.required = true;

      const sharedLabel = document.createElement('label');
      sharedLabel.className = 'checkbox-label';
      const sharedCheckbox = document.createElement('input');
      sharedCheckbox.type = 'checkbox';
      sharedCheckbox.checked = true;
      sharedLabel.appendChild(sharedCheckbox);
      sharedLabel.appendChild(document.createTextNode(' 부부 공용 보드로 공유 (해제 시 비공개)'));

      const submit = document.createElement('button');
      submit.type = 'submit';
      submit.className = 'btn btn-primary';
      submit.textContent = '생성';

      form.appendChild(titleInput);
      form.appendChild(sharedLabel);
      form.appendChild(submit);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const created = await adapter.createBoard(titleInput.value, sharedCheckbox.checked);
        boards = await adapter.getBoards();
        closeModal();
        await selectBoard(created.id);
      });

      container.appendChild(form);
      titleInput.focus();
    });
  });

  document.getElementById('btn-mobile-add-widget')?.addEventListener('click', () => {
    openModal('위젯 추가', (container) => {
      const list = document.createElement('div');
      list.className = 'mobile-action-list';

      const widgetChoices: { label: string; targetId: string }[] = [
        { label: '+ Bookmarks (URL 그룹)', targetId: 'btn-add-bookmarks' },
        { label: '+ iFrames (URL / 위젯 코드)', targetId: 'btn-add-iframes' },
        { label: '+ Markdown (메모 / 수식 / 다이어그램)', targetId: 'btn-add-markdown' },
        { label: '+ Visuals (Tidy CSV / 차트 / 테이블)', targetId: 'btn-add-visuals' },
        { label: '+ Bases (파일 / 이미지 갤러리)', targetId: 'btn-add-bases' },
        { label: '+ RSS (RSS / Atom 피드 리더)', targetId: 'btn-add-rss' },
      ];

      for (const choice of widgetChoices) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-ghost';
        btn.textContent = choice.label;
        btn.addEventListener('click', () => {
          closeModal();
          document.getElementById(choice.targetId)?.click();
        });
        list.appendChild(btn);
      }

      container.appendChild(list);
    });
  });

  document.getElementById('btn-add-bookmarks')?.addEventListener('click', () => {
    openModal('Bookmarks 위젯 추가', (container) => {
      const form = document.createElement('form');
      form.className = 'modal-form';

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'input';
      titleInput.placeholder = '그룹 제목 (예: 업무 대시보드)';
      titleInput.required = true;

      const textarea = document.createElement('textarea');
      textarea.className = 'input';
      textarea.rows = 5;
      textarea.placeholder = 'URL을 줄바꿈으로 구분해 붙여넣으세요.';

      const submit = document.createElement('button');
      submit.type = 'submit';
      submit.className = 'btn btn-primary';
      submit.textContent = '추가';

      form.appendChild(titleInput);
      form.appendChild(textarea);
      form.appendChild(submit);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const items = parseUrlsFromText(textarea.value);
        const created = await adapter.createWidget({
          board_id: activeBoardId,
          type: 'bookmarks',
          w: 4,
          h: 4,
          payload: {
            title: titleInput.value.trim() || 'Bookmarks',
            items,
          },
        });
        gridManager.addWidget(created, buildWidgetElement(created));
        closeModal();
      });

      container.appendChild(form);
      titleInput.focus();
    });
  });

  document.getElementById('btn-add-iframes')?.addEventListener('click', () => {
    openModal('iFrames 위젯 추가', (container) => {
      const form = document.createElement('form');
      form.className = 'modal-form';

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'input';
      titleInput.placeholder = '위젯 제목 (비워두면 자동 입력)';

      const modeSelect = document.createElement('select');
      modeSelect.className = 'input';
      modeSelect.innerHTML = `
        <option value="url">URL 임베드 (정적 사이트 등)</option>
        <option value="embed">HTML / 위젯 코드 (TradingView, Investing.com 등)</option>
      `;

      const urlInput = document.createElement('input');
      urlInput.type = 'text';
      urlInput.className = 'input';
      urlInput.placeholder = 'https://example.com';

      const codeTextarea = document.createElement('textarea');
      codeTextarea.className = 'input';
      codeTextarea.rows = 6;
      codeTextarea.placeholder = '<iframe> 또는 <script> 임베드 코드를 붙여넣으세요.';
      codeTextarea.style.display = 'none';

      modeSelect.addEventListener('change', () => {
        const isUrl = modeSelect.value === 'url';
        urlInput.style.display = isUrl ? '' : 'none';
        codeTextarea.style.display = isUrl ? 'none' : '';
      });

      const submit = document.createElement('button');
      submit.type = 'submit';
      submit.className = 'btn btn-primary';
      submit.textContent = '추가';

      form.appendChild(titleInput);
      form.appendChild(modeSelect);
      form.appendChild(urlInput);
      form.appendChild(codeTextarea);
      form.appendChild(submit);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const mode = modeSelect.value === 'embed' ? 'embed' : 'url';
        if (mode === 'url') {
          const safeUrl = normalizeUrl(urlInput.value);
          if (!safeUrl) return;
          const created = await adapter.createWidget({
            board_id: activeBoardId,
            type: 'iframes',
            w: 4,
            h: 4,
            payload: {
              title: titleInput.value.trim() || extractDomain(safeUrl),
              mode: 'url',
              url: safeUrl,
            },
          });
          gridManager.addWidget(created, buildWidgetElement(created));
        } else {
          const code = codeTextarea.value.trim();
          if (!code) return;
          const created = await adapter.createWidget({
            board_id: activeBoardId,
            type: 'iframes',
            w: 6,
            h: 5,
            payload: {
              title: titleInput.value.trim() || 'Embed Widget',
              mode: 'embed',
              embedCode: code,
            },
          });
          gridManager.addWidget(created, buildWidgetElement(created));
        }
        closeModal();
      });

      container.appendChild(form);
      titleInput.focus();
    });
  });

  document.getElementById('btn-add-markdown')?.addEventListener('click', () => {
    openModal('Markdown 메모 추가', (container) => {
      const form = document.createElement('form');
      form.className = 'modal-form';

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'input';
      titleInput.placeholder = '메모 제목';
      titleInput.required = true;

      const textarea = document.createElement('textarea');
      textarea.className = 'input';
      textarea.rows = 6;
      textarea.placeholder = '마크다운, $KaTeX$, ```mermaid 다이어그램 입력...';

      const submit = document.createElement('button');
      submit.type = 'submit';
      submit.className = 'btn btn-primary';
      submit.textContent = '추가';

      form.appendChild(titleInput);
      form.appendChild(textarea);
      form.appendChild(submit);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const created = await adapter.createWidget({
          board_id: activeBoardId,
          type: 'markdown',
          w: 4,
          h: 4,
          payload: {
            title: titleInput.value.trim() || 'Markdown',
            content: textarea.value,
          },
        });
        gridManager.addWidget(created, buildWidgetElement(created));
        closeModal();
      });

      container.appendChild(form);
      titleInput.focus();
    });
  });

  document.getElementById('btn-add-visuals')?.addEventListener('click', () => {
    openModal('Visuals 위젯 추가 (Tidy CSV)', (container) => {
      const form = document.createElement('form');
      form.className = 'modal-form';

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'input';
      titleInput.placeholder = '위젯 제목 (예: FRED 거시지표)';

      const viewSelect = document.createElement('select');
      viewSelect.className = 'input';
      viewSelect.innerHTML = `
        <option value="timeseries">Time-Series (Lightweight Charts)</option>
        <option value="cross_section">Cross-Section (ECharts: Hist+ECDF / Scatter / Bar)</option>
        <option value="table">Table (Tabulator)</option>
      `;

      const colRow = document.createElement('div');
      colRow.className = 'visuals-col-row';

      const xInput = document.createElement('input');
      xInput.type = 'text';
      xInput.className = 'input-sm';
      xInput.placeholder = 'X축 (date)';
      xInput.value = 'date';

      const yInput = document.createElement('input');
      yInput.type = 'text';
      yInput.className = 'input-sm';
      yInput.placeholder = 'Y축 (value)';
      yInput.value = 'value';

      const groupInput = document.createElement('input');
      groupInput.type = 'text';
      groupInput.className = 'input-sm';
      groupInput.placeholder = '그룹 (series)';
      groupInput.value = 'series';

      colRow.appendChild(xInput);
      colRow.appendChild(groupInput);
      colRow.appendChild(yInput);

      const fileRow = document.createElement('div');
      fileRow.className = 'markdown-actions';

      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = '.csv,text/csv';
      fileInput.className = 'input-sm visuals-file-input';

      const sampleBtn = document.createElement('button');
      sampleBtn.type = 'button';
      sampleBtn.className = 'btn btn-ghost btn-sm btn-sample-wide';
      sampleBtn.textContent = 'FRED 샘플 채우기';

      const textarea = document.createElement('textarea');
      textarea.className = 'input';
      textarea.rows = 6;
      textarea.placeholder = 'Tidy long-format CSV 붙여넣기 (예: date,series,value)';

      sampleBtn.addEventListener('click', () => {
        textarea.value = FRED_SAMPLE_CSV;
        if (!titleInput.value.trim()) {
          titleInput.value = 'FRED Macro (USREC, CPI YoY, UNRATE)';
        }
      });

      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        textarea.value = await file.text();
        if (!titleInput.value.trim()) {
          titleInput.value = file.name.replace(/\.csv$/i, '');
        }
      });

      fileRow.appendChild(fileInput);
      fileRow.appendChild(sampleBtn);

      const submit = document.createElement('button');
      submit.type = 'submit';
      submit.className = 'btn btn-primary';
      submit.textContent = '추가';

      form.appendChild(titleInput);
      form.appendChild(viewSelect);
      form.appendChild(colRow);
      form.appendChild(fileRow);
      form.appendChild(textarea);
      form.appendChild(submit);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!textarea.value.trim()) return;
        const nextMode =
          viewSelect.value === 'table' || viewSelect.value === 'cross_section'
            ? viewSelect.value
            : 'timeseries';
        const created = await adapter.createWidget({
          board_id: activeBoardId,
          type: 'visuals',
          w: 6,
          h: 5,
          payload: {
            title: titleInput.value.trim() || 'Visuals',
            viewMode: nextMode,
            csv: textarea.value,
            xColumn: xInput.value.trim() || 'date',
            yColumn: yInput.value.trim() || 'value',
            groupColumn: groupInput.value.trim() || undefined,
          },
        });
        gridManager.addWidget(created, buildWidgetElement(created), true);
        closeModal();
      });

      container.appendChild(form);
      titleInput.focus();
    });
  });

  document.getElementById('btn-add-bases')?.addEventListener('click', () => {
    openModal('Bases 위젯 추가 (파일 / 갤러리)', (container) => {
      const form = document.createElement('form');
      form.className = 'modal-form';

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'input';
      titleInput.placeholder = '위젯 제목 (예: 참고 이미지 & PDF)';
      titleInput.required = true;

      const viewSelect = document.createElement('select');
      viewSelect.className = 'input';
      viewSelect.innerHTML = `
        <option value="gallery">Gallery View (이미지 썸네일 / 파일 카드)</option>
        <option value="table">Table View (파일 목록 / 메모)</option>
      `;

      const submit = document.createElement('button');
      submit.type = 'submit';
      submit.className = 'btn btn-primary';
      submit.textContent = '추가';

      form.appendChild(titleInput);
      form.appendChild(viewSelect);
      form.appendChild(submit);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const created = await adapter.createWidget({
          board_id: activeBoardId,
          type: 'bases',
          w: 6,
          h: 5,
          payload: {
            title: titleInput.value.trim() || 'Bases',
            viewMode: viewSelect.value === 'table' ? 'table' : 'gallery',
            items: [],
          },
        });
        gridManager.addWidget(created, buildWidgetElement(created), true);
        closeModal();
      });

      container.appendChild(form);
      titleInput.focus();
    });
  });

  document.getElementById('btn-add-rss')?.addEventListener('click', () => {
    openModal('RSS 위젯 추가', (container) => {
      const form = document.createElement('form');
      form.className = 'modal-form';

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'input';
      titleInput.placeholder = '위젯 제목 (예: 긱뉴스, 연합인포맥스)';
      titleInput.required = true;

      const presetRow = document.createElement('div');
      presetRow.className = 'rss-preset-row';

      const geekBtn = document.createElement('button');
      geekBtn.type = 'button';
      geekBtn.className = 'btn btn-ghost btn-sm';
      geekBtn.textContent = '샘플: 긱뉴스';

      const infoBtn = document.createElement('button');
      infoBtn.type = 'button';
      infoBtn.className = 'btn btn-ghost btn-sm';
      infoBtn.textContent = '샘플: 연합인포맥스';

      const textarea = document.createElement('textarea');
      textarea.className = 'input';
      textarea.rows = 6;
      textarea.placeholder =
        '한 줄에 하나씩 입력 (탭이 여러 개면 "탭이름: URL" 형식)\n예:\n전체: https://news.einfomax.co.kr/rss/allArticle.xml\n국제: https://news.einfomax.co.kr/rss/S1N23.xml';
      textarea.required = true;

      geekBtn.addEventListener('click', () => {
        titleInput.value = '긱뉴스';
        textarea.value = '긱뉴스: https://feeds.feedburner.com/geeknews-feed';
      });

      infoBtn.addEventListener('click', () => {
        titleInput.value = '연합인포맥스';
        textarea.value = [
          '전체: https://news.einfomax.co.kr/rss/allArticle.xml',
          '국제: https://news.einfomax.co.kr/rss/S1N23.xml',
          '채권/외환: https://news.einfomax.co.kr/rss/S1N16.xml',
          '해외주식: https://news.einfomax.co.kr/rss/S1N21.xml',
        ].join('\n');
      });

      presetRow.appendChild(geekBtn);
      presetRow.appendChild(infoBtn);

      const submit = document.createElement('button');
      submit.type = 'submit';
      submit.className = 'btn btn-primary';
      submit.textContent = '추가';

      form.appendChild(presetRow);
      form.appendChild(titleInput);
      form.appendChild(textarea);
      form.appendChild(submit);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const title = titleInput.value.trim() || 'RSS';
        const sources = parseRssSourcesText(textarea.value, title);
        if (sources.length === 0) return;

        const created = await adapter.createWidget({
          board_id: activeBoardId,
          type: 'rss',
          w: 6,
          h: 6,
          payload: {
            title,
            sources,
            activeSourceId: sources[0].id,
          },
        });
        gridManager.addWidget(created, buildWidgetElement(created), true);
        closeModal();
      });

      container.appendChild(form);
      titleInput.focus();
    });
  });

  document.getElementById('btn-export-json')?.addEventListener('click', async () => {
    const snapshot = await adapter.exportSnapshot();
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mini-bb-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  const importInput = document.getElementById('input-import-json') as HTMLInputElement;
  document.getElementById('btn-import-json')?.addEventListener('click', () => {
    importInput.click();
  });

  importInput.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const snapshot = JSON.parse(text) as WorkspaceSnapshot;
      await adapter.importSnapshot(snapshot);
      boards = await adapter.getBoards();
      if (boards.length > 0) {
        await selectBoard(boards[0].id);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : '가져오기에 실패했다.');
    } finally {
      importInput.value = '';
    }
  });
}

function showAuthGate(errorMessage?: string): void {
  const appEl = document.getElementById('app');
  const gateEl = document.getElementById('auth-gate');
  const errEl = document.getElementById('auth-error');
  appEl?.classList.add('hidden');
  gateEl?.classList.remove('hidden');
  if (errEl) {
    if (errorMessage) {
      errEl.textContent = errorMessage;
      errEl.classList.remove('hidden');
    } else {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
  }
}

function hideAuthGate(userEmail?: string): void {
  const appEl = document.getElementById('app');
  const gateEl = document.getElementById('auth-gate');
  const emailEl = document.getElementById('auth-user-email');
  const logoutBtn = document.getElementById('btn-logout');
  gateEl?.classList.add('hidden');
  appEl?.classList.remove('hidden');

  if (emailEl && userEmail) {
    emailEl.textContent = userEmail;
    emailEl.classList.remove('hidden');
  }
  logoutBtn?.classList.remove('hidden');
}

function scheduleRealtimeSync(): void {
  if (realtimeSyncTimer !== null) {
    window.clearTimeout(realtimeSyncTimer);
  }
  realtimeSyncTimer = window.setTimeout(async () => {
    realtimeSyncTimer = null;
    try {
      boards = await adapter.getBoards();
      if (boards.length === 0) return;
      const targetBoard = boards.find((b) => b.id === activeBoardId) ?? boards[0];
      await selectBoard(targetBoard.id);
    } catch {
      // 일시적 네트워크 오류 시 다음 이벤트에서 재동기화
    }
  }, 300);
}

function startRealtimeSync(): void {
  if (!supabase || realtimeChannel) return;
  realtimeChannel = supabase
    .channel('mini-bb-sync')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'boards' }, scheduleRealtimeSync)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'widgets' }, scheduleRealtimeSync)
    .subscribe();
}

async function stopRealtimeSync(): Promise<void> {
  if (realtimeSyncTimer !== null) {
    window.clearTimeout(realtimeSyncTimer);
    realtimeSyncTimer = null;
  }
  if (supabase && realtimeChannel) {
    await supabase.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
}

async function initWorkspace(): Promise<void> {
  if (!workspaceInitialized) {
    gridManager = new GridManager({
      container: gridEl,
      onLayoutsChange: async (layouts) => {
        await adapter.updateWidgetLayouts(layouts);
      },
    });
    bindToolbarActions();
    workspaceInitialized = true;
  }

  boards = await adapter.getBoards();
  if (boards.length === 0) {
    const created = await adapter.createBoard('공용 보드', true);
    boards = [created];
  }

  const savedBoardId = localStorage.getItem(ACTIVE_BOARD_KEY);
  const initialBoard = boards.find((b) => b.id === savedBoardId) ?? boards[0];
  await selectBoard(initialBoard.id);
}

async function handleSession(session: Session | null): Promise<void> {
  if (!supabase) return;

  if (!session) {
    currentUserId = null;
    await stopRealtimeSync();
    showAuthGate();
    return;
  }

  const email = session.user.email;
  if (!isAllowedEmail(email)) {
    currentUserId = null;
    await stopRealtimeSync();
    await supabase.auth.signOut();
    showAuthGate(`허용되지 않은 계정이다: ${email ?? '알 수 없음'}`);
    return;
  }

  if (currentUserId === session.user.id) {
    hideAuthGate(email);
    return;
  }

  currentUserId = session.user.id;
  adapter = new SupabaseStorageAdapter(supabase);
  setBlobAdapter(new SupabaseBlobAdapter(supabase));
  hideAuthGate(email);
  await initWorkspace();
  startRealtimeSync();
}

async function bootstrap(): Promise<void> {
  initTheme();

  if (isSupabaseConfigured && supabase) {
    document.getElementById('btn-google-login')?.addEventListener('click', async () => {
      if (!supabase) return;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
        },
      });
      if (error) {
        showAuthGate(`Google 로그인 시작 실패: ${error.message}`);
      }
    });

    document.getElementById('btn-logout')?.addEventListener('click', async () => {
      if (!supabase) return;
      await supabase.auth.signOut();
    });

    const {
      data: { session },
    } = await supabase.auth.getSession();

    supabase.auth.onAuthStateChange((_event, nextSession) => {
      void handleSession(nextSession);
    });

    await handleSession(session);
    return;
  }

  await initWorkspace();
}

void bootstrap();
