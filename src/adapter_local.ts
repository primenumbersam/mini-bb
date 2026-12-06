import type {
  Board,
  Widget,
  WidgetLayout,
  WidgetPayload,
  WorkspaceSnapshot,
} from './types';
import type { CreateWidgetInput, StorageAdapter } from './adapter_storage';

const STORAGE_KEY = 'mini_bb_local_v1';

interface LocalStoreData {
  boards: Board[];
  widgets: Widget[];
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function createSeedData(): LocalStoreData {
  const now = new Date().toISOString();
  const sharedBoardId = createId();
  const privateBoardId = createId();

  const boards: Board[] = [
    {
      id: sharedBoardId,
      title: '공용 보드',
      owner_id: 'local-user',
      is_shared: true,
      sort_order: 0,
      created_at: now,
    },
    {
      id: privateBoardId,
      title: '내 개인 보드',
      owner_id: 'local-user',
      is_shared: false,
      sort_order: 1,
      created_at: now,
    },
  ];

  const widgets: Widget[] = [];

  return { boards, widgets };
}

export class LocalStorageAdapter implements StorageAdapter {
  private load(): LocalStoreData {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createSeedData();
      this.save(seed);
      return seed;
    }
    try {
      const parsed = JSON.parse(raw) as LocalStoreData;
      if (!Array.isArray(parsed.boards) || !Array.isArray(parsed.widgets)) {
        throw new Error('Invalid local store format');
      }
      return parsed;
    } catch {
      const seed = createSeedData();
      this.save(seed);
      return seed;
    }
  }

  private save(data: LocalStoreData): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  async getBoards(): Promise<Board[]> {
    const { boards } = this.load();
    return [...boards].sort((a, b) => a.sort_order - b.sort_order);
  }

  async createBoard(title: string, isShared = true): Promise<Board> {
    const data = this.load();
    const maxOrder = data.boards.reduce((max, b) => Math.max(max, b.sort_order), -1);
    const board: Board = {
      id: createId(),
      title: title.trim() || '새 보드',
      owner_id: 'local-user',
      is_shared: isShared,
      sort_order: maxOrder + 1,
      created_at: new Date().toISOString(),
    };
    data.boards.push(board);
    this.save(data);
    return board;
  }

  async updateBoard(
    id: string,
    patch: Partial<Pick<Board, 'title' | 'is_shared' | 'sort_order'>>,
  ): Promise<Board> {
    const data = this.load();
    const idx = data.boards.findIndex((b) => b.id === id);
    if (idx === -1) throw new Error('Board not found');
    data.boards[idx] = { ...data.boards[idx], ...patch };
    this.save(data);
    return data.boards[idx];
  }

  async deleteBoard(id: string): Promise<void> {
    const data = this.load();
    data.boards = data.boards.filter((b) => b.id !== id);
    data.widgets = data.widgets.filter((w) => w.board_id !== id);
    this.save(data);
  }

  async cloneBoard(sourceBoardId: string, newTitle: string): Promise<Board> {
    const data = this.load();
    const source = data.boards.find((b) => b.id === sourceBoardId);
    if (!source) throw new Error('Source board not found');

    const now = new Date().toISOString();
    const maxOrder = data.boards.reduce((max, b) => Math.max(max, b.sort_order), -1);
    const clonedBoard: Board = {
      id: createId(),
      title: newTitle.trim() || `${source.title} (복제)`,
      owner_id: source.owner_id ?? 'local-user',
      is_shared: source.is_shared,
      sort_order: maxOrder + 1,
      created_at: now,
    };

    const sourceWidgets = data.widgets.filter((w) => w.board_id === sourceBoardId);
    const clonedWidgets: Widget[] = sourceWidgets.map((w) => ({
      ...w,
      id: createId(),
      board_id: clonedBoard.id,
      payload: structuredClone(w.payload),
      updated_at: now,
    }));

    data.boards.push(clonedBoard);
    data.widgets.push(...clonedWidgets);
    this.save(data);
    return clonedBoard;
  }

  async getWidgets(boardId: string): Promise<Widget[]> {
    const { widgets } = this.load();
    return widgets.filter((w) => w.board_id === boardId);
  }

  async createWidget(input: CreateWidgetInput): Promise<Widget> {
    const data = this.load();
    const widget: Widget = {
      id: createId(),
      board_id: input.board_id,
      type: input.type,
      x: input.x ?? 0,
      y: input.y ?? 0,
      w: input.w ?? 4,
      h: input.h ?? 4,
      payload: input.payload,
      updated_at: new Date().toISOString(),
    };
    data.widgets.push(widget);
    this.save(data);
    return widget;
  }

  async updateWidgetPayload(id: string, payload: WidgetPayload): Promise<Widget> {
    const data = this.load();
    const idx = data.widgets.findIndex((w) => w.id === id);
    if (idx === -1) throw new Error('Widget not found');
    data.widgets[idx] = {
      ...data.widgets[idx],
      payload,
      updated_at: new Date().toISOString(),
    };
    this.save(data);
    return data.widgets[idx];
  }

  async updateWidgetLayouts(layouts: WidgetLayout[]): Promise<void> {
    if (layouts.length === 0) return;
    const data = this.load();
    const now = new Date().toISOString();
    const map = new Map(layouts.map((l) => [l.id, l]));

    data.widgets = data.widgets.map((w) => {
      const next = map.get(w.id);
      if (!next) return w;
      return {
        ...w,
        x: next.x,
        y: next.y,
        w: next.w,
        h: next.h,
        updated_at: now,
      };
    });
    this.save(data);
  }

  async deleteWidget(id: string): Promise<void> {
    const data = this.load();
    data.widgets = data.widgets.filter((w) => w.id !== id);
    this.save(data);
  }

  async exportSnapshot(): Promise<WorkspaceSnapshot> {
    const data = this.load();
    return {
      version: 1,
      exported_at: new Date().toISOString(),
      boards: data.boards,
      widgets: data.widgets,
    };
  }

  async importSnapshot(snapshot: WorkspaceSnapshot): Promise<void> {
    if (snapshot.version !== 1 || !Array.isArray(snapshot.boards) || !Array.isArray(snapshot.widgets)) {
      throw new Error('올바른 mini-bb 백업 파일 형식이 아니다.');
    }
    this.save({
      boards: snapshot.boards,
      widgets: snapshot.widgets,
    });
  }
}
