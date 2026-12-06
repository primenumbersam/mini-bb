import type { VisualsPayload, Widget } from '../types';
import { FRED_SAMPLE_CSV } from '../sample_fred';

export interface VisualsWidgetContext {
  widget: Widget<VisualsPayload>;
  headerActions: HTMLElement;
  body: HTMLElement;
  onUpdate: (payload: VisualsPayload) => Promise<void>;
}

const SERIES_COLORS = ['#d97706', '#0d9488', '#e11d48', '#2563eb', '#7c3aed'];

interface ParsedCsv {
  fields: string[];
  rows: Record<string, string>[];
}

async function parseCsvText(csvText: string): Promise<ParsedCsv> {
  const Papa = (await import('papaparse')).default;
  const result = Papa.parse<Record<string, string>>(csvText.trim(), {
    header: true,
    skipEmptyLines: true,
  });
  const fields = result.meta.fields ?? [];
  return { fields, rows: result.data };
}

function isBinaryIndicator(values: number[]): boolean {
  return values.length > 0 && values.every((v) => v === 0 || v === 1);
}

function normalizeViewMode(mode: VisualsPayload['viewMode']): 'table' | 'timeseries' | 'cross_section' {
  if (mode === 'table' || mode === 'cross_section') return mode;
  return 'timeseries';
}

function groupRowsBySeries(
  parsed: ParsedCsv,
  xCol: string,
  yCol: string,
  groupCol?: string,
): Map<string, { time: string; value: number }[]> {
  const grouped = new Map<string, { time: string; value: number }[]>();
  for (const row of parsed.rows) {
    const time = row[xCol]?.trim() ?? '';
    const num = Number(row[yCol]);
    if (Number.isNaN(num)) continue;
    const key = groupCol ? row[groupCol]?.trim() || 'Series' : yCol;
    const list = grouped.get(key) ?? [];
    list.push({ time, value: num });
    grouped.set(key, list);
  }
  return grouped;
}

