import DOMPurify from 'dompurify';
import { marked } from 'marked';
import type { MarkdownPayload, Widget } from '../types';

export interface MarkdownWidgetContext {
  widget: Widget<MarkdownPayload>;
  headerActions: HTMLElement;
  body: HTMLElement;
  onUpdate: (payload: MarkdownPayload) => Promise<void>;
}

interface MathToken {
  placeholder: string;
  expr: string;
  displayMode: boolean;
}

function extractMathTokens(source: string): { text: string; tokens: MathToken[] } {
  const tokens: MathToken[] = [];
  let index = 0;

  // Preserve fenced code blocks so $ inside code snippets is not treated as math.
  const codeBlocks: string[] = [];
  let text = source.replace(/```[\s\S]*?```/g, (match) => {
    const key = `%%CODE_BLOCK_${codeBlocks.length}%%`;
    codeBlocks.push(match);
    return key;
  });

  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) => {
    const placeholder = `%%KATEX_TOKEN_${index++}%%`;
    tokens.push({ placeholder, expr: expr.trim(), displayMode: true });
    return placeholder;
  });

  text = text.replace(/\$([^\n$]+?)\$/g, (_m, expr: string) => {
    const placeholder = `%%KATEX_TOKEN_${index++}%%`;
    tokens.push({ placeholder, expr: expr.trim(), displayMode: false });
    return placeholder;
  });

  codeBlocks.forEach((block, i) => {
    text = text.replace(`%%CODE_BLOCK_${i}%%`, () => block);
  });

  return { text, tokens };
}

async function enhanceMarkdownContent(
  container: HTMLElement,
  tokens: MathToken[],
): Promise<void> {
  if (tokens.length > 0) {
    const [katexModule] = await Promise.all([
      import('katex'),
      import('katex/dist/katex.min.css'),
    ]);
    const katex = katexModule.default;
    let html = container.innerHTML;
    for (const token of tokens) {
      const rendered = katex.renderToString(token.expr, {
        displayMode: token.displayMode,
        throwOnError: false,
      });
      html = html.replace(token.placeholder, () => rendered);
    }
    container.innerHTML = html;
  }

  const mermaidCodeNodes = container.querySelectorAll<HTMLElement>(
    'pre > code.language-mermaid',
  );
  if (mermaidCodeNodes.length > 0) {
    const mermaidModule = await import('mermaid');
    const mermaid = mermaidModule.default;
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

    mermaid.initialize({
      startOnLoad: false,
      theme: isDark ? 'dark' : 'neutral',
      securityLevel: 'strict',
    });

    const diagramDivs: HTMLElement[] = [];
    mermaidCodeNodes.forEach((codeEl) => {
      const pre = codeEl.parentElement;
      if (!pre) return;
      const div = document.createElement('div');
      div.className = 'mermaid';
      div.textContent = codeEl.textContent ?? '';
      pre.replaceWith(div);
      diagramDivs.push(div);
    });

    if (diagramDivs.length > 0) {
      await mermaid.run({ nodes: diagramDivs });
    }
  }

  const codeNodes = container.querySelectorAll<HTMLElement>(
    'pre > code:not(.language-mermaid)',
  );
  if (codeNodes.length > 0) {
    const hljsModule = await import('highlight.js');
    const hljs = hljsModule.default;

    codeNodes.forEach((codeEl) => {
      const langMatch = codeEl.className.match(/language-(\S+)/);
      const lang = langMatch?.[1]?.toLowerCase();
      if (lang === 'text' || lang === 'txt') {
        codeEl.classList.remove(`language-${langMatch?.[1]}`);
        codeEl.classList.add('language-plaintext');
      }

      if (!lang || lang === 'text' || lang === 'txt' || hljs.getLanguage(lang)) {
        hljs.highlightElement(codeEl);
      } else {
        codeEl.classList.add('hljs');
      }

      const pre = codeEl.parentElement;
      if (!pre || pre.querySelector('.code-copy-btn')) return;

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'code-copy-btn';
      copyBtn.textContent = '복사';
      copyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void navigator.clipboard.writeText(codeEl.textContent ?? '').then(() => {
          copyBtn.textContent = '복사됨';
          window.setTimeout(() => {
            copyBtn.textContent = '복사';
          }, 1500);
        });
      });
      pre.appendChild(copyBtn);
    });
  }
}

export function renderMarkdownWidget(ctx: MarkdownWidgetContext): void {
  let payload: MarkdownPayload = { ...ctx.widget.payload };
  let isEditing = false;

  const editBtn = document.createElement('button');
  editBtn.className = 'btn-icon-text';
  editBtn.textContent = '편집';
  editBtn.title = '마크다운 편집';
  ctx.headerActions.appendChild(editBtn);

  const renderBody = (): void => {
    ctx.body.innerHTML = '';
    editBtn.textContent = isEditing ? '보기' : '편집';

    if (!isEditing) {
      const view = document.createElement('div');
      view.className = 'markdown-view';
      view.title = '더블클릭하여 편집';

      const { text, tokens } = extractMathTokens(payload.content || '');
      const rawHtml = marked.parse(text, { async: false }) as string;
      view.innerHTML = DOMPurify.sanitize(rawHtml);

      view.addEventListener('dblclick', () => {
        isEditing = true;
        renderBody();
      });

      ctx.body.appendChild(view);
      void enhanceMarkdownContent(view, tokens);
      return;
    }

    const editorWrap = document.createElement('div');
    editorWrap.className = 'markdown-editor';

    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.className = 'input-sm';
    titleInput.placeholder = '메모 제목';
    titleInput.value = payload.title ?? '';

    const textarea = document.createElement('textarea');
    textarea.className = 'markdown-textarea';
    textarea.value = payload.content ?? '';
    textarea.placeholder = '마크다운, $수식$, ```mermaid 코드 블록을 입력하세요...';

    const actions = document.createElement('div');
    actions.className = 'markdown-actions';

    const saveBtn = document.createElement('button');
    saveBtn.className = 'btn btn-primary btn-sm';
    saveBtn.textContent = '저장';

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'btn btn-ghost btn-sm';
    cancelBtn.textContent = '취소';

    saveBtn.addEventListener('click', () => {
      payload = {
        title: titleInput.value.trim() || '메모',
        content: textarea.value,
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
    editorWrap.appendChild(titleInput);
    editorWrap.appendChild(textarea);
    editorWrap.appendChild(actions);
    ctx.body.appendChild(editorWrap);
  };

  editBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    isEditing = !isEditing;
    renderBody();
  });

  renderBody();
}
