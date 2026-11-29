import type { Athlete } from '../types';
import { formatExactMetric } from './chartMetricFormat';
import { resolveImtpEntryMetrics } from './imtpRelativeStrength';
import { metricDateLabel, metricDay } from './metricTimeline';
import { getAsymmetryStatus, getIQRatioStatus } from '../utils';

export type AssessmentSummaryItem = {
  key: string;
  title: string;
  category: 'neuromuscular' | 'cardiorespiratory' | 'composition' | 'speed';
  latestDate: string;
  latestDateFormatted: string;
  previousDate: string | null;
  previousDateFormatted: string | null;
  currentValueFormatted: string;
  previousValueFormatted: string | null;
  deltaPercent: number | null;
  status: 'positive' | 'negative' | 'neutral';
  insight: string;
};

export type ComprehensiveReassessmentReport = {
  athleteName: string;
  modality: string;
  generatedAt: string;
  totalAssessmentsCount: number;
  executiveSummary: {
    pros: string[];
    cons: string[];
    recommendations: string[];
  };
  items: AssessmentSummaryItem[];
};

function parseDate(d?: string): number {
  if (!d) return 0;
  const day = metricDay(d);
  if (day !== null) return day;
  const time = new Date(d).getTime();
  return Number.isFinite(time) ? time : 0;
}

function formatDateBr(d?: string | null): string {
  if (!d) return '—';
  const day = metricDay(d);
  if (day !== null) return metricDateLabel(day, true);
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : d;
}

