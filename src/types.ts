export type WidgetType = 'bookmarks' | 'iframes' | 'markdown' | 'visuals' | 'bases' | 'rss';

export interface BookmarkItem {
  title: string;
  url: string;
  memo?: string;
}

export interface BookmarksPayload {
  title: string;
  items: BookmarkItem[];
}

export interface IframesPayload {
  title: string;
  mode: 'url' | 'embed';
  url?: string;
  embedCode?: string;
}

export interface MarkdownPayload {
  title: string;
  content: string;
}

export interface VisualsPayload {
  title: string;
  viewMode: 'table' | 'timeseries' | 'cross_section' | 'chart';
  library?: 'echarts' | 'lightweight-charts';
  crossSectionType?: 'hist_ecdf' | 'scatter' | 'bar';
  selectedSeries?: string;
  scatterXSeries?: string;
  scatterYSeries?: string;
  csv: string;
  xColumn?: string;
  yColumn?: string;
  groupColumn?: string;
}

export interface BaseItem {
  id: string;
  name: string;
  mimeType: string;
  storagePath: string;
  size?: number;
  memo?: string;
}

export interface BasesPayload {
  title: string;
  viewMode: 'table' | 'gallery';
  items: BaseItem[];
}

export interface RssSource {
  id: string;
  label: string;
  url: string;
}

export interface RssPayload {
  title: string;
  sources: RssSource[];
  activeSourceId?: string;
}

export type WidgetPayload =
  | BookmarksPayload
  | IframesPayload
  | MarkdownPayload
  | VisualsPayload
  | BasesPayload
  | RssPayload;

export interface WidgetLayout {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Widget<T extends WidgetPayload = WidgetPayload> {
  id: string;
  board_id: string;
  type: WidgetType;
  x: number;
  y: number;
  w: number;
  h: number;
  payload: T;
  updated_at: string;
}

export interface Board {
  id: string;
  title: string;
  owner_id?: string | null;
  is_shared: boolean;
  sort_order: number;
  created_at: string;
}

export interface WorkspaceSnapshot {
  version: 1;
  exported_at: string;
  boards: Board[];
  widgets: Widget[];
}
