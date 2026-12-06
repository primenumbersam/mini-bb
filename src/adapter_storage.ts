import type {
  Board,
  Widget,
  WidgetLayout,
  WidgetPayload,
  WidgetType,
  WorkspaceSnapshot,
} from './types';

export interface CreateWidgetInput {
  board_id: string;
  type: WidgetType;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  payload: WidgetPayload;
}

export interface StorageAdapter {
  getBoards(): Promise<Board[]>;
  createBoard(title: string, isShared?: boolean): Promise<Board>;
  updateBoard(id: string, patch: Partial<Pick<Board, 'title' | 'is_shared' | 'sort_order'>>): Promise<Board>;
  deleteBoard(id: string): Promise<void>;
  cloneBoard(sourceBoardId: string, newTitle: string): Promise<Board>;

  getWidgets(boardId: string): Promise<Widget[]>;
  createWidget(input: CreateWidgetInput): Promise<Widget>;
  updateWidgetPayload(id: string, payload: WidgetPayload): Promise<Widget>;
  updateWidgetLayouts(layouts: WidgetLayout[]): Promise<void>;
  deleteWidget(id: string): Promise<void>;

  exportSnapshot(): Promise<WorkspaceSnapshot>;
  importSnapshot(snapshot: WorkspaceSnapshot): Promise<void>;
}
