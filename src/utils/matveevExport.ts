import type { MatveevPhaseKey } from '../types';
import {
  formatBrDate,
  MATVEEV_PHASE_META,
  type MatveevModelResult,
} from './matveevPeriodization';

export type MatveevVolumeMetric = 'minutes' | 'load';

export interface MatveevExportOptions {
  athleteName: string;
  modality?: string;
  metric: MatveevVolumeMetric;
  model: MatveevModelResult;
  generatedOnIso?: string;
}

const PHASE_BG: Record<MatveevPhaseKey, string> = {
  general: 'rgba(16, 185, 129, 0.11)',
  specific: 'rgba(8, 145, 178, 0.11)',
  competitive: 'rgba(217, 119, 6, 0.13)',
  transition: 'rgba(100, 116, 139, 0.11)',
};

const PHASE_LABEL_COLOR: Record<MatveevPhaseKey, string> = {
  general: '#065f46',
  specific: '#155e75',
  competitive: '#92400e',
  transition: '#334155',
};

const PHASE_BAR_COLOR: Record<MatveevPhaseKey, string> = {
  general: '#059669',
  specific: '#0891b2',
  competitive: '#d97706',
  transition: '#64748b',
};

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('pt-BR');
}

function fmtRpe(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return '—';
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function slugifyFile(value: string): string {
  return (
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'atleta'
  );
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number,
  fill: string
) {
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

export function renderMatveevPlanJpegDataUrl(options: MatveevExportOptions): {
  dataUrl: string;
  fileName: string;
} {
  const { athleteName, modality, metric, model, generatedOnIso } = options;
  const W = 1200;
  const summaryRowH = 58;
  const headerH = 148;
  const kpiH = 112;
  const chartBlockH = 420;
  const legendH = 44;
  const tableHeaderH = 44;
  const tableH = tableHeaderH + model.phaseSummaries.length * summaryRowH + 18;
  const footerH = 70;
  const padX = 48;
  const H = headerH + kpiH + chartBlockH + legendH + tableH + footerH + 32;

  const dpr = 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Não foi possível inicializar a exportação em imagem.');
  }
  ctx.scale(dpr, dpr);

  // Outer clean light background
  ctx.fillStyle = '#f4f7f5';
  ctx.fillRect(0, 0, W, H);

  // Main sheet card
  const cardX = 24;
  const cardY = 20;
  const cardW = W - 48;
  const cardH = H - 40;
  roundRect(ctx, cardX, cardY, cardW, cardH, 24);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#dce6e0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const innerX = padX + 12;
  const innerW = W - innerX * 2;
  let y = cardY + 38;

  // Brand header (clean LB identity)
  ctx.fillStyle = '#087b50';
  ctx.font = '800 13px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('PERIODIZAÇÃO · MÉTODO LB', innerX, y);

  if (generatedOnIso) {
    ctx.fillStyle = '#5a6f65';
    ctx.font = '600 13px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`Gerado em ${formatBrDate(generatedOnIso)}`, innerX + innerW, y);
  }

  y += 38;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#122620';
  ctx.font = '800 30px system-ui, -apple-system, sans-serif';
  ctx.fillText(truncateText(ctx, athleteName || 'Atleta', innerW), innerX, y);

  y += 26;
  const metaParts = [
    `Ciclo ${formatBrDate(model.cycleStart)} a ${formatBrDate(model.cycleEnd)}`,
    `${model.weeks.length} ${model.weeks.length === 1 ? 'semana' : 'semanas'}`,
  ];
  if (modality) metaParts.push(modality);
  if (model.targetRace) {
    metaParts.push(`Prova alvo: ${model.targetRace.title} (${formatBrDate(model.targetRace.date)})`);
  }
  ctx.fillStyle = '#52685e';
  ctx.font = '600 14px system-ui, -apple-system, sans-serif';
  ctx.fillText(truncateText(ctx, metaParts.join('  ·  '), innerW), innerX, y);

  // Subtle divider
  y += 24;
  ctx.strokeStyle = '#e2ebe6';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(innerX, y);
  ctx.lineTo(innerX + innerW, y);
  ctx.stroke();

  // KPI strip (3 equal clean columns with vertical hairlines, no nested cards)
  y += 24;
  const kpiColW = innerW / 3;
  const activeWk = model.kpis.activeWeek;
  const activeVolumeValue =
    metric === 'minutes'
      ? activeWk
        ? `${fmtInt(activeWk.totalMinutes)} min`
        : '—'
      : activeWk
        ? `${fmtInt(activeWk.totalLoad)} UA`
        : '—';
  const activeDelta = metric === 'minutes' ? model.kpis.minutesDeltaPct : model.kpis.loadDeltaPct;
  const activeVolumeSub =
    activeDelta !== null
      ? `${activeDelta >= 0 ? '+' : ''}${activeDelta}% vs. semana anterior`
      : activeWk
        ? `${activeWk.completedCount + activeWk.externalCount} sessão(ões) concluída(s)`
        : 'Sem sessões concluídas';

  const kpis = [
    {
      label: metric === 'minutes' ? 'Volume da semana' : 'Carga interna da semana',
      value: activeVolumeValue,
      sub: activeVolumeSub,
    },
    {
      label: metric === 'minutes' ? 'Média semanal (minutos)' : 'Média semanal (UA)',
      value:
        metric === 'minutes'
          ? model.kpis.avgWeeklyMinutes !== null
            ? `${fmtInt(model.kpis.avgWeeklyMinutes)} min`
            : '—'
          : model.kpis.avgWeeklyLoad !== null
            ? `${fmtInt(model.kpis.avgWeeklyLoad)} UA`
            : '—',
      sub:
        model.kpis.avgRpe !== null
          ? `Intensidade média: PSE ${fmtRpe(model.kpis.avgRpe)} / 10`
          : 'PSE ainda não registrada',
    },
    {
      label: 'Período atual',
      value: model.kpis.activePhaseLabel,
      sub: model.kpis.activeWeekPosition,
    },
  ];

  kpis.forEach((kpi, idx) => {
    const cx = innerX + idx * kpiColW;
    if (idx > 0) {
      ctx.strokeStyle = '#e2ebe6';
      ctx.beginPath();
      ctx.moveTo(cx - 16, y);
      ctx.lineTo(cx - 16, y + 66);
      ctx.stroke();
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = '#5a6f65';
    ctx.font = '600 13px system-ui, -apple-system, sans-serif';
    ctx.fillText(kpi.label, cx, y + 14);

    ctx.fillStyle = '#122620';
    ctx.font = idx === 2 ? '800 22px system-ui, -apple-system, sans-serif' : '800 28px system-ui, -apple-system, sans-serif';
    ctx.fillText(truncateText(ctx, kpi.value, kpiColW - 28), cx, y + 46);

    ctx.fillStyle = '#52685e';
    ctx.font = '500 12px system-ui, -apple-system, sans-serif';
    ctx.fillText(truncateText(ctx, kpi.sub, kpiColW - 28), cx, y + 66);
  });

  // Chart area
  y += 96;
  ctx.fillStyle = '#122620';
  ctx.font = '800 16px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    metric === 'minutes'
      ? 'Volume semanal (minutos) e intensidade média (PSE)'
      : 'Carga interna semanal (UA) e intensidade média (PSE)',
    innerX,
    y
  );

  ctx.fillStyle = '#5a6f65';
  ctx.font = '500 12px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(
    model.isSuggested ? 'Faixas com sugestão automática' : 'Faixas definidas pelo treinador',
    innerX + innerW,
    y
  );

  y += 22;
  const plotX = innerX + 56;
  const plotW = innerW - 104;
  const plotY = y + 36;
  const plotH = 290;
  const plotBottom = plotY + plotH;

  // Compute Y scale
  const values = model.weeks.map((w) => (metric === 'minutes' ? w.totalMinutes : w.totalLoad));
  const rawMax = Math.max(...values, 0);
  const yMax =
    metric === 'minutes'
      ? Math.max(120, Math.ceil((rawMax * 1.18) / 60) * 60)
      : Math.max(600, Math.ceil((rawMax * 1.18) / 200) * 200);

  const count = Math.max(1, model.weeks.length);
  const slotW = plotW / count;
  const barW = Math.min(44, Math.max(10, slotW * 0.56));

  // Background phase bands (grouped contiguous weeks with same phaseKey)
  interface Band {
    key: MatveevPhaseKey;
    startIdx: number;
    endIdx: number;
  }
  const bands: Band[] = [];
  model.weeks.forEach((w, idx) => {
    if (!w.phaseKey) return;
    const prev = bands[bands.length - 1];
    if (prev && prev.key === w.phaseKey && prev.endIdx === idx - 1) {
      prev.endIdx = idx;
    } else {
      bands.push({ key: w.phaseKey, startIdx: idx, endIdx: idx });
    }
  });

  // Draw phase header strip + bands
  for (const band of bands) {
    const bx = plotX + band.startIdx * slotW;
    const bw = (band.endIdx - band.startIdx + 1) * slotW;
    ctx.fillStyle = PHASE_BG[band.key];
    ctx.fillRect(bx, plotY - 26, bw, plotH + 26);

    ctx.strokeStyle = 'rgba(18, 38, 32, 0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx, plotY - 26);
    ctx.lineTo(bx, plotBottom);
    ctx.stroke();

    ctx.fillStyle = PHASE_LABEL_COLOR[band.key];
    ctx.font = '800 11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    const label =
      bw >= 120
        ? MATVEEV_PHASE_META[band.key].label.toUpperCase()
        : MATVEEV_PHASE_META[band.key].shortLabel.toUpperCase();
    ctx.fillText(truncateText(ctx, label, bw - 8), bx + bw / 2, plotY - 9);
  }

  // Horizontal grid lines & Y ticks (Left: Volume, Right: PSE 0..10)
  ctx.strokeStyle = '#dce6e0';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const frac = i / 4;
    const gy = plotBottom - frac * plotH;
    ctx.beginPath();
    ctx.moveTo(plotX, gy);
    ctx.lineTo(plotX + plotW, gy);
    ctx.stroke();

    ctx.fillStyle = '#5a6f65';
    ctx.font = '600 11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(fmtInt(yMax * frac), plotX - 10, gy + 4);

    ctx.textAlign = 'left';
    const rpeTick = (10 * frac).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
    ctx.fillText(rpeTick, plotX + plotW + 10, gy + 4);
  }

  // Axis captions
  ctx.fillStyle = '#52685e';
  ctx.font = '700 11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(metric === 'minutes' ? 'MIN' : 'UA', plotX - 10, plotY - 12);
  ctx.textAlign = 'left';
  ctx.fillText('PSE', plotX + plotW + 10, plotY - 12);

  // Bars + X labels + Race markers
  const linePoints: Array<{ x: number; y: number; rpe: number }> = [];
  const labelEvery = count > 18 ? 3 : count > 12 ? 2 : 1;

  model.weeks.forEach((w, idx) => {
    const cx = plotX + idx * slotW + slotW / 2;
    const val = metric === 'minutes' ? w.totalMinutes : w.totalLoad;
    const barH = val > 0 ? Math.max(4, (val / yMax) * plotH) : 0;
    const barColor = w.phaseKey ? PHASE_BAR_COLOR[w.phaseKey] : '#087b50';

    if (barH > 0) {
      roundRect(ctx, cx - barW / 2, plotBottom - barH, barW, barH, 6);
      ctx.fillStyle = barColor;
      ctx.globalAlpha = 0.78;
      ctx.fill();
      ctx.globalAlpha = 1;

      if (count <= 14) {
        ctx.fillStyle = '#1f362e';
        ctx.font = '700 10px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(fmtInt(val), cx, plotBottom - barH - 6);
      }
    }

    if (w.hasPrimaryRace) {
      ctx.save();
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, plotY);
      ctx.lineTo(cx, plotBottom);
      ctx.stroke();
      ctx.restore();
      drawStar(ctx, cx, plotY + 14, 9, 4, '#d97706');
    }

    if (w.avgRpe !== null) {
      const ry = plotBottom - (w.avgRpe / 10) * plotH;
      linePoints.push({ x: cx, y: ry, rpe: w.avgRpe });
    }

    if (idx % labelEvery === 0 || idx === count - 1 || w.hasPrimaryRace) {
      ctx.fillStyle = w.hasPrimaryRace ? '#92400e' : '#334840';
      ctx.font = '700 11px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(w.label, cx, plotBottom + 18);

      ctx.fillStyle = '#6c8077';
      ctx.font = '500 10px system-ui, -apple-system, sans-serif';
      ctx.fillText(w.rangeShort, cx, plotBottom + 33);
    }
  });

  // Intensity line (PSE)
  if (linePoints.length >= 2) {
    ctx.save();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    linePoints.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
    ctx.restore();
  }

  linePoints.forEach((p) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
  });

  // Legend row
  y = plotBottom + 66;
  ctx.textAlign = 'left';
  ctx.font = '600 12px system-ui, -apple-system, sans-serif';
  let lx = innerX;

  roundRect(ctx, lx, y - 10, 14, 12, 3);
  ctx.fillStyle = '#059669';
  ctx.globalAlpha = 0.85;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#334840';
  const volLegend = metric === 'minutes' ? 'Volume semanal (min)' : 'Carga interna semanal (UA)';
  ctx.fillText(volLegend, lx + 20, y);
  lx += ctx.measureText(volLegend).width + 48;

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(lx, y - 4);
  ctx.lineTo(lx + 18, y - 4);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(lx + 9, y - 4, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.fillStyle = '#334840';
  const rpeLegend = 'Intensidade média (PSE 0–10)';
  ctx.fillText(rpeLegend, lx + 26, y);
  lx += ctx.measureText(rpeLegend).width + 54;

  drawStar(ctx, lx + 6, y - 4, 7, 3.2, '#d97706');
  ctx.fillStyle = '#334840';
  ctx.fillText('Prova alvo (Prioridade A)', lx + 20, y);

  // Summary Table of Matveev Periods
  y += 38;
  ctx.fillStyle = '#122620';
  ctx.font = '800 14px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('Resumo dos períodos LB no ciclo', innerX, y);

  y += 18;
  const colPhase = innerX;
  const colDates = innerX + 260;
  const colWeeks = innerX + 465;
  const colMinutes = innerX + 575;
  const colLoad = innerX + 705;
  const colRpe = innerX + 835;

  // Table header divider
  ctx.fillStyle = '#f4f7f5';
  ctx.fillRect(innerX, y, innerW, 34);
  ctx.fillStyle = '#52685e';
  ctx.font = '700 11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('PERÍODO', colPhase + 10, y + 21);
  ctx.fillText('DATAS', colDates, y + 21);
  ctx.fillText('SEMANAS', colWeeks, y + 21);
  ctx.fillText('VOLUME', colMinutes, y + 21);
  ctx.fillText('CARGA INT.', colLoad, y + 21);
  ctx.fillText('PSE MÉDIA', colRpe, y + 21);

  y += 34;
  model.phaseSummaries.forEach((p, idx) => {
    if (idx > 0) {
      ctx.strokeStyle = '#e7efea';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(innerX, y);
      ctx.lineTo(innerX + innerW, y);
      ctx.stroke();
    }

    // Small color dot aligned to phase
    ctx.beginPath();
    ctx.arc(colPhase + 16, y + 22, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = PHASE_BAR_COLOR[p.key];
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#122620';
    ctx.font = '800 13px system-ui, -apple-system, sans-serif';
    ctx.fillText(p.label, colPhase + 28, y + 26);

    ctx.fillStyle = '#60746b';
    ctx.font = '500 11px system-ui, -apple-system, sans-serif';
    ctx.fillText(truncateText(ctx, p.focus, innerW - 40), colPhase + 28, y + 45);

    ctx.fillStyle = '#334840';
    ctx.font = '600 12px system-ui, -apple-system, sans-serif';
    ctx.fillText(`${formatBrDate(p.startDate)} – ${formatBrDate(p.endDate)}`, colDates, y + 26);
    ctx.fillText(`${p.weekCount} sem.`, colWeeks, y + 26);
    ctx.fillText(`${fmtInt(p.totalMinutes)} min`, colMinutes, y + 26);
    ctx.fillText(`${fmtInt(p.totalLoad)} UA`, colLoad, y + 26);
    ctx.fillText(p.avgRpe !== null ? `PSE ${fmtRpe(p.avgRpe)}` : '—', colRpe, y + 26);

    y += summaryRowH;
  });

  // Footer
  ctx.strokeStyle = '#e2ebe6';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(innerX, H - cardY - 46);
  ctx.lineTo(innerX + innerW, H - cardY - 46);
  ctx.stroke();

  ctx.fillStyle = '#6c8077';
  ctx.font = '500 11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    'Somente treinos concluídos e sessões externas registradas entram no volume e na carga interna.',
    innerX,
    H - cardY - 22
  );
  ctx.textAlign = 'right';
  ctx.fillText('Método LB · Periodização', innerX + innerW, H - cardY - 22);

  const fileName = `periodizacao-lb-${slugifyFile(athleteName)}-${model.cycleStart}.jpg`;
  return { dataUrl: canvas.toDataURL('image/jpeg', 0.92), fileName };
}

export function downloadMatveevJpeg(dataUrl: string, fileName: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function shareMatveevJpeg(
  dataUrl: string,
  fileName: string,
  title: string
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const file = new File([blob], fileName, { type: 'image/jpeg' });
    const nav = navigator as Navigator & {
      canShare?: (data?: ShareData) => boolean;
    };
    if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
      await nav.share({
        title,
        text: title,
        files: [file],
      });
      return 'shared';
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') return 'cancelled';
  }
  downloadMatveevJpeg(dataUrl, fileName);
  return 'downloaded';
}
