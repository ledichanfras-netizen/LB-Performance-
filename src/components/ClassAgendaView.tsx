import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck2,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  DollarSign,
  Edit3,
  Plus,
  Repeat,
  Search,
  Trash2,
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
  const [viewMode, setViewMode] = useState<'week' | 'month' | 'closing'>('week');
  const [anchorDate, setAnchorDate] = useState<string>(today);
  const [selectedDay, setSelectedDay] = useState<string>(today);
  const [selectedMonth, setSelectedMonth] = useState<string>(today.slice(0, 7));

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'scheduled' | 'completed' | 'missed'>('all');

  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const [events, setEvents] = useState<AgendaEvent[]>([]);
  const [slots, setSlots] = useState<AgendaSlot[]>([]);
  const [apiStudents, setApiStudents] = useState<AgendaStudentOption[]>([]);
  const [summary, setSummary] = useState<MonthlySummaryPayload | null>(null);

  // Create / Schedule Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createMode, setCreateMode] = useState<'recurring' | 'single'>('recurring');
  const [studentInputMode, setStudentInputMode] = useState<'existing' | 'custom'>('existing');
  const [formAthleteId, setFormAthleteId] = useState<string>('');
  const [formCustomName, setFormCustomName] = useState<string>('');
  const [formWeekdays, setFormWeekdays] = useState<number[]>([1, 3, 5]);
  const [formSingleDate, setFormSingleDate] = useState<string>(today);
  const [formStartTime, setFormStartTime] = useState<string>('08:00');
  const [formDuration, setFormDuration] = useState<string>('60');
  const [formPrice, setFormPrice] = useState<string>('80,00');
  const [formColor, setFormColor] = useState<AgendaColor>('emerald');
  const [formNote, setFormNote] = useState<string>('');
  const [formInitialStatus, setFormInitialStatus] = useState<'scheduled' | 'completed'>('scheduled');

  // Event Details / Edit Modal
  const [editingEvent, setEditingEvent] = useState<AgendaEvent | null>(null);
  const [editTime, setEditTime] = useState('08:00');
  const [editDuration, setEditDuration] = useState('60');
  const [editPrice, setEditPrice] = useState('80,00');
  const [editNote, setEditNote] = useState('');

  // Fixed Slots Drawer / Modal
  const [showSlotsModal, setShowSlotsModal] = useState(false);

  // Closing Payment Modal
  const [closingTarget, setClosingTarget] = useState<StudentMonthlySummary | null>(null);
  const [closingAmount, setClosingAmount] = useState('');
  const [closingMethod, setClosingMethod] = useState('pix');
  const [closingPaidOn, setClosingPaidOn] = useState(today);
  const [closingNote, setClosingNote] = useState('');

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

  const openCreateForDate = (dateIso?: string, prefillTime?: string) => {
    if (readOnly) {
      toast.error('Modo supervisão somente leitura.');
      return;
    }
    const targetDate = dateIso || selectedDay || today;
    const wd = new Date(`${targetDate}T12:00:00Z`).getUTCDay();
    setCreateMode('recurring');
    setStudentInputMode(mergedStudents.length > 0 ? 'existing' : 'custom');
    const first = mergedStudents[0];
    setFormAthleteId(first ? (first.athleteId ? `ath:${first.athleteId}` : `name:${first.name}`) : '');
    setFormCustomName('');
    setFormWeekdays([wd]);
    setFormSingleDate(targetDate);
    setFormStartTime(prefillTime || '08:00');
    setFormDuration('60');
    setFormPrice(first && first.defaultPriceCents > 0 ? formatInputMoney(first.defaultPriceCents) : '80,00');
    setFormColor('emerald');
    setFormNote('');
    setFormInitialStatus('scheduled');
    setShowCreateModal(true);
  };

  const handleStudentSelectChange = (val: string) => {
    setFormAthleteId(val);
    const found = mergedStudents.find((s) => (s.athleteId ? `ath:${s.athleteId}` : `name:${s.name}`) === val);
    if (found && found.defaultPriceCents > 0) {
      setFormPrice(formatInputMoney(found.defaultPriceCents));
    }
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
    } catch (err: any) {
      toast.error(err.message || 'Erro ao atualizar aula.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;

    let athleteId: string | null = null;
    let studentName = '';

    if (studentInputMode === 'existing') {
      const found = mergedStudents.find((s) => (s.athleteId ? `ath:${s.athleteId}` : `name:${s.name}`) === formAthleteId);
      if (!found) {
        toast.error('Selecione um aluno ou mude para "Novo aluno avulso".');
        return;
      }
      athleteId = found.athleteId;
      studentName = found.name;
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

    setBusyKey('create');
    try {
      if (createMode === 'recurring') {
        if (formWeekdays.length === 0) {
          toast.error('Selecione pelo menos um dia da semana.');
          setBusyKey(null);
          return;
        }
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
            activeFrom: activeRange.start < today ? activeRange.start : today,
          }),
        });
        toast.success(`Horário fixo salvo para ${studentName}!`);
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
      await loadRange();
      loadSummary().catch(() => {});
    } catch (err: any) {
      toast.error(err.message || 'Erro ao salvar na agenda.');
    } finally {
      setBusyKey(null);
    }
  };

  const openEditEvent = (ev: AgendaEvent) => {
    setEditingEvent(ev);
    setEditTime(ev.startTime);
    setEditDuration(String(ev.durationMinutes || 60));
    setEditPrice(formatInputMoney(ev.priceCents));
    setEditNote(ev.note || '');
  };

  const handleSaveEventEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent || readOnly) return;
    const priceCents = parseMoneyToCents(editPrice);
    if (priceCents === null) {
      toast.error('Valor inválido.');
      return;
    }
    setBusyKey('edit-event');
    try {
      await apiFetch('mark', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: editingEvent.id,
          slotId: editingEvent.slotId,
          sessionDate: editingEvent.sessionDate,
          status: editingEvent.status,
          startTime: editTime,
          durationMinutes: Number(editDuration) || 60,
          priceCents,
          note: editNote,
        }),
      });
      toast.success('Aula atualizada!');
      setEditingEvent(null);
      await loadRange();
      loadSummary().catch(() => {});
    } catch (err: any) {
      toast.error(err.message || 'Erro ao editar aula.');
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

  const handleArchiveSlot = async (slotId: string, label: string) => {
    if (readOnly) return;
    setBusyKey(`archive-${slotId}`);
    try {
      await apiFetch(`slots/${slotId}/archive`, {
        method: 'POST',
        body: JSON.stringify({ archivedOn: today }),
      });
      toast.success(`Horário fixo encerrado (${label}). Histórico passado preservado.`);
      setEditingEvent(null);
      await loadRange();
      loadSummary().catch(() => {});
    } catch (err: any) {
      toast.error(err.message || 'Erro ao encerrar horário.');
    } finally {
      setBusyKey(null);
    }
  };

  const openClosingModal = (student: StudentMonthlySummary) => {
    setClosingTarget(student);
    setClosingAmount(formatInputMoney(student.openCents));
    setClosingMethod('pix');
    setClosingPaidOn(today);
    setClosingNote(`Fechamento ${formatMonthTitle(selectedMonth)} · ${student.openSessionIds.length} aula(s)`);
  };

  const handleConfirmClosing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closingTarget || readOnly) return;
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
          sessionIds: closingTarget.openSessionIds,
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
      setAnchorDate(next);
      setSelectedDay(startOfWeekMonday(next));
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
      setAnchorDate(next);
      setSelectedDay(startOfWeekMonday(next));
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
              onClick={() => handleMarkStatus(ev, 'missed')}
              aria-pressed={isMissed}
              className={`lb-agenda-btn-miss ${isMissed ? 'is-active' : ''}`}
              title={isClosed ? 'Aula já fechada no mês' : 'Marcar como não dada / falta'}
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
            <span className="tabular-nums opacity-75">({slots.filter((s) => !s.archivedOn).length})</span>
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
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filtrar aluno na agenda..."
                className="lb-agenda-input pl-9 w-full"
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
        <>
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
        </>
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
                {summary.students.map((st) => (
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

                    {st.closings.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {st.closings.map((c) => (
                          <div key={c.id} className="lb-agenda-receipt-row">
                            <div className="text-xs">
                              <strong className="text-emerald-400 tabular-nums">{formatMoney(c.amountCents)}</strong>{' '}
                              <span className="opacity-80">
                                · {METHOD_LABELS[c.method] || c.method} em {formatBrDate(c.paidOn)} ({c.sessionsCount} aula{c.sessionsCount > 1 ? 's' : ''})
                              </span>
                            </div>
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
                        ))}
                      </div>
                    )}

                    {!readOnly && st.openSessionIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => openClosingModal(st)}
                        className="lb-agenda-primary-btn w-full justify-center mt-2"
                      >
                        <DollarSign className="w-4 h-4" />
                        <span>Fechar e Registrar Recebimento ({st.openSessionIds.length} aula{st.openSessionIds.length > 1 ? 's' : ''})</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: NOVO HORÁRIO FIXO OU AULA AVULSA */}
      {showCreateModal && (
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
            <div className="flex items-start justify-between gap-3 pb-3 border-b lb-agenda-divider">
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

            <form onSubmit={handleCreateSubmit} className="space-y-4 pt-4">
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

              {/* Student Selection */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider opacity-80">
                    Aluno ou Atleta
                  </label>
                  <button
                    type="button"
                    onClick={() => setStudentInputMode((m) => (m === 'existing' ? 'custom' : 'existing'))}
                    className="text-xs font-bold text-emerald-400 hover:underline flex items-center gap-1"
                  >
                    <Users className="w-3.5 h-3.5" />
                    {studentInputMode === 'existing' ? 'Digitar novo aluno avulso' : 'Escolher aluno cadastrado'}
                  </button>
                </div>

                {studentInputMode === 'existing' && mergedStudents.length > 0 ? (
                  <select
                    value={formAthleteId}
                    onChange={(e) => handleStudentSelectChange(e.target.value)}
                    className="lb-agenda-input w-full"
                    required
                  >
                    {mergedStudents.map((s) => {
                      const val = s.athleteId ? `ath:${s.athleteId}` : `name:${s.name}`;
                      return (
                        <option key={val} value={val}>
                          {s.name} {s.modality ? `· ${s.modality}` : s.isAthlete ? '' : '· Aluno Agenda'}
                        </option>
                      );
                    })}
                  </select>
                ) : (
                  <input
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
              ) : (
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold uppercase tracking-wider opacity-80">Data da aula</span>
                    <BrazilianDateInput
                      value={formSingleDate}
                      onChange={setFormSingleDate}
                      className="lb-agenda-input w-full"
                      required
                    />
                  </label>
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
              <div className="grid grid-cols-3 gap-3">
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
                  <span className="text-xs font-bold uppercase tracking-wider opacity-80">Valor / Aula (R$)</span>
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

              <div className="flex items-center justify-end gap-2 pt-2">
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
        </div>
      )}

      {/* MODAL: EDITAR / DETALHES DA AULA */}
      {editingEvent && (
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
            <div className="flex items-start justify-between gap-3 pb-3 border-b lb-agenda-divider">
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

            <form onSubmit={handleSaveEventEdit} className="space-y-4 pt-4">
              <div className="grid grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold uppercase tracking-wider opacity-80">Horário</span>
                  <input
                    type="time"
                    value={editTime}
                    onChange={(e) => setEditTime(e.target.value)}
                    disabled={Boolean(editingEvent.closingId) || readOnly}
                    className="lb-agenda-input w-full tabular-nums"
                    required
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-bold uppercase tracking-wider opacity-80">Duração (min)</span>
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

              {!readOnly && !editingEvent.closingId && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t lb-agenda-divider">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyKey === 'delete-event'}
                      onClick={() => handleRemoveSingleOccurrence(editingEvent)}
                      className="text-xs font-bold text-rose-400 hover:text-rose-300 flex items-center gap-1 py-2 px-2"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {editingEvent.isRecurring ? 'Desmarcar só este dia' : 'Excluir aula'}
                    </button>
                    {editingEvent.isRecurring && editingEvent.slotId && (
                      <button
                        type="button"
                        disabled={busyKey === `archive-${editingEvent.slotId}`}
                        onClick={() => handleArchiveSlot(editingEvent.slotId!, editingEvent.studentName)}
                        className="text-xs font-bold text-amber-400 hover:text-amber-300 py-2 px-2"
                      >
                        Encerrar horário fixo
                      </button>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={busyKey === 'edit-event'}
                    className="lb-agenda-primary-btn"
                  >
                    <Edit3 className="w-4 h-4" />
                    Salvar alterações
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* MODAL: GERENCIAR HORÁRIOS FIXOS */}
      {showSlotsModal && (
        <div
          className="lb-agenda-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Horários fixos semanais"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSlotsModal(false);
          }}
        >
          <div className="lb-agenda-modal-card max-w-2xl">
            <div className="flex items-start justify-between gap-3 pb-3 border-b lb-agenda-divider">
              <div>
                <h3 className="text-lg font-black">Horários Fixos Semanais</h3>
                <p className="text-xs opacity-75">
                  Alunos configurados para aparecer automaticamente toda semana na Agenda.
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

            <div className="space-y-2.5 max-h-[60vh] overflow-y-auto pt-4 pr-1">
              {slots.filter((s) => !s.archivedOn).length === 0 ? (
                <p className="text-sm opacity-75 py-6 text-center">
                  Nenhum horário fixo ativo. Clique em “+ Novo Horário / Aula” para cadastrar.
                </p>
              ) : (
                slots
                  .filter((s) => !s.archivedOn)
                  .map((s) => (
                    <div key={s.id} className="lb-agenda-slot-row">
                      <div>
                        <p className="font-bold text-sm">
                          {s.studentName}{' '}
                          <span className="opacity-70 font-normal">
                            · {WEEKDAY_NAME_BY_NUM[s.weekday]} às {s.startTime} ({s.durationMinutes}m)
                          </span>
                        </p>
                        <p className="text-xs opacity-75 mt-0.5">
                          <span className="tabular-nums font-bold text-emerald-400">{formatMoney(s.priceCents)}</span>/aula
                          {s.note ? ` · ${s.note}` : ''}
                        </p>
                      </div>
                      {!readOnly && (
                        <button
                          type="button"
                          disabled={busyKey === `archive-${s.id}`}
                          onClick={() => handleArchiveSlot(s.id, `${s.studentName} (${WEEKDAY_NAME_BY_NUM[s.weekday]})`)}
                          className="text-xs font-bold text-rose-400 hover:text-rose-300 px-3 py-1.5 rounded-lg border border-rose-500/30 hover:bg-rose-500/10"
                        >
                          Encerrar
                        </button>
                      )}
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: FECHAR MÊS E REGISTRAR RECEBIMENTO */}
      {closingTarget && (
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
            <div className="flex items-start justify-between gap-3 pb-3 border-b lb-agenda-divider">
              <div>
                <h3 className="text-lg font-black">Fechar Mês · {closingTarget.studentName}</h3>
                <p className="text-xs opacity-75">
                  {closingTarget.openSessionIds.length} aula(s) dada(s) em aberto em {formatMonthTitle(selectedMonth)}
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

            <form onSubmit={handleConfirmClosing} className="space-y-4 pt-4">
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold uppercase tracking-wider opacity-80">Valor recebido (R$)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={closingAmount}
                    onChange={(e) => setClosingAmount(e.target.value)}
                    className="lb-agenda-input w-full tabular-nums font-bold"
                    required
                  />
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

              <label className="block space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider opacity-80">Data do recebimento</span>
                <BrazilianDateInput
                  value={closingPaidOn}
                  onChange={setClosingPaidOn}
                  className="lb-agenda-input w-full"
                  required
                />
              </label>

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

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setClosingTarget(null)}
                  className="lb-agenda-nav-btn font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyKey === 'closing'}
                  className="lb-agenda-primary-btn"
                >
                  <Check className="w-4 h-4" />
                  {busyKey === 'closing' ? 'Registrando…' : 'Confirmar Fechamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ClassAgendaView;
