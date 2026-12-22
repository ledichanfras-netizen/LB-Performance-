
export interface UserWithPlan {
  id?: string;
  organizationId?: string;
  accountMode?: 'scoped';
  platformAdmin?: boolean;
  aiEnabled?: boolean;
  supervision?: boolean;
  supervisedName?: string;
  role: 'coach' | 'athlete';
  athleteId?: string;
  token?: string;
  plan?: 'free' | 'pro';
}

export type SideOption = 'Direito' | 'Esquerdo' | 'Bilateral';
export type PainTypeOption = 'Muscular' | 'Articular' | 'Tendão' | 'Ligamento' | 'Trauma' | 'Dor Tardia (DOMS)';
export type EvolutionStatusOption = 'Iniciou' | 'Aumentou' | 'Melhorou' | 'Resolvido';

export interface BodyMapRecord {
  id: string;
  date: string;
  regionId: string;
  regionName: string;
  side: SideOption;
  painLevel: number; // 0-10
  painType: PainTypeOption;
  evolution: EvolutionStatusOption;
  startDate?: string;
  notes?: string;
  recordedBy?: 'atleta' | 'coach' | 'fisioterapeuta';
}

export interface MedicalExam {
  id: string;
  date: string;
  title: string;
  category: 'Ressonância' | 'Ultrassom' | 'Raio-X' | 'Tomografia' | 'Exame de Sangue' | 'Laudo Médico' | 'Laudo Fisioterapêutico' | 'Outro';
  fileUrl: string;
  fileName: string;
  fileType: 'pdf' | 'image';
  fileSize?: string;
  notes?: string;
  injuryId?: string;
  recordedBy?: 'atleta' | 'coach' | 'fisioterapeuta' | string;
}

export interface InjuryEntry {
  id: string;
  date: string;
  description: string;
  status: 'Ativa' | 'Recuperada' | 'Observação';
  notes?: string;
  location?: 'Joelho' | 'Tornozelo' | 'Coxa Posterior' | 'Coxa Anterior' | 'Panturrilha' | 'Coluna/Lombar' | 'Ombro' | 'Pé/Articulação' | 'Outro' | string;
  severity?: 'Leve' | 'Moderada' | 'Grave' | 'Cirúrgica';
  estimatedReturnDate?: string;
  rehabStage?: 'Fisioterapia' | 'Transição Física' | 'Treino Assistido' | 'Retorno Pleno';
  side?: SideOption;
  painLevel?: number;
  painType?: PainTypeOption;
  evolution?: EvolutionStatusOption;
  startDate?: string;
  regionId?: string;
  examIds?: string[];
}

export type SportOption = 'Futebol' | 'Vôlei' | 'Basquete' | 'Tênis' | 'Corrida / Atletismo' | 'Ciclismo' | 'Natação' | 'Triatlo' | 'Handebol' | 'Outro';
export type MatchTypeOption = 'Jogo / Partida' | 'Prova / Corrida' | 'Torneio / Etapa' | 'Amistoso' | 'Treino Tático / Simulado';
export type MatchPriorityOption = 'A' | 'B' | 'C'; // A = Alvo Principal, B = Preparatória, C = Secundária
export type MatchResultOption = 'Vitória' | 'Derrota' | 'Empate' | 'Concluído' | 'Pódio' | 'DNF' | 'Pendente';

export interface SportSpecificData {
  // Coleta de Modalidades de Coletivo / Quadra (Futebol, Vôlei, Basquete, Handebol)
  minutesPlayed?: number;
  goalsScored?: number;
  assists?: number;
  setsPlayed?: number;
  pointsScored?: number;
  
  // Coleta de Modalidades Endurance / Individuais (Corrida, Ciclismo, Natação, Tênis)
  distanceKm?: number;
  paceAvg?: string; // e.g. "4:15 min/km"
  elevationGainMeters?: number;
  rankPosition?: string; // e.g. "3º Geral", "1º Categoria"
  gamesWon?: number;
  firstServePct?: number;
}

