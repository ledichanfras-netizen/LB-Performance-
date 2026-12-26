import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarCheck2,
  CalendarDays,
  CalendarOff,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  DollarSign,
  Download,
  Edit3,
  FileImage,
  Pause,
  Play,
  Plus,
  Repeat,
  Search,
  Share2,
  Trash2,
  UserMinus,
  Users,
  Wallet,
  X,
  AlertCircle,
  RotateCcw,
} from 'lucide-react';
import toast from 'react-hot-toast';
import BrazilianDateInput from './BrazilianDateInput';
import type { Athlete, UserWithPlan } from '../types';
import { parseMoneyToCents } from '../utils/billingPeriod';
import {
  renderClosingStatementJpeg,
  shareJpegIfSupported,
  triggerJpegDownload,
  type ClosingStatementExportData,
  type ExportNotDoneRow,
  type RenderedClosingJpeg,
} from '../utils/agendaClosingExport';

type AgendaColor = 'emerald' | 'blue' | 'amber' | 'violet' | 'rose' | 'cyan';
type SessionStatus = 'scheduled' | 'completed' | 'missed' | 'cancelled';

interface AgendaEvent {
  id: string | null;
  virtualKey: string;
  slotId: string | null;
  athleteId: string | null;
  studentName: string;
  sessionDate: string;
  startTime: string;
  durationMinutes: number;
  priceCents: number;
  color: AgendaColor;
  status: SessionStatus;
  note: string;
  absenceActor?: '' | 'student' | 'coach';
  absenceReason?: string;
  closingId: string | null;
  isRecurring: boolean;
}

interface AgendaSlot {
  id: string;
  athleteId: string | null;
  studentName: string;
  weekday: number;
  startTime: string;
  durationMinutes: number;
  priceCents: number;
  color: AgendaColor;
  note: string;
  activeFrom: string;
  archivedOn: string | null;
  endsOn?: string | null;
  pausedFrom: string | null;
  pausedUntil: string | null;
  pauseReason: string;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .trim();
}

function normalizeStudentKeyName(value: string): string {
  return normalizeSearchText(value).replace(/\s+/g, ' ');
}

function countMatchingDatesInRange(startIso: string, endIso: string, weekdays: number[]): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startIso) || !/^\d{4}-\d{2}-\d{2}$/.test(endIso) || endIso < startIso) {
    return 0;
  }
  const daySet = new Set(weekdays);
  if (daySet.size === 0) return 0;
  let count = 0;
  const dt = new Date(`${startIso}T12:00:00Z`);
  const endMs = Date.parse(`${endIso}T12:00:00Z`);
  let guard = 0;
  while (dt.getTime() <= endMs && guard < 1500) {
    if (daySet.has(dt.getUTCDay())) count += 1;
    dt.setUTCDate(dt.getUTCDate() + 1);
    guard += 1;
  }
  return count;
}

function timeMinutes(hhmm: string): number {
  const [hh, mm] = String(hhmm || '00:00').split(':').map(Number);
  return (Number.isFinite(hh) ? hh : 0) * 60 + (Number.isFinite(mm) ? mm : 0);
}

function slotPeriodsOverlap(a: AgendaSlot, b: AgendaSlot): boolean {
  const aEnd = a.archivedOn;
  const bEnd = b.archivedOn;
  return (aEnd === null || b.activeFrom < aEnd) && (bEnd === null || a.activeFrom < bEnd);
}

function slotTimesOverlap(a: AgendaSlot, b: AgendaSlot): boolean {
  const a0 = timeMinutes(a.startTime);
  const a1 = a0 + Math.max(15, a.durationMinutes || 60);
  const b0 = timeMinutes(b.startTime);
  const b1 = b0 + Math.max(15, b.durationMinutes || 60);
  return a0 < b1 && b0 < a1;
}

interface AgendaStudentOption {
  athleteId: string | null;
  name: string;
  modality?: string;
  defaultPriceCents: number;
  isAthlete: boolean;
}

interface ClosingReceipt {
  id: string;
  month: string;
  studentKey: string;
  studentName: string;
  sessionsCount: number;
  amountCents: number;
  method: string;
  paidOn: string;
  note: string;
  sessionDates?: string[];
  sessions?: OpenSessionItem[];
}

interface OpenSessionItem {
  id: string;
  sessionDate: string;
  startTime: string;
  durationMinutes: number;
  priceCents: number;
  note: string;
}

interface StudentMonthlySummary {
  studentKey: string;
  athleteId: string | null;
  studentName: string;
  completedCount: number;
  missedCount: number;
  pendingPastCount: number;
  scheduledFutureCount: number;
  completedCents: number;
  closedCents: number;
  openCents: number;
  openSessionIds: string[];
  openSessions?: OpenSessionItem[];
  otherMonthsOpenSessions?: OpenSessionItem[];
  otherMonthsOpenCents?: number;
  missedItems?: Array<{
    id: string | null;
    sessionDate: string;
    startTime: string;
    absenceActor: '' | 'student' | 'coach';
    absenceReason: string;
  }>;
  cancelledItems?: Array<{
    id: string | null;
    sessionDate: string;
    startTime: string;
    absenceActor: '' | 'student' | 'coach';
    absenceReason: string;
    note: string;
  }>;
  closings: ClosingReceipt[];
}

interface MonthlySummaryPayload {
  month: string;
  today: string;
  totals: {
    totalCompletedClasses: number;
    totalMissedClasses: number;
    totalPendingMark: number;
    totalEarnedCents: number;
    totalClosedCents: number;
    totalOpenCents: number;
  };
  students: StudentMonthlySummary[];
}

interface ClassAgendaViewProps {
  user: UserWithPlan;
  athletes: Athlete[];
  readOnly?: boolean;
  onOpenBilling?: () => void;
}

const WEEKDAY_LABELS_MON_FIRST = [
  { weekday: 1, short: 'Seg', full: 'Segunda' },
  { weekday: 2, short: 'Ter', full: 'Terça' },
  { weekday: 3, short: 'Qua', full: 'Quarta' },
  { weekday: 4, short: 'Qui', full: 'Quinta' },
  { weekday: 5, short: 'Sex', full: 'Sexta' },
  { weekday: 6, short: 'Sáb', full: 'Sábado' },
  { weekday: 0, short: 'Dom', full: 'Domingo' },
];

const WEEKDAY_NAME_BY_NUM: Record<number, string> = {
  0: 'Domingo',
  1: 'Segunda',
  2: 'Terça',
  3: 'Quarta',
  4: 'Quinta',
  5: 'Sexta',
  6: 'Sábado',
};

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const COLOR_OPTIONS: { id: AgendaColor; label: string; dot: string }[] = [
  { id: 'emerald', label: 'Verde', dot: 'bg-emerald-500' },
  { id: 'blue', label: 'Azul', dot: 'bg-blue-500' },
  { id: 'amber', label: 'Âmbar', dot: 'bg-amber-500' },
  { id: 'violet', label: 'Roxo', dot: 'bg-violet-500' },
  { id: 'cyan', label: 'Ciano', dot: 'bg-cyan-500' },
  { id: 'rose', label: 'Rosa', dot: 'bg-rose-500' },
];

const METHOD_LABELS: Record<string, string> = {
  pix: 'Pix',
  cash: 'Dinheiro',
  transfer: 'Transferência',
  card: 'Cartão',
  payment_link: 'Link de pagamento',
  courtesy: 'Cortesia',
};

function todayIsoSaoPaulo(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
}

