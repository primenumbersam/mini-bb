import { blobAdapter } from '../adapter_blob';
import type { BaseItem, BasesPayload, Widget } from '../types';

export interface BasesWidgetContext {
  widget: Widget<BasesPayload>;
  headerActions: HTMLElement;
  body: HTMLElement;
  onUpdate: (payload: BasesPayload) => Promise<void>;
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx === -1) return 'FILE';
  return name.slice(idx + 1).toUpperCase().slice(0, 6);
}

function isImageMime(mimeType: string, name: string): boolean {
  if (mimeType.startsWith('image/')) return true;
  return /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(name);
}

function openPreviewModal(item: BaseItem, url: string): void {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';

  const modal = document.createElement('div');
  modal.className = 'modal bases-preview-modal';

  const header = document.createElement('div');
  header.className = 'modal-header';

  const title = document.createElement('h2');
  title.className = 'modal-title';
  title.textContent = item.name;

  const right = document.createElement('div');
  right.className = 'bases-preview-actions';

  const newTab = document.createElement('a');
  newTab.className = 'btn btn-ghost btn-sm';
  newTab.href = url;
  newTab.target = '_blank';
  newTab.rel = 'noopener noreferrer';
  newTab.textContent = '새 탭 ↗';

  const closeBtn = document.createElement('button');
  closeBtn.className = 'btn-icon';
  closeBtn.textContent = '×';

  const close = (): void => backdrop.remove();
  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  right.appendChild(newTab);
  right.appendChild(closeBtn);
  header.appendChild(title);
  header.appendChild(right);

  const body = document.createElement('div');
  body.className = 'modal-body bases-preview-body';

  if (isImageMime(item.mimeType, item.name)) {
    const img = document.createElement('img');
    img.src = url;
    img.alt = item.name;
    img.className = 'bases-preview-img';
    body.appendChild(img);
  } else if (item.mimeType === 'application/pdf' || /\.pdf$/i.test(item.name)) {
    const frame = document.createElement('iframe');
    frame.src = url;
    frame.className = 'bases-preview-frame';
    body.appendChild(frame);
  } else if (item.mimeType === 'text/html' || /\.html?$/i.test(item.name)) {
    const frame = document.createElement('iframe');
    frame.src = url;
    frame.className = 'bases-preview-frame';
    frame.sandbox = 'allow-scripts allow-forms allow-popups';
    body.appendChild(frame);
  } else {
    const info = document.createElement('p');
    info.className = 'widget-placeholder';
    info.textContent = '브라우저에서 직접 미리보기를 지원하지 않는 형식이다. 상단 "새 탭" 또는 다운로드로 열 수 있다.';
    body.appendChild(info);
  }

  modal.appendChild(header);
  modal.appendChild(body);
  backdrop.appendChild(modal);
  document.body.appendChild(backdrop);
}

type TypeFilter = 'all' | 'image' | 'pdf' | 'html' | 'other';
type SortOption = 'custom' | 'name_asc' | 'name_desc' | 'size_desc' | 'size_asc' | 'type';

function matchesTypeFilter(item: BaseItem, filter: TypeFilter): boolean {
  if (filter === 'all') return true;
  const isImg = isImageMime(item.mimeType, item.name);
  const isPdf = item.mimeType === 'application/pdf' || /\.pdf$/i.test(item.name);
  const isHtml = item.mimeType === 'text/html' || /\.html?$/i.test(item.name);

  if (filter === 'image') return isImg;
  if (filter === 'pdf') return isPdf;
  if (filter === 'html') return isHtml;
  return !isImg && !isPdf && !isHtml;
}