export interface MatchEvent {
  id: string;
  athleteId: string;
  title: string;
  sport: SportOption;
  type: MatchTypeOption;
  date: string; // YYYY-MM-DD
  time?: string; // HH:MM
  opponentOrEventName?: string;
  location?: string;
  venueType: 'Casa' | 'Fora' | 'Neutro';
  priority: MatchPriorityOption;
  status: 'Agendado' | 'Concluído' | 'Cancelado';
  
  // Coleta Pré-Jogo / Pré-Prova
  preGameTargetReadiness?: number; // e.g. 80
  preGameReadinessScore?: number; // Real collected on match day
  preGameCheckinDone?: boolean;
  preGameNotes?: string;

  achievement?: import('./utils/achievements').Achievement;
  achievementReview?: 'dismissed';
  // Coleta Pós-Jogo / Pós-Prova
  result?: MatchResultOption;
  scoreOrTime?: string; // e.g. "3x1", "2h45min", "6-3 / 6-4"
  durationMinutes?: number;
  postRpe?: number; // 0-10 (PSE Pós)
  postLoad?: number; // duration * RPE
  sorenessPost?: number; // 1-5
  travelFatiguePost?: number; // 1-5
  sportSpecificData?: SportSpecificData;
  postGameNotes?: string;
}

export interface PerformanceTargets {
  cmjTargetCm?: number;
  imtpRelTargetKgfKg?: number;
  adherenceTargetPct?: number;
  maxAsymmetryPct?: number;
  targetFatPct?: number;
}

export type MatveevPhaseKey = 'general' | 'specific' | 'competitive' | 'transition';

export interface MatveevPhaseConfig {
  key: MatveevPhaseKey;
  label: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  focus: string;
}

export interface MatveevPlan {
  phases: MatveevPhaseConfig[];
  updatedAt?: string;
}

export interface Athlete {
  followUpType?: import('./utils/followUp').FollowUpType;
  reassessmentPlan?: import('./utils/reassessment').ReassessmentPlan | null;
  syncRevision?: string;
  historyComplete?: boolean;
  historyWorkoutCount?: number;
  id: string;
  name: string;
  dob: string;
  gender: 'M' | 'F';
  photoUrl?: string;
  injuryHistory: string; // Maintain for backward compatibility/summary
  injuries?: InjuryEntry[]; 
  bodyMapRecords?: BodyMapRecord[];
  medicalExams?: MedicalExam[];
  matches?: MatchEvent[];
  periodizationStart?: string; 
  periodizationEnd?: string;
  matveevPlan?: MatveevPlan;
  trainingDays?: number[]; // [0, 1, 2, 3, 4, 5, 6] for Sun-Sat
  academyDays?: number[]; // [0, 1, 2, 3, 4, 5, 6] for Sun-Sat (academia)
  courtDays?: number[]; // [0, 1, 2, 3, 4, 5, 6] for Sun-Sat (campo/quadra)
  modality: string; 
  team?: string;
  competitiveLevel?: 'amador' | 'competitivo' | 'elite';
  position?: string;
  category?: string;
  weight?: number;
  height?: number;
  goal?: string;
  performanceTargets?: PerformanceTargets;
  weeklyFrequency?: number;
  isTournamentMode?: boolean;
  anamnesis?: AnamnesisRecord[];
  assessments: {
    bioimpedance: Bioimpedance[];
    isometricStrength: IsometricStrength[];
    imtp: Imtp[];
    cmj: Cmj[];
    dropJump: DropJump[];
    abalakov?: Cmj[];
    vo2max: Vo2max[];
    speed: Speed[];
    postural?: PosturalAssessment[];
  };
  wellness: WellnessEntry[];
  workouts: Workout[];
  externalSessions?: ExternalSession[];
}