export function renderVisualsWidget(ctx: VisualsWidgetContext): void {
  let payload: VisualsPayload = {
    ...ctx.widget.payload,
    viewMode: normalizeViewMode(ctx.widget.payload.viewMode),
  };
  let isEditing = false;
  let cleanupActiveView: (() => void) | null = null;

  const modeGroup = document.createElement('div');
  modeGroup.className = 'visuals-mode-group';

  const btnTable = document.createElement('button');
  btnTable.className = 'btn-icon-text';
  btnTable.textContent = 'Table';
  btnTable.title = 'Tabulator 테이블 뷰';

  const btnTs = document.createElement('button');
  btnTs.className = 'btn-icon-text';
  btnTs.textContent = 'TS';
  btnTs.title = 'Time-Series (Lightweight Charts)';

  const btnCross = document.createElement('button');
  btnCross.className = 'btn-icon-text';
  btnCross.textContent = 'Cross';
  btnCross.title = 'Cross-Section (ECharts)';

  modeGroup.appendChild(btnTable);
  modeGroup.appendChild(btnTs);
  modeGroup.appendChild(btnCross);

  const editBtn = document.createElement('button');
  editBtn.className = 'btn-icon-text';
  editBtn.textContent = '데이터';
  editBtn.title = 'CSV 데이터 및 컬럼 설정';

  ctx.headerActions.appendChild(modeGroup);
  ctx.headerActions.appendChild(editBtn);

  const destroyActiveView = (): void => {
    if (cleanupActiveView) {
      cleanupActiveView();
      cleanupActiveView = null;
    }
  };

  const updateModeButtons = (): void => {
    const mode = normalizeViewMode(payload.viewMode);
    btnTable.classList.toggle('active', mode === 'table' && !isEditing);
    btnTs.classList.toggle('active', mode === 'timeseries' && !isEditing);
    btnCross.classList.toggle('active', mode === 'cross_section' && !isEditing);
  };

  const renderBody = async (): Promise<void> => {
    destroyActiveView();
    ctx.body.innerHTML = '';
    updateModeButtons();
    editBtn.textContent = isEditing ? '보기' : '데이터';

    if (isEditing) {
      const form = document.createElement('div');
      form.className = 'visuals-editor';

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'input-sm';
      titleInput.placeholder = '위젯 제목';
      titleInput.value = payload.title ?? '';

      const colRow = document.createElement('div');
      colRow.className = 'visuals-col-row';

      const xInput = document.createElement('input');
      xInput.type = 'text';
      xInput.className = 'input-sm';
      xInput.placeholder = 'X축 (date)';
      xInput.value = payload.xColumn ?? 'date';

      const groupInput = document.createElement('input');
      groupInput.type = 'text';
      groupInput.className = 'input-sm';
      groupInput.placeholder = '그룹 (series, 선택)';
      groupInput.value = payload.groupColumn ?? 'series';

      const yInput = document.createElement('input');
      yInput.type = 'text';
      yInput.className = 'input-sm';
      yInput.placeholder = 'Y축 (value)';
      yInput.value = payload.yColumn ?? 'value';

      colRow.appendChild(xInput);
      colRow.appendChild(groupInput);
      colRow.appendChild(yInput);

      const csvTextarea = document.createElement('textarea');
      csvTextarea.className = 'markdown-textarea';
      csvTextarea.placeholder = 'Tidy long-format CSV (예: date,series,value)';
      csvTextarea.value = payload.csv ?? '';

      const actions = document.createElement('div');
      actions.className = 'markdown-actions';

      const sampleBtn = document.createElement('button');
      sampleBtn.type = 'button';
      sampleBtn.className = 'btn btn-ghost btn-sm';
      sampleBtn.textContent = 'FRED 샘플';
      sampleBtn.addEventListener('click', () => {
        csvTextarea.value = FRED_SAMPLE_CSV;
        xInput.value = 'date';
        groupInput.value = 'series';
        yInput.value = 'value';
        if (!titleInput.value.trim()) {
          titleInput.value = 'FRED Macro (USREC, CPI YoY, UNRATE)';
        }
      });

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn btn-primary btn-sm';
      saveBtn.textContent = '적용';
      saveBtn.addEventListener('click', () => {
        payload = {
          ...payload,
          title: titleInput.value.trim() || 'Visuals',
          xColumn: xInput.value.trim() || 'date',
          yColumn: yInput.value.trim() || 'value',
          groupColumn: groupInput.value.trim() || undefined,
          csv: csvTextarea.value,
        };
        isEditing = false;
        void renderBody();
        void ctx.onUpdate(payload);
      });

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-ghost btn-sm';
      cancelBtn.textContent = '취소';
      cancelBtn.addEventListener('click', () => {
        isEditing = false;
        void renderBody();
      });

      actions.appendChild(saveBtn);
      actions.appendChild(sampleBtn);
      actions.appendChild(cancelBtn);

      form.appendChild(titleInput);
      form.appendChild(colRow);
      form.appendChild(csvTextarea);
      form.appendChild(actions);
      ctx.body.appendChild(form);
      return;
    }

    if (!payload.csv?.trim()) {
      const empty = document.createElement('p');
      empty.className = 'widget-placeholder';
      empty.textContent = 'CSV 데이터가 없다. 우측 상단 "데이터"를 눌러 입력하세요.';
      ctx.body.appendChild(empty);
      return;
    }

    const parsed = await parseCsvText(payload.csv);
    if (parsed.fields.length === 0 || parsed.rows.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'widget-placeholder';
      empty.textContent = '파싱할 수 있는 CSV 행이 없다.';
      ctx.body.appendChild(empty);
      return;
    }

    const mode = normalizeViewMode(payload.viewMode);
    if (mode === 'table') {
      await renderTableView(ctx.body, parsed, (cleanup) => {
        cleanupActiveView = cleanup;
      });
    } else if (mode === 'timeseries') {
      await renderTimeSeriesView(ctx.body, parsed, payload, (cleanup) => {
        cleanupActiveView = cleanup;
      });
    } else {
      await renderCrossSectionView(
        ctx.body,
        parsed,
        payload,
        (patch) => {
          payload = { ...payload, ...patch };
          void ctx.onUpdate(payload);
        },
        (cleanup) => {
          cleanupActiveView = cleanup;
        },
      );
    }
  };

  const switchMode = (nextMode: 'table' | 'timeseries' | 'cross_section'): void => {
    payload = { ...payload, viewMode: nextMode };
    isEditing = false;
    void renderBody();
    void ctx.onUpdate(payload);
  };

  btnTable.addEventListener('click', (e) => {
    e.stopPropagation();
    switchMode('table');
  });
  btnTs.addEventListener('click', (e) => {
    e.stopPropagation();
    switchMode('timeseries');
  });
  btnCross.addEventListener('click', (e) => {
    e.stopPropagation();
    switchMode('cross_section');
  });

  editBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    isEditing = !isEditing;
    void renderBody();
  });

  void renderBody();
}