export function generateComprehensiveReassessmentReport(athlete: Athlete): ComprehensiveReassessmentReport {
  const assessments = athlete?.assessments || ({} as Athlete['assessments']);
  const items: AssessmentSummaryItem[] = [];

  // 1. IMTP (Força Máxima / Relativa)
  const imtpList = [...(assessments.imtp || [])].sort((a, b) => parseDate(a.date) - parseDate(b.date));
  if (imtpList.length > 0) {
    const latest = imtpList[imtpList.length - 1];
    const previous = imtpList.length > 1 ? imtpList[imtpList.length - 2] : null;
    const latestResolved = resolveImtpEntryMetrics(latest, assessments, athlete.weight);
    const prevResolved = previous ? resolveImtpEntryMetrics(previous, assessments, athlete.weight) : null;

    const useRelative = latestResolved.relativeForce !== null && (!prevResolved || prevResolved.relativeForce !== null);
    const curVal = useRelative ? latestResolved.relativeForce! : (latestResolved.peakForceKgf ?? 0);
    const prevVal = previous
      ? (useRelative ? prevResolved!.relativeForce : prevResolved!.peakForceKgf)
      : null;

    const unit = useRelative ? 'kgf/kg' : 'kgf';
    const delta = prevVal && prevVal > 0 ? ((curVal - prevVal) / prevVal) * 100 : null;
    const extraPeak = useRelative && latestResolved.peakForceKgf !== null
      ? ` (${formatExactMetric(latestResolved.peakForceKgf, 1)} kgf)`
      : '';

    if (curVal > 0) {
      items.push({
        key: 'imtp',
        title: 'IMTP (Força Máxima Isométrica)',
        category: 'neuromuscular',
        latestDate: latest.date,
        latestDateFormatted: formatDateBr(latest.date),
        previousDate: previous?.date || null,
        previousDateFormatted: previous ? formatDateBr(previous.date) : null,
        currentValueFormatted: `${formatExactMetric(curVal, useRelative ? 2 : 1)} ${unit}${extraPeak}`,
        previousValueFormatted: prevVal !== null ? `${formatExactMetric(prevVal, useRelative ? 2 : 1)} ${unit}` : null,
        deltaPercent: delta !== null ? Number(delta.toFixed(1)) : null,
        status: delta === null ? 'neutral' : delta >= 0 ? 'positive' : 'negative',
        insight: delta === null
          ? 'Ponto de referência inicial estabelecido para a produção de força máxima.'
          : delta >= 0
            ? `Evolução favorável de força (+${delta.toFixed(1)}%), demonstrando boa adaptação ao estímulo isométrico.`
            : `Queda pontual de força (${delta.toFixed(1)}%), sugerindo necessidade de monitorar fadiga acumulada e recuperação prévia.`,
      });
    }
  }

  // 2. Força Isométrica (Dinamometria de Quadríceps & Isquiotibiais com Assimetrias e Razão I/Q)
  const isoList = [...(assessments.isometricStrength || [])].sort((a, b) => parseDate(a.date) - parseDate(b.date));
  if (isoList.length > 0) {
    const latest = isoList[isoList.length - 1];
    const previous = isoList.length > 1 ? isoList[isoList.length - 2] : null;

    const qR = latest.quadricepsR || 0;
    const qL = latest.quadricepsL || 0;
    const hR = latest.hamstringsR || 0;
    const hL = latest.hamstringsL || 0;
    const totalCurrent = qR + qL + hR + hL;

    const prevQR = previous?.quadricepsR || 0;
    const prevQL = previous?.quadricepsL || 0;
    const prevHR = previous?.hamstringsR || 0;
    const prevHL = previous?.hamstringsL || 0;
    const totalPrev = prevQR + prevQL + prevHR + prevHL;

    const curVal = latest.halfSquatKgf && latest.halfSquatKgf > 0 ? latest.halfSquatKgf : totalCurrent;
    const prevVal = previous ? (previous.halfSquatKgf && previous.halfSquatKgf > 0 ? previous.halfSquatKgf : totalPrev) : null;
    const delta = prevVal && prevVal > 0 ? ((curVal - prevVal) / prevVal) * 100 : null;

    // Asymmetries & IQ Ratios
    const asymQuad = getAsymmetryStatus(qR, qL);
    const asymHam = getAsymmetryStatus(hR, hL);
    const iqR = getIQRatioStatus(hR, qR);
    const iqL = getIQRatioStatus(hL, qL);

    const quadGainLoss = prevQR > 0 ? ((qR - prevQR) / prevQR) * 100 : null;
    const hamGainLoss = prevHR > 0 ? ((hR - prevHR) / prevHR) * 100 : null;

    const parts: string[] = [];
    parts.push(`Quad D: ${formatExactMetric(qR, 1)} kgf (${qL > 0 ? `E: ${formatExactMetric(qL, 1)} kgf, Asym: ${asymQuad.value}%` : ''})`);
    parts.push(`Isquios D: ${formatExactMetric(hR, 1)} kgf (${hL > 0 ? `E: ${formatExactMetric(hL, 1)} kgf, Asym: ${asymHam.value}%` : ''})`);
    parts.push(`Razão I/Q (D: ${iqR.ratio}%, E: ${iqL.ratio}%)`);

    if (curVal > 0) {
      items.push({
        key: 'isometricStrength',
        title: 'Força Isométrica & Dinamometria (Quad/Isquios)',
        category: 'neuromuscular',
        latestDate: latest.date,
        latestDateFormatted: formatDateBr(latest.date),
        previousDate: previous?.date || null,
        previousDateFormatted: previous ? formatDateBr(previous.date) : null,
        currentValueFormatted: `${formatExactMetric(curVal, 1)} kgf total`,
        previousValueFormatted: prevVal !== null && prevVal > 0 ? `${formatExactMetric(prevVal, 1)} kgf total` : null,
        deltaPercent: delta !== null ? Number(delta.toFixed(1)) : null,
        status: delta === null ? 'neutral' : delta >= 0 ? 'positive' : 'negative',
        insight: `Quadríceps D/E (${formatExactMetric(qR, 1)}/${formatExactMetric(qL, 1)} kgf — Asym ${asymQuad.value}%), Isquiotibiais D/E (${formatExactMetric(hR, 1)}/${formatExactMetric(hL, 1)} kgf — Asym ${asymHam.value}%). Razão I/Q Direita: ${iqR.ratio}% (${iqR.status}), Esquerda: ${iqL.ratio}% (${iqL.status}). ${
          delta !== null
            ? `Variação global de força: ${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%.`
            : 'Referência inicial dinamométrica estabelecida.'
        }`,
      });
    }
  }

  // 3. CMJ (Salto com Contramovimento)
  const cmjList = [...(assessments.cmj || [])].sort((a, b) => parseDate(a.date) - parseDate(b.date));
  if (cmjList.length > 0) {
    const latest = cmjList[cmjList.length - 1];
    const previous = cmjList.length > 1 ? cmjList[cmjList.length - 2] : null;
    const curVal = latest.height || 0;
    const prevVal = previous?.height || null;
    const delta = prevVal && prevVal > 0 ? ((curVal - prevVal) / prevVal) * 100 : null;
    if (curVal > 0) {
      items.push({
        key: 'cmj',
        title: 'CMJ (Salto com Contramovimento)',
        category: 'neuromuscular',
        latestDate: latest.date,
        latestDateFormatted: formatDateBr(latest.date),
        previousDate: previous?.date || null,
        previousDateFormatted: previous ? formatDateBr(previous.date) : null,
        currentValueFormatted: `${formatExactMetric(curVal)} cm`,
        previousValueFormatted: prevVal !== null ? `${formatExactMetric(prevVal)} cm` : null,
        deltaPercent: delta !== null ? Number(delta.toFixed(1)) : null,
        status: delta === null ? 'neutral' : delta >= 0 ? 'positive' : 'negative',
        insight: delta === null
          ? 'Primeira quantificação da potência vertical dinâmica e do ciclo de estiramento-encurtamento.'
          : delta >= 0
            ? `Aumento na impulsão vertical (+${delta.toFixed(1)}%), indicando excelente frescor neuromuscular e potência concêntrica.`
            : `Redução na altura de salto (${delta.toFixed(1)}%), indicando potencial acúmulo de carga central ou fadiga neuromuscular.`,
      });
    }
  }

  // 4. Abalakov
  const abkList = [...(assessments.abalakov || [])].sort((a, b) => parseDate(a.date) - parseDate(b.date));
  if (abkList.length > 0) {
    const latest = abkList[abkList.length - 1];
    const previous = abkList.length > 1 ? abkList[abkList.length - 2] : null;
    const curVal = latest.height || 0;
    const prevVal = previous?.height || null;
    const delta = prevVal && prevVal > 0 ? ((curVal - prevVal) / prevVal) * 100 : null;
    if (curVal > 0) {
      items.push({
        key: 'abalakov',
        title: 'Salto Abalakov',
        category: 'neuromuscular',
        latestDate: latest.date,
        latestDateFormatted: formatDateBr(latest.date),
        previousDate: previous?.date || null,
        previousDateFormatted: previous ? formatDateBr(previous.date) : null,
        currentValueFormatted: `${formatExactMetric(curVal)} cm`,
        previousValueFormatted: prevVal !== null ? `${formatExactMetric(prevVal)} cm` : null,
        deltaPercent: delta !== null ? Number(delta.toFixed(1)) : null,
        status: delta === null ? 'neutral' : delta >= 0 ? 'positive' : 'negative',
        insight: delta === null
          ? 'Referência inicial de salto com auxílio coordenado dos braços.'
          : delta >= 0
            ? `Evolução positiva no Abalakov (+${delta.toFixed(1)}%), evidenciando boa coordenação e potência.`
            : `Queda no salto Abalakov (${delta.toFixed(1)}%), sugerindo observar fadiga e coordenação de membros superiores.`,
      });
    }
  }

  // 5. Drop Jump & RSI
  const djList = [...(assessments.dropJump || [])].sort((a, b) => parseDate(a.date) - parseDate(b.date));
  if (djList.length > 0) {
    const latest = djList[djList.length - 1];
    const previous = djList.length > 1 ? djList[djList.length - 2] : null;
    const curVal = latest.rsi || 0;
    const prevVal = previous?.rsi || null;
    const delta = prevVal && prevVal > 0 ? ((curVal - prevVal) / prevVal) * 100 : null;
    if (curVal > 0) {
      items.push({
        key: 'dropJump',
        title: 'Drop Jump & Índice RSI (Força Reativa)',
        category: 'neuromuscular',
        latestDate: latest.date,
        latestDateFormatted: formatDateBr(latest.date),
        previousDate: previous?.date || null,
        previousDateFormatted: previous ? formatDateBr(previous.date) : null,
        currentValueFormatted: `${formatExactMetric(curVal, 2)} RSI`,
        previousValueFormatted: prevVal !== null ? `${formatExactMetric(prevVal, 2)} RSI` : null,
        deltaPercent: delta !== null ? Number(delta.toFixed(1)) : null,
        status: delta === null ? 'neutral' : delta >= 0 ? 'positive' : 'negative',
        insight: delta === null
          ? 'Avaliação inicial da reatividade elástica e rigidez tendínea (fast SSC).'
          : delta >= 0
            ? `Ganho de reatividade elástica (+${delta.toFixed(1)}%), com tempo de contato eficiente e ótima conversão de impacto.`
            : `Queda no índice reativo (${delta.toFixed(1)}%), refletindo maior tempo de contato no solo ou redução temporária da rigidez elástica.`,
      });
    }
  }

  // 6. VO2 Máx & VAM
  const vo2List = [...(assessments.vo2max || [])].sort((a, b) => parseDate(a.date) - parseDate(b.date));
  if (vo2List.length > 0) {
    const latest = vo2List[vo2List.length - 1];
    const previous = vo2List.length > 1 ? vo2List[vo2List.length - 2] : null;
    const curVal = latest.vo2max || 0;
    const prevVal = previous?.vo2max || null;
    const delta = prevVal && prevVal > 0 ? ((curVal - prevVal) / prevVal) * 100 : null;
    if (curVal > 0) {
      items.push({
        key: 'vo2max',
        title: 'VO₂ Máximo & Capacidade Aeróbica',
        category: 'cardiorespiratory',
        latestDate: latest.date,
        latestDateFormatted: formatDateBr(latest.date),
        previousDate: previous?.date || null,
        previousDateFormatted: previous ? formatDateBr(previous.date) : null,
        currentValueFormatted: `${formatExactMetric(curVal)} ml/kg/min`,
        previousValueFormatted: prevVal !== null ? `${formatExactMetric(prevVal)} ml/kg/min` : null,
        deltaPercent: delta !== null ? Number(delta.toFixed(1)) : null,
        status: delta === null ? 'neutral' : delta >= 0 ? 'positive' : 'negative',
        insight: delta === null
          ? 'Baseline cardiorrespiratório registrado para estruturação de zonas metabólicas.'
          : delta >= 0
            ? `Expansão da potência aeróbica (+${delta.toFixed(1)}%), refletindo melhora no consumo máximo de oxigênio.`
            : `Ligeira retração no VO₂máx (${delta.toFixed(1)}%), sugerindo ajuste na periodização aeróbica ou recuperação de volume.`,
      });
    }
  }

  // 7. Velocidade / Sprint
  const speedList = [...(assessments.speed || [])].sort((a, b) => parseDate(a.date) - parseDate(b.date));
  if (speedList.length > 0) {
    const latest = speedList[speedList.length - 1];
    const previous = speedList.length > 1 ? speedList[speedList.length - 2] : null;
    const pickSpeed = (s: typeof latest) => s.speed30m || s.speed20m || s.speed10m || s.speed5m || 0;
    const curVal = pickSpeed(latest);
    const prevVal = previous ? pickSpeed(previous) : null;
    const delta = prevVal && prevVal > 0 ? ((curVal - prevVal) / prevVal) * 100 : null;
    if (curVal > 0) {
      items.push({
        key: 'speed',
        title: 'Velocidade & Aceleração',
        category: 'speed',
        latestDate: latest.date,
        latestDateFormatted: formatDateBr(latest.date),
        previousDate: previous?.date || null,
        previousDateFormatted: previous ? formatDateBr(previous.date) : null,
        currentValueFormatted: `${formatExactMetric(curVal)} m/s`,
        previousValueFormatted: prevVal !== null && prevVal > 0 ? `${formatExactMetric(prevVal)} m/s` : null,
        deltaPercent: delta !== null ? Number(delta.toFixed(1)) : null,
        status: delta === null ? 'neutral' : delta >= 0 ? 'positive' : 'negative',
        insight: delta === null
          ? 'Referência inicial de velocidade de deslocamento registrada.'
          : delta >= 0
            ? `Melhora na velocidade máxima/parcial (+${delta.toFixed(1)}%).`
            : `Oscilação na velocidade (${delta.toFixed(1)}%), indicando necessidade de ajustar densidade de sprints e recuperação.`,
      });
    }
  }

  // 8. Bioimpedância (Composição Corporal)
  const bioList = [...(assessments.bioimpedance || [])].sort((a, b) => parseDate(a.date) - parseDate(b.date));
  if (bioList.length > 0) {
    const latest = bioList[bioList.length - 1];
    const previous = bioList.length > 1 ? bioList[bioList.length - 2] : null;
    const curVal = latest.fatPercentage || 0;
    const prevVal = previous?.fatPercentage || null;
    const delta = prevVal && prevVal > 0 ? ((curVal - prevVal) / prevVal) * 100 : null;
    if (curVal > 0 || (latest.muscleMass && latest.muscleMass > 0)) {
      items.push({
        key: 'bioimpedance',
        title: 'Composição Corporal (Bioimpedância)',
        category: 'composition',
        latestDate: latest.date,
        latestDateFormatted: formatDateBr(latest.date),
        previousDate: previous?.date || null,
        previousDateFormatted: previous ? formatDateBr(previous.date) : null,
        currentValueFormatted: `${formatExactMetric(curVal)}% Gordura (${formatExactMetric(latest.muscleMass || 0)} kg músculo)`,
        previousValueFormatted: prevVal !== null ? `${formatExactMetric(prevVal)}% Gordura` : null,
        deltaPercent: delta !== null ? Number(delta.toFixed(1)) : null,
        status: delta === null ? 'neutral' : delta <= 0 ? 'positive' : 'negative',
        insight: delta === null
          ? 'Registro inicial de massa gorda, massa magra e hidratação corporal.'
          : delta <= 0
            ? 'Otimização favorável da composição corporal (redução de percentual de gordura e preservação da massa magra).'
            : 'Elevação no percentual de gordura corporal, indicando necessidade de alinhar aporte nutricional e gasto energético.',
      });
    }
  }

  const positiveItems = items.filter((i) => i.status === 'positive');
  const negativeItems = items.filter((i) => i.status === 'negative');

  const pros = positiveItems.length > 0
    ? positiveItems.map((i) => `${i.title}: ${i.currentValueFormatted} (${i.deltaPercent !== null ? `${i.deltaPercent >= 0 ? '+' : ''}${i.deltaPercent}%` : 'Consolidado'}) — ${i.insight}`)
    : ['Base de avaliações registrada nas capacidades monitoradas, permitindo comparação longitudinal nos próximos ciclos.'];

  const cons = negativeItems.length > 0
    ? negativeItems.map((i) => `${i.title}: ${i.currentValueFormatted} (${i.deltaPercent !== null ? `${i.deltaPercent}%` : 'Atenção'}) — ${i.insight}`)
    : ['Nenhuma queda relevante de rendimento detectada nas reavaliações disponíveis. Perfil físico mantendo estabilidade.'];

  const recommendations = [
    itemExists(items, 'imtp') && itemExists(items, 'cmj')
      ? 'Cruzamento neuromuscular: Manter o alinhamento entre a força máxima (IMTP) e a potência rápida (CMJ) para garantir transferência para os gestos esportivos.'
      : 'Complementar o próximo ciclo com testes de força máxima e salto vertical para fechar o perfil neuromuscular.',
    itemExists(items, 'dropJump')
      ? 'Reatividade elástica: O índice RSI orienta o volume de saltos pliométricos e a intensidade dos estímulos de velocidade.'
      : 'Incluir avaliações de Drop Jump para monitorar a rigidez tendínea e o controle elástico no impacto.',
    'Ajustar os blocos do próximo mesociclo considerando o equilíbrio entre os pontos fortes e os pontos de atenção listados acima.',
  ];

  const totalAssessmentsCount = (assessments.imtp?.length || 0) +
    (assessments.cmj?.length || 0) +
    (assessments.dropJump?.length || 0) +
    (assessments.vo2max?.length || 0) +
    (assessments.bioimpedance?.length || 0) +
    (assessments.isometricStrength?.length || 0) +
    (assessments.speed?.length || 0) +
    (assessments.abalakov?.length || 0);

  return {
    athleteName: athlete.name || 'Atleta',
    modality: athlete.modality || 'Modalidade não informada',
    generatedAt: new Date().toLocaleDateString('pt-BR'),
    totalAssessmentsCount,
    executiveSummary: { pros, cons, recommendations },
    items,
  };
}

function itemExists(items: AssessmentSummaryItem[], key: string): boolean {
  return items.some((i) => i.key === key);
}