export interface WellnessEntry {
  id: string;
  date: string;
  fatigue: number; 
  sleep: number;   
  stress: number;  
  soreness: number; 
  sorenessType?: 'doms' | 'symptom';
  sorenessRegions?: string[];
  sorenessNotes?: string;
  mood: number;    
  cognitiveLoad: number; 
  travelFatigue?: number; // 1-5
  sleepQuality?: number;  // 1-5
  readinessScore?: number; 
  menstrualPhase?: 'Folicular' | 'Ovulatória' | 'Lútea' | 'Menstruação' | 'Nenhuma';
  menstrualSymptoms?: string[];
  hrv?: number;
  sleepHoursFormatted?: string;
  sleepStartTime?: string;      // e.g. "23:00"
  wakeUpTime?: string;          // e.g. "07:00"
  calculatedSleepHours?: number; // e.g. 8.0
  isMatchDay?: boolean;
  emotionalReadiness?: number;  // 0-10
  psychologicalReadiness?: number; // 0-10
  psychologyNotes?: string;     // Parecer da Psicologia Esportiva
}

export interface ExternalSession {
  id: string;
  activity?: string;
  time?: string;
  distanceKm?: number | null;
  competitionId?: string;
  date: string;
  type: 'tecnico' | 'tatico' | 'jogo' | 'amistoso' | 'recuperacao';
  durationMinutes: number;
  rpe: number;
  notes?: string;
  load: number; // duration * rpe
}

export interface ExerciseSet {
  id: string;
  side?: 'left' | 'right';
  reps: number;
  weight: number;
  rpe: number; 
  isCompleted?: boolean;
  distance?: number;
  timeSeconds?: number;
  speedKmh?: number;
  inclinePercent?: number;
  intensity?: number;
  technicalQuality?: 'excellent' | 'good' | 'attention' | 'poor';
}

export type AdvancedExecutionMethod = 
  | 'standard' 
  | 'cluster' 
  | 'rest_pause' 
  | 'complex_contrast'
  | 'drop_set'
  | 'bi_set'
  | 'tri_set'
  | 'super_set'
  | 'gvt'
  | 'myo_reps'
  | 'wave_loading'
  // Métodos Específicos de Quadra e Campo (Físico)
  | 'sprint_rsa'
  | 'pyramid_field'
  | 'fartlek'
  | 'shuttle_run';

export interface AerobicPrescription {
  goal: 'warmup' | 'base' | 'recovery';
  target: 'time' | 'distance';
  minutes: number;
  distanceKm: number;
  speedKmh?: number;
  inclinePercent?: number;
  intensity?: string;
}

export interface PrescribedExercise {
  aerobic?: AerobicPrescription;
  capacity?: string;
  method?: string;
  prescriptionRole?: string;
  id: string;
  lateralType?: 'Unilateral' | 'Bilateral' | 'N/A';
  sidePrescriptions?: {
    left: { sets: number; reps: string; weight: string };
    right: { sets: number; reps: string; weight: string };
  };
  startingSide?: 'left' | 'right';
  name: string;
  muscleGroup: string;
  sets: number;
  reps: string; 
  repsType?: 'reps' | 'time' | 'meters';
  weight: string;
  rest?: string;
  notes?: string;
  performedSets?: ExerciseSet[]; 
  painLevel?: number; // 0-10
  isSimpleEntry?: boolean;
  order_index?: number;
  videoUrl?: string;
  imageUrl?: string;
  trainingMode?: 'strength' | 'speed' | 'court' | 'conditioning';
  metricType?: 'load' | 'sprint' | 'drill' | 'interval';
  distanceMeters?: number;
  targetIntensity?: number;
  recoverySeconds?: number;
  defaultExecutionTime?: string;
  fieldUnit?: 'meters' | 'time' | 'reps';
  workRestRatio?: string;
  totalDistanceMeters?: number;

