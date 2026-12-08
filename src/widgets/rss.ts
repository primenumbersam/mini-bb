import {
  formatRssSourcesText,
  parseRssSourcesText,
  type FeedItem,
  type ParsedFeed,
} from '../rss_parser';
import type { RssPayload, RssSource, Widget } from '../types';

export interface RssWidgetContext {
  widget: Widget<RssPayload>;
  headerActions: HTMLElement;
  body: HTMLElement;
  onUpdate: (payload: RssPayload) => Promise<void>;
}

function formatPubDate(raw: string): string {
  if (!raw) return '';
  const normalized =
    raw.includes(' ') && !raw.includes('T') ? `${raw.replace(' ', 'T')}+09:00` : raw;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return raw;
  return new Intl.DateTimeFormat('ko-KR', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function formatFetchedTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

export function renderRssWidget(ctx: RssWidgetContext): void {
  let payload: RssPayload = {
    title: ctx.widget.payload.title || 'RSS',
    sources: [...(ctx.widget.payload.sources ?? [])],
    activeSourceId: ctx.widget.payload.activeSourceId,
  };
  let activeSourceId =
    payload.sources.find((s) => s.id === payload.activeSourceId)?.id ??
    payload.sources[0]?.id ??
    '';
  let showEditForm = false;

  const refreshBtn = document.createElement('button');
  refreshBtn.className = 'btn-icon-text';
  refreshBtn.textContent = '새로고침';
  refreshBtn.title = '피드 새로고침';

  const editBtn = document.createElement('button');
  editBtn.className = 'btn-icon-text';
  editBtn.textContent = '편집';
  editBtn.title = 'RSS 제목 및 피드 URL 편집';

  ctx.headerActions.appendChild(refreshBtn);
  ctx.headerActions.appendChild(editBtn);

  const listEl = document.createElement('div');
  listEl.className = 'rss-list';

  const metaEl = document.createElement('div');
  metaEl.className = 'rss-meta';

  const renderFeedItems = (items: FeedItem[], fetchedAt?: string): void => {
    listEl.innerHTML = '';
    metaEl.textContent = fetchedAt
      ? `${items.length}건 · ${formatFetchedTime(fetchedAt)}`
      : `${items.length}건`;

    if (items.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'widget-placeholder';
      empty.textContent = '표시할 기사가 없다.';
      listEl.appendChild(empty);
      return;
    }

    for (const item of items) {
      const article = document.createElement('article');
      article.className = 'rss-item';

      const linkEl = document.createElement('a');
      linkEl.className = 'rss-item-link';
      if (item.link) {
        linkEl.href = item.link;
        linkEl.target = '_blank';
        linkEl.rel = 'noopener noreferrer';
      }

      const titleEl = document.createElement('div');
      titleEl.className = 'rss-item-title';
      titleEl.textContent = item.title;
      linkEl.appendChild(titleEl);

      if (item.summary) {
        const summaryEl = document.createElement('p');
        summaryEl.className = 'rss-item-summary';
        summaryEl.textContent = item.summary;
        linkEl.appendChild(summaryEl);
      }

      const infoParts: string[] = [];
      if (item.author) infoParts.push(item.author);
      const formattedDate = formatPubDate(item.pubDate);
      if (formattedDate) infoParts.push(formattedDate);

      if (infoParts.length > 0) {
        const infoEl = document.createElement('div');
        infoEl.className = 'rss-item-meta';
        infoEl.textContent = infoParts.join(' · ');
        linkEl.appendChild(infoEl);
      }

      article.appendChild(linkEl);
      listEl.appendChild(article);
    }
  };

  const loadFeed = async (source: RssSource | undefined, forceRefresh = false): Promise<void> => {
    if (!source) {
      metaEl.textContent = '0건';
      listEl.innerHTML = '';
      const empty = document.createElement('p');
      empty.className = 'widget-placeholder';
      empty.textContent = '상단 편집 버튼으로 RSS 피드 URL을 추가하세요.';
      listEl.appendChild(empty);
      return;
    }

    refreshBtn.disabled = true;
    listEl.innerHTML = '';
    const loading = document.createElement('p');
    loading.className = 'widget-placeholder';
    loading.textContent = '피드 불러오는 중...';
    listEl.appendChild(loading);

    try {
      const params = new URLSearchParams({
        url: source.url,
        title: source.label || payload.title,
      });
      if (forceRefresh) params.set('refresh', '1');

      const res = await fetch(`/api/rss?${params.toString()}`);
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || `HTTP ${res.status}`);
      }
      const data = (await res.json()) as ParsedFeed;
      renderFeedItems(data.items ?? [], data.fetchedAt);
    } catch (err) {
      metaEl.textContent = '오류';
      listEl.innerHTML = '';
      const errEl = document.createElement('p');
      errEl.className = 'widget-placeholder';
      errEl.textContent = `피드를 불러오지 못했다 (${err instanceof Error ? err.message : '알 수 없는 오류'})`;
      listEl.appendChild(errEl);
    } finally {
      refreshBtn.disabled = false;
    }
  };

  const renderBody = (): void => {
    ctx.body.innerHTML = '';

    if (showEditForm) {
      const form = document.createElement('form');
      form.className = 'rss-edit-form';

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'input-sm';
      titleInput.value = payload.title;
      titleInput.placeholder = '위젯 제목';
      titleInput.required = true;

      const textarea = document.createElement('textarea');
      textarea.className = 'link-bulk-textarea';
      textarea.rows = 5;
      textarea.placeholder = '라벨: https://example.com/rss.xml (한 줄에 하나씩)';
      textarea.value = formatRssSourcesText(payload.sources);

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
        showEditForm = false;
        renderBody();
      });

      actions.appendChild(saveBtn);
      actions.appendChild(cancelBtn);

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const nextTitle = titleInput.value.trim() || 'RSS';
        const nextSources = parseRssSourcesText(textarea.value, nextTitle);
        const nextActiveId =
          nextSources.find((s) => s.id === activeSourceId)?.id ?? nextSources[0]?.id ?? '';
        activeSourceId = nextActiveId;
        payload = {
          title: nextTitle,
          sources: nextSources,
          activeSourceId: nextActiveId || undefined,
        };
        showEditForm = false;
        void ctx.onUpdate(payload);
        renderBody();
      });

      form.appendChild(titleInput);
      form.appendChild(textarea);
      form.appendChild(actions);
      ctx.body.appendChild(form);
    }

    if (payload.sources.length > 1) {
      const tabsEl = document.createElement('div');
      tabsEl.className = 'rss-tabs';
      tabsEl.setAttribute('role', 'tablist');

      for (const source of payload.sources) {
        const tabBtn = document.createElement('button');
        tabBtn.type = 'button';
        tabBtn.role = 'tab';
        const isActive = source.id === activeSourceId;
        tabBtn.className = `rss-tab-btn ${isActive ? 'active' : ''}`;
        tabBtn.setAttribute('aria-selected', String(isActive));
        tabBtn.textContent = source.label;
        tabBtn.addEventListener('click', () => {
          if (activeSourceId === source.id) return;
          activeSourceId = source.id;
          payload = { ...payload, activeSourceId };
          void ctx.onUpdate(payload);
          tabsEl.querySelectorAll('.rss-tab-btn').forEach((btn, idx) => {
            const active = payload.sources[idx]?.id === activeSourceId;
            btn.className = `rss-tab-btn ${active ? 'active' : ''}`;
            btn.setAttribute('aria-selected', String(active));
          });
          void loadFeed(source, false);
        });
        tabsEl.appendChild(tabBtn);
      }

      ctx.body.appendChild(tabsEl);
    }

    ctx.body.appendChild(metaEl);
    ctx.body.appendChild(listEl);

    const activeSource =
      payload.sources.find((s) => s.id === activeSourceId) ?? payload.sources[0];
    void loadFeed(activeSource, false);
  };

  refreshBtn.addEventListener('click', () => {
    const activeSource =
      payload.sources.find((s) => s.id === activeSourceId) ?? payload.sources[0];
    void loadFeed(activeSource, true);
  });

  editBtn.addEventListener('click', () => {
    showEditForm = !showEditForm;
    renderBody();
  });

  renderBody();
}