async function renderTableView(
  container: HTMLElement,
  parsed: ParsedCsv,
  setCleanup: (fn: () => void) => void,
): Promise<void> {
  const [{ TabulatorFull }] = await Promise.all([
    import('tabulator-tables'),
    import('tabulator-tables/dist/css/tabulator.min.css'),
  ]);

  const tableEl = document.createElement('div');
  tableEl.className = 'visuals-table-container';
  container.appendChild(tableEl);

  const columns = parsed.fields.map((field) => ({
    title: field,
    field,
    headerFilter: 'input' as const,
  }));

  const table = new TabulatorFull(tableEl, {
    data: parsed.rows,
    columns,
    layout: 'fitColumns',
    height: '100%',
  });

  const observer = new ResizeObserver(() => {
    table.redraw();
  });
  observer.observe(container);

  setCleanup(() => {
    observer.disconnect();
    table.destroy();
  });
}

async function renderTimeSeriesView(
  container: HTMLElement,
  parsed: ParsedCsv,
  payload: VisualsPayload,
  setCleanup: (fn: () => void) => void,
): Promise<void> {
  const { createChart, LineSeries, HistogramSeries } = await import('lightweight-charts');

  const xCol = payload.xColumn && parsed.fields.includes(payload.xColumn)
    ? payload.xColumn
    : parsed.fields[0];
  const yCol = payload.yColumn && parsed.fields.includes(payload.yColumn)
    ? payload.yColumn
    : parsed.fields[parsed.fields.length - 1];
  const groupCol = payload.groupColumn && parsed.fields.includes(payload.groupColumn)
    ? payload.groupColumn
    : undefined;

  const grouped = groupRowsBySeries(parsed, xCol, yCol, groupCol);

  const wrap = document.createElement('div');
  wrap.className = 'visuals-chart-wrap';

  const legend = document.createElement('div');
  legend.className = 'visuals-legend';

  const chartEl = document.createElement('div');
  chartEl.className = 'visuals-chart-container';

  wrap.appendChild(legend);
  wrap.appendChild(chartEl);
  container.appendChild(wrap);

  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const chart = createChart(chartEl, {
    width: Math.max(chartEl.clientWidth, 200),
    height: Math.max(chartEl.clientHeight, 180),
    layout: {
      background: { color: 'transparent' },
      textColor: isDark ? '#a8a29e' : '#57534e',
      attributionLogo: false,
    },
    grid: {
      vertLines: { color: isDark ? '#262626' : '#f5f5f4' },
      horzLines: { color: isDark ? '#262626' : '#f5f5f4' },
    },
    rightPriceScale: {
      borderColor: isDark ? '#404040' : '#e7e5e4',
    },
    timeScale: {
      borderColor: isDark ? '#404040' : '#e7e5e4',
    },
  });

  let colorIdx = 0;
  for (const [seriesName, points] of grouped.entries()) {
    const validPoints = points.filter((p) => p.time.length > 0);
    validPoints.sort((a, b) => a.time.localeCompare(b.time));
    const values = validPoints.map((p) => p.value);
    const isRecessionBar =
      seriesName.toUpperCase() === 'USREC' || (grouped.size > 1 && isBinaryIndicator(values));

    const item = document.createElement('span');
    item.className = 'visuals-legend-item';

    const swatch = document.createElement('span');
    swatch.className = 'visuals-legend-swatch';

    if (isRecessionBar) {
      const barColor = isDark ? 'rgba(168, 162, 158, 0.25)' : 'rgba(120, 113, 108, 0.22)';
      swatch.style.background = isDark ? '#78716c' : '#a8a29e';
      const histSeries = chart.addSeries(HistogramSeries, {
        color: barColor,
        priceScaleId: 'indicator',
        priceFormat: { type: 'volume' },
      });
      chart.priceScale('indicator').applyOptions({
        scaleMargins: { top: 0, bottom: 0 },
        visible: false,
      });
      histSeries.setData(validPoints);
    } else {
      const color = SERIES_COLORS[colorIdx % SERIES_COLORS.length];
      colorIdx++;
      swatch.style.background = color;
      const lineSeries = chart.addSeries(LineSeries, {
        color,
        lineWidth: 2,
        title: seriesName,
      });
      lineSeries.setData(validPoints);
    }

    const label = document.createElement('span');
    label.textContent = seriesName;
    item.appendChild(swatch);
    item.appendChild(label);
    legend.appendChild(item);
  }

  chart.timeScale().fitContent();

  const observer = new ResizeObserver(() => {
    if (chartEl.clientWidth > 0 && chartEl.clientHeight > 0) {
      chart.applyOptions({
        width: chartEl.clientWidth,
        height: chartEl.clientHeight,
      });
      chart.timeScale().fitContent();
    }
  });
  observer.observe(chartEl);

  setCleanup(() => {
    observer.disconnect();
    chart.remove();
  });
}