  // Métodos Avançados de Força & Potência (Cluster, Contraste Francês, Complex PAP, Rest-Pause)
  conditioningProtocol?: ConditioningProtocol;
  executionMethod?: AdvancedExecutionMethod;
  clusterReps?: string; // ex: "2+2+2", "3+3"
  intraSetRest?: number; // micro-pausa em segundos (ex: 15, 20, 30)
  blockGroupId?: string; // ID de agrupamento de complexo (ex: "complex_1")
  blockTag?: string; // "1A", "1B", "1C", "1D" (até 4 exercícios no Francês)
  blockType?: 'french_contrast' | 'pap_classic' | 'custom_complex';
  blockRole?: string; // ex: "1A: Carga Pesada (PAP)", "1B: Pliometria com Carga", "1C: Velocidade Balística", "1D: Pliometria Reativa (RSI)"
  blockRest?: string; // Descanso ao final do round/bloco (ex: "3m30s", "4min")

  // Estrutura de Treino de Corrida e Campo por Blocos (Passos e Intervalos)
  isStructuredRunning?: boolean;
  runningBlocks?: RunningBlock[];
}

export type RunningStepType = 'warmup' | 'sprint' | 'interval' | 'recovery_active' | 'recovery_rest' | 'cooldown';

export interface RunningStep {
  id: string;
  type: RunningStepType;
  label: string;
  targetType: 'distance' | 'time' | 'open';
  targetValue: number;
  targetUnit: 'm' | 'km' | 's' | 'min';
  intensityTarget?: string;
  notes?: string;
  isCompleted?: boolean;
  actualTimeSeconds?: number;
  actualDistanceMeters?: number;
}

export interface RunningBlock {
  id: string;
  name: string;
  repeatCount: number;
  steps: RunningStep[];
  blockRestSeconds?: number;
  blockRestLabel?: string;
  notes?: string;
  isCompleted?: boolean;
}

export interface Workout {
  prescriptionObjective?: string;
  prescriptionRationale?: string;
  estimatedDurationMinutes?: number;
  id: string;
  date: string;
  name: string;
  phase: string;
  status: 'planned' | 'completed' | 'in_progress' | 'missed';
  missedReason?: string;
  exercises: PrescribedExercise[];
  totalLoad?: number; 
  rpe?: number; 
  durationMinutes?: number; 
  monotony?: number | null;
  strain?: number | null;
  feedback?: string;
  trainerNotes?: string;
  updatedAt?: string;
  createdAt?: string;
  // Campos de postagem estilo Strava / Mural da Comunidade
  photoUrl?: string;
  socialCaption?: string;
  isPostedToFeed?: boolean;
  kudosCount?: number;
  kudosUsers?: string[];
}

export interface SocialFeedPost {
  id: string;
  workoutId: string;
  athleteId: string;
  athleteName: string;
  athletePhoto?: string;
  modality?: string;
  competitiveLevel?: string;
  workoutName: string;
  phase?: string;
  date: string;
  durationMinutes?: number;
  totalLoad: number;
  rpe?: number;
  exercisesCount: number;
  completedSetsCount: number;
  photoUrl?: string;
  caption?: string;
  kudos: string[]; // Nomes ou IDs dos usuários que deram kudos (🔥)
  comments?: Array<{
    id: string;
    userName: string;
    text: string;
    timestamp: string;
  }>;
  createdAt: string;
}

export interface Assessment {
  id: string;
  date: string;
  observations?: string;
}

export interface Bioimpedance extends Assessment {
  weight: number; 
  fatPercentage: number;
  muscleMass: number; 
  visceralFat: number;
  hydration: number; 
  basalMetabolism?: number;
  metabolicAge?: number;
  boneMass?: number;
  physiqueRating?: number;
  // Segmented Fat %
  fatArmR?: number;
  fatArmL?: number;
  fatLegR?: number;
  fatLegL?: number;
  fatTrunk?: number;
  // Segmented Muscle kg
  muscleArmR?: number;
  muscleArmL?: number;
  muscleLegR?: number;
  muscleLegL?: number;
  muscleTrunk?: number;
}

export interface MuscleAssessmentDetails {
  repetitions?: number;
  peakForce?: number;
  relativePeakForce?: number;
  timeToPeakForce?: number;
  meanForce?: number;
  
