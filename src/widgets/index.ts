import type {
  BasesPayload,
  BookmarksPayload,
  IframesPayload,
  MarkdownPayload,
  RssPayload,
  VisualsPayload,
  Widget,
  WidgetPayload,
} from '../types';
import { renderBasesWidget } from './bases';
import { renderBookmarksWidget } from './bookmarks';
import { renderIframesWidget } from './iframes';
import { renderMarkdownWidget } from './markdown';
import { renderRssWidget } from './rss';
import { renderVisualsWidget } from './visuals';

export interface WidgetCallbacks {
  onUpdatePayload: (id: string, payload: WidgetPayload) => Promise<void>;
  onDuplicate: (widget: Widget) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function createWidgetCard(
  widget: Widget,
  callbacks: WidgetCallbacks,
): HTMLElement {
  let latestPayload: WidgetPayload = structuredClone(widget.payload);

  const wrapper = document.createElement('div');
  wrapper.className = 'widget-shell';

  const header = document.createElement('div');
  header.className = 'widget-header';

  const titleEl = document.createElement('span');
  titleEl.className = 'widget-title';
  titleEl.textContent =
    'title' in latestPayload && latestPayload.title
      ? latestPayload.title
      : widget.type;

  const actionsEl = document.createElement('div');
  actionsEl.className = 'widget-actions';

  const body = document.createElement('div');
  body.className = 'widget-body';

  const updateTitle = (nextTitle: string): void => {
    titleEl.textContent = nextTitle || widget.type;
  };

  const duplicateBtn = document.createElement('button');
  duplicateBtn.className = 'btn-icon-text';
  duplicateBtn.title = '위젯 복제';
  duplicateBtn.textContent = '복제';
  duplicateBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    void callbacks.onDuplicate({
      ...widget,
      payload: structuredClone(latestPayload),
    });
  });

  const deleteBtn = document.createElement('button');
  deleteBtn.className = 'btn-icon widget-delete-btn';
  deleteBtn.title = '위젯 삭제';
  deleteBtn.textContent = '×';
  deleteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    void callbacks.onDelete(widget.id);
  });

  if (widget.type === 'bookmarks') {
    renderBookmarksWidget({
      widget: widget as Widget<BookmarksPayload>,
      headerActions: actionsEl,
      body,
      onUpdate: async (nextPayload) => {
        latestPayload = nextPayload;
        updateTitle(nextPayload.title);
        await callbacks.onUpdatePayload(widget.id, nextPayload);
      },
    });
  } else if (widget.type === 'iframes') {
    renderIframesWidget({
      widget: widget as Widget<IframesPayload>,
      headerActions: actionsEl,
      body,
      onUpdate: async (nextPayload) => {
        latestPayload = nextPayload;
        updateTitle(nextPayload.title);
        await callbacks.onUpdatePayload(widget.id, nextPayload);
      },
    });
  } else if (widget.type === 'markdown') {
    renderMarkdownWidget({
      widget: widget as Widget<MarkdownPayload>,
      headerActions: actionsEl,
      body,
      onUpdate: async (nextPayload) => {
        latestPayload = nextPayload;
        updateTitle(nextPayload.title);
        await callbacks.onUpdatePayload(widget.id, nextPayload);
      },
    });
  } else if (widget.type === 'visuals') {
    renderVisualsWidget({
      widget: widget as Widget<VisualsPayload>,
      headerActions: actionsEl,
      body,
      onUpdate: async (nextPayload) => {
        latestPayload = nextPayload;
        updateTitle(nextPayload.title);
        await callbacks.onUpdatePayload(widget.id, nextPayload);
      },
    });
  } else if (widget.type === 'bases') {
    renderBasesWidget({
      widget: widget as Widget<BasesPayload>,
      headerActions: actionsEl,
      body,
      onUpdate: async (nextPayload) => {
        latestPayload = nextPayload;
        updateTitle(nextPayload.title);
        await callbacks.onUpdatePayload(widget.id, nextPayload);
      },
    });
  } else if (widget.type === 'rss') {
    renderRssWidget({
      widget: widget as Widget<RssPayload>,
      headerActions: actionsEl,
      body,
      onUpdate: async (nextPayload) => {
        latestPayload = nextPayload;
        updateTitle(nextPayload.title);
        await callbacks.onUpdatePayload(widget.id, nextPayload);
      },
    });
  } else {
    const notice = document.createElement('p');
    notice.className = 'widget-placeholder';
    notice.textContent = `${widget.type} 위젯은 Phase 3에서 지원된다.`;
    body.appendChild(notice);
  }

  actionsEl.appendChild(duplicateBtn);
  actionsEl.appendChild(deleteBtn);
  header.appendChild(titleEl);
  header.appendChild(actionsEl);

  wrapper.appendChild(header);
  wrapper.appendChild(body);
  return wrapper;
}
