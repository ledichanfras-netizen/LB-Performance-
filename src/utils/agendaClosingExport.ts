export interface ExportSessionRow {
  sessionDate: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  durationMinutes?: number;
  priceCents: number;
  note?: string;
}

export interface ExportNotDoneRow {
  sessionDate: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  kind: 'missed' | 'cancelled';
  absenceActor?: '' | 'student' | 'coach';
  reason?: string;
}

export interface ClosingStatementExportData {
  studentName: string;
  monthLabel: string; // ex: "Dezembro de 2026"
  statusLabel: 'Fechamento confirmado' | 'Demonstrativo para fechamento';
  doneSessions: ExportSessionRow[];
  notDoneSessions: ExportNotDoneRow[];
  totalAmountCents: number;
  subtotalSessionsCents?: number;
  methodLabel?: string;
  paidOnIso?: string;
  note?: string;
  coachName?: string;
  generatedOnIso?: string;
}

const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function formatMoney(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatBrDate(iso?: string): string {
  if (!iso || iso.length < 10) return '—';
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

function formatWeekday(iso: string): string {
  if (!iso || iso.length < 10) return '';
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? '' : WEEKDAY_SHORT[d.getUTCDay()];
}

function slugifyFilePart(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'aluno';
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const cleaned = String(text || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return [];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      // Handle exceptionally long single tokens
      if (ctx.measureText(word).width > maxWidth) {
        let chunk = '';
        for (const ch of word) {
          if (ctx.measureText(chunk + ch).width <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function actorLabel(item: ExportNotDoneRow): string {
  if (item.kind === 'cancelled') {
    if (item.absenceActor === 'coach') return 'Cancelada (Professor)';
    if (item.absenceActor === 'student') return 'Cancelada (Aluno)';
    return 'Aula cancelada';
  }
  if (item.absenceActor === 'coach') return 'Professor não pôde ir';
  if (item.absenceActor === 'student') return 'Aluno não foi';
  return 'Aula não realizada';
}

const FONT_STACK =
  '"Plus Jakarta Sans", "DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

export interface RenderedClosingJpeg {
  blob: Blob;
  dataUrl: string;
  filename: string;
}

/**
 * Generates a high-resolution (2x) crisp JPEG statement for WhatsApp / mobile sharing
 * containing both completed (billed) classes and missed/cancelled classes with reasons.
 */
export async function renderClosingStatementJpeg(
  data: ClosingStatementExportData
): Promise<RenderedClosingJpeg> {
  const logicalW = 920;
  const padX = 48;
  const contentW = logicalW - padX * 2;
  const scale = 2;

  const doneSorted = [...data.doneSessions].sort((a, b) =>
    `${a.sessionDate} ${a.startTime}`.localeCompare(`${b.sessionDate} ${b.startTime}`)
  );
  const notDoneSorted = [...data.notDoneSessions].sort((a, b) =>
    `${a.sessionDate} ${a.startTime}`.localeCompare(`${b.sessionDate} ${b.startTime}`)
  );

  // Measure pass using a tiny scratch canvas
  const scratch = document.createElement('canvas');
  scratch.width = 16;
  scratch.height = 16;
  const mctx = scratch.getContext('2d');
  if (!mctx) throw new Error('Não foi possível preparar a imagem para exportação.');

  // Layout constants
  const topBarH = 14;
  const headerH = 142;
  const kpiH = 98;
  const gapAfterHeader = 26;
  const gapAfterKpi = 30;
  const sectionHeadH = 38;
  const rowPadY = 13;

  // Measure done rows
  mctx.font = `500 13px ${FONT_STACK}`;
  const doneMeasured = doneSorted.map((s) => {
    const noteLines = s.note ? wrapText(mctx, s.note, contentW - 330) : [];
    const h = noteLines.length > 0 ? 44 + noteLines.length * 18 : 48;
    return { s, noteLines, h };
  });

  const doneListH =
    doneMeasured.length > 0
      ? doneMeasured.reduce((acc, r) => acc + r.h, 0) + 52 // + subtotal row
      : 68;

  // Measure not-done rows
  const notDoneMeasured = notDoneSorted.map((item) => {
    mctx.font = `500 13px ${FONT_STACK}`;
    const reasonText = (item.reason || '').trim() || 'Sem justificativa informada';
    const reasonLines = wrapText(mctx, reasonText, contentW - 44);
    const h = 36 + reasonLines.length * 18 + rowPadY;
    return { item, reasonLines, h };
  });

  const notDoneListH =
    notDoneMeasured.length > 0
      ? notDoneMeasured.reduce((acc, r) => acc + r.h + 10, -10)
      : 60;

  // Measure closing note lines
  mctx.font = `500 13px ${FONT_STACK}`;
  const noteLines = data.note ? wrapText(mctx, data.note, contentW - 36) : [];
  const hasPaymentMeta = Boolean(data.methodLabel || data.paidOnIso || noteLines.length > 0);
  const footerCardH = hasPaymentMeta ? 42 + (data.methodLabel || data.paidOnIso ? 26 : 0) + noteLines.length * 19 : 0;

  const logicalH =
    topBarH +
    36 + // top padding
    headerH +
    gapAfterHeader +
    kpiH +
    gapAfterKpi +
    sectionHeadH +
    doneListH +
    28 + // gap between sections
    sectionHeadH +
    notDoneListH +
    (hasPaymentMeta ? 28 + footerCardH : 0) +
    30 + // space before brand footer
    42 + // bottom footer text
    28; // bottom padding

  const canvas = document.createElement('canvas');
  canvas.width = logicalW * scale;
  canvas.height = Math.ceil(logicalH) * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Não foi possível criar o contexto da imagem.');

  ctx.scale(scale, scale);

  // Palette (LB Light Receipt Standard — maximum clarity on WhatsApp/mobile)
  const C = {
    bg: '#f5f9f7',
    card: '#ffffff',
    surfaceAlt: '#f2f7f4',
    border: '#d3e2da',
    divider: '#e3ede7',
    text: '#0f2419',
    muted: '#4d6558',
    primary: '#087c53',
    primarySoft: '#eaf6f0',
    primaryBorder: '#b4dac6',
    roseText: '#9f1239',
    roseSoft: '#fff2f4',
    roseBorder: '#f4bec6',
    amberText: '#7c4d06',
    amberSoft: '#fff8e6',
    amberBorder: '#f2cf7e',
  };

  // Full background
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, logicalW, logicalH);

  // Outer card sheet
  const sheetX = 24;
  const sheetY = 20;
  const sheetW = logicalW - 48;
  const sheetH = logicalH - 40;
  roundRectPath(ctx, sheetX, sheetY, sheetW, sheetH, 24);
  ctx.fillStyle = C.card;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = C.border;
  ctx.stroke();

  // Top emerald accent bar clipped to rounded top corners
  ctx.save();
  roundRectPath(ctx, sheetX, sheetY, sheetW, sheetH, 24);
  ctx.clip();
  ctx.fillStyle = C.primary;
  ctx.fillRect(sheetX, sheetY, sheetW, topBarH);
  ctx.restore();

  let y = sheetY + topBarH + 34;

  // --- HEADER ---
  // Geometric LB Sports badge mark
  const badgeSize = 48;
  roundRectPath(ctx, padX, y, badgeSize, badgeSize, 14);
  ctx.fillStyle = C.primarySoft;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = C.primaryBorder;
  ctx.stroke();

  ctx.fillStyle = C.primary;
  ctx.font = `900 18px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('LB', padX + badgeSize / 2, y + badgeSize / 2 + 1);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = C.primary;
  ctx.font = `800 12px ${FONT_STACK}`;
  ctx.fillText('RESUMO DE AULAS E FECHAMENTO', padX + badgeSize + 14, y + 6);

  ctx.fillStyle = C.muted;
  ctx.font = `600 13px ${FONT_STACK}`;
  ctx.fillText(
    data.coachName ? `${data.coachName} · Agenda de Aulas` : 'LB Performance · Agenda de Aulas',
    padX + badgeSize + 14,
    y + 25
  );

  // Status text right-aligned (unboxed clean label + accent indicator dotless)
  ctx.textAlign = 'right';
  ctx.fillStyle = data.statusLabel === 'Fechamento confirmado' ? C.primary : C.amberText;
  ctx.font = `800 13px ${FONT_STACK}`;
  ctx.fillText(data.statusLabel, logicalW - padX, y + 7);
  ctx.fillStyle = C.muted;
  ctx.font = `600 13px ${FONT_STACK}`;
  ctx.fillText(data.monthLabel, logicalW - padX, y + 26);

  y += 66;

  // Student Name Headline
  ctx.textAlign = 'left';
  ctx.fillStyle = C.text;
  ctx.font = `900 32px ${FONT_STACK}`;
  const nameLines = wrapText(ctx, data.studentName, contentW);
  ctx.fillText(nameLines[0] || data.studentName, padX, y);
  y += 42;

  ctx.fillStyle = C.muted;
  ctx.font = `600 14px ${FONT_STACK}`;
  ctx.fillText(
    `Referência: ${data.monthLabel} · ${doneSorted.length} aula(s) realizada(s) · ${notDoneSorted.length} não realizada(s)`,
    padX,
    y
  );

  y = sheetY + topBarH + 34 + headerH + gapAfterHeader;

  // --- 3 EQUAL KPI CARDS ---
  const kpiGap = 14;
  const kpiW = (contentW - kpiGap * 2) / 3;
  const drawKpi = (
    idx: number,
    label: string,
    value: string,
    sub: string,
    highlight = false
  ) => {
    const x = padX + idx * (kpiW + kpiGap);
    roundRectPath(ctx, x, y, kpiW, kpiH, 16);
    ctx.fillStyle = highlight ? C.primarySoft : C.surfaceAlt;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = highlight ? C.primaryBorder : C.border;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = highlight ? C.primary : C.muted;
    ctx.font = `700 12px ${FONT_STACK}`;
    ctx.fillText(label, x + 18, y + 16);

    ctx.fillStyle = highlight ? C.primary : C.text;
    ctx.font = `900 26px ${FONT_STACK}`;
    ctx.fillText(value, x + 18, y + 38);

    ctx.fillStyle = C.muted;
    ctx.font = `600 11.5px ${FONT_STACK}`;
    ctx.fillText(sub, x + 18, y + 71);
  };

  drawKpi(0, 'Aulas realizadas', String(doneSorted.length), 'Contabilizadas no fechamento');
  drawKpi(
    1,
    'Não realizadas',
    String(notDoneSorted.length),
    notDoneSorted.length === 1 ? 'Falta ou cancelamento' : 'Faltas ou cancelamentos'
  );
  drawKpi(
    2,
    data.statusLabel === 'Fechamento confirmado' ? 'Total recebido' : 'Total a pagar',
    formatMoney(data.totalAmountCents),
    data.subtotalSessionsCents !== undefined && data.subtotalSessionsCents !== data.totalAmountCents
      ? `Soma das aulas: ${formatMoney(data.subtotalSessionsCents)}`
      : `${doneSorted.length} aula(s) cobrada(s)`,
    true
  );

  y += kpiH + gapAfterKpi;

  // --- SECTION 1: AULAS REALIZADAS ---
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = C.text;
  ctx.font = `800 16px ${FONT_STACK}`;
  ctx.fillText(`Aulas realizadas (${doneSorted.length})`, padX, y);

  ctx.textAlign = 'right';
  ctx.fillStyle = C.muted;
  ctx.font = `600 12px ${FONT_STACK}`;
  ctx.fillText('Data · Horário · Valor', logicalW - padX, y + 3);
  y += sectionHeadH;

  roundRectPath(ctx, padX, y, contentW, doneListH, 16);
  ctx.fillStyle = C.card;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = C.border;
  ctx.stroke();

  if (doneMeasured.length === 0) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = C.muted;
    ctx.font = `600 13.5px ${FONT_STACK}`;
    ctx.fillText('Nenhuma aula realizada incluída neste demonstrativo.', padX + contentW / 2, y + doneListH / 2);
    y += doneListH;
  } else {
    let ry = y;
    doneMeasured.forEach(({ s, noteLines: sNoteLines, h }, idx) => {
      if (idx > 0) {
        ctx.beginPath();
        ctx.moveTo(padX + 16, ry);
        ctx.lineTo(padX + contentW - 16, ry);
        ctx.lineWidth = 1;
        ctx.strokeStyle = C.divider;
        ctx.stroke();
      }

      // Check badge
      ctx.beginPath();
      ctx.arc(padX + 26, ry + 24, 9, 0, Math.PI * 2);
      ctx.fillStyle = C.primarySoft;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = C.primary;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(padX + 22, ry + 24);
      ctx.lineTo(padX + 25, ry + 27);
      ctx.lineTo(padX + 30.5, ry + 21);
      ctx.strokeStyle = C.primary;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      const wd = formatWeekday(s.sessionDate);
      const dur = s.durationMinutes ? ` · ${s.durationMinutes} min` : '';

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = C.text;
      ctx.font = `800 14.5px ${FONT_STACK}`;
      ctx.fillText(`${formatBrDate(s.sessionDate)} (${wd})`, padX + 46, ry + 24);

      ctx.fillStyle = C.muted;
      ctx.font = `600 13px ${FONT_STACK}`;
      ctx.fillText(`${s.startTime}${dur}`, padX + 218, ry + 24);

      ctx.textAlign = 'right';
      ctx.fillStyle = C.primary;
      ctx.font = `800 15px ${FONT_STACK}`;
      ctx.fillText(formatMoney(s.priceCents), padX + contentW - 18, ry + 24);

      if (sNoteLines.length > 0) {
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = C.muted;
        ctx.font = `500 12.5px ${FONT_STACK}`;
        sNoteLines.forEach((line, li) => {
          ctx.fillText(line, padX + 46, ry + 39 + li * 17);
        });
      }

      ry += h;
    });

    // Subtotal row
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(padX, ry);
    ctx.lineTo(padX + contentW, ry);
    ctx.lineTo(padX + contentW, ry + 52 - 16);
    ctx.arcTo(padX + contentW, ry + 52, padX + contentW - 16, ry + 52, 16);
    ctx.lineTo(padX + 16, ry + 52);
    ctx.arcTo(padX, ry + 52, padX, ry + 52 - 16, 16);
    ctx.closePath();
    ctx.fillStyle = C.primarySoft;
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.moveTo(padX, ry);
    ctx.lineTo(padX + contentW, ry);
    ctx.lineWidth = 1;
    ctx.strokeStyle = C.primaryBorder;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = C.text;
    ctx.font = `800 14px ${FONT_STACK}`;
    ctx.fillText(
      `Total (${doneSorted.length} aula${doneSorted.length === 1 ? '' : 's'} realizada${doneSorted.length === 1 ? '' : 's'})`,
      padX + 18,
      ry + 26
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = C.primary;
    ctx.font = `900 18px ${FONT_STACK}`;
    ctx.fillText(formatMoney(data.totalAmountCents), padX + contentW - 18, ry + 26);

    y += doneListH;
  }

  y += 28;

  // --- SECTION 2: AULAS NÃO REALIZADAS / CANCELADAS ---
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = C.text;
  ctx.font = `800 16px ${FONT_STACK}`;
  ctx.fillText(`Aulas não realizadas e motivos (${notDoneSorted.length})`, padX, y);

  ctx.textAlign = 'right';
  ctx.fillStyle = C.muted;
  ctx.font = `600 12px ${FONT_STACK}`;
  ctx.fillText('Não cobradas neste fechamento', logicalW - padX, y + 3);
  y += sectionHeadH;

  if (notDoneMeasured.length === 0) {
    roundRectPath(ctx, padX, y, contentW, notDoneListH, 14);
    ctx.fillStyle = C.surfaceAlt;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = C.border;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = C.muted;
    ctx.font = `600 13.5px ${FONT_STACK}`;
    ctx.fillText('Nenhuma falta ou cancelamento registrado neste período.', padX + contentW / 2, y + notDoneListH / 2);
    y += notDoneListH;
  } else {
    notDoneMeasured.forEach(({ item, reasonLines, h }, idx) => {
      if (idx > 0) y += 10;
      const isCancelled = item.kind === 'cancelled';

      roundRectPath(ctx, padX, y, contentW, h, 14);
      ctx.fillStyle = isCancelled ? C.amberSoft : C.roseSoft;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = isCancelled ? C.amberBorder : C.roseBorder;
      ctx.stroke();

      const wd = formatWeekday(item.sessionDate);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = isCancelled ? C.amberText : C.roseText;
      ctx.font = `800 14px ${FONT_STACK}`;
      ctx.fillText(
        `${formatBrDate(item.sessionDate)} (${wd}) · ${item.startTime}  —  ${actorLabel(item)}`,
        padX + 18,
        y + 12
      );

      ctx.fillStyle = C.text;
      ctx.font = `500 13px ${FONT_STACK}`;
      reasonLines.forEach((line, li) => {
        ctx.fillText(li === 0 ? `Motivo: ${line}` : line, padX + 18, y + 34 + li * 18);
      });

      y += h;
    });
  }

  // --- PAYMENT / NOTES BOX ---
  if (hasPaymentMeta) {
    y += 28;
    roundRectPath(ctx, padX, y, contentW, footerCardH, 14);
    ctx.fillStyle = C.surfaceAlt;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = C.border;
    ctx.stroke();

    let fy = y + 18;
    if (data.methodLabel || data.paidOnIso) {
      const parts: string[] = [];
      if (data.methodLabel) parts.push(`Forma de pagamento: ${data.methodLabel}`);
      if (data.paidOnIso) parts.push(`Data: ${formatBrDate(data.paidOnIso)}`);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = C.text;
      ctx.font = `700 13px ${FONT_STACK}`;
      ctx.fillText(parts.join('  ·  '), padX + 18, fy);
      fy += 26;
    }

    if (noteLines.length > 0) {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = C.muted;
      ctx.font = `500 13px ${FONT_STACK}`;
      noteLines.forEach((line, li) => {
        ctx.fillText(li === 0 ? `Obs.: ${line}` : line, padX + 18, fy + li * 19);
      });
    }

    y += footerCardH;
  }

  // --- BRAND FOOTER ---
  y += 30;
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(padX + contentW, y);
  ctx.lineWidth = 1;
  ctx.strokeStyle = C.divider;
  ctx.stroke();

  const genIso = data.generatedOnIso || new Date().toISOString().slice(0, 10);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.muted;
  ctx.font = `600 12px ${FONT_STACK}`;
  ctx.fillText(`Gerado em ${formatBrDate(genIso)}`, padX, y + 22);

  ctx.textAlign = 'right';
  ctx.fillStyle = C.primary;
  ctx.font = `800 12px ${FONT_STACK}`;
  ctx.fillText('LB Performance · Controle de Aulas', padX + contentW, y + 22);

  // Convert to JPEG blob
  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Falha ao gerar o arquivo JPEG.'));
      },
      'image/jpeg',
      0.92
    );
  });

  const periodSlug = slugifyFilePart(data.monthLabel);
  const studentSlug = slugifyFilePart(data.studentName);
  const filename = `fechamento-${studentSlug}-${periodSlug}.jpg`;

  return { blob, dataUrl, filename };
}

export function triggerJpegDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function shareJpegIfSupported(blob: Blob, filename: string, title: string): Promise<'shared' | 'unsupported'> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return 'unsupported';
  }
  try {
    const file = new File([blob], filename, { type: 'image/jpeg' });
    if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
      return 'unsupported';
    }
    await navigator.share({
      title,
      files: [file],
    });
    return 'shared';
  } catch (err: any) {
    // User cancelled share sheet — treat gracefully as handled
    if (err?.name === 'AbortError') return 'shared';
    return 'unsupported';
  }
}