  // Pico values
  forcePico?: number;
  rfdPico?: number;
  impulsePico?: number;
  forceMeanPico?: number;
  
  // @100ms
  force100?: number;
  rfd100?: number;
  impulse100?: number;
  forceMean100?: number;
  
  // @200ms
  force200?: number;
  rfd200?: number;
  impulse200?: number;
  forceMean200?: number;
  
  // @300ms
  force300?: number;
  rfd300?: number;
  impulse300?: number;
  forceMean300?: number;
}

export interface IsometricStrength extends Assessment {
  halfSquatKgf?: number;
  quadricepsR: number; 
  quadricepsL: number; 
  hamstringsR: number; 
  hamstringsL: number; 
  iqRatioR?: number; 
  iqRatioL?: number; 
  quadricepsDetailsR?: MuscleAssessmentDetails;
  quadricepsDetailsL?: MuscleAssessmentDetails;
  hamstringsDetailsR?: MuscleAssessmentDetails;
  hamstringsDetailsL?: MuscleAssessmentDetails;
}

export interface ImtpAiDetails {
  benchmarks: string;
  classification: {
    peakForceClass: string;
    relativeForceClass: string;
    rfdClass: string;
    efficiencyClass: string;
  };
  diagnostico: string;
  priorities: {
    title: string;
    method: string;
    parameters: string;
    exercises: string;
    kpi: string;
  }[];
  versionTechnical: string;
  versionAthlete: string;
  projections: {
    shortTerm: string;
    mediumTerm: string;
    longTerm: string;
  };
}

export interface Imtp extends Assessment {
  legacyReviewRequired?: boolean;
  force100?: number;
  force200?: number;
  force300?: number;
  weight?: number;              // Peso do Atleta (kg)
  peakForce: number;            // Força Máxima (KG/KGF)
  relativePeakForce?: number;   // Força Máxima Relativa
  timeToPeakForce?: number;     // Tempo até a Força Máxima (ms)
  meanForce?: number;           // Força Média (KG/KGF)
  rfdPeak?: number;             // RFD Pico (N/s)
  rfd100?: number;              // RFD @ 100ms (N/s)
  rfd200?: number;              // RFD @ 200ms (N/s)
  rfd300?: number;              // RFD @ 300ms (N/s)
  impulsePeak?: number;         // Impulso total (Ns)
  impulse100?: number;          // Impulso @ 100ms (Ns)
  impulse200?: number;          // Impulso @ 200ms (Ns)
  impulse300?: number;          // Impulso @ 300ms (Ns)
  aiDetails?: ImtpAiDetails;    // Laudo Científico Avançado por IA
}

export interface Cmj extends Assessment {
  height: number; 
  power: number; 
  depth: number; 
  flightTime: number; 
  weight?: number;
  rsi?: number; 
  averageForce?: number;
}

export interface DropJump extends Assessment {
  weight?: number;          // Peso
  dropHeight: number;       // Altura da queda (pré-definida para 30cm)
  jumpHeight: number;       // Altura do salto
  flightTime: number;       // Tempo de vôo
  contactTime?: number;     // Tempo de contato (ms)
  meanForce?: number;       // Força Média
  meanPower?: number;       // Potência Média
  stiffness?: number;       // Rigidez
  rsi: number;              // RSI
}

export interface Vo2max extends Assessment {
  weight?: number;
  vo2max: number; 
  maxHeartRate: number; 
  thresholdHeartRate: number; 
  maxSpeed: number; 
  thresholdSpeed: number; 
  vam?: number; 
  rec10s?: number; 
  rec30s?: number; 
  rec60s?: number; 
  maxVentilation?: number; 
  score?: number; 
}

export interface Speed extends Assessment {
  time5m?: number;
  time10m?: number;
  time20m?: number;
  time30m?: number;
  speed5m?: number;
  speed10m?: number;
  speed20m?: number;
  speed30m?: number;
}