function buildHistogramAndEcdf(rawValues: number[]) {
  const sorted = [...rawValues].sort((a, b) => a - b);
  const n = sorted.length;
  const minVal = sorted[0];
  const maxVal = sorted[n - 1];
  const binCount = Math.min(16, Math.max(6, Math.ceil(Math.log2(n) + 1)));
  const span = maxVal - minVal || 1;
  const step = span / binCount;

  const labels: string[] = [];
  const counts: number[] = new Array<number>(binCount).fill(0);
  const ecdf: number[] = [];

  for (let i = 0; i < binCount; i++) {
    const start = minVal + i * step;
    const end = start + step;
    labels.push(`${start.toFixed(1)}–${end.toFixed(1)}`);
  }

  for (const val of sorted) {
    const idx = Math.min(binCount - 1, Math.floor((val - minVal) / step));
    counts[idx]++;
  }

  let cumulative = 0;
  for (let i = 0; i < binCount; i++) {
    cumulative += counts[i];
    ecdf.push(Number(((cumulative / n) * 100).toFixed(1)));
  }

  return { labels, counts, ecdf, n };
}

function computeLinearStats(points: [number, number][]) {
  const n = points.length;
  if (n < 2) return null;

  let sumX = 0;
  let sumY = 0;
  for (const [x, y] of points) {
    sumX += x;
    sumY += y;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let num = 0;
  let denX = 0;
  let denY = 0;
  for (const [x, y] of points) {
    const dx = x - meanX;
    const dy = y - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  if (denX === 0 || denY === 0) return null;

  const slope = num / denX;
  const intercept = meanY - slope * meanX;
  const r = num / Math.sqrt(denX * denY);
  const xs = points.map((p) => p[0]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);

  return {
    r,
    line: [
      [minX, slope * minX + intercept],
      [maxX, slope * maxX + intercept],
    ] as [number, number][],
  };
}

async function renderCrossSectionView(
  container: HTMLElement,
  parsed: ParsedCsv,
  payload: VisualsPayload,
  onPatchPayload: (patch: Partial<VisualsPayload>) => void,
  setCleanup: (fn: () => void) => void,
): Promise<void> {
  const echarts = await import('echarts');

  const xCol = payload.xColumn && parsed.fields.includes(payload.xColumn)
    ? payload.xColumn
    : parsed.fields[0];
  const yCol = payload.yColumn && parsed.fields.includes(payload.yColumn)
    ? payload.yColumn
    : parsed.fields[parsed.fields.length - 1];
  const groupCol = payload.groupColumn && parsed.fields.includes(payload.groupColumn)
    ? payload.groupColumn
    : undefined;

  const grouped = groupRowsBySeries(parsed, xCol, yCol, groupCol);
  const allSeriesNames = Array.from(grouped.keys());
  const continuousSeries = allSeriesNames.filter((name) => {
    const vals = (grouped.get(name) ?? []).map((p) => p.value);
    return name.toUpperCase() !== 'USREC' && !(allSeriesNames.length > 1 && isBinaryIndicator(vals));
  });
  const usableSeries = continuousSeries.length > 0 ? continuousSeries : allSeriesNames;

  let chartType = payload.crossSectionType ?? 'hist_ecdf';
  let activeSeries =
    payload.selectedSeries && usableSeries.includes(payload.selectedSeries)
      ? payload.selectedSeries
      : usableSeries[0];
  let scatterX =
    payload.scatterXSeries && usableSeries.includes(payload.scatterXSeries)
      ? payload.scatterXSeries
      : usableSeries[0];
  let scatterY =
    payload.scatterYSeries && usableSeries.includes(payload.scatterYSeries)
      ? payload.scatterYSeries
      : usableSeries[Math.min(1, usableSeries.length - 1)];
  let barAgg: 'mean' | 'latest' | 'max' | 'min' = 'mean';

  const wrap = document.createElement('div');
  wrap.className = 'visuals-chart-wrap';

  const toolbar = document.createElement('div');
  toolbar.className = 'visuals-cross-toolbar';

  const typeSelect = document.createElement('select');
  typeSelect.className = 'input-sm visuals-select';
  typeSelect.innerHTML = `
    <option value="hist_ecdf">Hist + ECDF</option>
    <option value="scatter">Scatter</option>
    <option value="bar">Bar (Summary)</option>
  `;
  typeSelect.value = chartType;

  const subControls = document.createElement('div');
  subControls.className = 'visuals-cross-sub';

  const chartEl = document.createElement('div');
  chartEl.className = 'visuals-chart-container';

  toolbar.appendChild(typeSelect);
  toolbar.appendChild(subControls);
  wrap.appendChild(toolbar);
  wrap.appendChild(chartEl);
  container.appendChild(wrap);

  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const textColor = isDark ? '#a8a29e' : '#57534e';
  const splitColor = isDark ? '#262626' : '#e7e5e4';

  const chart = echarts.init(chartEl, undefined, { renderer: 'canvas' });

  const renderChart = (): void => {
    subControls.innerHTML = '';

    if (chartType === 'hist_ecdf') {
      const seriesSelect = document.createElement('select');
      seriesSelect.className = 'input-sm visuals-select';
      usableSeries.forEach((s) => {
        const opt = document.createElement('option');
        opt.value = s;
        opt.textContent = s;
        seriesSelect.appendChild(opt);
      });
      seriesSelect.value = activeSeries;
      seriesSelect.addEventListener('change', () => {
        activeSeries = seriesSelect.value;
        onPatchPayload({ selectedSeries: activeSeries });
        renderChart();
      });
      subControls.appendChild(seriesSelect);

      const vals = (grouped.get(activeSeries) ?? []).map((p) => p.value);
      if (vals.length === 0) return;
      const { labels, counts, ecdf, n } = buildHistogramAndEcdf(vals);

      chart.setOption(
        {
          tooltip: { trigger: 'axis' },
          grid: { left: 42, right: 44, top: 28, bottom: 38 },
          legend: {
            data: ['Count', 'ECDF (%)'],
            textStyle: { color: textColor, fontSize: 11 },
            top: 0,
          },
          xAxis: {
            type: 'category',
            data: labels,
            axisLabel: { color: textColor, fontSize: 10, rotate: 20 },
            axisLine: { lineStyle: { color: splitColor } },
          },
          yAxis: [
            {
              type: 'value',
              name: `n=${n}`,
              nameTextStyle: { color: textColor, fontSize: 10 },
              axisLabel: { color: textColor, fontSize: 10 },
              splitLine: { lineStyle: { color: splitColor } },
            },
            {
              type: 'value',
              min: 0,
              max: 100,
              axisLabel: { color: textColor, fontSize: 10, formatter: '{value}%' },
              splitLine: { show: false },
            },
          ],
          series: [
            {
              name: 'Count',
              type: 'bar',
              data: counts,
              itemStyle: { color: '#d97706', borderRadius: [3, 3, 0, 0] },
            },
            {
              name: 'ECDF (%)',
              type: 'line',
              yAxisIndex: 1,
              step: 'end',
              data: ecdf,
              smooth: false,
              symbolSize: 4,
              itemStyle: { color: '#0d9488' },
              lineStyle: { width: 2 },
            },
          ],
        },
        true,
      );
      return;
    }

    if (chartType === 'scatter') {
      const points: [number, number][] = [];
      let xLabel = xCol;
      let yLabel = yCol;

      if (groupCol && usableSeries.length >= 2) {
        const xSel = document.createElement('select');
        xSel.className = 'input-sm visuals-select';
        const ySel = document.createElement('select');
        ySel.className = 'input-sm visuals-select';

        usableSeries.forEach((s) => {
          const ox = document.createElement('option');
          ox.value = s;
          ox.textContent = `X: ${s}`;
          xSel.appendChild(ox);

          const oy = document.createElement('option');
          oy.value = s;
          oy.textContent = `Y: ${s}`;
          ySel.appendChild(oy);
        });
        xSel.value = scatterX;
        ySel.value = scatterY;

        xSel.addEventListener('change', () => {
          scatterX = xSel.value;
          onPatchPayload({ scatterXSeries: scatterX });
          renderChart();
        });
        ySel.addEventListener('change', () => {
          scatterY = ySel.value;
          onPatchPayload({ scatterYSeries: scatterY });
          renderChart();
        });

        subControls.appendChild(xSel);
        subControls.appendChild(ySel);

        const xMap = new Map((grouped.get(scatterX) ?? []).map((p) => [p.time, p.value]));
        const yMap = new Map((grouped.get(scatterY) ?? []).map((p) => [p.time, p.value]));
        for (const [k, xv] of xMap.entries()) {
          const yv = yMap.get(k);
          if (yv !== undefined) points.push([xv, yv]);
        }
        xLabel = scatterX;
        yLabel = scatterY;
      } else {
        for (const row of parsed.rows) {
          const xv = Number(row[xCol]);
          const yv = Number(row[yCol]);
          if (!Number.isNaN(xv) && !Number.isNaN(yv)) {
            points.push([xv, yv]);
          }
        }
      }

      const stats = computeLinearStats(points);
      if (stats) {
        const rBadge = document.createElement('span');
        rBadge.className = 'visuals-stat-badge';
        rBadge.textContent = `r = ${stats.r.toFixed(2)}`;
        subControls.appendChild(rBadge);
      }

      chart.setOption(
        {
          tooltip: {
            trigger: 'item',
            formatter: (param: { value?: [number, number] }) => {
              if (!param.value) return '';
              return `${xLabel}: ${param.value[0]}<br/>${yLabel}: ${param.value[1]}`;
            },
          },
          grid: { left: 44, right: 20, top: 24, bottom: 36 },
          xAxis: {
            type: 'value',
            name: xLabel,
            nameLocation: 'middle',
            nameGap: 22,
            scale: true,
            nameTextStyle: { color: textColor, fontSize: 10 },
            axisLabel: { color: textColor, fontSize: 10 },
            splitLine: { lineStyle: { color: splitColor } },
          },
          yAxis: {
            type: 'value',
            name: yLabel,
            scale: true,
            nameTextStyle: { color: textColor, fontSize: 10 },
            axisLabel: { color: textColor, fontSize: 10 },
            splitLine: { lineStyle: { color: splitColor } },
          },
          series: [
            {
              type: 'scatter',
              data: points,
              symbolSize: 7,
              itemStyle: { color: '#0d9488', opacity: 0.8 },
            },
            ...(stats
              ? [
                  {
                    type: 'line',
                    data: stats.line,
                    showSymbol: false,
                    lineStyle: { color: '#e11d48', width: 1.5, type: 'dashed' as const },
                  },
                ]
              : []),
          ],
        },
        true,
      );
      return;
    }

    // Bar summary across series
    const aggSelect = document.createElement('select');
    aggSelect.className = 'input-sm visuals-select';
    aggSelect.innerHTML = `
      <option value="mean">평균 (Mean)</option>
      <option value="latest">최신값 (Latest)</option>
      <option value="max">최댓값 (Max)</option>
      <option value="min">최솟값 (Min)</option>
    `;
    aggSelect.value = barAgg;
    aggSelect.addEventListener('change', () => {
      barAgg = aggSelect.value as typeof barAgg;
      renderChart();
    });
    subControls.appendChild(aggSelect);

    const categories: string[] = [];
    const values: number[] = [];
    for (const s of usableSeries) {
      const pts = [...(grouped.get(s) ?? [])];
      if (pts.length === 0) continue;
      pts.sort((a, b) => a.time.localeCompare(b.time));
      const nums = pts.map((p) => p.value);
      let aggVal = 0;
      if (barAgg === 'mean') {
        aggVal = nums.reduce((a, b) => a + b, 0) / nums.length;
      } else if (barAgg === 'latest') {
        aggVal = nums[nums.length - 1];
      } else if (barAgg === 'max') {
        aggVal = Math.max(...nums);
      } else {
        aggVal = Math.min(...nums);
      }
      categories.push(s);
      values.push(Number(aggVal.toFixed(2)));
    }

    chart.setOption(
      {
        tooltip: { trigger: 'axis' },
        grid: { left: 44, right: 20, top: 20, bottom: 30 },
        xAxis: {
          type: 'category',
          data: categories,
          axisLabel: { color: textColor, fontSize: 11 },
          axisLine: { lineStyle: { color: splitColor } },
        },
        yAxis: {
          type: 'value',
          axisLabel: { color: textColor, fontSize: 10 },
          splitLine: { lineStyle: { color: splitColor } },
        },
        series: [
          {
            type: 'bar',
            data: values,
            barMaxWidth: 48,
            itemStyle: { color: '#d97706', borderRadius: [4, 4, 0, 0] },
          },
        ],
      },
      true,
    );
  };

  typeSelect.addEventListener('change', () => {
    chartType = typeSelect.value as typeof chartType;
    onPatchPayload({ crossSectionType: chartType });
    renderChart();
  });

  renderChart();

  const observer = new ResizeObserver(() => {
    chart.resize();
  });
  observer.observe(chartEl);

  setCleanup(() => {
    observer.disconnect();
    chart.dispose();
  });
}
