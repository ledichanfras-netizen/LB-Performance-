import type { Athlete } from '../types';
import { formatExactMetric } from './chartMetricFormat';

export type AssessmentSummaryItem = {
  key: string;
  title: string;
  category: 'neuromuscular' | 'cardiorespiratory' | 'composition';
  latestDate: string;
  previousDate: string | null;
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
  const time = new Date(d).getTime();
  return Number.isFinite(time) ? time : 0;
}

export function generateComprehensiveReassessmentReport(athlete: Athlete): ComprehensiveReassessmentReport {
  const assessments = athlete?.assessments || {};
  const items: AssessmentSummaryItem[] = [];

  // 1. IMTP (Força Máxima / Relativa)
  const imtpList = [...(assessments.imtp || [])].sort((a, b) => parseDate(a.date) - parseDate(b.date));
  if (imtpList.length > 0) {
    const latest = imtpList[imtpList.length - 1];
    const previous = imtpList.length > 1 ? imtpList[imtpList.length - 2] : null;
    const curVal = latest.relativePeakForce || (latest.peakForce && athlete.weight ? latest.peakForce / athlete.weight : latest.peakForce) || 0;
    const prevVal = previous ? (previous.relativePeakForce || (previous.peakForce && athlete.weight ? previous.peakForce / athlete.weight : previous.peakForce) || 0) : null;
    const unit = latest.relativePeakForce ? 'kgf/kg' : 'kgf';
    const delta = prevVal && prevVal > 0 ? ((curVal - prevVal) / prevVal) * 100 : null;

    items.push({
      key: 'imtp',
      title: 'IMTP (Força Máxima Isométrica)',
      category: 'neuromuscular',
      latestDate: latest.date,
      previousDate: previous?.date || null,
      currentValueFormatted: `${formatExactMetric(curVal, latest.relativePeakForce ? 2 : 1)} ${unit}`,
      previousValueFormatted: prevVal !== null ? `${formatExactMetric(prevVal, latest.relativePeakForce ? 2 : 1)} ${unit}` : null,
      deltaPercent: delta !== null ? Number(delta.toFixed(1)) : null,
      status: delta === null ? 'neutral' : delta >= 0 ? 'positive' : 'negative',
      insight: delta === null
        ? 'Ponto de referência inicial estabelecido para a produção de força máxima.'
        : delta >= 0
        ? `Evolução favorável de força (+${delta.toFixed(1)}%), demonstrando boa adaptação ao estímulo de cadeia isométrica.`
        : `Queda pontual de força (${delta.toFixed(1)}%), sugerindo necessidade de monitorar fadiga acumulada e recuperação prévia.`,
    });
  }

  // 2. CMJ (Salto com Contramovimento)
  const cmjList = [...(assessments.cmj || [])].sort((a, b) => parseDate(a.date) - parseDate(b.date));
  if (cmjList.length > 0) {
    const latest = cmjList[cmjList.length - 1];
    const previous = cmjList.length > 1 ? cmjList[cmjList.length - 2] : null;
    const curVal = latest.height || 0;
    const prevVal = previous?.height || null;
    const delta = prevVal && prevVal > 0 ? ((curVal - prevVal) / prevVal) * 100 : null;

    items.push({
      key: 'cmj',
      title: 'CMJ (Salto com Contramovimento)',
      category: 'neuromuscular',
      latestDate: latest.date,
      previousDate: previous?.date || null,
      currentValueFormatted: `${formatExactMetric(curVal, 1)} cm`,
      previousValueFormatted: prevVal !== null ? `${formatExactMetric(prevVal, 1)} cm` : null,
      deltaPercent: delta !== null ? Number(delta.toFixed(1)) : null,
      status: delta === null ? 'neutral' : delta >= 0 ? 'positive' : 'negative',
      insight: delta === null
        ? 'Primeira quantificação da potência vertical dinâmica e do ciclo de estiramento-encurtamento.'
        : delta >= 0
        ? `Aumento na impulsão vertical (+${delta.toFixed(1)}%), indicando excelente frescor neuromuscular e potência concêntrica.`
        : `Redução na altura de salto (${delta.toFixed(1)}%), indicando potencial acúmulo de carga central ou déficit transiente de potência.`,
    });
  }

  // 3. Drop Jump & RSI
  const djList = [...(assessments.dropJump || [])].sort((a, b) => parseDate(a.date) - parseDate(b.date));
  if (djList.length > 0) {
    const latest = djList[djList.length - 1];
    const previous = djList.length > 1 ? djList[djList.length - 2] : null;
    const curVal = latest.rsi || 0;
    const prevVal = previous?.rsi || null;
    const delta = prevVal && prevVal > 0 ? ((curVal - prevVal) / prevVal) * 100 : null;

    items.push({
      key: 'dropJump',
      title: 'Drop Jump & Índice RSI (Força Reativa)',
      category: 'neuromuscular',
      latestDate: latest.date,
      previousDate: previous?.date || null,
      currentValueFormatted: `${formatExactMetric(curVal, 2)} RSI`,
      previousValueFormatted: prevVal !== null ? `${formatExactMetric(prevVal, 2)} RSI` : null,
      deltaPercent: delta !== null ? Number(delta.toFixed(1)) : null,
      status: delta === null ? 'neutral' : delta >= 0 ? 'positive' : 'negative',
      insight: delta === null
        ? 'Avaliação inicial da reatividade elástica e rigidez tendínea (fast SSC).'
        : delta >= 0
        ? `Ganho de reatividade elástica (+${delta.toFixed(1)}%), com tempo de contato eficiente e ótima conversão de impacto.`
        : `Queda no índice reativo (${delta.toFixed(1)}%), refletindo maior tempo de contato no solo ou perda de rigidez elástica temporária.`,
    });
  }

  // 4. VO2 Máx & VAM
  const vo2List = [...(assessments.vo2max || [])].sort((a, b) => parseDate(a.date) - parseDate(b.date));
  if (vo2List.length > 0) {
    const latest = vo2List[vo2List.length - 1];
    const previous = vo2List.length > 1 ? vo2List[vo2List.length - 2] : null;
    const curVal = latest.vo2max || 0;
    const prevVal = previous?.vo2max || null;
    const delta = prevVal && prevVal > 0 ? ((curVal - prevVal) / prevVal) * 100 : null;

    items.push({
      key: 'vo2max',
      title: 'VO₂ Máximo & Capacidade Aeróbica',
      category: 'cardiorespiratory',
      latestDate: latest.date,
      previousDate: previous?.date || null,
      currentValueFormatted: `${formatExactMetric(curVal, 1)} ml/kg/min`,
      previousValueFormatted: prevVal !== null ? `${formatExactMetric(prevVal, 1)} ml/kg/min` : null,
      deltaPercent: delta !== null ? Number(delta.toFixed(1)) : null,
      status: delta === null ? 'neutral' : delta >= 0 ? 'positive' : 'negative',
      insight: delta === null
        ? 'Baseline cardiorespiratório registrado para estruturação de limiares e zonas de endurance.'
        : delta >= 0
        ? `Expansão da potência aeróbica (+${delta.toFixed(1)}%), refletindo melhora no consumo máximo de oxigênio.`
        : `Estagnação ou ligeira retração no VO₂máx (${delta.toFixed(1)}%), sugerindo ajuste na periodização aeróbica ou recuperação da base de volume.`,
    });
  }

  // 5. Bioimpedância (Composição Corporal)
  const bioList = [...(assessments.bioimpedance || [])].sort((a, b) => parseDate(a.date) - parseDate(b.date));
  if (bioList.length > 0) {
    const latest = bioList[bioList.length - 1];
    const previous = bioList.length > 1 ? bioList[bioList.length - 2] : null;
    const curVal = latest.fatPercentage || 0;
    const prevVal = previous?.fatPercentage || null;
    const delta = prevVal && prevVal > 0 ? ((curVal - prevVal) / prevVal) * 100 : null; // negative fat delta is positive for body composition

    items.push({
      key: 'bioimpedance',
      title: 'Composição Corporal (Bioimpedância)',
      category: 'composition',
      latestDate: latest.date,
      previousDate: previous?.date || null,
      currentValueFormatted: `${formatExactMetric(curVal, 1)}% Gordura (${formatExactMetric(latest.muscleMass || 0, 1)} kg músculo)`,
      previousValueFormatted: prevVal !== null ? `${formatExactMetric(prevVal, 1)}% Gordura` : null,
      deltaPercent: delta !== null ? Number(delta.toFixed(1)) : null,
      status: delta === null ? 'neutral' : delta <= 0 ? 'positive' : 'negative',
      insight: delta === null
        ? 'Registro inicial de massa gorda, massa magra e hidratação celular.'
        : delta <= 0
        ? 'Otimização favorável da composição corporal (redução percentual de gordura e preservação da massa magra).'
        : 'Elevação no percentual de gordura corporal, indicando necessidade de alinhar o aporte nutricional com a gasta energética do ciclo.',
    });
  }

  const positiveItems = items.filter((i) => i.status === 'positive');
  const negativeItems = items.filter((i) => i.status === 'negative');

  const pros = positiveItems.length > 0
    ? positiveItems.map((i) => `${i.title}: ${i.currentValueFormatted} (${i.deltaPercent !== null ? `+${i.deltaPercent}%` : 'Consolidado'}) — ${i.insight}`)
    : ['Base inicial de reavaliações estruturada com sucesso em todas as capacidades monitoradas.'];

  const cons = negativeItems.length > 0
    ? negativeItems.map((i) => `${i.title}: ${i.currentValueFormatted} (${i.deltaPercent !== null ? `${i.deltaPercent}%` : 'Atenção'}) — ${i.insight}`)
    : ['Nenhuma queda expressiva de rendimento detectada nas reavaliações recentes. O perfil neuromuscular e metabólico mantém estabilidade.'];

  const recommendations = [
    itemExists(items, 'imtp') && itemExists(items, 'cmj')
      ? 'Cruzamento neuromuscular: Manter o alinhamento entre a força máxima isométrica (IMTP) e a potência concêntrica rápida (CMJ) para garantir máxima transferência para os gestos esportivos.'
      : 'Recomenda-se complementar o ciclo com testes de força máxima e salto para fechar o perfil neuromuscular.',
    itemExists(items, 'dropJump')
      ? 'Reatividade elástica: O índice RSI orienta o volume de saltos pliométricos e a intensidade dos estímulos de velocidade de deslocamento.'
      : 'Incluir avaliações de Drop Jump para monitorar a rigidez tendínea e o risco de sobrecarga articular.',
    'Ajustar os blocos de treinamento da próxima fase ponderando as oscilações apontadas no balanço de prós e contras.',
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