export type AssessmentType = 'bioimpedance' | 'isometricStrength' | 'imtp' | 'cmj' | 'dropJump' | 'abalakov' | 'vo2max' | 'speed' | 'postural';

export interface PosturalDeviation {
  regiao: string;
  desvio: string;
  gravidade: 'Leve' | 'Moderado' | 'Severo';
  compensacao: string;
}

export interface PosturalCorrectiveExercise {
  nome: string;
  series: string;
  tempo?: string;
  reps?: string;
  instrucoes: string;
}

export interface PosturalAiDetails {
  desvios: PosturalDeviation[];
  conclusao: string;
  exerciciosMobilidade: PosturalCorrectiveExercise[];
  exerciciosFortalecimento: PosturalCorrectiveExercise[];
  ergonomia: string[];
}

export interface PosturalAssessment extends Assessment {
  painZones: string[];
  presetType: string;
  notes?: string;
  photoAnterior?: string;
  photoLateral?: string;
  photoPosterior?: string;
  aiDetails?: PosturalAiDetails;
}

export interface IQRatioStatus {
  ratio: number;
  status: 'Ideal' | 'Atenção' | 'Desequilíbrio' | 'Risco Crítico';
  color: string;
}

export interface AsymmetryStatus {
  value: number;
  status: 'Aceitável' | 'Atenção' | 'Crítico';
  color: string;
}

export interface AnamnesisRecord {
  id: string;
  athleteId: string;
  date: string;
  
  // Dados do Atleta (snapshot ou extras)
  athleteName?: string;
  dob?: string;
  athleteAge?: number;
  athleteGender?: 'M' | 'F';
  phone?: string;
  modality?: string;
  categoryOrPosition?: string;
  teamOrClub?: string;
  competitiveLevel?: 'recreativo' | 'competitivo' | 'alto_rendimento';
  emergencyContact?: string;
  emergencyPhone?: string;

  // 1. Triagem de Segurança Cardiovascular (PAR-Q+ / ACSM)
  cardio: {
    chestPainExercise: boolean;     // 1.1 Dor no peito em exercício
    chestPainRest: boolean;         // 1.2 Dor no peito em repouso
    dizzinessOrFainting: boolean;   // 1.3 Tonturas / desmaios
    hypertensionOrArrhythmia: boolean; // 1.4 Pressão alta / arritmia / sopro
    asthmaOrDyspnea: boolean;       // 1.5 Asma / bronquite / falta de ar
    familySuddenDeath: boolean;     // 1.6 Morte súbita familiar < 50 anos
    continuousMedication: boolean;  // 1.7 Medicamento contínuo
    medicationDetails?: string;     // Qual(is) medicamento(s)
  };

  // 2. Histórico Ortopédico, Lesões Recentes e Dor Atual (FIFA Medical)
  orthopedic: {
    hasInjuryPast12Months: boolean; // 2.1 Teve lesão nos últimos 12 meses
    injuryDetails?: {
      ankleFoot?: { has: boolean; side?: 'Dir' | 'Esq' | 'Ambos'; type?: string };
      knee?: { has: boolean; side?: 'Dir' | 'Esq' | 'Ambos'; type?: string };
      thighHamstring?: { has: boolean; side?: 'Dir' | 'Esq' | 'Ambos'; type?: string };
      hipPubis?: { has: boolean; side?: 'Dir' | 'Esq' | 'Ambos'; type?: string };
      spine?: { has: boolean; region?: string };
      shoulderUpperLimb?: { has: boolean; side?: 'Dir' | 'Esq' | 'Ambos'; type?: string };
      otherNotes?: string;
    };
    hasSurgery: boolean;            // 2.2 Cirurgia ortopédica
    surgeryDetails?: string;
    hasCurrentPain: boolean;        // 2.3 Dor ou incômodo hoje
    painLocation?: string;
    painLevel: number;              // 0 a 10 (EVA)
  };

