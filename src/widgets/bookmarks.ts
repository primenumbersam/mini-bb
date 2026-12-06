import type { BookmarkItem, BookmarksPayload, Widget } from '../types';

export interface BookmarksWidgetContext {
  widget: Widget<BookmarksPayload>;
  headerActions: HTMLElement;
  body: HTMLElement;
  onUpdate: (payload: BookmarksPayload) => Promise<void>;
}

export function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function extractDomain(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function getFaviconUrl(url: string): string {
  const domain = extractDomain(url);
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
}

export function parseUrlsFromText(text: string): BookmarkItem[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const items: BookmarkItem[] = [];
  for (const line of lines) {
    const url = normalizeUrl(line);
    if (!url) continue;
    items.push({
      title: extractDomain(url),
      url,
    });
  }
  return items;
}

export function renderBookmarksWidget(ctx: BookmarksWidgetContext): void {
  let payload: BookmarksPayload = {
    title: ctx.widget.payload.title,
    items: [...(ctx.widget.payload.items ?? [])],
  };
  let showAddForm = false;
  let showRenameForm = false;
  let editingIndex: number | null = null;

  const renameBtn = document.createElement('button');
  renameBtn.className = 'btn-icon-text';
  renameBtn.textContent = '이름';
  renameBtn.title = '북마크 그룹 이름 변경';

  const addToggleBtn = document.createElement('button');
  addToggleBtn.className = 'btn-icon-text';
  addToggleBtn.textContent = '+ 추가';
  addToggleBtn.title = '여러 줄 URL 일괄 붙여넣기';

  ctx.headerActions.appendChild(renameBtn);
  ctx.headerActions.appendChild(addToggleBtn);

  const renderBody = (): void => {
    ctx.body.innerHTML = '';

    if (showRenameForm) {
      const renameForm = document.createElement('form');
      renameForm.className = 'bookmark-rename-form';

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'input-sm';
      titleInput.value = payload.title ?? '';
      titleInput.placeholder = '그룹 이름';
      titleInput.required = true;

      const saveTitleBtn = document.createElement('button');
      saveTitleBtn.type = 'submit';
      saveTitleBtn.className = 'btn btn-primary btn-sm';
      saveTitleBtn.textContent = '저장';

      const cancelTitleBtn = document.createElement('button');
      cancelTitleBtn.type = 'button';
      cancelTitleBtn.className = 'btn btn-ghost btn-sm';
      cancelTitleBtn.textContent = '취소';
      cancelTitleBtn.addEventListener('click', () => {
        showRenameForm = false;
        renderBody();
      });

      renameForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const nextTitle = titleInput.value.trim();
        if (nextTitle) {
          payload = { ...payload, title: nextTitle };
          void ctx.onUpdate(payload);
        }
        showRenameForm = false;
        renderBody();
      });

      renameForm.appendChild(titleInput);
      renameForm.appendChild(saveTitleBtn);
      renameForm.appendChild(cancelTitleBtn);
      ctx.body.appendChild(renameForm);
    }

    if (showAddForm) {
      const form = document.createElement('div');
      form.className = 'link-bulk-form';

      const textarea = document.createElement('textarea');
      textarea.className = 'link-bulk-textarea';
      textarea.placeholder = '여러 줄의 URL을 붙여넣으세요 (줄바꿈 구분)';
      textarea.rows = 4;

      const actions = document.createElement('div');
      actions.className = 'link-bulk-actions';

      const saveBtn = document.createElement('button');
      saveBtn.className = 'btn btn-primary btn-sm';
      saveBtn.textContent = '북마크 추가';

      const cancelBtn = document.createElement('button');
      cancelBtn.className = 'btn btn-ghost btn-sm';
      cancelBtn.textContent = '취소';

      saveBtn.addEventListener('click', () => {
        const parsed = parseUrlsFromText(textarea.value);
        if (parsed.length > 0) {
          payload = { ...payload, items: [...payload.items, ...parsed] };
          void ctx.onUpdate(payload);
        }
        showAddForm = false;
        renderBody();
      });

      cancelBtn.addEventListener('click', () => {
        showAddForm = false;
        renderBody();
      });

      actions.appendChild(saveBtn);
      actions.appendChild(cancelBtn);
      form.appendChild(textarea);
      form.appendChild(actions);
      ctx.body.appendChild(form);
    }

    if (payload.items.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'widget-placeholder';
      empty.textContent = '등록된 북마크가 없다. 우측 상단 "+ 추가"로 URL을 붙여넣으세요.';
      ctx.body.appendChild(empty);
      return;
    }

    const list = document.createElement('ul');
    list.className = 'link-group-list';

    payload.items.forEach((item, index) => {
      const li = document.createElement('li');
      li.className = 'link-group-item';

      if (editingIndex === index) {
        li.classList.add('is-editing');
        const editForm = document.createElement('form');
        editForm.className = 'bookmark-item-edit-form';

        const titleInput = document.createElement('input');
        titleInput.type = 'text';
        titleInput.className = 'input-sm';
        titleInput.placeholder = '제목';
        titleInput.value = item.title ?? '';

        const urlInput = document.createElement('input');
        urlInput.type = 'text';
        urlInput.className = 'input-sm';
        urlInput.placeholder = 'https://...';
        urlInput.value = item.url ?? '';
        urlInput.required = true;

        const memoInput = document.createElement('input');
        memoInput.type = 'text';
        memoInput.className = 'input-sm';
        memoInput.placeholder = '메모 (선택)';
        memoInput.value = item.memo ?? '';

        const actions = document.createElement('div');
        actions.className = 'link-bulk-actions';

        const saveBtn = document.createElement('button');
        saveBtn.type = 'submit';
        saveBtn.className = 'btn btn-primary btn-sm';
        saveBtn.textContent = '저장';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-ghost btn-sm';
        cancelBtn.textContent = '취소';
        cancelBtn.addEventListener('click', () => {
          editingIndex = null;
          renderBody();
        });

        editForm.addEventListener('submit', (e) => {
          e.preventDefault();
          const nextUrl = normalizeUrl(urlInput.value);
          if (!nextUrl) return;
          const nextItems = payload.items.map((existing, i) =>
            i === index
              ? {
                  title: titleInput.value.trim() || extractDomain(nextUrl),
                  url: nextUrl,
                  memo: memoInput.value.trim() || undefined,
                }
              : existing,
          );
          payload = { ...payload, items: nextItems };
          editingIndex = null;
          renderBody();
          void ctx.onUpdate(payload);
        });

        actions.appendChild(saveBtn);
        actions.appendChild(cancelBtn);
        editForm.appendChild(titleInput);
        editForm.appendChild(urlInput);
        editForm.appendChild(memoInput);
        editForm.appendChild(actions);
        li.appendChild(editForm);
        list.appendChild(li);
        return;
      }

      const link = document.createElement('a');
      link.className = 'link-group-anchor';
      link.href = normalizeUrl(item.url);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.title = item.memo ? `${item.url}\n${item.memo}` : item.url;

      const icon = document.createElement('img');
      icon.className = 'favicon';
      icon.src = getFaviconUrl(item.url);
      icon.alt = '';
      icon.width = 16;
      icon.height = 16;

      const textWrap = document.createElement('span');
      textWrap.className = 'link-group-text';

      const label = document.createElement('span');
      label.className = 'link-group-label';
      label.textContent = item.title || extractDomain(item.url);
      textWrap.appendChild(label);

      if (item.memo) {
        const memo = document.createElement('span');
        memo.className = 'link-group-memo';
        memo.textContent = item.memo;
        textWrap.appendChild(memo);
      }

      const domain = document.createElement('span');
      domain.className = 'link-group-domain';
      domain.textContent = extractDomain(item.url);

      link.appendChild(icon);
      link.appendChild(textWrap);
      link.appendChild(domain);

      const editItemBtn = document.createElement('button');
      editItemBtn.className = 'btn-icon link-item-edit';
      editItemBtn.title = '북마크 편집';
      editItemBtn.textContent = '✎';
      editItemBtn.addEventListener('click', () => {
        editingIndex = index;
        renderBody();
      });

      const delBtn = document.createElement('button');
      delBtn.className = 'btn-icon link-item-delete';
      delBtn.title = '북마크 삭제';
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => {
        const nextItems = payload.items.filter((_, i) => i !== index);
        payload = { ...payload, items: nextItems };
        if (editingIndex === index) editingIndex = null;
        renderBody();
        void ctx.onUpdate(payload);
      });

      li.appendChild(link);
      li.appendChild(editItemBtn);
      li.appendChild(delBtn);
      list.appendChild(li);
    });

    ctx.body.appendChild(list);
  };

  renameBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    showRenameForm = !showRenameForm;
    renderBody();
  });

  addToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    showAddForm = !showAddForm;
    renderBody();
  });

  renderBody();
}