export function renderBasesWidget(ctx: BasesWidgetContext): void {
  let payload: BasesPayload = {
    title: ctx.widget.payload.title,
    viewMode: ctx.widget.payload.viewMode ?? 'gallery',
    items: [...(ctx.widget.payload.items ?? [])],
  };

  let activeUrls: string[] = [];
  let draggingItemId: string | null = null;
  let searchQuery = '';
  let typeFilter: TypeFilter = 'all';
  let sortBy: SortOption = 'custom';

  const viewBtn = document.createElement('button');
  viewBtn.className = 'btn-icon-text';
  viewBtn.title = 'Gallery / Table 뷰 전환';

  const addFileBtn = document.createElement('button');
  addFileBtn.className = 'btn-icon-text';
  addFileBtn.textContent = '+ 파일';
  addFileBtn.title = '파일 여러 개 선택 추가';

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.multiple = true;
  fileInput.hidden = true;

  ctx.headerActions.appendChild(viewBtn);
  ctx.headerActions.appendChild(addFileBtn);
  ctx.headerActions.appendChild(fileInput);

  const revokeUrls = (): void => {
    for (const url of activeUrls) {
      URL.revokeObjectURL(url);
    }
    activeUrls = [];
  };

  const ingestFiles = async (fileList: FileList | File[]): Promise<void> => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const added: BaseItem[] = [];
    for (const file of files) {
      const id = createId();
      const storagePath = `bases/${ctx.widget.id}/${id}-${file.name}`;
      await blobAdapter.saveBlob(storagePath, file);
      added.push({
        id,
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        storagePath,
        size: file.size,
      });
    }

    payload = { ...payload, items: [...payload.items, ...added] };
    await ctx.onUpdate(payload);
    await renderBody();
  };

  const removeItem = async (item: BaseItem): Promise<void> => {
    await blobAdapter.deleteBlob(item.storagePath);
    payload = {
      ...payload,
      items: payload.items.filter((i) => i.id !== item.id),
    };
    await ctx.onUpdate(payload);
    await renderBody();
  };

  const openItem = async (item: BaseItem): Promise<void> => {
    const url = await blobAdapter.getBlobUrl(item.storagePath);
    if (!url) {
      alert('로컬 저장소에서 파일을 찾을 수 없다.');
      return;
    }
    activeUrls.push(url);
    openPreviewModal(item, url);
  };

  const reorderItems = async (fromId: string, toId: string): Promise<void> => {
    const fromIdx = payload.items.findIndex((i) => i.id === fromId);
    const toIdx = payload.items.findIndex((i) => i.id === toId);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;

    const nextItems = [...payload.items];
    const [moved] = nextItems.splice(fromIdx, 1);
    nextItems.splice(toIdx, 0, moved);

    payload = { ...payload, items: nextItems };
    await ctx.onUpdate(payload);
    await renderBody();
  };

  const attachReorderEvents = (el: HTMLElement, itemId: string): void => {
    el.draggable = true;
    el.addEventListener('dragstart', (e) => {
      e.stopPropagation();
      draggingItemId = itemId;
      el.classList.add('is-dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('application/x-mini-bb-base-id', itemId);
      }
    });
    el.addEventListener('dragend', () => {
      draggingItemId = null;
      el.classList.remove('is-dragging');
    });
    el.addEventListener('dragover', (e) => {
      if (draggingItemId && draggingItemId !== itemId) {
        e.preventDefault();
        el.classList.add('is-drop-target');
      }
    });
    el.addEventListener('dragleave', () => {
      el.classList.remove('is-drop-target');
    });
    el.addEventListener('drop', (e) => {
      if (draggingItemId && draggingItemId !== itemId) {
        e.preventDefault();
        e.stopPropagation();
        el.classList.remove('is-drop-target');
        const fromId = draggingItemId;
        draggingItemId = null;
        void reorderItems(fromId, itemId);
      }
    });
  };

  const getVisibleItems = (): BaseItem[] => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = payload.items.filter((item) => {
      if (!matchesTypeFilter(item, typeFilter)) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.memo ?? '').toLowerCase().includes(q)
      );
    });

    if (sortBy === 'custom') return filtered;

    return [...filtered].sort((a, b) => {
      if (sortBy === 'name_asc') return a.name.localeCompare(b.name);
      if (sortBy === 'name_desc') return b.name.localeCompare(a.name);
      if (sortBy === 'size_desc') return (b.size ?? 0) - (a.size ?? 0);
      if (sortBy === 'size_asc') return (a.size ?? 0) - (b.size ?? 0);
      return getExtension(a.name).localeCompare(getExtension(b.name));
    });
  };

  const renderContent = (contentEl: HTMLElement): void => {
    revokeUrls();
    contentEl.innerHTML = '';
    viewBtn.textContent = payload.viewMode === 'gallery' ? 'Table' : 'Gallery';

    if (payload.items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'bases-empty';
      empty.textContent = '이미지, PDF, HTML 파일을 여기에 여러 개 드래그 앤 드롭하거나 "+ 파일"을 누르세요.';
      contentEl.appendChild(empty);
      return;
    }

    const visibleItems = getVisibleItems();
    if (visibleItems.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'widget-placeholder';
      empty.textContent = '조건에 맞는 파일이 없다.';
      contentEl.appendChild(empty);
      return;
    }

    const canReorder =
      sortBy === 'custom' && searchQuery.trim() === '' && typeFilter === 'all';

    if (payload.viewMode === 'gallery') {
      const grid = document.createElement('div');
      grid.className = 'bases-gallery-grid';

      for (const item of visibleItems) {
        const card = document.createElement('div');
        card.className = `bases-gallery-card ${canReorder ? '' : 'is-reorder-disabled'}`;
        if (canReorder) {
          attachReorderEvents(card, item.id);
        }

        const thumb = document.createElement('div');
        thumb.className = 'bases-gallery-thumb';
        thumb.title = '클릭하여 미리보기';
        thumb.addEventListener('click', () => {
          void openItem(item);
        });

        if (isImageMime(item.mimeType, item.name)) {
          const img = document.createElement('img');
          img.alt = item.name;
          img.loading = 'lazy';
          img.draggable = false;
          void blobAdapter.getBlobUrl(item.storagePath).then((url) => {
            if (url) {
              activeUrls.push(url);
              img.src = url;
            }
          });
          thumb.appendChild(img);
        } else {
          const extBadge = document.createElement('span');
          extBadge.className = 'bases-ext-badge';
          extBadge.textContent = getExtension(item.name);
          thumb.appendChild(extBadge);
        }

        const footer = document.createElement('div');
        footer.className = 'bases-gallery-footer';

        const nameEl = document.createElement('span');
        nameEl.className = 'bases-item-name';
        nameEl.textContent = item.name;
        nameEl.title = `${item.name} (${formatBytes(item.size)})`;

        const delBtn = document.createElement('button');
        delBtn.className = 'btn-icon link-item-delete';
        delBtn.textContent = '×';
        delBtn.title = '파일 삭제';
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          void removeItem(item);
        });

        footer.appendChild(nameEl);
        footer.appendChild(delBtn);
        card.appendChild(thumb);
        card.appendChild(footer);
        grid.appendChild(card);
      }

      contentEl.appendChild(grid);
      return;
    }

    // Table view
    const table = document.createElement('table');
    table.className = 'bases-table';
    table.innerHTML = `
      <thead>
        <tr>
          <th>파일명</th>
          <th>형식</th>
          <th>크기</th>
          <th>메모</th>
          <th></th>
        </tr>
      </thead>
    `;

    const tbody = document.createElement('tbody');
    for (const item of visibleItems) {
      const tr = document.createElement('tr');
      if (canReorder) {
        attachReorderEvents(tr, item.id);
      }

      const tdName = document.createElement('td');
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'bases-table-link';
      openBtn.textContent = item.name;
      openBtn.addEventListener('click', () => {
        void openItem(item);
      });
      tdName.appendChild(openBtn);

      const tdType = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = 'bases-ext-pill';
      badge.textContent = getExtension(item.name);
      tdType.appendChild(badge);

      const tdSize = document.createElement('td');
      tdSize.textContent = formatBytes(item.size);

      const tdMemo = document.createElement('td');
      const memoInput = document.createElement('input');
      memoInput.type = 'text';
      memoInput.className = 'input-sm';
      memoInput.placeholder = '메모...';
      memoInput.value = item.memo ?? '';
      memoInput.addEventListener('change', () => {
        payload = {
          ...payload,
          items: payload.items.map((it) =>
            it.id === item.id ? { ...it, memo: memoInput.value } : it,
          ),
        };
        void ctx.onUpdate(payload);
      });
      tdMemo.appendChild(memoInput);

      const tdActions = document.createElement('td');
      const delBtn = document.createElement('button');
      delBtn.className = 'btn-icon link-item-delete';
      delBtn.textContent = '×';
      delBtn.title = '삭제';
      delBtn.addEventListener('click', () => {
        void removeItem(item);
      });
      tdActions.appendChild(delBtn);

      tr.appendChild(tdName);
      tr.appendChild(tdType);
      tr.appendChild(tdSize);
      tr.appendChild(tdMemo);
      tr.appendChild(tdActions);
      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    contentEl.appendChild(table);
  };

  const renderBody = async (): Promise<void> => {
    revokeUrls();
    ctx.body.innerHTML = '';
    viewBtn.textContent = payload.viewMode === 'gallery' ? 'Table' : 'Gallery';

    const dropWrap = document.createElement('div');
    dropWrap.className = 'bases-drop-zone';

    dropWrap.addEventListener('dragover', (e) => {
      if (!draggingItemId && e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
        dropWrap.classList.add('is-dragover');
      }
    });
    dropWrap.addEventListener('dragleave', () => {
      dropWrap.classList.remove('is-dragover');
    });
    dropWrap.addEventListener('drop', (e) => {
      if (!draggingItemId && e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        dropWrap.classList.remove('is-dragover');
        void ingestFiles(e.dataTransfer.files);
      }
    });

    const contentArea = document.createElement('div');
    contentArea.className = 'bases-content-area';

    if (payload.items.length > 0) {
      const toolbar = document.createElement('div');
      toolbar.className = 'bases-toolbar';

      const searchInput = document.createElement('input');
      searchInput.type = 'search';
      searchInput.className = 'input-sm bases-search-input';
      searchInput.placeholder = '파일명 / 메모 검색...';
      searchInput.value = searchQuery;
      searchInput.addEventListener('input', () => {
        searchQuery = searchInput.value;
        renderContent(contentArea);
      });

      const typeSelect = document.createElement('select');
      typeSelect.className = 'input-sm visuals-select';
      typeSelect.innerHTML = `
        <option value="all">전체 형식</option>
        <option value="image">이미지</option>
        <option value="pdf">PDF</option>
        <option value="html">HTML</option>
        <option value="other">기타</option>
      `;
      typeSelect.value = typeFilter;
      typeSelect.addEventListener('change', () => {
        typeFilter = typeSelect.value as TypeFilter;
        renderContent(contentArea);
      });

      const sortSelect = document.createElement('select');
      sortSelect.className = 'input-sm visuals-select';
      sortSelect.innerHTML = `
        <option value="custom">사용자 순서</option>
        <option value="name_asc">이름 (A-Z)</option>
        <option value="name_desc">이름 (Z-A)</option>
        <option value="size_desc">크기 (큰 순)</option>
        <option value="size_asc">크기 (작은 순)</option>
        <option value="type">형식별</option>
      `;
      sortSelect.value = sortBy;
      sortSelect.addEventListener('change', () => {
        sortBy = sortSelect.value as SortOption;
        renderContent(contentArea);
      });

      toolbar.appendChild(searchInput);
      toolbar.appendChild(typeSelect);
      toolbar.appendChild(sortSelect);
      dropWrap.appendChild(toolbar);
    }

    renderContent(contentArea);
    dropWrap.appendChild(contentArea);
    ctx.body.appendChild(dropWrap);
  };

  viewBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    payload = {
      ...payload,
      viewMode: payload.viewMode === 'gallery' ? 'table' : 'gallery',
    };
    void ctx.onUpdate(payload);
    void renderBody();
  });

  addFileBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    fileInput.click();
  });

  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files.length > 0) {
      void ingestFiles(fileInput.files);
      fileInput.value = '';
    }
  });

  void renderBody();
}