  // 3. Rotina de Treino, Sono e Recuperação
  routine: {
    weeklyTrainingDays: string;     // '1-2x' | '3-4x' | '5-6x' | 'todos'
    sleepHours: string;             // '<6h' | '6-8h' | '>8h'
    sleepQuality: string;           // 'ruim' | 'regular' | 'bom'
    intenseTrainingPast24h: boolean; // Treinou forte nas últimas 24h
    usesSupplements: boolean;       // Usa suplementos
    supplementsDetails?: string;
    waterIntake: string;            // '<1.5L' | '1.5-2.5L' | '>2.5L'
  };

  // 4. Objetivo Principal do Atleta / Aluno
  mainGoal: 'performance' | 'prevencao' | 'saude' | 'retorno' | 'estetica' | string;
  mainGoalOther?: string;

  // 5. Declaração
  declaredTruthful: boolean;
  signatureName?: string;
  signatureDate: string;

  // Rodapé Técnico
  technicalResponsible: {
    name: string;
    cred: string;
  };
}

// ==========================================
// LB PERFORMANCE DECISION MATRIX TYPES
// ==========================================

export type DecisionPriority = 'Critica' | 'Alta' | 'Media' | 'Baixa' | 'Normal';

export type DecisionConduct = 'dose_principal' | 'microdose' | 'monitorar';

export type DecisionConfidence = 'Alta' | 'Moderada' | 'Baixa';

export type DecisionCategory = 
  | 'forca_maxima'
  | 'taxa_desenvolvimento_forca'
  | 'potencia_cmj'
  | 'forca_reativa_dj'
  | 'assimetria_prevencao'
  | 'velocidade_sprint'
  | 'capacidade_aerobica'
  | 'controle_carga_recuperacao';

export interface AttentionSignal {
  id: string;
  type: 'dor' | 'assimetria' | 'queda_performance' | 'prontidao_baixa' | 'acwr_elevado' | 'qualidade_teste';
  title: string;
  severity: 'critico' | 'atencao' | 'moderado';
  description: string;
  actionRecommendation: string;
}

export interface DecisionMatrixRow {
  id: string;
  category: DecisionCategory;
  finding: string;              // Achado (ex: "Força Rápida / TDF Reduzida")
  problemStatement?: string;    // Problema Ficha-Mãe
  metricValue?: string | number;// Valor mensurado real (se do atleta)
  targetBenchmark?: string;     // Valor padrão ou referência
  context: string;              // Contexto (ex: "Atleta de voleibol / meio de temporada")
  hypothesis: string;           // Hipótese Fisiológica (ex: "Déficit de taxa de disparo de unidades rápidas")
  priority: DecisionPriority;   // Nível de Prioridade / Intervenção (Crítica, Alta, Média, Baixa, Normal)
  confidence?: DecisionConfidence; // Nível de Confiança da Evidência (Alta, Moderada, Baixa)
  evidence?: string;            // Evidência Longitudinal ou Transversal
  conduct?: DecisionConduct;    // Conduta: Dose Principal (1), Microdose (1-2), Monitorar
  intervention: string;         // Intervenção Prescrita
  practicalDetails?: string[];  // Exercícios sugeridos, séries, repetições, intervalos e dosagens
  monitoring: string;           // Monitoramento (ex: "IMTP a cada 3 semanas")
  reassessmentTimeline?: string;// Prazo da Reavaliação (ex: "3 a 4 semanas")
  transfer: string;             // Transferência Esportiva (ex: "Sustentação de duelo corporal e aceleração")
  evidenceReference?: string;   // Referência científica (ex: "Comfort et al., Stone et al.")
  status?: 'detectado' | 'normal' | 'otimo'; // Para o diagnóstico dinâmico do atleta
  isAttentionSignal?: boolean;  // Se deve constar no quadro de Sinais de Atenção
}




export interface ConditioningProtocol { environment: "field" | "treadmill" | "bike"; blocks: { phase?:"warmup"|"work"|"cooldown"; repetitions:number; stages:number[]; unit:"meters"|"seconds"; pauseSeconds:number; blockPauseSeconds:number }[]; }
