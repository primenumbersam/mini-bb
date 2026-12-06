import type { IframesPayload, Widget } from '../types';
import { normalizeUrl } from './bookmarks';

export interface IframesWidgetContext {
  widget: Widget<IframesPayload>;
  headerActions: HTMLElement;
  body: HTMLElement;
  onUpdate: (payload: IframesPayload) => Promise<void>;
}

function wrapEmbedHtml(embedCode: string): string {
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        overflow: auto;
        background: transparent;
      }
      iframe {
        max-width: 100%;
        border: 0;
      }
    </style>
  </head>
  <body>${embedCode}</body>
</html>`;
}

export function renderIframesWidget(ctx: IframesWidgetContext): void {
  let payload: IframesPayload = { ...ctx.widget.payload };
  let isEditing = false;

  const editBtn = document.createElement('button');
  editBtn.className = 'btn-icon-text';
  editBtn.textContent = '편집';
  editBtn.title = 'URL 또는 임베드 코드 수정';

  const openLink = document.createElement('a');
  openLink.className = 'btn-icon-text';
  openLink.target = '_blank';
  openLink.rel = 'noopener noreferrer';
  openLink.textContent = '↗';
  openLink.title = '새 탭에서 열기';
  openLink.addEventListener('click', (e) => e.stopPropagation());

  ctx.headerActions.appendChild(editBtn);
  ctx.headerActions.appendChild(openLink);

  const renderBody = (): void => {
    ctx.body.innerHTML = '';
    editBtn.textContent = isEditing ? '보기' : '편집';

    if (payload.mode === 'url' && payload.url) {
      openLink.href = normalizeUrl(payload.url);
      openLink.style.display = '';
    } else {
      openLink.style.display = 'none';
    }

    if (isEditing) {
      const form = document.createElement('div');
      form.className = 'iframe-editor';

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'input-sm';
      titleInput.placeholder = '위젯 제목';
      titleInput.value = payload.title ?? '';

      const modeSelect = document.createElement('select');
      modeSelect.className = 'input-sm';
      modeSelect.innerHTML = `
        <option value="url">URL 임베드</option>
        <option value="embed">HTML / 위젯 코드 (TradingView, Investing.com 등)</option>
      `;
      modeSelect.value = payload.mode;

      const urlInput = document.createElement('input');
      urlInput.type = 'text';
      urlInput.className = 'input-sm';
      urlInput.placeholder = 'https://example.com';
      urlInput.value = payload.url ?? '';

      const codeTextarea = document.createElement('textarea');
      codeTextarea.className = 'markdown-textarea';
      codeTextarea.placeholder = '<iframe> 또는 <script> 위젯 코드를 붙여넣으세요.';
      codeTextarea.value = payload.embedCode ?? '';

      const syncFieldVisibility = (): void => {
        const isUrl = modeSelect.value === 'url';
        urlInput.style.display = isUrl ? '' : 'none';
        codeTextarea.style.display = isUrl ? 'none' : '';
      };
      modeSelect.addEventListener('change', syncFieldVisibility);
      syncFieldVisibility();

      const actions = document.createElement('div');
      actions.className = 'markdown-actions';

      const saveBtn = document.createElement('button');
      saveBtn.className = 'btn btn-primary btn-sm';
      saveBtn.textContent = '저장';

      const cancelBtn = document.createElement('button');
      cancelBtn.className = 'btn btn-ghost btn-sm';
      cancelBtn.textContent = '취소';

      saveBtn.addEventListener('click', () => {
        const nextMode = modeSelect.value === 'embed' ? 'embed' : 'url';
        payload = {
          title: titleInput.value.trim() || 'iFrames 위젯',
          mode: nextMode,
          url: nextMode === 'url' ? normalizeUrl(urlInput.value) : payload.url,
          embedCode: nextMode === 'embed' ? codeTextarea.value : payload.embedCode,
        };
        isEditing = false;
        renderBody();
        void ctx.onUpdate(payload);
      });

      cancelBtn.addEventListener('click', () => {
        isEditing = false;
        renderBody();
      });

      actions.appendChild(saveBtn);
      actions.appendChild(cancelBtn);
      form.appendChild(titleInput);
      form.appendChild(modeSelect);
      form.appendChild(urlInput);
      form.appendChild(codeTextarea);
      form.appendChild(actions);
      ctx.body.appendChild(form);
      return;
    }

    const frameWrap = document.createElement('div');
    frameWrap.className = 'url-iframe-wrap';

    const iframe = document.createElement('iframe');
    iframe.className = 'url-iframe';
    iframe.loading = 'lazy';
    iframe.sandbox =
      'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox';

    if (payload.mode === 'embed') {
      iframe.srcdoc = wrapEmbedHtml(payload.embedCode ?? '');
    } else {
      const safeUrl = normalizeUrl(payload.url ?? '');
      if (!safeUrl) {
        const empty = document.createElement('p');
        empty.className = 'widget-placeholder';
        empty.textContent = 'URL이나 임베드 코드가 없다. "편집"을 눌러 입력하세요.';
        ctx.body.appendChild(empty);
        return;
      }
      iframe.src = safeUrl;
      iframe.referrerPolicy = 'no-referrer';
    }

    frameWrap.appendChild(iframe);
    ctx.body.appendChild(frameWrap);
  };

  editBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    isEditing = !isEditing;
    renderBody();
  });

  renderBody();
}
