import { GridStack, type GridStackNode } from 'gridstack';
import 'gridstack/dist/gridstack.min.css';
import type { Widget, WidgetLayout } from './types';

export interface GridManagerOptions {
  container: HTMLElement;
  onLayoutsChange: (layouts: WidgetLayout[]) => void;
}

export class GridManager {
  private grid: GridStack;
  private container: HTMLElement;
  private onLayoutsChange: (layouts: WidgetLayout[]) => void;
  private debounceTimer: number | null = null;
  private pendingChanges = new Map<string, WidgetLayout>();
  private suppressChange = false;

  constructor(options: GridManagerOptions) {
    this.container = options.container;
    this.onLayoutsChange = options.onLayoutsChange;

    this.grid = GridStack.init(
      {
        column: 12,
        columnOpts: {
          breakpointForWindow: true,
          breakpoints: [{ w: 768, c: 1 }],
        },
        cellHeight: 80,
        margin: 10,
        float: false,
        animate: true,
        handle: '.widget-header',
        resizable: {
          handles: 'e, se, s, sw, w',
        },
      },
      this.container,
    );

    this.bindEvents();
  }

  private setIframesPointerEvents(enabled: boolean): void {
    const iframes = this.container.querySelectorAll<HTMLIFrameElement>('iframe');
    iframes.forEach((frame) => {
      frame.style.pointerEvents = enabled ? '' : 'none';
    });
  }

  private bindEvents(): void {
    this.grid.on('dragstart resizestart', () => {
      this.setIframesPointerEvents(false);
    });

    this.grid.on('dragstop resizestop', () => {
      this.setIframesPointerEvents(true);
    });

    this.grid.on('change', (_event: Event, nodes: GridStackNode[]) => {
      if (this.suppressChange || !nodes || nodes.length === 0) return;

      for (const node of nodes) {
        if (!node.id) continue;
        this.pendingChanges.set(node.id, {
          id: node.id,
          x: node.x ?? 0,
          y: node.y ?? 0,
          w: node.w ?? 3,
          h: node.h ?? 3,
        });
      }

      if (this.debounceTimer !== null) {
        window.clearTimeout(this.debounceTimer);
      }

      this.debounceTimer = window.setTimeout(() => {
        const layouts = Array.from(this.pendingChanges.values());
        this.pendingChanges.clear();
        this.debounceTimer = null;
        if (layouts.length > 0) {
          this.onLayoutsChange(layouts);
        }
      }, 300);
    });
  }

  public loadWidgets(
    widgets: Widget[],
    createContent: (widget: Widget) => HTMLElement,
  ): void {
    this.suppressChange = true;
    this.grid.removeAll(true);

    for (const widget of widgets) {
      this.addWidgetElement(widget, createContent(widget));
    }

    this.suppressChange = false;
  }

  public addWidget(
    widget: Widget,
    contentEl: HTMLElement,
    autoPosition = false,
  ): void {
    this.suppressChange = !autoPosition;
    this.addWidgetElement(widget, contentEl, autoPosition);
    this.suppressChange = false;
  }

  private addWidgetElement(
    widget: Widget,
    contentEl: HTMLElement,
    autoPosition = false,
  ): void {
    const itemEl = document.createElement('div');
    itemEl.className = 'grid-stack-item';
    itemEl.setAttribute('gs-id', widget.id);
    if (autoPosition) {
      itemEl.setAttribute('gs-auto-position', 'true');
    } else {
      itemEl.setAttribute('gs-x', String(widget.x));
      itemEl.setAttribute('gs-y', String(widget.y));
    }
    itemEl.setAttribute('gs-w', String(widget.w));
    itemEl.setAttribute('gs-h', String(widget.h));
    itemEl.setAttribute('gs-min-w', '2');
    itemEl.setAttribute('gs-min-h', '2');

    const innerEl = document.createElement('div');
    innerEl.className = 'grid-stack-item-content widget-card';
    innerEl.appendChild(contentEl);
    itemEl.appendChild(innerEl);

    this.grid.addWidget(itemEl);
  }

  public removeWidget(widgetId: string): void {
    const el = this.container.querySelector<HTMLElement>(
      `.grid-stack-item[gs-id="${CSS.escape(widgetId)}"]`,
    );
    if (!el) return;
    this.suppressChange = true;
    this.grid.removeWidget(el, true);
    this.suppressChange = false;
  }

  public destroy(): void {
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
    }
    this.grid.destroy(false);
  }
}