function addDaysIso(iso: string, delta: number): string {
  const dt = new Date(`${iso}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function startOfWeekMonday(iso: string): string {
  const dt = new Date(`${iso}T12:00:00Z`);
  const wd = dt.getUTCDay(); // 0=Sun .. 6=Sat
  const offset = wd === 0 ? -6 : 1 - wd;
  return addDaysIso(iso, offset);
}

function monthBounds(ym: string): { start: string; end: string } {
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${ym}-01`, end: `${ym}-${String(lastDay).padStart(2, '0')}` };
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function addMonthsMinusOneDayIso(iso: string, months: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const targetYear = y + Math.floor((m - 1 + months) / 12);
  const targetMonth = ((m - 1 + months) % 12) + 1;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const clampedDay = Math.min(d, daysInTargetMonth);
  const dt = new Date(Date.UTC(targetYear, targetMonth - 1, clampedDay));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

function endOfMonthIso(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m] = iso.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

function formatMoney(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatInputMoney(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

function formatBrDate(iso: string): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function formatWeekTitle(weekStart: string): string {
  const weekEnd = addDaysIso(weekStart, 6);
  const [y1, m1, d1] = weekStart.split('-').map(Number);
  const [y2, m2, d2] = weekEnd.split('-').map(Number);
  if (m1 === m2 && y1 === y2) {
    return `${String(d1).padStart(2, '0')} – ${String(d2).padStart(2, '0')} de ${MONTH_NAMES[m1 - 1]} ${y1}`;
  }
  return `${String(d1).padStart(2, '0')}/${String(m1).padStart(2, '0')} – ${String(d2).padStart(2, '0')}/${String(m2).padStart(2, '0')}/${y2}`;
}

function formatMonthTitle(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTH_NAMES[(m || 1) - 1]} de ${y}`;
}

export const ClassAgendaView: React.FC<ClassAgendaViewProps> = ({
  user,
  athletes,
  readOnly = false,
  onOpenBilling,
}) => {
  const today = useMemo(() => todayIsoSaoPaulo(), []);
  const initialQuery = useMemo((): { tab: 'week' | 'month' | 'closing'; month: string } => {
    if (typeof window === 'undefined') return { tab: 'week', month: today.slice(0, 7) };
    const sp = new URLSearchParams(window.location.search);
    const tabParam = sp.get('agendaTab');
    const monthParam = sp.get('month');
    const validTab: 'week' | 'month' | 'closing' =
      tabParam === 'closing' || tabParam === 'month' || tabParam === 'week' ? tabParam : 'week';
    const validMonth = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : today.slice(0, 7);
    return { tab: validTab, month: validMonth };
  }, [today]);
  const [viewMode, setViewMode] = useState<'week' | 'month' | 'closing'>(initialQuery.tab);
  const [anchorDate, setAnchorDate] = useState<string>(initialQuery.month === today.slice(0, 7) ? today : `${initialQuery.month}-01`);
  const [selectedDay, setSelectedDay] = useState<string>(initialQuery.month === today.slice(0, 7) ? today : `${initialQuery.month}-01`);
  const [selectedMonth, setSelectedMonth] = useState<string>(initialQuery.month);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'scheduled' | 'completed' | 'missed'>('all');

  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const [events, setEvents] = useState<AgendaEvent[]>([]);
  const [slots, setSlots] = useState<AgendaSlot[]>([]);
  const [allSlots, setAllSlots] = useState<AgendaSlot[]>([]);
  const [apiStudents, setApiStudents] = useState<AgendaStudentOption[]>([]);
  const [summary, setSummary] = useState<MonthlySummaryPayload | null>(null);

  // Create / Schedule Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createMode, setCreateMode] = useState<'recurring' | 'single'>('recurring');
  const [studentInputMode, setStudentInputMode] = useState<'existing' | 'custom'>('existing');
  const [formAthleteId, setFormAthleteId] = useState<string>('');
  const [formCustomName, setFormCustomName] = useState<string>('');
  const [studentSearchQuery, setStudentSearchQuery] = useState<string>('');
  const [showStudentDropdown, setShowStudentDropdown] = useState<boolean>(false);
  const studentSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [formWeekdays, setFormWeekdays] = useState<number[]>([1, 3, 5]);
  const [formActiveFrom, setFormActiveFrom] = useState<string>(today);
  const [formEndsOn, setFormEndsOn] = useState<string>('');
  const [formPlanPreset, setFormPlanPreset] = useState<'continuous' | 'end_of_month' | 'monthly' | 'quarterly' | 'custom'>('continuous');
  const createSubmitLockRef = useRef<boolean>(false);
  const [formSingleDate, setFormSingleDate] = useState<string>(today);
  const [formStartTime, setFormStartTime] = useState<string>('08:00');
  const [formDuration, setFormDuration] = useState<string>('60');
  const [formPrice, setFormPrice] = useState<string>('80,00');
  const [formColor, setFormColor] = useState<AgendaColor>('emerald');
  const [formNote, setFormNote] = useState<string>('');
  const [formInitialStatus, setFormInitialStatus] = useState<'scheduled' | 'completed'>('scheduled');

  // Event Details / Edit Modal
  const [editingEvent, setEditingEvent] = useState<AgendaEvent | null>(null);
  const [editSessionDate, setEditSessionDate] = useState(today);
  const [editTime, setEditTime] = useState('08:00');
  const [editDuration, setEditDuration] = useState('60');
  const [editPrice, setEditPrice] = useState('80,00');
  const [editNote, setEditNote] = useState('');
  const [editAbsenceActor, setEditAbsenceActor] = useState<'student' | 'coach'>('student');
  const [editAbsenceReason, setEditAbsenceReason] = useState('');

  // Missed Class Observation Modal ("Não dada" -> quem não pôde + motivo)
  const [missTarget, setMissTarget] = useState<AgendaEvent | null>(null);
  const [missActor, setMissActor] = useState<'student' | 'coach'>('student');
  const [missReason, setMissReason] = useState('');

  // Fixed Slots Drawer / Modal
  const [showSlotsModal, setShowSlotsModal] = useState(false);

  // Edit Student Recurring Days & Hours Modal
  const [scheduleTarget, setScheduleTarget] = useState<{
    athleteId: string | null;
    studentName: string;
  } | null>(null);
  const [schedStudentName, setSchedStudentName] = useState<string>('');
  const [schedWeekdays, setSchedWeekdays] = useState<number[]>([]);
  const [schedTimesByWeekday, setSchedTimesByWeekday] = useState<Record<number, string>>({});
  const [schedSlotIdByWeekday, setSchedSlotIdByWeekday] = useState<Record<number, string>>({});
  const [schedDefaultTime, setSchedDefaultTime] = useState<string>('08:00');
  const [schedDuration, setSchedDuration] = useState<string>('60');
  const [schedPrice, setSchedPrice] = useState<string>('80,00');
  const [schedColor, setSchedColor] = useState<AgendaColor>('emerald');
  const [schedNote, setSchedNote] = useState<string>('');
  const [schedActiveFrom, setSchedActiveFrom] = useState<string>(today);
  const [schedEndsOn, setSchedEndsOn] = useState<string>('');
  const [schedPlanPreset, setSchedPlanPreset] = useState<'continuous' | 'end_of_month' | 'monthly' | 'quarterly' | 'custom'>('continuous');

  // Unlink / Pause Modal (Férias, Viagem ou Tempo Indeterminado)
  const [unlinkTarget, setUnlinkTarget] = useState<{
    slotId: string | null;
    athleteId: string | null;
    studentName: string;
    weekdayLabel?: string;
    startTime?: string;
    activeSlotCount: number;
  } | null>(null);
  const [unlinkScope, setUnlinkScope] = useState<'student' | 'slot'>('student');
  const [unlinkMode, setUnlinkMode] = useState<'temporary' | 'indefinite'>('temporary');
  const [unlinkPausedFrom, setUnlinkPausedFrom] = useState<string>(today);
  const [unlinkPausedUntil, setUnlinkPausedUntil] = useState<string>(() => addDaysIso(today, 7));
  const [unlinkEffectiveFrom, setUnlinkEffectiveFrom] = useState<string>(today);
  const [unlinkReason, setUnlinkReason] = useState<string>('Férias');

  // Closing Payment Modal
  const [closingTarget, setClosingTarget] = useState<StudentMonthlySummary | null>(null);
  const [closingSelectedIds, setClosingSelectedIds] = useState<string[]>([]);
  const [closingAmount, setClosingAmount] = useState('');
  const [closingAmountManual, setClosingAmountManual] = useState(false);
  const [closingMethod, setClosingMethod] = useState('pix');
  const [closingPaidOn, setClosingPaidOn] = useState(today);
  const [closingNote, setClosingNote] = useState('');

  // Append Sessions to Existing Closing Modal
  const [appendTarget, setAppendTarget] = useState<{
    student: StudentMonthlySummary;
    closing: ClosingReceipt;
  } | null>(null);
  const [appendSelectedIds, setAppendSelectedIds] = useState<string[]>([]);
  const [appendAmount, setAppendAmount] = useState('');
  const [appendAmountManual, setAppendAmountManual] = useState(false);
  const [appendNote, setAppendNote] = useState('');

  // JPEG Closing Export Preview Modal
  const [jpegPreview, setJpegPreview] = useState<
    (RenderedClosingJpeg & { studentName: string; monthLabel: string }) | null
  >(null);
  const [exportingKey, setExportingKey] = useState<string | null>(null);

  const apiFetch = useCallback(
    async (path: string, options?: RequestInit) => {
      const res = await fetch(`/api/agenda/${path}`, {
        ...options,
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${user.token || ''}`,
          ...(options?.headers || {}),
        },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Falha na Agenda.');
      return json;
    },
    [user.token]
  );

  const weekStart = useMemo(() => startOfWeekMonday(anchorDate), [anchorDate]);
  const currentWeekStart = useMemo(() => startOfWeekMonday(today), [today]);
  const weekOffset = useMemo(
    () =>
      Math.round(
        (Date.parse(`${weekStart}T12:00:00Z`) - Date.parse(`${currentWeekStart}T12:00:00Z`)) / (7 * 86400000)
      ),
    [weekStart, currentWeekStart]
  );
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDaysIso(weekStart, i)),
    [weekStart]
  );

  const activeRange = useMemo(() => {
    if (viewMode === 'month') {
      const b = monthBounds(selectedMonth);
      return b;
    }
    return { start: weekStart, end: addDaysIso(weekStart, 6) };
  }, [viewMode, weekStart, selectedMonth]);

  const loadRange = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await apiFetch(`range?start=${activeRange.start}&end=${activeRange.end}`);
      setEvents(data.events || []);
      setSlots(data.slots || []);
      setAllSlots(data.allSlots || data.slots || []);
      setApiStudents(data.students || []);
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao carregar agenda.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, activeRange.start, activeRange.end]);

  const loadSummary = useCallback(async () => {
    try {
      const data = await apiFetch(`summary?month=${selectedMonth}`);
      setSummary(data);
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao carregar fechamento.');
    }
  }, [apiFetch, selectedMonth]);

  useEffect(() => {
    if (viewMode === 'closing') {
      setLoading(true);
      loadSummary().finally(() => setLoading(false));
    } else {
      loadRange();
      // Refresh summary badges silently in background so pending count stays accurate
      loadSummary().catch(() => {});
    }
  }, [viewMode, loadRange, loadSummary]);

  // Combined student directory (athletes from props + custom agenda students)
  const mergedStudents = useMemo(() => {
    const map = new Map<string, AgendaStudentOption>();
    for (const s of apiStudents) {
      const k = s.athleteId ? `ath:${s.athleteId}` : `name:${s.name.toLowerCase()}`;
      map.set(k, s);
    }
    for (const a of athletes) {
      const k = `ath:${a.id}`;
      if (!map.has(k)) {
        map.set(k, {
          athleteId: a.id,
          name: a.name,
          modality: a.modality,
          defaultPriceCents: 0,
          isAthlete: true,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [apiStudents, athletes]);

  const filteredEvents = useMemo(() => {
    const q = searchTerm.trim().toLocaleLowerCase('pt-BR');
    return events.filter((ev) => {
      if (statusFilter !== 'all' && ev.status !== statusFilter) return false;
      if (q && !ev.studentName.toLocaleLowerCase('pt-BR').includes(q)) return false;
      return true;
    });
  }, [events, searchTerm, statusFilter]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, AgendaEvent[]>();
    for (const ev of filteredEvents) {
      const list = map.get(ev.sessionDate) || [];
      list.push(ev);
      map.set(ev.sessionDate, list);
    }
    return map;
  }, [filteredEvents]);

  const quickSearchStudents = useMemo(() => {
    const q = normalizeSearchText(studentSearchQuery);
    if (!q) return mergedStudents.slice(0, 40);
    const prefixMatches: AgendaStudentOption[] = [];
    const containsMatches: AgendaStudentOption[] = [];
    for (const s of mergedStudents) {
      const normName = normalizeSearchText(s.name);
      const normMod = normalizeSearchText(s.modality || '');
      if (normName.startsWith(q)) {
        prefixMatches.push(s);
      } else if (normName.includes(q) || normMod.includes(q)) {
        containsMatches.push(s);
      }
    }
    return [...prefixMatches, ...containsMatches].slice(0, 40);
  }, [mergedStudents, studentSearchQuery]);

  const selectedStudentObj = useMemo(() => {
    if (!formAthleteId) return null;
    return mergedStudents.find((s) => (s.athleteId ? `ath:${s.athleteId}` : `name:${s.name}`) === formAthleteId) || null;
  }, [mergedStudents, formAthleteId]);

  const openCreateForDate = (dateIso?: string, prefillTime?: string) => {
    if (readOnly) {
      toast.error('Modo supervisão somente leitura.');
      return;
    }
    const targetDate = dateIso || selectedDay || today;
    const wd = new Date(`${targetDate}T12:00:00Z`).getUTCDay();
    setCreateMode('recurring');
    setStudentInputMode(mergedStudents.length > 0 ? 'existing' : 'custom');
    setFormAthleteId('');
    setFormCustomName('');
    setStudentSearchQuery('');
    setShowStudentDropdown(false);
    const isPastMonth = targetDate.slice(0, 7) < today.slice(0, 7);
    setFormWeekdays([wd]);
    setFormActiveFrom(targetDate);
    setFormEndsOn(isPastMonth ? endOfMonthIso(targetDate) : '');
    setFormPlanPreset(isPastMonth ? 'end_of_month' : 'continuous');
    setFormSingleDate(targetDate);
    setFormStartTime(prefillTime || '08:00');
    setFormDuration('60');
    setFormPrice('80,00');
    setFormColor('emerald');
    setFormNote('');
    setFormInitialStatus('scheduled');
    setShowCreateModal(true);
  };

  const handleSelectQuickStudent = (student: AgendaStudentOption) => {
    const val = student.athleteId ? `ath:${student.athleteId}` : `name:${student.name}`;
    setStudentInputMode('existing');
    setFormAthleteId(val);
    setFormCustomName('');
    setStudentSearchQuery(student.name);
    setShowStudentDropdown(false);
    if (student.defaultPriceCents > 0) {
      setFormPrice(formatInputMoney(student.defaultPriceCents));
    }
  };

  const handleUseCustomFromSearch = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setStudentInputMode('custom');
    setFormAthleteId('');
    setFormCustomName(clean);
    setStudentSearchQuery(clean);
    setShowStudentDropdown(false);
  };

  const handleMarkStatus = async (ev: AgendaEvent, nextStatus: SessionStatus) => {
    if (readOnly) {
      toast.error('Modo supervisão somente leitura.');
      return;
    }
    if (ev.closingId) {
      toast.error('Esta aula já está em um fechamento mensal recebido. Reabra o fechamento para alterar.');
      return;
    }
    // Toggle off back to scheduled if clicking already-active status
    const targetStatus: SessionStatus = ev.status === nextStatus ? 'scheduled' : nextStatus;
    const key = ev.virtualKey;
    setBusyKey(key);
    try {
      const res = await apiFetch('mark', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: ev.id,
          slotId: ev.slotId,
          sessionDate: ev.sessionDate,
          status: targetStatus,
        }),
      });
      const updated: AgendaEvent = res.session;
      setEvents((prev) => prev.map((item) => (item.virtualKey === key ? updated : item)));
      loadSummary().catch(() => {});
      if (targetStatus === 'completed') toast.success(`Aula OK · ${ev.studentName}`);
      else if (targetStatus === 'missed') toast('Marcada como não dada', { icon: '✕' });
      else toast('Aula voltou para pendente');
    } catch (err: any) {
      toast.error(err.message || 'Erro ao atualizar aula.');
    } finally {
      setBusyKey(null);
    }
  };

  const openMissModal = (ev: AgendaEvent) => {
    if (readOnly) {
      toast.error('Modo supervisão somente leitura.');
      return;
    }
    if (ev.closingId) {
      toast.error('Esta aula já está em um fechamento mensal recebido. Reabra o fechamento para alterar.');
      return;
    }
    setMissTarget(ev);
    setMissActor(ev.absenceActor === 'coach' ? 'coach' : 'student');
    setMissReason(ev.absenceReason || '');
  };

  const handleClickMissButton = (ev: AgendaEvent) => {
    if (ev.status === 'missed') {
      handleMarkStatus(ev, 'missed');
      return;
    }
    openMissModal(ev);
  };

  const handleConfirmMiss = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!missTarget || readOnly) return;
    const key = missTarget.virtualKey;
    const cleanReason = missReason.trim();
    setBusyKey(key);
    try {
      const res = await apiFetch('mark', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: missTarget.id,
          slotId: missTarget.slotId,
          sessionDate: missTarget.sessionDate,
          status: 'missed',
          absenceActor: missActor,
          absenceReason: cleanReason,
        }),
      });
      const updated: AgendaEvent = res.session;
      setEvents((prev) => prev.map((item) => (item.virtualKey === key ? updated : item)));
      loadSummary().catch(() => {});
      const whoLabel = missActor === 'coach' ? 'Eu não pude ir' : 'Aluno não foi';
      toast(`${whoLabel}${cleanReason ? ` · ${cleanReason}` : ''}`, { icon: '✕' });
      setMissTarget(null);
    } catch (err: any) {
      toast.error(err.message || 'Erro ao registrar aula não dada.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || createSubmitLockRef.current) return;

    let athleteId: string | null = null;
    let studentName = '';

    if (studentInputMode === 'existing') {
      const found = selectedStudentObj;
      if (!found) {
        const typed = studentSearchQuery.trim();
        if (typed) {
          const exact = mergedStudents.find((s) => normalizeSearchText(s.name) === normalizeSearchText(typed));
          if (exact) {
            athleteId = exact.athleteId;
            studentName = exact.name;
          } else {
            toast.error('Selecione o aluno na lista ou clique em "+ Usar como aluno avulso".');
            setShowStudentDropdown(true);
            return;
          }
        } else {
          toast.error('Digite ou selecione um aluno ou atleta.');
          setShowStudentDropdown(true);
          return;
        }
      } else {
        athleteId = found.athleteId;
        studentName = found.name;
      }
    } else {
      studentName = formCustomName.trim();
      if (!studentName) {
        toast.error('Digite o nome do aluno.');
        return;
      }
    }

    const priceCents = parseMoneyToCents(formPrice);
    if (priceCents === null) {
      toast.error('Informe um valor válido por aula (ex.: 80,00 ou 0,00).');
      return;
    }
    const durationMinutes = Number(formDuration) || 60;

    createSubmitLockRef.current = true;
    setBusyKey('create');
    try {
      let targetViewDate = formSingleDate;
      if (createMode === 'recurring') {
        if (formWeekdays.length === 0) {
          toast.error('Selecione pelo menos um dia da semana.');
          setBusyKey(null);
          return;
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(formActiveFrom)) {
          toast.error('Informe a data de início do treino.');
          setBusyKey(null);
          return;
        }
        if (formPlanPreset !== 'continuous' && !formEndsOn) {
          toast.error('Informe a data de término ou clique em "Contínuo".');
          setBusyKey(null);
          return;
        }
        if (formEndsOn && !/^\d{4}-\d{2}-\d{2}$/.test(formEndsOn)) {
          toast.error('Informe uma data de término válida.');
          setBusyKey(null);
          return;
        }
        if (formEndsOn && formEndsOn < formActiveFrom) {
          toast.error('A data de término deve ser igual ou posterior à data de início.');
          setBusyKey(null);
          return;
        }
        targetViewDate = formActiveFrom;
        await apiFetch('slots', {
          method: 'POST',
          body: JSON.stringify({
            athleteId,
            studentName,
            weekdays: formWeekdays,
            startTime: formStartTime,
            durationMinutes,
            priceCents,
            color: formColor,
            note: formNote,
            activeFrom: formActiveFrom,
            endsOn: formEndsOn || null,
          }),
        });
        toast.success(
          formEndsOn
            ? `Plano salvo para ${studentName} (${formatBrDate(formActiveFrom)} até ${formatBrDate(formEndsOn)})!`
            : `Horário fixo salvo para ${studentName} a partir de ${formatBrDate(formActiveFrom)}!`
        );
      } else {
        await apiFetch('sessions', {
          method: 'POST',
          body: JSON.stringify({
            athleteId,
            studentName,
            sessionDate: formSingleDate,
            startTime: formStartTime,
            durationMinutes,
            priceCents,
            color: formColor,
            status: formInitialStatus,
            note: formNote,
          }),
        });
        toast.success(`Aula avulsa adicionada para ${studentName}!`);
      }
      setShowCreateModal(false);
      if (viewMode !== 'closing' && (targetViewDate < activeRange.start || targetViewDate > activeRange.end)) {
        setAnchorDate(targetViewDate);
        setSelectedDay(targetViewDate);
        setSelectedMonth(targetViewDate.slice(0, 7));
      } else {
        await loadRange();
        loadSummary().catch(() => {});
      }
    } catch (err: any) {
      toast.error(err.message || 'Erro ao salvar na agenda.');
    } finally {
      createSubmitLockRef.current = false;
      setBusyKey(null);
    }
  };

  const openEditEvent = (ev: AgendaEvent) => {
    setEditingEvent(ev);
    setEditSessionDate(ev.sessionDate);
    setEditTime(ev.startTime);
    setEditDuration(String(ev.durationMinutes || 60));
    setEditPrice(formatInputMoney(ev.priceCents));
    setEditNote(ev.note || '');
    setEditAbsenceActor(ev.absenceActor === 'coach' ? 'coach' : 'student');
    setEditAbsenceReason(ev.absenceReason || '');
  };

  const handleSaveEventEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent || readOnly) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(editSessionDate)) {
      toast.error('Informe uma data válida.');
      return;
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(editTime)) {
      toast.error('Informe o horário no formato HH:MM.');
      return;
    }
    const priceCents = parseMoneyToCents(editPrice);
    if (priceCents === null) {
      toast.error('Valor inválido.');
      return;
    }
    const dateChanged = editSessionDate !== editingEvent.sessionDate;
    setBusyKey('edit-event');
    try {
      await apiFetch('mark', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: editingEvent.id,
          slotId: editingEvent.slotId,
          sessionDate: editingEvent.sessionDate,
          newSessionDate: editSessionDate,
          status: editingEvent.status,
          startTime: editTime,
          durationMinutes: Number(editDuration) || 60,
          priceCents,
          note: editNote,
          ...(editingEvent.status === 'missed'
            ? {
                absenceActor: editAbsenceActor,
                absenceReason: editAbsenceReason.trim(),
              }
            : {}),
        }),
      });
      toast.success(
        dateChanged
          ? `Aula movida para ${formatBrDate(editSessionDate)} às ${editTime}!`
          : 'Aula atualizada!'
      );
      setEditingEvent(null);
      await loadRange();
      loadSummary().catch(() => {});
    } catch (err: any) {
      toast.error(err.message || 'Erro ao editar aula.');
    } finally {
      setBusyKey(null);
    }
  };

  const openEditStudentSchedule = (opts: {
    athleteId: string | null;
    studentName: string;
    seedSlot?: AgendaSlot;
    seedSlots?: AgendaSlot[];
  }) => {
    if (readOnly) {
      toast.error('Modo supervisão somente leitura.');
      return;
    }
    const sourceSlots =
      opts.seedSlots && opts.seedSlots.length > 0
        ? opts.seedSlots
        : (() => {
            const matchingActive = allSlots.filter(
              (s) =>
                (!s.archivedOn || s.archivedOn > today) &&
                (opts.athleteId
                  ? s.athleteId === opts.athleteId
                  : !s.athleteId && s.studentName.toLocaleLowerCase('pt-BR') === opts.studentName.toLocaleLowerCase('pt-BR'))
            );
            if (opts.seedSlot) {
              const samePeriod = matchingActive.filter(
                (s) =>
                  s.activeFrom === opts.seedSlot!.activeFrom &&
                  (s.archivedOn || null) === (opts.seedSlot!.archivedOn || null)
              );
              return samePeriod.length > 0 ? samePeriod : [opts.seedSlot];
            }
            return matchingActive;
          })();
    const times: Record<number, string> = {};
    const slotIds: Record<number, string> = {};
    const wds: number[] = [];
    for (const sl of sourceSlots) {
      if (!wds.includes(sl.weekday)) wds.push(sl.weekday);
      times[sl.weekday] = sl.startTime;
      slotIds[sl.weekday] = sl.id;
    }
    const monOrder = (w: number) => (w === 0 ? 7 : w);
    wds.sort((a, b) => monOrder(a) - monOrder(b));

    const primary = sourceSlots[0];
    const startVal = primary?.activeFrom || (activeRange.start < today ? activeRange.start : today);
    const endVal = primary?.endsOn || (primary?.archivedOn ? addDaysIso(primary.archivedOn, -1) : '');
    setScheduleTarget({ athleteId: opts.athleteId, studentName: opts.studentName });
    setSchedStudentName(opts.studentName);
    setSchedWeekdays(wds);
    setSchedTimesByWeekday(times);
    setSchedSlotIdByWeekday(slotIds);
    setSchedDefaultTime(primary?.startTime || '08:00');
    setSchedDuration(String(primary?.durationMinutes || 60));
    setSchedPrice(formatInputMoney(primary?.priceCents ?? 8000));
    setSchedColor(primary?.color || 'emerald');
    setSchedNote(primary?.note || '');
    setSchedActiveFrom(startVal);
    setSchedEndsOn(endVal);
    setSchedPlanPreset(endVal ? 'custom' : 'continuous');
  };

  const handleSaveStudentSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleTarget || readOnly) return;
    const cleanName = schedStudentName.trim();
    if (!cleanName) {
      toast.error('Informe o nome do aluno.');
      return;
    }
    if (schedWeekdays.length === 0) {
      toast.error('Selecione pelo menos um dia da semana.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(schedActiveFrom)) {
      toast.error('Informe a data de início válida.');
      return;
    }
    if (schedEndsOn && (!/^\d{4}-\d{2}-\d{2}$/.test(schedEndsOn) || schedEndsOn < schedActiveFrom)) {
      toast.error('A data de término deve ser igual ou posterior à data de início.');
      return;
    }
    const priceCents = parseMoneyToCents(schedPrice);
    if (priceCents === null) {
      toast.error('Informe um valor válido por aula.');
      return;
    }

    const items = schedWeekdays.map((wd) => ({
      slotId: schedSlotIdByWeekday[wd],
      weekday: wd,
      startTime: schedTimesByWeekday[wd] || schedDefaultTime,
    }));

    setBusyKey('save-schedule');
    try {
      await apiFetch('student-schedule', {
        method: 'PUT',
        body: JSON.stringify({
          athleteId: scheduleTarget.athleteId,
          studentName: cleanName,
          originalStudentName: scheduleTarget.studentName,
          items,
          durationMinutes: Number(schedDuration) || 60,
          priceCents,
          color: schedColor,
          note: schedNote,
          activeFrom: schedActiveFrom,
          endsOn: schedEndsOn || null,
          effectiveFrom: schedActiveFrom,
        }),
      });
      toast.success(`Dias e horários atualizados para ${cleanName}!`);
      setScheduleTarget(null);
      await loadRange();
      loadSummary().catch(() => {});
    } catch (err: any) {
      toast.error(err.message || 'Erro ao atualizar dias e horários.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveSingleOccurrence = async (ev: AgendaEvent) => {
    if (readOnly) return;
    if (ev.closingId) {
      toast.error('Esta aula pertence a um fechamento mensal. Reabra o fechamento primeiro.');
      return;
    }
    setBusyKey('delete-event');
    try {
      if (ev.id) {
        await apiFetch(`sessions/${ev.id}`, { method: 'DELETE' });
      } else if (ev.slotId) {
        await apiFetch('mark', {
          method: 'POST',
          body: JSON.stringify({
            slotId: ev.slotId,
            sessionDate: ev.sessionDate,
            status: 'cancelled',
          }),
        });
      }
      toast.success('Aula removida deste dia.');
      setEditingEvent(null);
      await loadRange();
      loadSummary().catch(() => {});
    } catch (err: any) {
      toast.error(err.message || 'Não foi possível remover.');
    } finally {
      setBusyKey(null);
    }
  };

  const openUnlinkModal = (opts: {
    slotId: string | null;
    athleteId: string | null;
    studentName: string;
    weekdayLabel?: string;
    startTime?: string;
    existingSlot?: AgendaSlot;
  }) => {
    const targetNormName = normalizeStudentKeyName(opts.studentName);
    const matchingActive = allSlots.filter((s) => {
      if (s.archivedOn && s.archivedOn <= today) return false;
      if (opts.athleteId && s.athleteId && opts.athleteId === s.athleteId) return true;
      return Boolean(targetNormName && normalizeStudentKeyName(s.studentName) === targetNormName);
    });
    setUnlinkTarget({
      slotId: opts.slotId,
      athleteId: opts.athleteId,
      studentName: opts.studentName,
      weekdayLabel: opts.weekdayLabel,
      startTime: opts.startTime,
      activeSlotCount: matchingActive.length,
    });
    setUnlinkScope(matchingActive.length > 1 || !opts.slotId ? 'student' : 'slot');
    setUnlinkMode('temporary');
    setUnlinkPausedFrom(opts.existingSlot?.pausedFrom || today);
    setUnlinkPausedUntil(opts.existingSlot?.pausedUntil || addDaysIso(today, 7));
    setUnlinkEffectiveFrom(today);
    setUnlinkReason(opts.existingSlot?.pauseReason || 'Férias');
  };

  const handleUnlinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlinkTarget || readOnly) return;
    if (unlinkMode === 'temporary' && unlinkPausedUntil < unlinkPausedFrom) {
      toast.error('A data de retorno deve ser igual ou posterior à data de início.');
      return;
    }

    setBusyKey('unlink-submit');
    try {
      const res = await apiFetch('unlink', {
        method: 'POST',
        body: JSON.stringify({
          mode: unlinkMode,
          scopeType: unlinkScope,
          slotId: unlinkTarget.slotId,
          athleteId: unlinkTarget.athleteId,
          studentName: unlinkTarget.studentName,
          pausedFrom: unlinkMode === 'temporary' ? unlinkPausedFrom : undefined,
          pausedUntil: unlinkMode === 'temporary' ? unlinkPausedUntil : undefined,
          effectiveFrom: unlinkMode === 'indefinite' ? unlinkEffectiveFrom : undefined,
          reason: unlinkReason.trim(),
        }),
      });
      if (unlinkMode === 'temporary') {
        const count = Number(res?.updatedCount || 0);
        toast.success(
          `Pausa registrada para ${unlinkTarget.studentName} (${formatBrDate(unlinkPausedFrom)} a ${formatBrDate(unlinkPausedUntil)})${count > 0 ? ` · ${count} horário(s)` : ''}.`
        );
      } else {
        toast.success(`${unlinkTarget.studentName} desvinculado por tempo indeterminado. Histórico preservado.`);
      }
      setUnlinkTarget(null);
      setEditingEvent(null);
      await loadRange();
      loadSummary().catch(() => {});
    } catch (err: any) {
      toast.error(err.message || 'Erro ao atualizar vínculo do aluno.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleReactivateSlot = async (slot: AgendaSlot) => {
    if (readOnly) return;
    setBusyKey(`reactivate-${slot.id}`);
    try {
      await apiFetch('unlink', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'reactivate',
          scopeType: 'slot',
          slotId: slot.id,
        }),
      });
      toast.success(`Horário de ${slot.studentName} reativado!`);
      await loadRange();
      loadSummary().catch(() => {});
    } catch (err: any) {
      toast.error(err.message || 'Erro ao reativar horário.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteSlotsGroup = async (slotsToDelete: AgendaSlot[], studentName: string) => {
    if (readOnly || slotsToDelete.length === 0) return;
    const lockId = `delete-slot-${slotsToDelete[0].id}`;
    setBusyKey(lockId);
    try {
      let deletedAny = false;
      let archivedAny = false;
      for (const sl of slotsToDelete) {
        const res = await apiFetch(`slots/${sl.id}`, { method: 'DELETE' });
        if (res?.deleted) deletedAny = true;
        if (res?.archived) archivedAny = true;
      }
      if (archivedAny && !deletedAny) {
        toast.success(`Horários futuros de ${studentName} removidos (aulas já registradas foram mantidas).`);
      } else {
        toast.success(`Horário(s) de ${studentName} removido(s).`);
      }
      await loadRange();
      loadSummary().catch(() => {});
    } catch (err: any) {
      toast.error(err.message || 'Erro ao remover horário fixo.');
    } finally {
      setBusyKey(null);
    }
  };

  const getAllStudentOpenSessions = (student: StudentMonthlySummary): OpenSessionItem[] => [
    ...(student.openSessions || []),
    ...(student.otherMonthsOpenSessions || []),
  ];

  const openClosingModal = (student: StudentMonthlySummary) => {
    const monthItems = student.openSessions || [];
    const otherItems = student.otherMonthsOpenSessions || [];
    const defaultSelected =
      monthItems.length > 0 ? monthItems.map((s) => s.id) : otherItems.map((s) => s.id);
    const selectedSet = new Set(defaultSelected);
    const initialCents = [...monthItems, ...otherItems]
      .filter((s) => selectedSet.has(s.id))
      .reduce((acc, s) => acc + s.priceCents, 0);

    setClosingTarget(student);
    setClosingSelectedIds(defaultSelected);
    setClosingAmount(formatInputMoney(initialCents));
    setClosingAmountManual(false);
    setClosingMethod('pix');
    setClosingPaidOn(today);
    setClosingNote(`Fechamento ${formatMonthTitle(selectedMonth)} · ${defaultSelected.length} aula(s)`);
  };

  const applyClosingSelection = (nextIds: string[], student: StudentMonthlySummary) => {
    setClosingSelectedIds(nextIds);
    const selectedSet = new Set(nextIds);
    const sumCents = getAllStudentOpenSessions(student)
      .filter((s) => selectedSet.has(s.id))
      .reduce((acc, s) => acc + s.priceCents, 0);
    if (!closingAmountManual) {
      setClosingAmount(formatInputMoney(sumCents));
    }
    setClosingNote((prev) =>
      prev.startsWith(`Fechamento ${formatMonthTitle(selectedMonth)} ·`)
        ? `Fechamento ${formatMonthTitle(selectedMonth)} · ${nextIds.length} aula(s)`
        : prev
    );
  };

  const handleConfirmClosing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closingTarget || readOnly) return;
    if (closingSelectedIds.length === 0) {
      toast.error('Selecione pelo menos uma aula para fechar.');
      return;
    }
    const cents = parseMoneyToCents(closingAmount);
    if (cents === null) {
      toast.error('Informe um valor válido.');
      return;
    }
    setBusyKey('closing');
    try {
      await apiFetch('close-month', {
        method: 'POST',
        body: JSON.stringify({
          month: selectedMonth,
          studentKey: closingTarget.studentKey,
          studentName: closingTarget.studentName,
          athleteId: closingTarget.athleteId,
          sessionIds: closingSelectedIds,
          amountCents: cents,
          method: closingMethod,
          paidOn: closingPaidOn,
          note: closingNote,
        }),
      });
      toast.success(`Recebimento fechado para ${closingTarget.studentName}!`);
      setClosingTarget(null);
      await loadSummary();
      loadRange().catch(() => {});
    } catch (err: any) {
      toast.error(err.message || 'Erro ao fechar mês.');
    } finally {
      setBusyKey(null);
    }
  };

  const buildNotDoneRows = (st: StudentMonthlySummary): ExportNotDoneRow[] => {
    const missed: ExportNotDoneRow[] = (st.missedItems || []).map((m) => ({
      sessionDate: m.sessionDate,
      startTime: m.startTime,
      kind: 'missed',
      absenceActor: m.absenceActor || '',
      reason: m.absenceReason || '',
    }));
    const cancelled: ExportNotDoneRow[] = (st.cancelledItems || []).map((c) => ({
      sessionDate: c.sessionDate,
      startTime: c.startTime,
      kind: 'cancelled',
      absenceActor: c.absenceActor || '',
      reason: c.absenceReason || c.note || '',
    }));
    return [...missed, ...cancelled];
  };

  const openJpegExport = async (data: ClosingStatementExportData, key: string) => {
    setExportingKey(key);
    try {
      const rendered = await renderClosingStatementJpeg({
        ...data,
        coachName: data.coachName || user.supervisedName || undefined,
        generatedOnIso: today,
      });
      setJpegPreview({
        ...rendered,
        studentName: data.studentName,
        monthLabel: data.monthLabel,
      });
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível gerar a imagem JPEG.');
    } finally {
      setExportingKey(null);
    }
  };

  const handleExportStudentCard = (st: StudentMonthlySummary) => {
    const allOpen = getAllStudentOpenSessions(st);
    const hasOpen = allOpen.length > 0;
    const latestClosing = !hasOpen && st.closings.length > 0 ? st.closings[0] : null;

    if (latestClosing) {
      handleExportClosingReceipt(st, latestClosing);
      return;
    }

    const doneSessions = allOpen.map((s) => ({
      sessionDate: s.sessionDate,
      startTime: s.startTime,
      durationMinutes: s.durationMinutes,
      priceCents: s.priceCents,
      note: s.note,
    }));
    const totalCents = doneSessions.reduce((acc, s) => acc + s.priceCents, 0);

    openJpegExport(
      {
        studentName: st.studentName,
        monthLabel: formatMonthTitle(selectedMonth),
        statusLabel: 'Demonstrativo para fechamento',
        doneSessions,
        notDoneSessions: buildNotDoneRows(st),
        totalAmountCents: totalCents,
        subtotalSessionsCents: totalCents,
      },
      `card-${st.studentKey}`
    );
  };

  const handleExportClosingReceipt = (st: StudentMonthlySummary, c: ClosingReceipt) => {
    const exactSessions = c.sessions && c.sessions.length > 0
      ? c.sessions.map((s) => ({
          sessionDate: s.sessionDate,
          startTime: s.startTime,
          durationMinutes: s.durationMinutes,
          priceCents: s.priceCents,
          note: s.note,
        }))
      : (c.sessionDates || []).map((d) => ({
          sessionDate: d,
          startTime: '—',
          priceCents: c.sessionsCount > 0 ? Math.round(c.amountCents / c.sessionsCount) : 0,
          note: '',
        }));
    const subtotalCents = exactSessions.reduce((acc, s) => acc + s.priceCents, 0);

    openJpegExport(
      {
        studentName: st.studentName,
        monthLabel: formatMonthTitle(c.month || selectedMonth),
        statusLabel: 'Fechamento confirmado',
        doneSessions: exactSessions,
        notDoneSessions: buildNotDoneRows(st),
        totalAmountCents: c.amountCents,
        subtotalSessionsCents: subtotalCents,
        methodLabel: METHOD_LABELS[c.method] || c.method,
        paidOnIso: c.paidOn,
        note: c.note,
      },
      `receipt-${c.id}`
    );
  };

  const handleExportFromClosingModal = () => {
    if (!closingTarget) return;
    const allOpen = getAllStudentOpenSessions(closingTarget);
    const selectedSet = new Set(closingSelectedIds);
    const chosen = allOpen.filter((s) => selectedSet.has(s.id));
    const subtotalCents = chosen.reduce((acc, s) => acc + s.priceCents, 0);
    const enteredCents = parseMoneyToCents(closingAmount);
    const totalCents = enteredCents !== null ? enteredCents : subtotalCents;

    openJpegExport(
      {
        studentName: closingTarget.studentName,
        monthLabel: formatMonthTitle(selectedMonth),
        statusLabel: 'Demonstrativo para fechamento',
        doneSessions: chosen.map((s) => ({
          sessionDate: s.sessionDate,
          startTime: s.startTime,
          durationMinutes: s.durationMinutes,
          priceCents: s.priceCents,
          note: s.note,
        })),
        notDoneSessions: buildNotDoneRows(closingTarget),
        totalAmountCents: totalCents,
        subtotalSessionsCents: subtotalCents,
        methodLabel: METHOD_LABELS[closingMethod] || closingMethod,
        paidOnIso: closingPaidOn,
        note: closingNote,
      },
      `modal-${closingTarget.studentKey}`
    );
  };

  const openAppendModal = (student: StudentMonthlySummary, closing: ClosingReceipt) => {
    setAppendTarget({ student, closing });
    setAppendSelectedIds([]);
    setAppendAmount(formatInputMoney(closing.amountCents));
    setAppendAmountManual(false);
    setAppendNote(closing.note || '');
  };

  const applyAppendSelection = (
    nextIds: string[],
    student: StudentMonthlySummary,
    closing: ClosingReceipt
  ) => {
    setAppendSelectedIds(nextIds);
    if (!appendAmountManual) {
      const selectedSet = new Set(nextIds);
      const addedCents = getAllStudentOpenSessions(student)
        .filter((s) => selectedSet.has(s.id))
        .reduce((acc, s) => acc + s.priceCents, 0);
      setAppendAmount(formatInputMoney(closing.amountCents + addedCents));
    }
  };

  const handleConfirmAppend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appendTarget || readOnly) return;
    if (appendSelectedIds.length === 0) {
      toast.error('Selecione pelo menos uma aula para incluir.');
      return;
    }
    const cents = parseMoneyToCents(appendAmount);
    if (cents === null) {
      toast.error('Informe um valor total válido.');
      return;
    }
    setBusyKey('append-closing');
    try {
      await apiFetch(`closings/${appendTarget.closing.id}/add-sessions`, {
        method: 'POST',
        body: JSON.stringify({
          sessionIds: appendSelectedIds,
          amountCents: cents,
          note: appendNote,
        }),
      });
      toast.success(
        `${appendSelectedIds.length} aula(s) incluída(s) no fechamento de ${appendTarget.student.studentName}!`
      );
      setAppendTarget(null);
      await loadSummary();
      loadRange().catch(() => {});
    } catch (err: any) {
      toast.error(err.message || 'Não foi possível incluir as aulas.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleVoidClosing = async (closingId: string) => {
    if (readOnly) return;
    setBusyKey(`void-${closingId}`);
    try {
      await apiFetch(`closings/${closingId}/void`, { method: 'POST', body: JSON.stringify({}) });
      toast.success('Fechamento reaberto.');
      await loadSummary();
      loadRange().catch(() => {});
    } catch (err: any) {
      toast.error(err.message || 'Não foi possível reabrir.');
    } finally {
      setBusyKey(null);
    }
  };

  const navigatePrev = () => {
    if (viewMode === 'week') {
      const next = addDaysIso(anchorDate, -7);
      const nextWeekStart = startOfWeekMonday(next);
      setAnchorDate(next);
      setSelectedDay(nextWeekStart === currentWeekStart ? today : nextWeekStart);
      setSelectedMonth(next.slice(0, 7));
    } else {
      const nextMonth = shiftMonth(selectedMonth, -1);
      setSelectedMonth(nextMonth);
      setAnchorDate(`${nextMonth}-01`);
      setSelectedDay(`${nextMonth}-01`);
    }
  };

  const navigateNext = () => {
    if (viewMode === 'week') {
      const next = addDaysIso(anchorDate, 7);
      const nextWeekStart = startOfWeekMonday(next);
      setAnchorDate(next);
      setSelectedDay(nextWeekStart === currentWeekStart ? today : nextWeekStart);
      setSelectedMonth(next.slice(0, 7));
    } else {
      const nextMonth = shiftMonth(selectedMonth, 1);
      setSelectedMonth(nextMonth);
      setAnchorDate(`${nextMonth}-01`);
      setSelectedDay(`${nextMonth}-01`);
    }
  };

  const goToday = () => {
    setAnchorDate(today);
    setSelectedDay(today);
    setSelectedMonth(today.slice(0, 7));
  };

  // Monthly calendar matrix (Monday-first grid)
  const monthGridCells = useMemo(() => {
    const { start, end } = monthBounds(selectedMonth);
    const firstWeekday = new Date(`${start}T12:00:00Z`).getUTCDay(); // 0=Sun..6=Sat
    const leadingBlanks = firstWeekday === 0 ? 6 : firstWeekday - 1;
    const totalDays = Number(end.slice(8, 10));
    const cells: Array<{ date: string | null }> = [];
    for (let i = 0; i < leadingBlanks; i++) cells.push({ date: null });
    for (let d = 1; d <= totalDays; d++) {
      cells.push({ date: `${selectedMonth}-${String(d).padStart(2, '0')}` });
    }
    while (cells.length % 7 !== 0) cells.push({ date: null });
    return cells;
  }, [selectedMonth]);

  const renderEventCard = (ev: AgendaEvent, compact = false) => {
    const isBusy = busyKey === ev.virtualKey;
    const isCompleted = ev.status === 'completed';
    const isMissed = ev.status === 'missed';
    const isClosed = Boolean(ev.closingId);

    return (
      <div
        key={ev.virtualKey}
        data-color={ev.color}
        data-status={ev.status}
        className={`lb-agenda-event ${isCompleted ? 'is-completed' : ''} ${isMissed ? 'is-missed' : ''} ${compact ? 'is-compact' : ''}`}
      >
        <div
          role="button"
          tabIndex={0}
          onClick={() => openEditEvent(ev)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openEditEvent(ev);
            }
          }}
          className="lb-agenda-event-head"
          title="Clique para editar horário, valor ou observação"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="lb-agenda-time tabular-nums">
              {ev.startTime}
              <span className="opacity-65 ml-1 font-semibold">· {ev.durationMinutes}m</span>
            </span>
            <span className="lb-agenda-meta">
              {ev.isRecurring ? <Repeat className="w-3 h-3 inline" /> : 'Avulsa'}
            </span>
          </div>
          <p className={`lb-agenda-student ${isMissed ? 'line-through opacity-70' : ''}`}>
            {ev.studentName}
          </p>
          <div className="flex items-center justify-between gap-1.5 mt-0.5">
            {ev.priceCents > 0 ? (
              <span className="lb-agenda-price tabular-nums">{formatMoney(ev.priceCents)}</span>
            ) : (
              <span className="lb-agenda-price opacity-65">Sem cobrança avulsa</span>
            )}
            {isClosed && (
              <span className="lb-agenda-closed-tag">Fechado</span>
            )}
          </div>
          {ev.note && !compact && (
            <p className="lb-agenda-note">{ev.note}</p>
          )}
          {isMissed && (ev.absenceActor || ev.absenceReason) && (
            <p className="mt-1 text-[11px] font-bold text-rose-400 leading-snug break-words">
              {ev.absenceActor === 'coach'
                ? 'Eu não pude ir'
                : ev.absenceActor === 'student'
                  ? 'Aluno não foi'
                  : 'Não dada'}
              {ev.absenceReason ? `: ${ev.absenceReason}` : ''}
            </p>
          )}
        </div>

        {/* 1-Click Attendance Actions */}
        {!readOnly && (
          <div className="lb-agenda-actions">
            <button
              type="button"
              disabled={isBusy || isClosed}
              onClick={() => handleMarkStatus(ev, 'completed')}
              aria-pressed={isCompleted}
              className={`lb-agenda-btn-ok ${isCompleted ? 'is-active' : ''}`}
              title={isClosed ? 'Aula já fechada no mês' : 'Marcar aula como dada (OK)'}
            >
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{isCompleted ? 'OK' : 'Aula OK'}</span>
            </button>
            <button
              type="button"
              disabled={isBusy || isClosed}
              onClick={() => handleClickMissButton(ev)}
              aria-pressed={isMissed}
              className={`lb-agenda-btn-miss ${isMissed ? 'is-active' : ''}`}
              title={
                isClosed
                  ? 'Aula já fechada no mês'
                  : isMissed
                    ? 'Desmarcar aula não dada'
                    : 'Marcar como não dada e informar motivo'
              }
            >
              <X className="w-3.5 h-3.5 shrink-0" />
              <span>Não</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="lb-agenda-shell w-full max-w-[1600px] mx-auto space-y-5">
      {/* Google Workspace-style Top Toolbar */}
      <div className="lb-agenda-toolbar">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 mr-1">
            <div className="lb-agenda-icon-badge">
              <CalendarCheck2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="lb-agenda-heading">Agenda de Aulas</h2>
              <p className="lb-agenda-subheading">
                Horários fixos, marcação rápida de aulas dadas e fechamento mensal
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={goToday}
            className="lb-agenda-nav-btn font-bold"
          >
            Hoje
          </button>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Período anterior"
              onClick={navigatePrev}
              className="lb-agenda-icon-btn"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Próximo período"
              onClick={navigateNext}
              className="lb-agenda-icon-btn"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <span className="lb-agenda-period-title">
            {viewMode === 'week' ? formatWeekTitle(weekStart) : formatMonthTitle(selectedMonth)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="lb-agenda-segmented" role="tablist" aria-label="Modo de visualização">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'week'}
              onClick={() => setViewMode('week')}
              className={`lb-agenda-seg-btn ${viewMode === 'week' ? 'is-active' : ''}`}
            >
              Semana
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'month'}
              onClick={() => setViewMode('month')}
              className={`lb-agenda-seg-btn ${viewMode === 'month' ? 'is-active' : ''}`}
            >
              Mês
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'closing'}
              onClick={() => setViewMode('closing')}
              className={`lb-agenda-seg-btn ${viewMode === 'closing' ? 'is-active' : ''}`}
            >
              Fechamento
              {summary && summary.totals.totalOpenCents > 0 && (
                <span className="ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-400">
                  {summary.totals.totalCompletedClasses}
                </span>
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowSlotsModal(true)}
            className="lb-agenda-nav-btn flex items-center gap-1.5 font-bold"
          >
            <Repeat className="w-4 h-4" />
            <span className="hidden sm:inline">Horários Fixos</span>
            <span className="tabular-nums opacity-75">({slots.filter((s) => !s.archivedOn || s.archivedOn > today).length})</span>
          </button>

          {!readOnly && (
            <button
              type="button"
              onClick={() => openCreateForDate()}
              className="lb-agenda-primary-btn"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Novo Horário / Aula</span>
            </button>
          )}
        </div>
      </div>

      {/* Pending Marks Reminder Strip + Quick Filters */}
      {viewMode !== 'closing' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-initial sm:w-64">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filtrar aluno na agenda..."
                className="lb-agenda-input !pl-9 w-full"
              />
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'all', label: 'Todas' },
                  { id: 'scheduled', label: 'Pendentes' },
                  { id: 'completed', label: 'OK (Dadas)' },
                  { id: 'missed', label: 'Não dadas' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`lb-agenda-filter-btn ${statusFilter === f.id ? 'is-active' : ''}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {summary && summary.totals.totalPendingMark > 0 && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter('scheduled');
                setViewMode('closing');
              }}
              className="lb-agenda-alert-chip"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                <strong>{summary.totals.totalPendingMark}</strong> aula(s) até hoje sem marcação neste mês
              </span>
            </button>
          )}
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="p-4 rounded-2xl border border-rose-500/40 bg-rose-500/10 text-rose-300 text-sm font-bold">
          {errorMsg}
        </div>
      )}

      {/* VIEW 1: WEEK (Google Calendar 7-Day Grid on Desktop/Tablet, Day Strip + Cards on Mobile) */}
      {viewMode === 'week' && (
        <div className="space-y-3">
          {/* Prominent Week Forward/Backward Navigation Bar (Mobile & Desktop) */}
          <div className="lb-agenda-day-panel py-2.5 px-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={navigatePrev}
              aria-label="Semana anterior"
              className="lb-agenda-nav-btn min-h-[40px] px-3 font-bold flex items-center gap-1.5 shrink-0"
            >
              <ChevronLeft className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Semana anterior</span>
              <span className="sm:hidden">Anterior</span>
            </button>

            <div className="text-center min-w-0 px-1">
              <div className="text-xs sm:text-sm font-black truncate">
                {formatWeekTitle(weekStart)}
              </div>
              <div className="flex items-center justify-center gap-2 text-[11px] font-bold">
                <span className={weekOffset === 0 ? 'text-emerald-400' : 'text-amber-400'}>
                  {weekOffset === 0
                    ? 'Semana atual'
                    : weekOffset === -1
                      ? 'Semana passada'
                      : weekOffset < -1
                        ? `${Math.abs(weekOffset)} semanas atrás`
                        : weekOffset === 1
                          ? 'Próxima semana'
                          : `Daqui a ${weekOffset} semanas`}
                </span>
                {weekOffset !== 0 && (
                  <button
                    type="button"
                    onClick={goToday}
                    className="underline text-emerald-400 hover:text-emerald-300"
                  >
                    Voltar p/ hoje
                  </button>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={navigateNext}
              aria-label="Próxima semana"
              className="lb-agenda-nav-btn min-h-[40px] px-3 font-bold flex items-center gap-1.5 shrink-0"
            >
              <span className="hidden sm:inline">Próxima semana</span>
              <span className="sm:hidden">Próxima</span>
              <ChevronRight className="w-4 h-4 shrink-0" />
            </button>
          </div>

          {/* Mobile Day Selector Strip (< md) */}
          <div className="md:hidden space-y-4">
            <div className="grid grid-cols-7 gap-1.5">
              {weekDays.map((dIso, idx) => {
                const wdMeta = WEEKDAY_LABELS_MON_FIRST[idx];
                const dayEvents = eventsByDate.get(dIso) || [];
                const isToday = dIso === today;
                const isSelected = dIso === selectedDay;
                const dayCompleted = dayEvents.filter((e) => e.status === 'completed').length;
                return (
                  <button
                    key={dIso}
                    type="button"
                    onClick={() => setSelectedDay(dIso)}
                    className={`lb-agenda-mobile-day ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''}`}
                  >
                    <span className="text-[10px] uppercase font-bold opacity-75">{wdMeta.short}</span>
                    <span className="text-base font-black tabular-nums">{dIso.slice(8, 10)}</span>
                    <div className="flex items-center justify-center gap-0.5 h-2">
                      {dayEvents.length > 0 && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            dayCompleted === dayEvents.length ? 'bg-emerald-400' : 'bg-amber-400'
                          }`}
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="lb-agenda-day-panel space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b lb-agenda-divider">
                <div>
                  <h3 className="font-black text-base">
                    {WEEKDAY_NAME_BY_NUM[new Date(`${selectedDay}T12:00:00Z`).getUTCDay()]} · {formatBrDate(selectedDay)}
                  </h3>
                  <p className="text-xs opacity-70">
                    {(eventsByDate.get(selectedDay) || []).length} aula(s) no dia
                  </p>
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => openCreateForDate(selectedDay)}
                    className="lb-agenda-nav-btn text-xs font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                )}
              </div>

              {loading ? (
                <p className="text-sm opacity-70 py-6 text-center">Carregando aulas…</p>
              ) : (eventsByDate.get(selectedDay) || []).length === 0 ? (
                <div className="text-center py-8 space-y-3">
                  <p className="text-sm opacity-75">Nenhuma aula agendada para este dia.</p>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => openCreateForDate(selectedDay)}
                      className="lb-agenda-primary-btn mx-auto"
                    >
                      <Plus className="w-4 h-4" />
                      Adicionar aluno neste dia
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {(eventsByDate.get(selectedDay) || []).map((ev) => renderEventCard(ev, false))}
                </div>
              )}
            </div>
          </div>

          {/* Desktop / Tablet 7-Column Google Workspace Grid (>= md) */}
          <div className="hidden md:grid grid-cols-7 lb-agenda-week-grid">
            {weekDays.map((dIso, idx) => {
              const wdMeta = WEEKDAY_LABELS_MON_FIRST[idx];
              const dayEvents = eventsByDate.get(dIso) || [];
              const isToday = dIso === today;

              return (
                <div
                  key={dIso}
                  className={`lb-agenda-week-col ${isToday ? 'is-today' : ''}`}
                >
                  <div className="lb-agenda-col-header">
                    <div>
                      <span className="lb-agenda-col-weekday">{wdMeta.short}</span>
                      <span className={`lb-agenda-col-daynum tabular-nums ${isToday ? 'is-today' : ''}`}>
                        {dIso.slice(8, 10)}
                      </span>
                    </div>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => openCreateForDate(dIso)}
                        className="lb-agenda-col-add"
                        title={`Adicionar aula em ${formatBrDate(dIso)}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="lb-agenda-col-body">
                    {loading && dayEvents.length === 0 ? (
                      <div className="text-[11px] opacity-40 text-center py-4">…</div>
                    ) : dayEvents.length === 0 ? (
                      <div className="text-[11px] opacity-40 text-center py-6 select-none">
                        Livre
                      </div>
                    ) : (
                      dayEvents.map((ev) => renderEventCard(ev, true))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* VIEW 2: MONTH GRID */}
      {viewMode === 'month' && (
        <div className="space-y-4">
          <div className="lb-agenda-month-grid">
            {WEEKDAY_LABELS_MON_FIRST.map((w) => (
              <div key={w.weekday} className="lb-agenda-month-head">
                {w.short}
              </div>
            ))}
            {monthGridCells.map((cell, i) => {
              if (!cell.date) {
                return <div key={`blank-${i}`} className="lb-agenda-month-cell is-blank" />;
              }
              const dIso = cell.date;
              const dayEvents = eventsByDate.get(dIso) || [];
              const isToday = dIso === today;
              const isSelected = dIso === selectedDay;
              return (
                <div
                  key={dIso}
                  onClick={() => setSelectedDay(dIso)}
                  className={`lb-agenda-month-cell ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''}`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className={`text-xs font-black tabular-nums ${isToday ? 'text-emerald-400' : ''}`}>
                      {Number(dIso.slice(8, 10))}
                    </span>
                    {dayEvents.length > 0 && (
                      <span className="text-[10px] font-bold opacity-65 tabular-nums">
                        {dayEvents.filter((e) => e.status === 'completed').length}/{dayEvents.length}
                      </span>
                    )}
                  </div>
                  <div className="space-y-1">
                    {dayEvents.slice(0, 3).map((ev) => (
                      <div
                        key={ev.virtualKey}
                        data-color={ev.color}
                        data-status={ev.status}
                        className="lb-agenda-month-pill"
                      >
                        <span className="tabular-nums opacity-80">{ev.startTime}</span>{' '}
                        <span className={ev.status === 'missed' ? 'line-through opacity-65' : ''}>
                          {ev.studentName.split(' ')[0]}
                        </span>
                      </div>
                    ))}
                    {dayEvents.length > 3 && (
                      <div className="text-[10px] font-bold opacity-70 pl-1">
                        +{dayEvents.length - 3} mais
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Selected Day Detail Drawer below month grid */}
          <div className="lb-agenda-day-panel space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b lb-agenda-divider">
              <div>
                <h3 className="font-black text-base">
                  Aulas de {formatBrDate(selectedDay)}
                </h3>
                <p className="text-xs opacity-70">
                  Marque OK ou Não dada diretamente abaixo
                </p>
              </div>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => openCreateForDate(selectedDay)}
                  className="lb-agenda-nav-btn text-xs font-bold flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar aula neste dia
                </button>
              )}
            </div>
            {(eventsByDate.get(selectedDay) || []).length === 0 ? (
              <p className="text-sm opacity-70 py-4">Nenhuma aula neste dia.</p>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {(eventsByDate.get(selectedDay) || []).map((ev) => renderEventCard(ev, false))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* VIEW 3: FECHAMENTO DO MÊS */}
      {viewMode === 'closing' && (
        <div className="space-y-5">
          {/* KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="lb-agenda-kpi">
              <span className="lb-agenda-kpi-label">Aulas dadas (OK)</span>
              <strong className="lb-agenda-kpi-value text-emerald-400 tabular-nums">
                {summary?.totals.totalCompletedClasses ?? 0}
              </strong>
              <span className="text-xs opacity-70">Contabilizadas para cobrança</span>
            </div>
            <div className="lb-agenda-kpi">
              <span className="lb-agenda-kpi-label">Não dadas / Faltas</span>
              <strong className="lb-agenda-kpi-value text-rose-400 tabular-nums">
                {summary?.totals.totalMissedClasses ?? 0}
              </strong>
              <span className="text-xs opacity-70">Descontadas do fechamento</span>
            </div>
            <div className="lb-agenda-kpi">
              <span className="lb-agenda-kpi-label">Em aberto a receber</span>
              <strong className="lb-agenda-kpi-value text-amber-400 tabular-nums">
                {formatMoney(summary?.totals.totalOpenCents ?? 0)}
              </strong>
              <span className="text-xs opacity-70">Aulas OK aguardando fechamento</span>
            </div>
            <div className="lb-agenda-kpi">
              <span className="lb-agenda-kpi-label">Já fechado / recebido</span>
              <strong className="lb-agenda-kpi-value tabular-nums">
                {formatMoney(summary?.totals.totalClosedCents ?? 0)}
              </strong>
              <span className="text-xs opacity-70">Total do mês: {formatMoney(summary?.totals.totalEarnedCents ?? 0)}</span>
            </div>
          </div>

          {/* Pending past marks warning */}
          {summary && summary.totals.totalPendingMark > 0 && (
            <div className="lb-agenda-warning-banner">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-sm">
                    Há {summary.totals.totalPendingMark} aula(s) até hoje ({formatBrDate(today)}) ainda sem marcação de OK ou Não dada neste mês.
                  </p>
                  <p className="text-xs opacity-85 mt-0.5">
                    Volte para Semana ou Mês para dar OK nas aulas dadas antes de fechar a conta com o aluno.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewMode('week')}
                className="lb-agenda-nav-btn text-xs font-bold shrink-0"
              >
                Ir para Semana
              </button>
            </div>
          )}

          {/* Student Closing Cards */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-lg font-black">
                Fechamento por Aluno · {formatMonthTitle(selectedMonth)}
              </h3>
              {user.platformAdmin && onOpenBilling && (
                <button
                  type="button"
                  onClick={onOpenBilling}
                  className="lb-agenda-nav-btn text-xs font-bold flex items-center gap-1.5"
                >
                  <Wallet className="w-4 h-4" />
                  Abrir Planos / Mensalidades
                </button>
              )}
            </div>

            {loading ? (
              <p className="text-sm opacity-70 py-8 text-center">Calculando fechamento…</p>
            ) : !summary || summary.students.length === 0 ? (
              <div className="lb-agenda-day-panel text-center py-10 space-y-3">
                <CalendarDays className="w-9 h-9 mx-auto opacity-50" />
                <p className="font-bold">Nenhuma aula registrada em {formatMonthTitle(selectedMonth)}.</p>
                <p className="text-xs opacity-75">
                  Adicione horários fixos ou aulas avulsas na Semana e dê OK conforme as aulas acontecerem.
                </p>
              </div>
            ) : (
              <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
                {summary.students.map((st) => {
                  const otherOpenCount = st.otherMonthsOpenSessions?.length ?? 0;
                  const otherOpenCents = st.otherMonthsOpenCents ?? 0;
                  const totalSelectableCount =
                    (st.openSessions?.length ?? st.openSessionIds.length) + otherOpenCount;

                  return (
                    <div key={st.studentKey} className="lb-agenda-closing-card">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h4 className="font-black text-base">{st.studentName}</h4>
                          <p className="text-xs opacity-75 mt-0.5">
                            <strong className="text-emerald-400">{st.completedCount}</strong> OK ·{' '}
                            <span className="text-rose-400">{st.missedCount}</span> não dada(s)
                            {st.pendingPastCount > 0 && (
                              <> · <span className="text-amber-400">{st.pendingPastCount} pendente(s)</span></>
                            )}
                          </p>
                          {otherOpenCount > 0 && (
                            <p className="text-[11px] font-bold text-amber-400 mt-0.5">
                              + {otherOpenCount} em aberto de outro(s) mês(es) ({formatMoney(otherOpenCents)})
                            </p>
                          )}
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] uppercase font-bold opacity-65 block">Em aberto</span>
                          <strong className="text-lg font-black tabular-nums text-emerald-400">
                            {formatMoney(st.openCents)}
                          </strong>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs pt-2 border-t lb-agenda-divider">
                        <span className="opacity-75">Total produzido no mês</span>
                        <strong className="tabular-nums">{formatMoney(st.completedCents)}</strong>
                      </div>

                      {st.missedItems && st.missedItems.length > 0 && (
                        <div className="space-y-1 pt-1">
                          <span className="text-[10px] uppercase font-bold opacity-65 block">
                            Motivos das aulas não dadas
                          </span>
                          {st.missedItems.map((m, idx) => (
                            <div
                              key={m.id || `${m.sessionDate}-${idx}`}
                              className="text-xs px-2.5 py-1.5 rounded-lg border border-rose-500/25 bg-rose-500/5"
                            >
                              <span className="font-bold tabular-nums">{formatBrDate(m.sessionDate)}</span>{' '}
                              <span className="text-rose-400 font-bold">
                                ·{' '}
                                {m.absenceActor === 'coach'
                                  ? 'Eu não pude ir'
                                  : m.absenceActor === 'student'
                                    ? 'Aluno não foi'
                                    : 'Não dada'}
                              </span>
                              {m.absenceReason && (
                                <span className="opacity-85"> — {m.absenceReason}</span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {st.closings.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          {st.closings.map((c) => {
                            const shortDates =
                              c.sessionDates && c.sessionDates.length > 0
                                ? c.sessionDates.map((d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`).join(', ')
                                : '';
                            return (
                              <div key={c.id} className="lb-agenda-receipt-row flex-wrap">
                                <div className="text-xs min-w-0 flex-1">
                                  <strong className="text-emerald-400 tabular-nums">{formatMoney(c.amountCents)}</strong>{' '}
                                  <span className="opacity-80">
                                    · {METHOD_LABELS[c.method] || c.method} em {formatBrDate(c.paidOn)} ({c.sessionsCount} aula{c.sessionsCount > 1 ? 's' : ''})
                                  </span>
                                  {shortDates && (
                                    <span className="block text-[11px] opacity-65 truncate" title={shortDates}>
                                      Datas: {shortDates}
                                    </span>
                                  )}
                                </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      disabled={exportingKey === `receipt-${c.id}`}
                                      onClick={() => handleExportClosingReceipt(st, c)}
                                      className="text-[11px] font-bold text-emerald-400 hover:underline flex items-center gap-1"
                                      title="Exportar recibo e faltas em JPEG"
                                    >
                                      <FileImage className="w-3 h-3" />
                                      {exportingKey === `receipt-${c.id}` ? 'Gerando…' : 'JPEG'}
                                    </button>
                                    {!readOnly && totalSelectableCount > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => openAppendModal(st, c)}
                                        className="text-[11px] font-bold text-emerald-400 hover:underline flex items-center gap-0.5"
                                        title="Incluir mais aulas abertas neste fechamento"
                                      >
                                        <Plus className="w-3 h-3" />
                                        Incluir aulas
                                      </button>
                                    )}
                                    {!readOnly && (
                                      <button
                                        type="button"
                                        disabled={busyKey === `void-${c.id}`}
                                        onClick={() => handleVoidClosing(c.id)}
                                        className="text-[11px] font-bold opacity-75 hover:opacity-100 flex items-center gap-1"
                                        title="Reabrir fechamento"
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                        Reabrir
                                      </button>
                                    )}
                                  </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex flex-col gap-2 mt-2">
                        {!readOnly && totalSelectableCount > 0 && (
                          <button
                            type="button"
                            onClick={() => openClosingModal(st)}
                            className="lb-agenda-primary-btn w-full justify-center"
                          >
                            <DollarSign className="w-4 h-4" />
                            <span>
                              {st.openSessionIds.length > 0 && otherOpenCount > 0
                                ? `Fechar Recebimento (${st.openSessionIds.length} + ${otherOpenCount} de outro mês)`
                                : st.openSessionIds.length > 0
                                  ? `Fechar e Registrar Recebimento (${st.openSessionIds.length} aula${st.openSessionIds.length > 1 ? 's' : ''})`
                                  : `Fechar Aulas de Outro Mês (${otherOpenCount})`}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={exportingKey === `card-${st.studentKey}`}
                          onClick={() => handleExportStudentCard(st)}
                          className="lb-agenda-nav-btn w-full justify-center text-xs font-bold flex items-center gap-1.5"
                        >
                          <FileImage className="w-4 h-4" />
                          <span>
                            {exportingKey === `card-${st.studentKey}`
                              ? 'Gerando imagem…'
                              : 'Exportar JPEG para o Aluno'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: NOVO HORÁRIO FIXO OU AULA AVULSA */}
      {showCreateModal &&
        createPortal(
          <div
            className="lb-agenda-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Novo horário ou aula"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowCreateModal(false);
            }}
          >
            <div className="lb-agenda-modal-card">
              <div className="lb-agenda-modal-head flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-black">Adicionar na Agenda</h3>
                  <p className="text-xs opacity-75">
                    Configure os dias fixos da semana do aluno ou lance uma aula avulsa.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Fechar"
                  onClick={() => setShowCreateModal(false)}
                  className="lb-agenda-icon-btn"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleCreateSubmit} className="lb-agenda-modal-form">
                <div className="lb-agenda-modal-body space-y-4">
                  {/* Type Selector */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCreateMode('recurring')}
                      className={`lb-agenda-choice-btn ${createMode === 'recurring' ? 'is-active' : ''}`}
                    >
                      <Repeat className="w-4 h-4 shrink-0" />
                      <div className="text-left">
                        <span className="block text-xs font-black">Horário Fixo Semanal</span>
                        <span className="block text-[10px] opacity-75">Repete toda semana</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreateMode('single')}
                      className={`lb-agenda-choice-btn ${createMode === 'single' ? 'is-active' : ''}`}
                    >
                      <CalendarDays className="w-4 h-4 shrink-0" />
                      <div className="text-left">
                        <span className="block text-xs font-black">Aula Avulsa / Extra</span>
                        <span className="block text-[10px] opacity-75">Data única</span>
                      </div>
                    </button>
                  </div>

                  {/* Student Quick Search Combobox */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="agenda-student-search" className="text-xs font-bold uppercase tracking-wider opacity-80">
                        Aluno ou Atleta
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setStudentInputMode((m) => (m === 'existing' ? 'custom' : 'existing'));
                          setShowStudentDropdown(false);
                        }}
                        className="text-xs font-bold text-emerald-400 hover:underline flex items-center gap-1"
                      >
                        <Users className="w-3.5 h-3.5" />
                        {studentInputMode === 'existing' ? 'Digitar novo aluno avulso' : 'Pesquisar aluno cadastrado'}
                      </button>
                    </div>

                    {studentInputMode === 'existing' && mergedStudents.length > 0 ? (
                      <div className="relative">
                        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-55 pointer-events-none" />
                        <input
                          ref={studentSearchInputRef}
                          id="agenda-student-search"
                          type="text"
                          value={studentSearchQuery}
                          onFocus={() => setShowStudentDropdown(true)}
                          onBlur={() => setTimeout(() => setShowStudentDropdown(false), 150)}
                          onChange={(e) => {
                            setStudentSearchQuery(e.target.value);
                            setFormAthleteId('');
                            setShowStudentDropdown(true);
                          }}
                          placeholder="Digite o início do nome para buscar..."
                          className="lb-agenda-input !pl-9 !pr-9 w-full"
                          autoComplete="off"
                        />
                        {studentSearchQuery && (
                          <button
                            type="button"
                            aria-label="Limpar busca de aluno"
                            onClick={() => {
                              setStudentSearchQuery('');
                              setFormAthleteId('');
                              setShowStudentDropdown(true);
                              studentSearchInputRef.current?.focus();
                            }}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 opacity-65 hover:opacity-100"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}

                        {showStudentDropdown && (
                          <div className="lb-agenda-search-dropdown" role="listbox" aria-label="Lista de alunos">
                            {quickSearchStudents.length === 0 ? (
                              <div className="px-3 py-2 text-xs opacity-70">
                                Nenhum aluno cadastrado encontrado com “{studentSearchQuery}”.
                              </div>
                            ) : (
                              quickSearchStudents.map((s) => {
                                const val = s.athleteId ? `ath:${s.athleteId}` : `name:${s.name}`;
                                const isSelected = formAthleteId === val;
                                return (
                                  <button
                                    key={val}
                                    type="button"
                                    role="option"
                                    aria-selected={isSelected}
                                    onMouseDown={(ev) => ev.preventDefault()}
                                    onClick={() => handleSelectQuickStudent(s)}
                                    className={`lb-agenda-search-option ${isSelected ? 'is-selected' : ''}`}
                                  >
                                    <span className="truncate font-bold">
                                      {s.name}
                                      <span className="font-normal opacity-70 ml-1.5">
                                        · {s.modality ? s.modality : s.isAthlete ? 'Atleta' : 'Aluno Agenda'}
                                      </span>
                                    </span>
                                    {s.defaultPriceCents > 0 && (
                                      <span className="text-xs font-bold tabular-nums opacity-80 shrink-0">
                                        {formatMoney(s.defaultPriceCents)}
                                      </span>
                                    )}
                                  </button>
                                );
                              })
                            )}

                            {studentSearchQuery.trim().length > 0 && (
                              <button
                                type="button"
                                onMouseDown={(ev) => ev.preventDefault()}
                                onClick={() => handleUseCustomFromSearch(studentSearchQuery)}
                                className="lb-agenda-search-option border-t lb-agenda-divider font-bold text-emerald-400"
                              >
                                <span>+ Usar “{studentSearchQuery.trim()}” como aluno avulso</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <input
                        id="agenda-student-search"
                        type="text"
                        value={formCustomName}
                        onChange={(e) => setFormCustomName(e.target.value)}
                        placeholder="Nome do aluno (ex.: Maria Clara)"
                        className="lb-agenda-input w-full"
                        required
                      />
                    )}
                  </div>

                  {/* Days or Single Date */}
                  {createMode === 'recurring' ? (
                    <div className="space-y-3">
                      <div className="space-y-2">
                        <label className="text-xs font-bold uppercase tracking-wider opacity-80 block">
                          Dias da semana
                        </label>
                        <div className="grid grid-cols-7 gap-1.5">
                          {WEEKDAY_LABELS_MON_FIRST.map((w) => {
                            const active = formWeekdays.includes(w.weekday);
                            return (
                              <button
                                key={w.weekday}
                                type="button"
                                onClick={() =>
                                  setFormWeekdays((prev) =>
                                    prev.includes(w.weekday)
                                      ? prev.filter((x) => x !== w.weekday)
                                      : [...prev, w.weekday]
                                  )
                                }
                                className={`lb-agenda-daychip ${active ? 'is-active' : ''}`}
                              >
                                {w.short}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Plan / Date Window (Início e Término) */}
                      <div className="p-3 rounded-xl border lb-agenda-divider space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider opacity-80">
                            Período do plano / treino
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(
                              [
                                { id: 'end_of_month', label: 'Fim do mês' },
                                { id: 'monthly', label: 'Mensal' },
                                { id: 'quarterly', label: 'Trimestral' },
                                { id: 'continuous', label: 'Contínuo' },
                              ] as const
                            ).map((preset) => (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() => {
                                  setFormPlanPreset(preset.id);
                                  if (preset.id === 'continuous') {
                                    setFormEndsOn('');
                                  } else if (preset.id === 'end_of_month') {
                                    setFormEndsOn(endOfMonthIso(formActiveFrom));
                                  } else if (preset.id === 'monthly') {
                                    setFormEndsOn(addMonthsMinusOneDayIso(formActiveFrom, 1));
                                  } else if (preset.id === 'quarterly') {
                                    setFormEndsOn(addMonthsMinusOneDayIso(formActiveFrom, 3));
                                  }
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                                  formPlanPreset === preset.id
                                    ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                                    : 'lb-agenda-divider opacity-80 hover:opacity-100'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="grid sm:grid-cols-2 gap-3">
                          <div className="block space-y-1">
                            <span className="text-xs font-bold opacity-80">Data de início</span>
                            <BrazilianDateInput
                              value={formActiveFrom}
                              onChange={(val) => {
                                setFormActiveFrom(val);
                                if (val && formPlanPreset === 'end_of_month') {
                                  setFormEndsOn(endOfMonthIso(val));
                                } else if (val && formPlanPreset === 'monthly') {
                                  setFormEndsOn(addMonthsMinusOneDayIso(val, 1));
                                } else if (val && formPlanPreset === 'quarterly') {
                                  setFormEndsOn(addMonthsMinusOneDayIso(val, 3));
                                } else if (val && formPlanPreset === 'continuous' && val.slice(0, 7) < today.slice(0, 7)) {
                                  setFormPlanPreset('end_of_month');
                                  setFormEndsOn(endOfMonthIso(val));
                                }
                              }}
                              className="lb-agenda-input w-full"
                              required
                            />
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold opacity-80">Data de término (opcional)</span>
                              {formEndsOn && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFormEndsOn('');
                                    setFormPlanPreset('continuous');
                                  }}
                                  className="text-[11px] font-bold text-emerald-400 hover:underline"
                                >
                                  Sem término
                                </button>
                              )}
                            </div>
                            <BrazilianDateInput
                              value={formEndsOn}
                              min={formActiveFrom || undefined}
                              onChange={(val) => {
                                setFormEndsOn(val);
                                setFormPlanPreset(val ? 'custom' : 'continuous');
                              }}
                              className="lb-agenda-input w-full"
                            />
                          </div>
                        </div>

                        <p className="text-[11px] opacity-80">
                          {formEndsOn ? (
                            <>
                              Serão geradas{' '}
                              <strong className="text-emerald-400 tabular-nums">
                                {countMatchingDatesInRange(formActiveFrom, formEndsOn, formWeekdays)} aula(s)
                              </strong>{' '}
                              somente de {formatBrDate(formActiveFrom)} até {formatBrDate(formEndsOn)} (não cria aulas fora desse período).
                            </>
                          ) : (
                            `Atenção: sem data de término, as aulas começam em ${formatBrDate(formActiveFrom)} e se repetem toda semana nos próximos meses.`
                          )}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div className="block space-y-1">
                        <span className="text-xs font-bold uppercase tracking-wider opacity-80">Data da aula</span>
                        <BrazilianDateInput
                          value={formSingleDate}
                          onChange={setFormSingleDate}
                          className="lb-agenda-input w-full"
                          required
                        />
                      </div>
                      <label className="block space-y-1">
                        <span className="text-xs font-bold uppercase tracking-wider opacity-80">Status inicial</span>
                        <select
                          value={formInitialStatus}
                          onChange={(e) => setFormInitialStatus(e.target.value as 'scheduled' | 'completed')}
                          className="lb-agenda-input w-full"
                        >
                          <option value="scheduled">Agendada (Pendente)</option>
                          <option value="completed">Já realizada (Aula OK)</option>
                        </select>
                      </label>
                    </div>
                  )}

                  {/* Time, Duration, Price */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <label className="block space-y-1">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-80">Horário</span>
                      <input
                        type="time"
                        value={formStartTime}
                        onChange={(e) => setFormStartTime(e.target.value)}
                        className="lb-agenda-input w-full tabular-nums"
                        required
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-80">Duração</span>
                      <select
                        value={formDuration}
                        onChange={(e) => setFormDuration(e.target.value)}
                        className="lb-agenda-input w-full"
                      >
                        <option value="30">30 min</option>
                        <option value="45">45 min</option>
                        <option value="60">60 min</option>
                        <option value="75">75 min</option>
                        <option value="90">90 min</option>
                        <option value="120">2 horas</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-80">Valor / Aula</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={formPrice}
                        onChange={(e) => setFormPrice(e.target.value)}
                        placeholder="80,00"
                        className="lb-agenda-input w-full tabular-nums"
                        required
                      />
                    </label>
                  </div>

                  {/* Color + Note */}
                  <div className="grid sm:grid-cols-[auto_1fr] gap-3 items-end">
                    <div className="space-y-1">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-80 block">Cor na Agenda</span>
                      <div className="flex items-center gap-2 py-1.5">
                        {COLOR_OPTIONS.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            aria-label={c.label}
                            onClick={() => setFormColor(c.id)}
                            className={`w-6 h-6 rounded-full ${c.dot} transition-transform ${
                              formColor === c.id ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900 scale-110' : 'opacity-65 hover:opacity-100'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                    <label className="block space-y-1">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-80">Observação (Opcional)</span>
                      <input
                        type="text"
                        maxLength={250}
                        value={formNote}
                        onChange={(e) => setFormNote(e.target.value)}
                        placeholder="Ex.: Personal Quadra 1 / Mensalista"
                        className="lb-agenda-input w-full"
                      />
                    </label>
                  </div>
                </div>

                <div className="lb-agenda-modal-footer">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="lb-agenda-nav-btn font-bold"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={busyKey === 'create'}
                    className="lb-agenda-primary-btn"
                  >
                    {busyKey === 'create' ? 'Salvando…' : createMode === 'recurring' ? 'Salvar Horário Fixo' : 'Salvar Aula'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL: EDITAR / DETALHES DA AULA */}
      {editingEvent &&
        createPortal(
          <div
            className="lb-agenda-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Editar aula"
            onClick={(e) => {
              if (e.target === e.currentTarget) setEditingEvent(null);
            }}
          >
            <div className="lb-agenda-modal-card">
              <div className="lb-agenda-modal-head flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-black">{editingEvent.studentName}</h3>
                  <p className="text-xs opacity-75">
                    {formatBrDate(editingEvent.sessionDate)} · {editingEvent.isRecurring ? 'Horário Fixo Semanal' : 'Aula Avulsa'}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Fechar"
                  onClick={() => setEditingEvent(null)}
                  className="lb-agenda-icon-btn"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveEventEdit} className="lb-agenda-modal-form">
                <div className="lb-agenda-modal-body space-y-4">
                  {!readOnly && editingEvent.isRecurring && (
                    <button
                      type="button"
                      onClick={() => {
                        const seed = allSlots.find((s) => s.id === editingEvent.slotId);
                        const target = {
                          athleteId: editingEvent.athleteId,
                          studentName: editingEvent.studentName,
                          seedSlot: seed,
                        };
                        setEditingEvent(null);
                        openEditStudentSchedule(target);
                      }}
                      className="w-full lb-agenda-choice-btn is-active justify-between"
                    >
                      <div className="flex items-center gap-2.5 text-left">
                        <Repeat className="w-4 h-4 shrink-0" />
                        <div>
                          <span className="block text-xs font-black">
                            Editar dias e horários fixos do aluno
                          </span>
                          <span className="block text-[11px] opacity-80">
                            Alterar dias da semana ou horário de todos os treinos de {editingEvent.studentName}
                          </span>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 shrink-0" />
                    </button>
                  )}

                  {editingEvent.isRecurring && !readOnly && (
                    <p className="text-xs font-bold opacity-75">
                      Ou edite data, horário ou detalhes apenas desta aula de {formatBrDate(editingEvent.sessionDate)}:
                    </p>
                  )}

                  <div className="space-y-1">
                    <div className="block space-y-1">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-80">Data da aula</span>
                      <BrazilianDateInput
                        value={editSessionDate}
                        onChange={setEditSessionDate}
                        disabled={Boolean(editingEvent.closingId) || readOnly}
                        className="lb-agenda-input w-full"
                        required
                      />
                    </div>
                    {editingEvent.isRecurring &&
                      editSessionDate &&
                      editSessionDate !== editingEvent.sessionDate && (
                        <p className="text-[11px] font-semibold text-emerald-400">
                          Apenas esta aula de {formatBrDate(editingEvent.sessionDate)} será movida para{' '}
                          {formatBrDate(editSessionDate)}. Os outros dias fixos da semana não mudam.
                        </p>
                      )}
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <label className="block space-y-1">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-80">Horário</span>
                      <input
                        type="time"
                        step={60}
                        value={editTime}
                        onChange={(e) => setEditTime(e.target.value)}
                        disabled={Boolean(editingEvent.closingId) || readOnly}
                        className="lb-agenda-input w-full tabular-nums"
                        required
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-80">Duração (m)</span>
                      <input
                        type="number"
                        min={15}
                        max={480}
                        value={editDuration}
                        onChange={(e) => setEditDuration(e.target.value)}
                        disabled={Boolean(editingEvent.closingId) || readOnly}
                        className="lb-agenda-input w-full tabular-nums"
                        required
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-80">Valor (R$)</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={editPrice}
                        onChange={(e) => setEditPrice(e.target.value)}
                        disabled={Boolean(editingEvent.closingId) || readOnly}
                        className="lb-agenda-input w-full tabular-nums"
                        required
                      />
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold uppercase tracking-wider opacity-80">Observação</span>
                    <input
                      type="text"
                      maxLength={250}
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      disabled={Boolean(editingEvent.closingId) || readOnly}
                      className="lb-agenda-input w-full"
                      placeholder="Anotação desta aula..."
                    />
                  </label>

                  {editingEvent.status === 'missed' && (
                    <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/5 space-y-2.5">
                      <span className="text-xs font-bold uppercase tracking-wider text-rose-400 block">
                        Registro de aula não dada
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => setEditAbsenceActor('student')}
                          className={`lb-agenda-choice-btn ${editAbsenceActor === 'student' ? 'is-active' : ''}`}
                        >
                          <Users className="w-4 h-4 shrink-0" />
                          <span className="text-xs font-black">Aluno não foi</span>
                        </button>
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => setEditAbsenceActor('coach')}
                          className={`lb-agenda-choice-btn ${editAbsenceActor === 'coach' ? 'is-active' : ''}`}
                        >
                          <UserMinus className="w-4 h-4 shrink-0" />
                          <span className="text-xs font-black">Eu não pude ir</span>
                        </button>
                      </div>
                      <label className="block space-y-1">
                        <span className="text-xs font-bold opacity-80">Motivo / Observação</span>
                        <input
                          type="text"
                          maxLength={300}
                          value={editAbsenceReason}
                          onChange={(e) => setEditAbsenceReason(e.target.value)}
                          disabled={readOnly}
                          placeholder="Descreva o motivo..."
                          className="lb-agenda-input w-full"
                        />
                      </label>
                    </div>
                  )}

                  {!readOnly && !editingEvent.closingId && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t lb-agenda-divider">
                      <button
                        type="button"
                        disabled={busyKey === 'delete-event'}
                        onClick={() => handleRemoveSingleOccurrence(editingEvent)}
                        className="text-xs font-bold text-rose-400 hover:text-rose-300 flex items-center gap-1 py-2 px-2"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {editingEvent.isRecurring ? 'Cancelar só este dia' : 'Cancelar / excluir aula'}
                      </button>
                      {editingEvent.isRecurring && editingEvent.slotId && (
                        <button
                          type="button"
                          onClick={() => {
                            const slotObj = allSlots.find((s) => s.id === editingEvent.slotId);
                            openUnlinkModal({
                              slotId: editingEvent.slotId,
                              athleteId: editingEvent.athleteId,
                              studentName: editingEvent.studentName,
                              weekdayLabel:
                                WEEKDAY_NAME_BY_NUM[new Date(`${editingEvent.sessionDate}T12:00:00Z`).getUTCDay()],
                              startTime: editingEvent.startTime,
                              existingSlot: slotObj,
                            });
                          }}
                          className="text-xs font-bold text-amber-400 hover:text-amber-300 flex items-center gap-1.5 py-2 px-2"
                        >
                          <CalendarOff className="w-3.5 h-3.5" />
                          Pausar / Desvincular aluno
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="lb-agenda-modal-footer">
                  <button
                    type="button"
                    onClick={() => setEditingEvent(null)}
                    className="lb-agenda-nav-btn font-bold"
                  >
                    Fechar
                  </button>
                  {!readOnly && !editingEvent.closingId && (
                    <button
                      type="submit"
                      disabled={busyKey === 'edit-event'}
                      className="lb-agenda-primary-btn"
                    >
                      <Edit3 className="w-4 h-4" />
                      Salvar alterações
                    </button>
                  )}
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL: GERENCIAR HORÁRIOS FIXOS & PAUSAS */}
      {showSlotsModal &&
        createPortal(
          <div
            className="lb-agenda-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Horários fixos semanais"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowSlotsModal(false);
            }}
          >
            <div className="lb-agenda-modal-card is-wide">
              <div className="lb-agenda-modal-head flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-black">Horários Fixos & Vínculos</h3>
                  <p className="text-xs opacity-75">
                    Edite dias e horários dos alunos, pause temporariamente (férias/viagem) ou desvincule.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Fechar"
                  onClick={() => setShowSlotsModal(false)}
                  className="lb-agenda-icon-btn"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="lb-agenda-modal-body space-y-5">
                {(() => {
                  const activeSlots = allSlots.filter(
                    (s) => (!s.archivedOn || s.archivedOn > today) && !(s.pausedFrom && s.pausedUntil && s.pausedUntil >= today)
                  );
                  const pausedOrUnlinked = allSlots.filter(
                    (s) => Boolean(s.archivedOn && s.archivedOn <= today) || Boolean(s.pausedFrom && s.pausedUntil && s.pausedUntil >= today)
                  );

                  // Group active slots by student + period window so separate plans or duplicates are clearly visible
                  const groupedMap = new Map<
                    string,
                    { groupKey: string; athleteId: string | null; studentName: string; slots: AgendaSlot[] }
                  >();
                  const monOrder = (w: number) => (w === 0 ? 7 : w);
                  for (const s of activeSlots) {
                    const studentKey = s.athleteId ? `ath:${s.athleteId}` : `name:${s.studentName.toLocaleLowerCase('pt-BR')}`;
                    const periodKey = `${studentKey}::${s.activeFrom}::${s.archivedOn || ''}`;
                    let entry = groupedMap.get(periodKey);
                    if (!entry) {
                      entry = { groupKey: periodKey, athleteId: s.athleteId, studentName: s.studentName, slots: [] };
                      groupedMap.set(periodKey, entry);
                    }
                    entry.slots.push(s);
                  }
                  const groupedStudents = Array.from(groupedMap.values())
                    .map((g) => ({
                      ...g,
                      slots: [...g.slots].sort((a, b) => monOrder(a.weekday) - monOrder(b.weekday) || a.startTime.localeCompare(b.startTime)),
                    }))
                    .sort((a, b) => a.studentName.localeCompare(b.studentName, 'pt-BR') || a.slots[0].activeFrom.localeCompare(b.slots[0].activeFrom));

                  return (
                    <>
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-bold uppercase tracking-wider opacity-75">
                            Horários / Planos Ativos ({groupedStudents.length})
                          </h4>
                        </div>
                        {groupedStudents.length === 0 ? (
                          <p className="text-sm opacity-75 py-6 text-center">
                            Nenhum horário fixo ativo. Clique em “+ Novo Horário / Aula” para cadastrar.
                          </p>
                        ) : (
                          groupedStudents.map((g) => {
                            const primary = g.slots[0];
                            const shortDayMap: Record<number, string> = {
                              0: 'Dom',
                              1: 'Seg',
                              2: 'Ter',
                              3: 'Qua',
                              4: 'Qui',
                              5: 'Sex',
                              6: 'Sáb',
                            };
                            const scheduleSummary = g.slots
                              .map((sl) => `${shortDayMap[sl.weekday]} ${sl.startTime}`)
                              .join(' · ');
                            const endIso = primary.endsOn || (primary.archivedOn ? addDaysIso(primary.archivedOn, -1) : null);
                            const seenDayTime = new Set<string>();
                            const duplicateSlots = g.slots.filter((sl) => {
                              const dtKey = `${sl.weekday}:${sl.startTime}`;
                              if (seenDayTime.has(dtKey)) return true;
                              seenDayTime.add(dtKey);
                              return false;
                            });
                            const crossPeriodOverlaps = activeSlots.some(
                              (other) =>
                                !g.slots.some((sl) => sl.id === other.id) &&
                                g.slots.some(
                                  (sl) =>
                                    sl.weekday === other.weekday &&
                                    normalizeStudentKeyName(sl.studentName) === normalizeStudentKeyName(other.studentName) &&
                                    slotPeriodsOverlap(sl, other) &&
                                    slotTimesOverlap(sl, other)
                                )
                            );
                            return (
                              <div
                                key={g.groupKey}
                                className={`lb-agenda-slot-row ${duplicateSlots.length > 0 || crossPeriodOverlaps ? 'is-duplicate' : ''}`}
                              >
                                <div className="lb-agenda-slot-head">
                                  <div className="min-w-0 flex-1">
                                    <p className="lb-agenda-slot-title">{g.studentName}</p>
                                    {primary.note && (
                                      <p className="lb-agenda-slot-note">{primary.note}</p>
                                    )}
                                  </div>
                                  <div className="lb-agenda-slot-price-box">
                                    <span className="lb-agenda-slot-price">{formatMoney(primary.priceCents)}</span>
                                    <span className="lb-agenda-slot-unit">/aula · {primary.durationMinutes} min</span>
                                  </div>
                                </div>

                                <div className="lb-agenda-slot-meta">
                                  <span className="lb-agenda-slot-schedule">{scheduleSummary}</span>
                                  <span className="opacity-35" aria-hidden="true">·</span>
                                  <span className="lb-agenda-slot-period">
                                    {endIso
                                      ? `${formatBrDate(primary.activeFrom)} até ${formatBrDate(endIso)}`
                                      : `Desde ${formatBrDate(primary.activeFrom)} (Contínuo)`}
                                  </span>
                                  {duplicateSlots.length > 0 && (
                                    <>
                                      <span className="opacity-35" aria-hidden="true">·</span>
                                      <span className="lb-agenda-slot-dup-msg">
                                        {duplicateSlots.length} horário(s) duplicado(s)
                                      </span>
                                    </>
                                  )}
                                  {crossPeriodOverlaps && (
                                    <>
                                      <span className="opacity-35" aria-hidden="true">·</span>
                                      <span className="lb-agenda-slot-dup-msg">
                                        Sobreposição com outro plano deste aluno
                                      </span>
                                    </>
                                  )}
                                </div>

                                {!readOnly && (
                                  <div className="lb-agenda-slot-actions">
                                    {duplicateSlots.length > 0 && (
                                      <button
                                        type="button"
                                        disabled={busyKey === `delete-slot-${duplicateSlots[0].id}`}
                                        onClick={() => handleDeleteSlotsGroup(duplicateSlots, g.studentName)}
                                        className="lb-agenda-slot-btn is-danger"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        Limpar duplicados
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openEditStudentSchedule({
                                          athleteId: g.athleteId,
                                          studentName: g.studentName,
                                          seedSlot: primary,
                                          seedSlots: g.slots,
                                        })
                                      }
                                      className="lb-agenda-slot-btn is-primary"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                      Editar dias/datas
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openUnlinkModal({
                                          slotId: primary.id,
                                          athleteId: g.athleteId,
                                          studentName: g.studentName,
                                          weekdayLabel: WEEKDAY_NAME_BY_NUM[primary.weekday],
                                          startTime: primary.startTime,
                                          existingSlot: primary,
                                        })
                                      }
                                      className="lb-agenda-slot-btn is-warn"
                                    >
                                      <Pause className="w-3.5 h-3.5" />
                                      Pausar / Desvincular
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyKey === `delete-slot-${g.slots[0].id}`}
                                      onClick={() => handleDeleteSlotsGroup(g.slots, g.studentName)}
                                      className="lb-agenda-slot-btn is-danger is-trailing is-danger-compact"
                                      title="Remover este horário / plano"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      Excluir
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>

                      {pausedOrUnlinked.length > 0 && (
                        <div className="space-y-3 pt-4 border-t lb-agenda-divider">
                          <h4 className="text-xs font-bold uppercase tracking-wider opacity-75">
                            Encerrados / Pausados / Desvinculados ({pausedOrUnlinked.length})
                          </h4>
                          {pausedOrUnlinked.map((s) => {
                            const isTempPaused = Boolean(
                              s.pausedFrom &&
                                s.pausedUntil &&
                                s.pausedUntil >= today &&
                                (!s.archivedOn || s.archivedOn > today)
                            );
                            const endedDate = s.endsOn || (s.archivedOn ? addDaysIso(s.archivedOn, -1) : null);
                            return (
                              <div key={s.id} className="lb-agenda-slot-row is-muted">
                                <div className="lb-agenda-slot-head">
                                  <div className="min-w-0 flex-1">
                                    <p className="lb-agenda-slot-title">{s.studentName}</p>
                                    <p className="lb-agenda-slot-note tabular-nums">
                                      {WEEKDAY_NAME_BY_NUM[s.weekday]} às {s.startTime} · {s.durationMinutes} min
                                    </p>
                                  </div>
                                  <div className="lb-agenda-slot-price-box">
                                    <span className="lb-agenda-slot-price">{formatMoney(s.priceCents)}</span>
                                    <span className="lb-agenda-slot-unit">/aula</span>
                                  </div>
                                </div>

                                <p className={`lb-agenda-slot-status-text tabular-nums ${isTempPaused ? 'is-paused' : 'is-ended'}`}>
                                  {isTempPaused ? (
                                    <>
                                      Pausa temporária: {formatBrDate(s.pausedFrom!)} até {formatBrDate(s.pausedUntil!)}
                                      {s.pauseReason ? ` · ${s.pauseReason}` : ''}
                                    </>
                                  ) : s.pauseReason ? (
                                    <>
                                      Desvinculado desde {formatBrDate(s.archivedOn!)} · {s.pauseReason}
                                    </>
                                  ) : (
                                    <>
                                      Período encerrado: {formatBrDate(s.activeFrom)} até {formatBrDate(endedDate || s.archivedOn!)}
                                    </>
                                  )}
                                </p>

                                {!readOnly && (
                                  <div className="lb-agenda-slot-actions">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openEditStudentSchedule({
                                          athleteId: s.athleteId,
                                          studentName: s.studentName,
                                          seedSlot: s,
                                          seedSlots: [s],
                                        })
                                      }
                                      className="lb-agenda-slot-btn is-primary"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                      Editar datas
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyKey === `reactivate-${s.id}`}
                                      onClick={() => handleReactivateSlot(s)}
                                      className="lb-agenda-slot-btn is-primary"
                                    >
                                      <Play className="w-3.5 h-3.5" />
                                      {busyKey === `reactivate-${s.id}` ? 'Reativando…' : 'Reativar'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyKey === `delete-slot-${s.id}`}
                                      onClick={() => handleDeleteSlotsGroup([s], s.studentName)}
                                      className="lb-agenda-slot-btn is-danger is-trailing is-danger-compact"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      Excluir
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              <div className="lb-agenda-modal-footer">
                <button
                  type="button"
                  onClick={() => setShowSlotsModal(false)}
                  className="lb-agenda-nav-btn font-bold"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL: EDITAR DIAS E HORÁRIOS DO ALUNO */}
      {scheduleTarget &&
        createPortal(
          <div
            className="lb-agenda-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Editar dias e horários do aluno"
            onClick={(e) => {
              if (e.target === e.currentTarget) setScheduleTarget(null);
            }}
          >
            <div className="lb-agenda-modal-card">
              <div className="lb-agenda-modal-head flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-black">Editar Dias e Horários</h3>
                  <p className="text-xs opacity-75">
                    Ajuste todos os dias da semana e horários de treino de {scheduleTarget.studentName} de uma vez.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Fechar"
                  onClick={() => setScheduleTarget(null)}
                  className="lb-agenda-icon-btn"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveStudentSchedule} className="lb-agenda-modal-form">
                <div className="lb-agenda-modal-body space-y-4">
                  {/* Student name (editable if walk-in/custom student without athleteId) */}
                  {!scheduleTarget.athleteId ? (
                    <label className="block space-y-1">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-80">Nome do aluno</span>
                      <input
                        type="text"
                        value={schedStudentName}
                        onChange={(e) => setSchedStudentName(e.target.value)}
                        className="lb-agenda-input w-full"
                        required
                      />
                    </label>
                  ) : (
                    <div className="px-3 py-2 rounded-xl border lb-agenda-divider flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-70">Aluno / Atleta</span>
                      <strong className="text-sm font-black">{scheduleTarget.studentName}</strong>
                    </div>
                  )}

                  {/* Weekdays multi-select */}
                  <div className="space-y-2">
                    <span className="text-xs font-bold uppercase tracking-wider opacity-80 block">
                      Dias da semana dos treinos
                    </span>
                    <div className="grid grid-cols-7 gap-1.5">
                      {WEEKDAY_LABELS_MON_FIRST.map((w) => {
                        const active = schedWeekdays.includes(w.weekday);
                        return (
                          <button
                            key={w.weekday}
                            type="button"
                            onClick={() => {
                              setSchedWeekdays((prev) => {
                                if (prev.includes(w.weekday)) {
                                  return prev.filter((x) => x !== w.weekday);
                                }
                                const monOrder = (d: number) => (d === 0 ? 7 : d);
                                return [...prev, w.weekday].sort((a, b) => monOrder(a) - monOrder(b));
                              });
                              setSchedTimesByWeekday((prev) =>
                                prev[w.weekday] ? prev : { ...prev, [w.weekday]: schedDefaultTime }
                              );
                            }}
                            className={`lb-agenda-daychip ${active ? 'is-active' : ''}`}
                          >
                            {w.short}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Plan / Date Window (Início e Término) */}
                  <div className="p-3 rounded-xl border lb-agenda-divider space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-80">
                        Período do plano / treino
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            { id: 'end_of_month', label: 'Fim do mês' },
                            { id: 'monthly', label: 'Mensal' },
                            { id: 'quarterly', label: 'Trimestral' },
                            { id: 'continuous', label: 'Contínuo' },
                          ] as const
                        ).map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
                              setSchedPlanPreset(preset.id);
                              if (preset.id === 'continuous') {
                                setSchedEndsOn('');
                              } else if (preset.id === 'end_of_month') {
                                setSchedEndsOn(endOfMonthIso(schedActiveFrom));
                              } else if (preset.id === 'monthly') {
                                setSchedEndsOn(addMonthsMinusOneDayIso(schedActiveFrom, 1));
                              } else if (preset.id === 'quarterly') {
                                setSchedEndsOn(addMonthsMinusOneDayIso(schedActiveFrom, 3));
                              }
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                              schedPlanPreset === preset.id
                                ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                                : 'lb-agenda-divider opacity-80 hover:opacity-100'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3">
                      <div className="block space-y-1">
                        <span className="text-xs font-bold opacity-80">Data de início</span>
                        <BrazilianDateInput
                          value={schedActiveFrom}
                          onChange={(val) => {
                            setSchedActiveFrom(val);
                            if (val && schedPlanPreset === 'end_of_month') {
                              setSchedEndsOn(endOfMonthIso(val));
                            } else if (val && schedPlanPreset === 'monthly') {
                              setSchedEndsOn(addMonthsMinusOneDayIso(val, 1));
                            } else if (val && schedPlanPreset === 'quarterly') {
                              setSchedEndsOn(addMonthsMinusOneDayIso(val, 3));
                            }
                          }}
                          className="lb-agenda-input w-full"
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold opacity-80">Data de término (opcional)</span>
                          {schedEndsOn && (
                            <button
                              type="button"
                              onClick={() => {
                                setSchedEndsOn('');
                                setSchedPlanPreset('continuous');
                              }}
                              className="text-[11px] font-bold text-emerald-400 hover:underline"
                            >
                              Sem término
                            </button>
                          )}
                        </div>
                        <BrazilianDateInput
                          value={schedEndsOn}
                          min={schedActiveFrom || undefined}
                          onChange={(val) => {
                            setSchedEndsOn(val);
                            setSchedPlanPreset(val ? 'custom' : 'continuous');
                          }}
                          className="lb-agenda-input w-full"
                        />
                      </div>
                    </div>

                    <p className="text-[11px] opacity-75">
                      {schedEndsOn
                        ? `As aulas serão geradas somente de ${formatBrDate(schedActiveFrom)} até ${formatBrDate(schedEndsOn)}.`
                        : `Sem data de término: as aulas a partir de ${formatBrDate(schedActiveFrom)} se repetem toda semana.`}
                    </p>
                  </div>

                  {/* Shared time + duration + price */}
                  {(() => {
                    const hasMixedTimes =
                      schedWeekdays.length > 1 &&
                      new Set(schedWeekdays.map((wd) => schedTimesByWeekday[wd] || schedDefaultTime)).size > 1;
                    return (
                      <>
                        <div className="grid grid-cols-3 gap-2.5">
                          <label className="block space-y-1">
                            <span className="text-xs font-bold uppercase tracking-wider opacity-80">
                              Horário padrão
                            </span>
                            <input
                              type="time"
                              value={schedDefaultTime}
                              onChange={(e) => {
                                const nextTime = e.target.value;
                                const prevDefault = schedDefaultTime;
                                setSchedDefaultTime(nextTime);
                                // Auto-update all days if they currently match or share the same default time
                                setSchedTimesByWeekday((prev) => {
                                  const distinct = new Set(
                                    schedWeekdays.map((wd) => prev[wd] || prevDefault)
                                  );
                                  if (distinct.size <= 1) {
                                    const updated = { ...prev };
                                    for (const wd of schedWeekdays) updated[wd] = nextTime;
                                    return updated;
                                  }
                                  return prev;
                                });
                              }}
                              className="lb-agenda-input w-full tabular-nums"
                              required
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-xs font-bold uppercase tracking-wider opacity-80">Duração</span>
                            <select
                              value={schedDuration}
                              onChange={(e) => setSchedDuration(e.target.value)}
                              className="lb-agenda-input w-full"
                            >
                              <option value="30">30 min</option>
                              <option value="45">45 min</option>
                              <option value="60">60 min</option>
                              <option value="75">75 min</option>
                              <option value="90">90 min</option>
                              <option value="120">2 horas</option>
                            </select>
                          </label>
                          <label className="block space-y-1">
                            <span className="text-xs font-bold uppercase tracking-wider opacity-80">Valor / Aula</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={schedPrice}
                              onChange={(e) => setSchedPrice(e.target.value)}
                              className="lb-agenda-input w-full tabular-nums"
                              required
                            />
                          </label>
                        </div>

                        {/* Per-day individual time adjustment */}
                        {schedWeekdays.length > 0 && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold uppercase tracking-wider opacity-80">
                                Horário de cada dia selecionado
                              </span>
                              {hasMixedTimes && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated = { ...schedTimesByWeekday };
                                    for (const wd of schedWeekdays) updated[wd] = schedDefaultTime;
                                    setSchedTimesByWeekday(updated);
                                  }}
                                  className="text-xs font-bold text-emerald-400 hover:underline"
                                >
                                  Aplicar {schedDefaultTime} a todos
                                </button>
                              )}
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                              {WEEKDAY_LABELS_MON_FIRST.filter((w) => schedWeekdays.includes(w.weekday)).map((w) => (
                                <div
                                  key={w.weekday}
                                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border lb-agenda-divider"
                                >
                                  <span className="text-xs font-black">{w.short}</span>
                                  <input
                                    type="time"
                                    aria-label={`Horário de ${w.full}`}
                                    value={schedTimesByWeekday[w.weekday] || schedDefaultTime}
                                    onChange={(e) =>
                                      setSchedTimesByWeekday((prev) => ({
                                        ...prev,
                                        [w.weekday]: e.target.value,
                                      }))
                                    }
                                    className="lb-agenda-input py-1 px-2 text-xs tabular-nums w-[92px]"
                                    required
                                  />
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()}

                  {/* Color + Note */}
                  <div className="grid sm:grid-cols-[auto_1fr] gap-3 items-end">
                    <div className="space-y-1">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-80 block">Cor na Agenda</span>
                      <div className="flex items-center gap-2 py-1.5">
                        {COLOR_OPTIONS.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            aria-label={c.label}
                            onClick={() => setSchedColor(c.id)}
                            className={`w-6 h-6 rounded-full ${c.dot} transition-transform ${
                              schedColor === c.id ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900 scale-110' : 'opacity-65 hover:opacity-100'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                    <label className="block space-y-1">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-80">Observação (Opcional)</span>
                      <input
                        type="text"
                        maxLength={250}
                        value={schedNote}
                        onChange={(e) => setSchedNote(e.target.value)}
                        placeholder="Ex.: Personal Quadra 1 / Mensalista"
                        className="lb-agenda-input w-full"
                      />
                    </label>
                  </div>

                  <p className="text-xs opacity-75">
                    Aulas já marcadas como OK ou incluídas em fechamentos anteriores permanecem preservadas.
                  </p>
                </div>

                <div className="lb-agenda-modal-footer">
                  <button
                    type="button"
                    onClick={() => setScheduleTarget(null)}
                    className="lb-agenda-nav-btn font-bold"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={busyKey === 'save-schedule'}
                    className="lb-agenda-primary-btn"
                  >
                    <Check className="w-4 h-4" />
                    {busyKey === 'save-schedule' ? 'Salvando…' : 'Salvar Dias e Horários'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL: PAUSAR OU DESVINCULAR ALUNO */}
      {unlinkTarget &&
        createPortal(
          <div
            className="lb-agenda-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Pausar ou desvincular aluno"
            onClick={(e) => {
              if (e.target === e.currentTarget) setUnlinkTarget(null);
            }}
          >
            <div className="lb-agenda-modal-card">
              <div className="lb-agenda-modal-head flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-black">Pausar / Desvincular · {unlinkTarget.studentName}</h3>
                  <p className="text-xs opacity-75">
                    Escolha uma pausa com retorno programado ou desvinculação por tempo indeterminado.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Fechar"
                  onClick={() => setUnlinkTarget(null)}
                  className="lb-agenda-icon-btn"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleUnlinkSubmit} className="lb-agenda-modal-form">
                <div className="lb-agenda-modal-body space-y-4">
                  {/* Scope when student has multiple slots */}
                  {unlinkTarget.slotId && unlinkTarget.activeSlotCount > 1 && (
                    <div className="space-y-1.5">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-80 block">
                        Aplicar para
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setUnlinkScope('student')}
                          className={`lb-agenda-choice-btn ${unlinkScope === 'student' ? 'is-active' : ''}`}
                        >
                          <Users className="w-4 h-4 shrink-0" />
                          <div className="text-left">
                            <span className="block text-xs font-black">Todos os horários</span>
                            <span className="block text-[10px] opacity-75">{unlinkTarget.activeSlotCount} dias na semana</span>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => setUnlinkScope('slot')}
                          className={`lb-agenda-choice-btn ${unlinkScope === 'slot' ? 'is-active' : ''}`}
                        >
                          <Clock className="w-4 h-4 shrink-0" />
                          <div className="text-left">
                            <span className="block text-xs font-black">Só este horário</span>
                            <span className="block text-[10px] opacity-75">
                              {unlinkTarget.weekdayLabel} {unlinkTarget.startTime || ''}
                            </span>
                          </div>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Mode selector: Temporary vs Indefinite */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setUnlinkMode('temporary');
                        if (!unlinkReason || unlinkReason === 'Parou as aulas') setUnlinkReason('Férias');
                      }}
                      className={`lb-agenda-choice-btn ${unlinkMode === 'temporary' ? 'is-active' : ''}`}
                    >
                      <Pause className="w-4 h-4 shrink-0" />
                      <div className="text-left">
                        <span className="block text-xs font-black">Tempo Determinado</span>
                        <span className="block text-[10px] opacity-75">Férias, viagem, pausa</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUnlinkMode('indefinite');
                        if (!unlinkReason || unlinkReason === 'Férias' || unlinkReason === 'Viagem') {
                          setUnlinkReason('Parou as aulas');
                        }
                      }}
                      className={`lb-agenda-choice-btn ${unlinkMode === 'indefinite' ? 'is-active' : ''}`}
                    >
                      <UserMinus className="w-4 h-4 shrink-0" />
                      <div className="text-left">
                        <span className="block text-xs font-black">Indeterminado</span>
                        <span className="block text-[10px] opacity-75">Parou de fazer aulas</span>
                      </div>
                    </button>
                  </div>

                  {unlinkMode === 'temporary' ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="block space-y-1">
                          <span className="text-xs font-bold uppercase tracking-wider opacity-80">Início da pausa</span>
                          <BrazilianDateInput
                            value={unlinkPausedFrom}
                            onChange={setUnlinkPausedFrom}
                            className="lb-agenda-input w-full"
                            required
                          />
                        </div>
                        <div className="block space-y-1">
                          <span className="text-xs font-bold uppercase tracking-wider opacity-80">Último dia (antes do retorno)</span>
                          <BrazilianDateInput
                            value={unlinkPausedUntil}
                            onChange={setUnlinkPausedUntil}
                            className="lb-agenda-input w-full"
                            required
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <span className="text-xs font-bold uppercase tracking-wider opacity-80 block">Motivo rápido</span>
                        <div className="flex flex-wrap gap-1.5">
                          {['Férias', 'Viagem', 'Lesão / Atestado'].map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => setUnlinkReason(tag)}
                              className={`lb-agenda-filter-btn ${unlinkReason === tag ? 'is-active' : ''}`}
                            >
                              {tag}
                            </button>
                          ))}
                        </div>
                      </div>

                      <label className="block space-y-1">
                        <span className="text-xs font-bold uppercase tracking-wider opacity-80">Motivo / Observação</span>
                        <input
                          type="text"
                          maxLength={160}
                          value={unlinkReason}
                          onChange={(e) => setUnlinkReason(e.target.value)}
                          placeholder="Ex.: Férias em família"
                          className="lb-agenda-input w-full"
                        />
                      </label>

                      <p className="text-xs opacity-80">
                        As aulas ficarão ocultas de {formatBrDate(unlinkPausedFrom)} até {formatBrDate(unlinkPausedUntil)} e voltarão automaticamente após essa data.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="block space-y-1">
                        <span className="text-xs font-bold uppercase tracking-wider opacity-80">Desvincular a partir de</span>
                        <BrazilianDateInput
                          value={unlinkEffectiveFrom}
                          onChange={setUnlinkEffectiveFrom}
                          className="lb-agenda-input w-full"
                          required
                        />
                      </div>

                      <label className="block space-y-1">
                        <span className="text-xs font-bold uppercase tracking-wider opacity-80">Motivo (opcional)</span>
                        <input
                          type="text"
                          maxLength={160}
                          value={unlinkReason}
                          onChange={(e) => setUnlinkReason(e.target.value)}
                          placeholder="Ex.: Parou de fazer as aulas"
                          className="lb-agenda-input w-full"
                        />
                      </label>

                      <p className="text-xs opacity-80">
                        Remove as aulas futuras mantendo todas as aulas anteriores e fechamentos salvos. Caso o aluno volte no futuro, você pode reativá-lo em “Horários Fixos”.
                      </p>
                    </div>
                  )}
                </div>

                <div className="lb-agenda-modal-footer">
                  <button
                    type="button"
                    onClick={() => setUnlinkTarget(null)}
                    className="lb-agenda-nav-btn font-bold"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={busyKey === 'unlink-submit'}
                    className="lb-agenda-primary-btn"
                  >
                    {busyKey === 'unlink-submit'
                      ? 'Salvando…'
                      : unlinkMode === 'temporary'
                        ? 'Confirmar Pausa'
                        : 'Desvincular Aluno'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL: FECHAR MÊS E REGISTRAR RECEBIMENTO */}
      {closingTarget &&
        (() => {
          const monthItems = closingTarget.openSessions || [];
          const otherItems = closingTarget.otherMonthsOpenSessions || [];
          const allItems = [...monthItems, ...otherItems];
          const selectedSet = new Set(closingSelectedIds);
          const selectedSumCents = allItems
            .filter((s) => selectedSet.has(s.id))
            .reduce((acc, s) => acc + s.priceCents, 0);

          const toggleItem = (id: string) => {
            const next = selectedSet.has(id)
              ? closingSelectedIds.filter((x) => x !== id)
              : [...closingSelectedIds, id];
            applyClosingSelection(next, closingTarget);
          };

          const renderSessionCheckbox = (s: OpenSessionItem, showMonthTag?: boolean) => {
            const checked = selectedSet.has(s.id);
            const wd = WEEKDAY_NAME_BY_NUM[new Date(`${s.sessionDate}T12:00:00Z`).getUTCDay()];
            return (
              <label
                key={s.id}
                className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border cursor-pointer transition-colors ${
                  checked
                    ? 'border-emerald-500/60 bg-emerald-500/10'
                    : 'lb-agenda-divider opacity-75 hover:opacity-100'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleItem(s.id)}
                    className="w-4 h-4 accent-emerald-500 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold tabular-nums flex flex-wrap items-center gap-1.5">
                      <span>{formatBrDate(s.sessionDate)}</span>
                      <span className="opacity-70">({wd} · {s.startTime})</span>
                      {showMonthTag && (
                        <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400">
                          {formatMonthTitle(s.sessionDate.slice(0, 7))}
                        </span>
                      )}
                    </div>
                    {s.note && <p className="text-[11px] opacity-70 truncate">{s.note}</p>}
                  </div>
                </div>
                <span className="text-xs font-black tabular-nums text-emerald-400 shrink-0">
                  {formatMoney(s.priceCents)}
                </span>
              </label>
            );
          };

          return createPortal(
            <div
              className="lb-agenda-modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label="Fechar mês do aluno"
              onClick={(e) => {
                if (e.target === e.currentTarget) setClosingTarget(null);
              }}
            >
              <div className="lb-agenda-modal-card">
                <div className="lb-agenda-modal-head flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-black">Fechar Mês · {closingTarget.studentName}</h3>
                    <p className="text-xs opacity-75">
                      {closingSelectedIds.length} aula(s) selecionada(s) · Soma: {formatMoney(selectedSumCents)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Fechar"
                    onClick={() => setClosingTarget(null)}
                    className="lb-agenda-icon-btn"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleConfirmClosing} className="lb-agenda-modal-form">
                  <div className="lb-agenda-modal-body space-y-4">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider opacity-80">
                          Selecione as aulas deste fechamento
                        </span>
                        <div className="flex items-center gap-2 text-[11px] font-bold">
                          {monthItems.length > 0 && otherItems.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                applyClosingSelection(
                                  monthItems.map((s) => s.id),
                                  closingTarget
                                )
                              }
                              className="text-emerald-400 hover:underline"
                            >
                              Só {MONTH_NAMES[Number(selectedMonth.slice(5, 7)) - 1]}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              applyClosingSelection(
                                allItems.map((s) => s.id),
                                closingTarget
                              )
                            }
                            className="text-emerald-400 hover:underline"
                          >
                            Todas ({allItems.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => applyClosingSelection([], closingTarget)}
                            className="opacity-70 hover:opacity-100"
                          >
                            Limpar
                          </button>
                        </div>
                      </div>

                      <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                        {monthItems.length > 0 && (
                          <div className="space-y-1.5">
                            <span className="text-[11px] font-bold opacity-70 block">
                              Em aberto em {formatMonthTitle(selectedMonth)} ({monthItems.length})
                            </span>
                            {monthItems.map((s) => renderSessionCheckbox(s, false))}
                          </div>
                        )}
                        {otherItems.length > 0 && (
                          <div className="space-y-1.5 pt-1">
                            <span className="text-[11px] font-bold text-amber-400 block">
                              Em aberto de outro(s) mês(es) ({otherItems.length})
                            </span>
                            {otherItems.map((s) => renderSessionCheckbox(s, true))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3">
                      <label className="block space-y-1">
                        <span className="text-xs font-bold uppercase tracking-wider opacity-80">Valor recebido (R$)</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={closingAmount}
                          onChange={(e) => {
                            setClosingAmount(e.target.value);
                            setClosingAmountManual(true);
                          }}
                          className="lb-agenda-input w-full tabular-nums font-bold"
                          required
                        />
                        {closingAmountManual && (
                          <button
                            type="button"
                            onClick={() => {
                              setClosingAmountManual(false);
                              setClosingAmount(formatInputMoney(selectedSumCents));
                            }}
                            className="text-[11px] font-bold text-emerald-400 hover:underline"
                          >
                            Usar soma selecionada ({formatMoney(selectedSumCents)})
                          </button>
                        )}
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-bold uppercase tracking-wider opacity-80">Forma de pagamento</span>
                        <select
                          value={closingMethod}
                          onChange={(e) => setClosingMethod(e.target.value)}
                          className="lb-agenda-input w-full"
                        >
                          <option value="pix">Pix</option>
                          <option value="cash">Dinheiro</option>
                          <option value="transfer">Transferência</option>
                          <option value="card">Cartão</option>
                          <option value="payment_link">Link de pagamento</option>
                          <option value="courtesy">Cortesia</option>
                        </select>
                      </label>
                    </div>

                    <div className="block space-y-1">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-80">Data do recebimento</span>
                      <BrazilianDateInput
                        value={closingPaidOn}
                        onChange={setClosingPaidOn}
                        className="lb-agenda-input w-full"
                        required
                      />
                    </div>

                    <label className="block space-y-1">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-80">Observação</span>
                      <input
                        type="text"
                        maxLength={300}
                        value={closingNote}
                        onChange={(e) => setClosingNote(e.target.value)}
                        className="lb-agenda-input w-full"
                      />
                    </label>
                  </div>

                  <div className="lb-agenda-modal-footer flex-wrap">
                    <button
                      type="button"
                      disabled={exportingKey === `modal-${closingTarget.studentKey}`}
                      onClick={handleExportFromClosingModal}
                      className="lb-agenda-nav-btn font-bold flex items-center gap-1.5 mr-auto"
                    >
                      <FileImage className="w-4 h-4" />
                      {exportingKey === `modal-${closingTarget.studentKey}`
                        ? 'Gerando…'
                        : 'Exportar JPEG'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setClosingTarget(null)}
                      className="lb-agenda-nav-btn font-bold"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={busyKey === 'closing' || closingSelectedIds.length === 0}
                      className="lb-agenda-primary-btn"
                    >
                      <Check className="w-4 h-4" />
                      {busyKey === 'closing'
                        ? 'Registrando…'
                        : `Confirmar Fechamento (${closingSelectedIds.length})`}
                    </button>
                  </div>
                </form>
              </div>
            </div>,
            document.body
          );
        })()}

      {/* MODAL: INCLUIR MAIS AULAS EM FECHAMENTO EXISTENTE */}
      {appendTarget &&
        (() => {
          const allOpen = getAllStudentOpenSessions(appendTarget.student);
          const selectedSet = new Set(appendSelectedIds);
          const addedCents = allOpen
            .filter((s) => selectedSet.has(s.id))
            .reduce((acc, s) => acc + s.priceCents, 0);
          const suggestedTotalCents = appendTarget.closing.amountCents + addedCents;

          const toggleAppend = (id: string) => {
            const next = selectedSet.has(id)
              ? appendSelectedIds.filter((x) => x !== id)
              : [...appendSelectedIds, id];
            applyAppendSelection(next, appendTarget.student, appendTarget.closing);
          };

          return createPortal(
            <div
              className="lb-agenda-modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label="Incluir aulas no fechamento"
              onClick={(e) => {
                if (e.target === e.currentTarget) setAppendTarget(null);
              }}
            >
              <div className="lb-agenda-modal-card">
                <div className="lb-agenda-modal-head flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-black">Incluir Aulas · {appendTarget.student.studentName}</h3>
                    <p className="text-xs opacity-75">
                      Fechamento atual: {appendTarget.closing.sessionsCount} aula(s) ·{' '}
                      {formatMoney(appendTarget.closing.amountCents)} em {formatBrDate(appendTarget.closing.paidOn)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Fechar"
                    onClick={() => setAppendTarget(null)}
                    className="lb-agenda-icon-btn"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleConfirmAppend} className="lb-agenda-modal-form">
                  <div className="lb-agenda-modal-body space-y-4">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider opacity-80">
                          Aulas em aberto para incluir ({appendSelectedIds.length} selecionada(s))
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            applyAppendSelection(
                              allOpen.map((s) => s.id),
                              appendTarget.student,
                              appendTarget.closing
                            )
                          }
                          className="text-[11px] font-bold text-emerald-400 hover:underline"
                        >
                          Selecionar todas ({allOpen.length})
                        </button>
                      </div>

                      <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                        {allOpen.map((s) => {
                          const checked = selectedSet.has(s.id);
                          const isOtherMonth = s.sessionDate.slice(0, 7) !== selectedMonth;
                          const wd = WEEKDAY_NAME_BY_NUM[new Date(`${s.sessionDate}T12:00:00Z`).getUTCDay()];
                          return (
                            <label
                              key={s.id}
                              className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border cursor-pointer transition-colors ${
                                checked
                                  ? 'border-emerald-500/60 bg-emerald-500/10'
                                  : 'lb-agenda-divider opacity-80 hover:opacity-100'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleAppend(s.id)}
                                  className="w-4 h-4 accent-emerald-500 shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="text-xs font-bold tabular-nums flex flex-wrap items-center gap-1.5">
                                    <span>{formatBrDate(s.sessionDate)}</span>
                                    <span className="opacity-70">({wd} · {s.startTime})</span>
                                    {isOtherMonth && (
                                      <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400">
                                        {formatMonthTitle(s.sessionDate.slice(0, 7))}
                                      </span>
                                    )}
                                  </div>
                                  {s.note && <p className="text-[11px] opacity-70 truncate">{s.note}</p>}
                                </div>
                              </div>
                              <span className="text-xs font-black tabular-nums text-emerald-400 shrink-0">
                                + {formatMoney(s.priceCents)}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3">
                      <label className="block space-y-1">
                        <span className="text-xs font-bold uppercase tracking-wider opacity-80">
                          Novo valor total do fechamento (R$)
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={appendAmount}
                          onChange={(e) => {
                            setAppendAmount(e.target.value);
                            setAppendAmountManual(true);
                          }}
                          className="lb-agenda-input w-full tabular-nums font-bold"
                          required
                        />
                        {appendAmountManual && (
                          <button
                            type="button"
                            onClick={() => {
                              setAppendAmountManual(false);
                              setAppendAmount(formatInputMoney(suggestedTotalCents));
                            }}
                            className="text-[11px] font-bold text-emerald-400 hover:underline"
                          >
                            Usar soma sugerida ({formatMoney(suggestedTotalCents)})
                          </button>
                        )}
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-bold uppercase tracking-wider opacity-80">Observação</span>
                        <input
                          type="text"
                          maxLength={300}
                          value={appendNote}
                          onChange={(e) => setAppendNote(e.target.value)}
                          className="lb-agenda-input w-full"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="lb-agenda-modal-footer">
                    <button
                      type="button"
                      onClick={() => setAppendTarget(null)}
                      className="lb-agenda-nav-btn font-bold"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={busyKey === 'append-closing' || appendSelectedIds.length === 0}
                      className="lb-agenda-primary-btn"
                    >
                      <Plus className="w-4 h-4" />
                      {busyKey === 'append-closing'
                        ? 'Incluindo…'
                        : `Incluir ${appendSelectedIds.length} aula(s)`}
                    </button>
                  </div>
                </form>
              </div>
            </div>,
            document.body
          );
        })()}
      {/* MODAL: REGISTRAR AULA NÃO DADA (QUEM NÃO PÔDE + MOTIVO) */}
      {missTarget &&
        createPortal(
          <div
            className="lb-agenda-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Motivo da aula não dada"
            onClick={(e) => {
              if (e.target === e.currentTarget) setMissTarget(null);
            }}
          >
            <div className="lb-agenda-modal-card">
              <div className="lb-agenda-modal-head flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-black">Aula não dada · {missTarget.studentName}</h3>
                  <p className="text-xs opacity-75">
                    {formatBrDate(missTarget.sessionDate)} às {missTarget.startTime} · Informe quem não pôde e o motivo.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Fechar"
                  onClick={() => setMissTarget(null)}
                  className="lb-agenda-icon-btn"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleConfirmMiss} className="lb-agenda-modal-form">
                <div className="lb-agenda-modal-body space-y-4">
                  <div className="space-y-1.5">
                    <span className="text-xs font-bold uppercase tracking-wider opacity-80 block">
                      Quem não pôde comparecer?
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setMissActor('student')}
                        className={`lb-agenda-choice-btn ${missActor === 'student' ? 'is-active' : ''}`}
                      >
                        <Users className="w-4 h-4 shrink-0" />
                        <div className="text-left">
                          <span className="block text-xs font-black">Aluno não foi</span>
                          <span className="block text-[10px] opacity-75">Falta ou desmarcação</span>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMissActor('coach')}
                        className={`lb-agenda-choice-btn ${missActor === 'coach' ? 'is-active' : ''}`}
                      >
                        <UserMinus className="w-4 h-4 shrink-0" />
                        <div className="text-left">
                          <span className="block text-xs font-black">Eu não pude ir</span>
                          <span className="block text-[10px] opacity-75">Cancelada pelo professor</span>
                        </div>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-xs font-bold uppercase tracking-wider opacity-80 block">
                      Motivos rápidos
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        'Imprevisto',
                        'Doença / Saúde',
                        'Viagem / Trabalho',
                        'Chuva / Clima',
                        'Desmarcou em cima da hora',
                      ].map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setMissReason(tag)}
                          className={`lb-agenda-filter-btn ${missReason === tag ? 'is-active' : ''}`}
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold uppercase tracking-wider opacity-80">
                      Observação / Motivo
                    </span>
                    <textarea
                      rows={3}
                      maxLength={300}
                      value={missReason}
                      onChange={(e) => setMissReason(e.target.value)}
                      placeholder={
                        missActor === 'coach'
                          ? 'Ex.: Compromisso pessoal / chuva na quadra'
                          : 'Ex.: Aluno avisou que não conseguiu sair do trabalho'
                      }
                      className="lb-agenda-input w-full"
                    />
                  </label>
                </div>

                <div className="lb-agenda-modal-footer">
                  <button
                    type="button"
                    onClick={() => setMissTarget(null)}
                    className="lb-agenda-nav-btn font-bold"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={busyKey === missTarget.virtualKey}
                    className="lb-agenda-primary-btn"
                  >
                    <X className="w-4 h-4" />
                    {busyKey === missTarget.virtualKey ? 'Salvando…' : 'Confirmar Não Dada'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL: PRÉVIA & DOWNLOAD DO FECHAMENTO EM JPEG */}
      {jpegPreview &&
        createPortal(
          <div
            className="lb-agenda-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Exportar fechamento em JPEG"
            onClick={(e) => {
              if (e.target === e.currentTarget) setJpegPreview(null);
            }}
          >
            <div className="lb-agenda-modal-card is-wide">
              <div className="lb-agenda-modal-head flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-black">Fechamento em JPEG · {jpegPreview.studentName}</h3>
                  <p className="text-xs opacity-75">
                    {jpegPreview.monthLabel} · Pronto para baixar ou compartilhar com o aluno no WhatsApp.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Fechar prévia"
                  onClick={() => setJpegPreview(null)}
                  className="lb-agenda-icon-btn"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="lb-agenda-modal-body flex flex-col items-center">
                <img
                  src={jpegPreview.dataUrl}
                  alt={`Resumo de fechamento de ${jpegPreview.studentName} em ${jpegPreview.monthLabel}`}
                  className="w-full max-w-[640px] h-auto rounded-2xl border lb-agenda-divider shadow-sm"
                />
              </div>

              <div className="lb-agenda-modal-footer flex-wrap">
                <button
                  type="button"
                  onClick={() => setJpegPreview(null)}
                  className="lb-agenda-nav-btn font-bold mr-auto"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const result = await shareJpegIfSupported(
                      jpegPreview.blob,
                      jpegPreview.filename,
                      `Fechamento ${jpegPreview.studentName} · ${jpegPreview.monthLabel}`
                    );
                    if (result === 'unsupported') {
                      triggerJpegDownload(jpegPreview.blob, jpegPreview.filename);
                      toast.success('JPEG baixado! Anexe a imagem na conversa do aluno.');
                    }
                  }}
                  className="lb-agenda-nav-btn font-bold flex items-center gap-1.5"
                >
                  <Share2 className="w-4 h-4" />
                  Compartilhar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerJpegDownload(jpegPreview.blob, jpegPreview.filename);
                    toast.success('Imagem JPEG salva com sucesso!');
                  }}
                  className="lb-agenda-primary-btn"
                >
                  <Download className="w-4 h-4" />
                  Baixar JPEG
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default ClassAgendaView;
