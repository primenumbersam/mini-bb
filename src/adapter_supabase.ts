import type { SupabaseClient } from '@supabase/supabase-js';
import type { BlobAdapter } from './adapter_blob';
import type { CreateWidgetInput, StorageAdapter } from './adapter_storage';
import type { Board, Widget, WidgetLayout, WidgetPayload, WorkspaceSnapshot } from './types';

function assertNoError(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

export class SupabaseStorageAdapter implements StorageAdapter {
  constructor(private readonly client: SupabaseClient) {}

  private async getCurrentUserId(): Promise<string> {
    const { data, error } = await this.client.auth.getUser();
    assertNoError(error);
    if (!data.user) throw new Error('로그인이 필요합니다.');
    return data.user.id;
  }

  async getBoards(): Promise<Board[]> {
    const { data, error } = await this.client
      .from('boards')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    assertNoError(error);
    return (data ?? []) as Board[];
  }

  async createBoard(title: string, isShared = true): Promise<Board> {
    const userId = await this.getCurrentUserId();
    const existing = await this.getBoards();
    const maxOrder = existing.reduce((max, b) => Math.max(max, b.sort_order), -1);

    const { data, error } = await this.client
      .from('boards')
      .insert({
        title: title.trim() || '새 보드',
        owner_id: userId,
        is_shared: isShared,
        sort_order: maxOrder + 1,
      })
      .select()
      .single();
    assertNoError(error);
    return data as Board;
  }

  async updateBoard(
    id: string,
    patch: Partial<Pick<Board, 'title' | 'is_shared' | 'sort_order'>>,
  ): Promise<Board> {
    const { data, error } = await this.client
      .from('boards')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    assertNoError(error);
    return data as Board;
  }

  async deleteBoard(id: string): Promise<void> {
    const { error } = await this.client.from('boards').delete().eq('id', id);
    assertNoError(error);
  }

  async cloneBoard(sourceBoardId: string, newTitle: string): Promise<Board> {
    const { data: sourceBoard, error: boardErr } = await this.client
      .from('boards')
      .select('*')
      .eq('id', sourceBoardId)
      .single();
    assertNoError(boardErr);
    if (!sourceBoard) throw new Error('Source board not found');

    const clonedBoard = await this.createBoard(
      newTitle.trim() || `${(sourceBoard as Board).title} (복제)`,
      (sourceBoard as Board).is_shared,
    );

    const sourceWidgets = await this.getWidgets(sourceBoardId);
    if (sourceWidgets.length > 0) {
      const rows = sourceWidgets.map((w) => ({
        board_id: clonedBoard.id,
        type: w.type,
        x: w.x,
        y: w.y,
        w: w.w,
        h: w.h,
        payload: w.payload,
      }));
      const { error: insertErr } = await this.client.from('widgets').insert(rows);
      assertNoError(insertErr);
    }

    return clonedBoard;
  }

  async getWidgets(boardId: string): Promise<Widget[]> {
    const { data, error } = await this.client
      .from('widgets')
      .select('*')
      .eq('board_id', boardId)
      .order('y', { ascending: true })
      .order('x', { ascending: true });
    assertNoError(error);
    return (data ?? []) as Widget[];
  }

  async createWidget(input: CreateWidgetInput): Promise<Widget> {
    const { data, error } = await this.client
      .from('widgets')
      .insert({
        board_id: input.board_id,
        type: input.type,
        x: input.x ?? 0,
        y: input.y ?? 0,
        w: input.w ?? 4,
        h: input.h ?? 4,
        payload: input.payload,
      })
      .select()
      .single();
    assertNoError(error);
    return data as Widget;
  }

  async updateWidgetPayload(id: string, payload: WidgetPayload): Promise<Widget> {
    const { data, error } = await this.client
      .from('widgets')
      .update({
        payload,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select()
      .single();
    assertNoError(error);
    return data as Widget;
  }

  async updateWidgetLayouts(layouts: WidgetLayout[]): Promise<void> {
    if (layouts.length === 0) return;
    const now = new Date().toISOString();
    const results = await Promise.all(
      layouts.map((l) =>
        this.client
          .from('widgets')
          .update({ x: l.x, y: l.y, w: l.w, h: l.h, updated_at: now })
          .eq('id', l.id),
      ),
    );
    for (const res of results) {
      assertNoError(res.error);
    }
  }

  async deleteWidget(id: string): Promise<void> {
    const { error } = await this.client.from('widgets').delete().eq('id', id);
    assertNoError(error);
  }

  async exportSnapshot(): Promise<WorkspaceSnapshot> {
    const boards = await this.getBoards();
    const { data: widgets, error } = await this.client.from('widgets').select('*');
    assertNoError(error);
    return {
      version: 1,
      exported_at: new Date().toISOString(),
      boards,
      widgets: (widgets ?? []) as Widget[],
    };
  }

  async importSnapshot(snapshot: WorkspaceSnapshot): Promise<void> {
    if (snapshot.version !== 1 || !Array.isArray(snapshot.boards) || !Array.isArray(snapshot.widgets)) {
      throw new Error('올바른 mini-bb 백업 파일이 아니다.');
    }

    const boardIdMap = new Map<string, string>();
    for (const b of snapshot.boards) {
      const created = await this.createBoard(b.title, b.is_shared);
      boardIdMap.set(b.id, created.id);
    }

    const widgetRows = snapshot.widgets
      .map((w) => {
        const mappedBoardId = boardIdMap.get(w.board_id);
        if (!mappedBoardId) return null;
        return {
          board_id: mappedBoardId,
          type: w.type,
          x: w.x,
          y: w.y,
          w: w.w,
          h: w.h,
          payload: w.payload,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null);

    if (widgetRows.length > 0) {
      const { error } = await this.client.from('widgets').insert(widgetRows);
      assertNoError(error);
    }
  }
}

export class SupabaseBlobAdapter implements BlobAdapter {
  private readonly bucket = 'bases';

  constructor(private readonly client: SupabaseClient) {}

  async saveBlob(path: string, file: Blob): Promise<void> {
    const { error } = await this.client.storage.from(this.bucket).upload(path, file, {
      upsert: true,
    });
    assertNoError(error);
  }

  async getBlobUrl(path: string): Promise<string | null> {
    const { data, error } = await this.client.storage
      .from(this.bucket)
      .createSignedUrl(path, 3600);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  }

  async deleteBlob(path: string): Promise<void> {
    const { error } = await this.client.storage.from(this.bucket).remove([path]);
    assertNoError(error);
  }
}
