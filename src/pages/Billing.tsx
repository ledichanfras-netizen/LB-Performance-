import SimpleMembershipForm from '../components/SimpleMembershipForm';
import BrazilianDateInput from '../components/BrazilianDateInput';
import React, { useEffect, useState, useRef, useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Package,
  Plus,
  Receipt,
  X,
} from 'lucide-react';
import { UserWithPlan } from '../types';
import { BillingDuration, parseMoneyToCents, shiftBillingDate, suggestDueDate, validBillingDate } from '../utils/billingPeriod';

type Plan = { id: string; name: string; price_cents: number; duration_days: number; grace_days:number; calendar_months?: number | null; by_periodization?: boolean; audience: string; athlete_limit: number | null; deliveries:string;resources:string;archived:boolean };
type Subscription = { id: string; user_id:string; athlete_id?: string | null; plan_id?: string; grace_days?: number; calendar_months?:number;by_periodization?:boolean; username: string; plan_name: string; status: string; valid_until: string | null; registered_on:string|null;price_cents:number;duration_days:number;audience:string };
type CancelModalState =
  | { type: 'entry' | 'plan' | 'subscription'; id: string; title: string; subtitle: string; description: string }
  | { type: 'invoice'; id: string; title: string; subtitle: string; description: string };

type AgendaClosingItem = {
  id: string;
  month: string;
  studentKey: string;
  athleteId: string | null;
  studentName: string;
  sessionsCount: number;
  amountCents: number;
  method: string;
  paidOn: string;
  note: string;
  sessionDates: string[];
};
type AgendaOpenSessionItem = {
  id: string;
  studentKey: string;
  athleteId: string | null;
  studentName: string;
  sessionDate: string;
  startTime: string;
  durationMinutes: number;
  priceCents: number;
  note: string;
};
type AgendaFinancialFeed = {
  currentMonth: string;
  totals: {
    currentMonthReceivedCents: number;
    totalOpenCents: number;
    totalOpenCount: number;
  };
  closings: AgendaClosingItem[];
  openSessions: AgendaOpenSessionItem[];
};
const labels: Record<string,string> = { active:'Ativo', grace:'Em tolerância', expired:'Vencido', pending:'Aguardando liberação', suspended:'Suspenso' };
const methodLabels: Record<string,string> = { pix:'Pix', cash:'Dinheiro', transfer:'Transferência', card:'Cartão', payment_link:'Link de pagamento', courtesy:'Cortesia', trial:'Teste' };
const monthNames = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const formatMonthLabel = (ym:string) => {
  if(ym==='all') return 'Todos os meses';
  const [y,m] = ym.split('-');
  const idx = Number(m) - 1;
  return `${monthNames[idx] || m} de ${y}`;
};
const shiftMonth = (ym:string, delta:number) => {
  const [y,m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}`;
};

function BillingModal({
  title,
  subtitle,
  error,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  error?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="lb-cfg-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="lb-cfg-modal-card space-y-4">
        <div className="lb-cfg-modal-header">
          <div>
            <h2 className="lb-cfg-card-title text-lg">{title}</h2>
            {subtitle && <p className="lb-cfg-card-desc">{subtitle}</p>}
          </div>
          <button
            type="button"
            aria-label="Fechar janela"
            className="lb-cfg-modal-close"
            onClick={onClose}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {error && (
          <p role="alert" className="lb-cfg-banner is-err">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
        {children}
      </div>
    </div>
  );
}

export default function Billing({ user }: { user: UserWithPlan }) {
  const todayStr=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
  const [data, setData] = useState<{admin:boolean;enforcementEnabled:boolean;plans:Plan[];subscriptions:Subscription[];users:{id:string;username:string}[]} | null>(null);
  const [dateEdit,setDateEdit]=useState<{entity:string;action:'date'|'edit';id:string;date:string;label:string;subtitle?:string}|null>(null);
  const [editingEntry,setEditingEntry]=useState<any|null>(null);
  const [entryDate,setEntryDate]=useState('');
  const [entryAmount,setEntryAmount]=useState('');
  const [entryMethod,setEntryMethod]=useState('pix');
  const [entryReason,setEntryReason]=useState('');
  const [editingPlan,setEditingPlan]=useState<Plan|null>(null);
  const [creatingPlan,setCreatingPlan]=useState(false);
  const [newPlanPeriod,setNewPlanPeriod]=useState<'monthly'|'quarterly'|'half_year'|'yearly'|'periodization'|'custom'>('monthly');
  const [managingSub,setManagingSub]=useState<Subscription|null>(null);
  const [cancelModal,setCancelModal]=useState<CancelModalState|null>(null);
  const [cancelReason,setCancelReason]=useState('');
  const [agendaFeed,setAgendaFeed]=useState<AgendaFinancialFeed|null>(null);

  const location=useLocation();
  useEffect(()=>{if(data && location.hash)document.getElementById(location.hash==="#planos"?"pacotes":location.hash.slice(1))?.scrollIntoView({block:"start"});},[data,location.hash]);
  const requests=useRef(new Map<string,string>());
  const [history,setHistory]=useState<any[]>([]);
  const [filter,setFilter]=useState('all');
  const [search,setSearch]=useState('');
  const [showSetup,setShowSetup]=useState(false);
  useEffect(()=>{if(location.hash==='#liberacoes')setShowSetup(true);},[location.hash]);
  const [invoices,setInvoices]=useState<any[]>([]);
  const [invoiceFilter,setInvoiceFilter]=useState('all');
  const [receiving,setReceiving]=useState<any|null>(null);
  const [receiveAmount,setReceiveAmount]=useState('');
  const [receiveMethod,setReceiveMethod]=useState('pix');
  const [receivePeriodEnd,setReceivePeriodEnd]=useState('');
  const [issuing,setIssuing]=useState<Subscription|null>(null);
  const [issueAmount,setIssueAmount]=useState('');
  const [issueStart,setIssueStart]=useState('');
  const [issueEnd,setIssueEnd]=useState('');
  const [newPeriod,setNewPeriod]=useState<Subscription|null>(null);
  const [selectedMonth,setSelectedMonth]=useState(()=>todayStr.slice(0,7));
  const [monthAudience,setMonthAudience]=useState<'all'|'athlete'|'coach'>('all');
  const [monthOrigin,setMonthOrigin]=useState<'all'|'agenda'|'billing'>('all');
  const [monthStatus,setMonthStatus]=useState<'all'|'paid'|'pending'>('all');
  const [monthSort,setMonthSort]=useState<'date_desc'|'name_asc'|'amount_desc'>('date_desc');
  const [message,setMessage]=useState('');
  const [summary,setSummary]=useState({received:0,pending:0,overdue:0});
  const [error,setError]=useState(''); const [busy,setBusy]=useState(false);

  const money=(c:number)=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const formatInputMoney=(c:number)=>(c/100).toFixed(2).replace('.',',');
  const durationText=(item:{by_periodization?:boolean;calendar_months?:number|null;duration_days:number})=>item.by_periodization?'Por periodização':item.calendar_months===1?'Mensal':item.calendar_months===3?'Trimestral':item.calendar_months===6?'Semestral':item.calendar_months===12?'Anual':`${item.duration_days} dias`;
  const durationKey=(item:{by_periodization?:boolean;calendar_months?:number|null;duration_days:number}):BillingDuration=>item.by_periodization?'periodization':({1:'monthly',3:'quarterly',6:'half_year',12:'yearly'} as Record<number,BillingDuration>)[item.calendar_months||0]||({90:'quarterly',180:'half_year',365:'yearly',366:'yearly'} as Record<number,BillingDuration>)[item.duration_days]||'monthly';
  const day=(d:string|null)=>d?new Date(d.length===10?d+'T12:00:00Z':d).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}):'Não liberado';
  const localIso=(d:string|null)=>d?(d.length===10?d:new Date(d).toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'})):'';
  const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
  const entryDateIso=(e:any)=>e.effective_on_iso||(e.effective_on?String(e.effective_on).slice(0,10):localIso(e.created_at));

  const closeAllModals=()=>{
    setShowSetup(false);
    setCreatingPlan(false);
    setEditingPlan(null);
    setDateEdit(null);
    setEditingEntry(null);
    setReceiving(null);
    setIssuing(null);
    setNewPeriod(null);
    setManagingSub(null);
    setCancelModal(null);
    setCancelReason('');
    setError('');
  };

  const hasOpenModal=Boolean(showSetup||creatingPlan||editingPlan||dateEdit||editingEntry||receiving||issuing||newPeriod||managingSub||cancelModal);
  useEffect(()=>{
    if(!hasOpenModal)return;
    const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!busy)closeAllModals();};
    window.addEventListener('keydown',onKey);
    return ()=>window.removeEventListener('keydown',onKey);
  },[hasOpenModal,busy]);

  const openSetup=()=>{closeAllModals();setShowSetup(true);};
  const openCreatingPlan=()=>{closeAllModals();setCreatingPlan(true);};
  const openEditingPlan=(p:Plan)=>{closeAllModals();setEditingPlan(p);};
  const openNewPeriod=(s:Subscription)=>{closeAllModals();setNewPeriod(s);};
  const openManagingSub=(s:Subscription)=>{closeAllModals();setManagingSub(s);};
  const openDateEditor=(cfg:{entity:string;action:'date'|'edit';id:string;date:string;label:string;subtitle?:string})=>{
    closeAllModals();
    setDateEdit(cfg);
  };
  const openReceiving=(inv:any)=>{
    closeAllModals();
    setReceiving(inv);
    setReceiveAmount(inv.amount_cents>0?formatInputMoney(inv.amount_cents):'0,00');
    setReceiveMethod(inv.method&&['pix','cash','transfer','payment_link','courtesy','trial'].includes(inv.method)?inv.method:'pix');
    setReceivePeriodEnd(inv.period_end?String(inv.period_end).slice(0,10):'');
  };
  const openIssuing=(s:Subscription)=>{
    const pending=invoices.find(i=>i.subscription_id===s.id&&i.status==='pending');
    if(pending){openReceiving(pending);return;}
    closeAllModals();
    const nextStart=s.valid_until?shiftBillingDate(localIso(s.valid_until),1):(s.registered_on?localIso(s.registered_on):today());
    const dur=durationKey(s);
    const nextEnd=suggestDueDate(nextStart,dur)||shiftBillingDate(nextStart,Math.max(0,(s.duration_days||30)-1));
    setIssuing(s);
    setIssueAmount(s.price_cents>0?formatInputMoney(s.price_cents):'');
    setIssueStart(nextStart);
    setIssueEnd(nextEnd);
  };
  const openEntryEditor=(e:any)=>{
    closeAllModals();
    setEditingEntry(e);
    setEntryDate(entryDateIso(e));
    setEntryAmount(formatInputMoney(e.amount_cents));
    setEntryMethod(e.method||'pix');
    setEntryReason(e.reason||'');
  };
  const openCancelModal=(cfg:CancelModalState)=>{
    closeAllModals();
    setCancelReason('');
    setCancelModal(cfg);
  };

  const invoiceAction=async(id:string,action:string,body:any={})=>{
    setBusy(true);setError('');setMessage('');
    try{
      await request(`invoices/${id}/${action}`,body);
      await load();
      setReceiving(null);setIssuing(null);setNewPeriod(null);setCancelModal(null);setCancelReason('');
      setMessage(action==='issue'?'Cobrança gerada. O pagamento continua pendente.':action==='receive'?'Recebimento confirmado e acesso atualizado.':'Cobrança cancelada.');
    }catch(e:any){setError(e.message);}finally{setBusy(false);}
  };

  const request = async (path:string, body?:unknown) => {
    const response=await fetch(`/api/billing/${path}`,{headers:{Authorization:`Bearer ${user.token}`, 'Content-Type':'application/json'},method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,cache:'no-store'});
    const result=await response.json(); if(!response.ok) throw Error(result.error || 'Falha ao carregar'); return result;
  };
  const load=async()=>{
    const [overview,entries,charges,totals,agendaData]=await Promise.all([
      request('overview'),
      request('entries'),
      request('invoices'),
      request('invoices/summary'),
      fetch('/api/agenda/financial-feed',{headers:{Authorization:`Bearer ${user.token}`},cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null),
    ]);
    setData(overview);
    setHistory(entries);
    setInvoices(charges);
    setSummary(totals);
    setAgendaFeed(overview?.admin && agendaData ? agendaData : null);
  };
  useEffect(()=>{load().catch(e=>setError(e.message));},[user.token]);
  const saveSimpleMembership=async(body:any)=>{
    setBusy(true);setError('');setMessage('');
    try{await request('simple',body);await load();setShowSetup(false);setNewPeriod(null);setMessage(body.received?'Plano e recebimento registrados.':'Plano salvo. A cobrança está disponível em Cobranças e recebimentos.');return true;}
    catch(e:any){setError(e.message);throw e;}finally{setBusy(false);}
  };
  const createPlan=async(e:React.FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    const rawPrice=String(f.get('price')||'').trim();
    const parsedPrice=rawPrice===''?0:parseMoneyToCents(rawPrice);
    if(parsedPrice===null){setError('Informe um valor válido ou deixe em branco para plano sem valor fixo.');return;}
    const periodMap:Record<string,{calendarMonths:number|null;byPeriodization:boolean;days:number}>={
      monthly:{calendarMonths:1,byPeriodization:false,days:30},
      quarterly:{calendarMonths:3,byPeriodization:false,days:90},
      half_year:{calendarMonths:6,byPeriodization:false,days:180},
      yearly:{calendarMonths:12,byPeriodization:false,days:365},
      periodization:{calendarMonths:null,byPeriodization:true,days:30},
      custom:{calendarMonths:null,byPeriodization:false,days:Number(f.get('days'))}
    };
    const cfg=periodMap[newPlanPeriod];
    setBusy(true);setError('');setMessage('');
    try{
      await request('plans',{
        name:String(f.get('name')||''),
        audience:String(f.get('audience')||'athlete'),
        priceCents:parsedPrice,
        durationDays:cfg.days,
        calendarMonths:cfg.calendarMonths,
        byPeriodization:cfg.byPeriodization,
        graceDays:Number(f.get('grace')||0),
        athleteLimit:f.get('limit')?Number(f.get('limit')):null,
        deliveries:String(f.get('deliveries')||''),
        resources:String(f.get('resources')||'')
      });
      await load();
      setCreatingPlan(false);
      setMessage('Pacote cadastrado com sucesso.');
    }catch(err:any){setError(err.message);}finally{setBusy(false);}
  };
  const submit=async(event:React.FormEvent<HTMLFormElement>,path:string,transform:(f:FormData)=>unknown,successMsg='Alteração salva com sucesso.')=>{
    event.preventDefault(); const form=event.currentTarget;setBusy(true);setError('');setMessage('');
    try{const body=transform(new FormData(form)) as any;let dedupeKey:string|undefined;
      if(path.endsWith('/renew')){const key=path+JSON.stringify(body);dedupeKey=key;let id=requests.current.get(key);if(!id){id=crypto.randomUUID();requests.current.set(key,id);}body.requestId=id;}
      await request(path,body);if(dedupeKey)requests.current.delete(dedupeKey);await load();form.reset();setManagingSub(null);setMessage(successMsg);}catch(e){setError((e as Error).message);}finally{setBusy(false);}
  };
  const manage=async(entity:string,id:string,action:string,body:any)=>{
    setBusy(true);setError('');setMessage('');
    try{
      await request(`manage/${entity}/${id}/${action}`,body);
      await load();
      setEditingPlan(null);setDateEdit(null);setEditingEntry(null);setManagingSub(null);setCancelModal(null);setCancelReason('');
      setMessage(action==='remove'?'Registro cancelado/arquivado.':'Alteração salva com sucesso.');
    }catch(e:any){setError(e.message);}finally{setBusy(false);}
  };
  const parsedReceiveCents=parseMoneyToCents(receiveAmount);

  const subAudienceMap=useMemo(()=>{
    const map=new Map<string,string>();
    data?.subscriptions.forEach(s=>map.set(s.id,s.audience));
    return map;
  },[data?.subscriptions]);
  const subPlanMap=useMemo(()=>{
    const map=new Map<string,string>();
    data?.subscriptions.forEach(s=>map.set(s.id,s.plan_name));
    return map;
  },[data?.subscriptions]);

  const activeManagingSub=useMemo(()=>managingSub?data?.subscriptions.find(s=>s.id===managingSub.id)||managingSub:null,[managingSub,data?.subscriptions]);
  const activeManagingPending=useMemo(()=>activeManagingSub?invoices.find(i=>i.subscription_id===activeManagingSub.id&&i.status==='pending'):undefined,[activeManagingSub,invoices]);

  const availableMonths=useMemo(()=>{
    const set=new Set<string>([todayStr.slice(0,7),shiftMonth(todayStr.slice(0,7),-1),shiftMonth(todayStr.slice(0,7),1)]);
    history.forEach(e=>{const d=entryDateIso(e);if(d&&d.length>=7)set.add(d.slice(0,7));});
    invoices.forEach(i=>{
      if(i.due_on&&String(i.due_on).length>=7)set.add(String(i.due_on).slice(0,7));
      if(i.paid_on&&String(i.paid_on).length>=7)set.add(String(i.paid_on).slice(0,7));
    });
    agendaFeed?.closings.forEach(c=>{
      if(c.paidOn&&c.paidOn.length>=7)set.add(c.paidOn.slice(0,7));
      if(c.month&&c.month.length===7)set.add(c.month);
    });
    agendaFeed?.openSessions.forEach(s=>{
      if(s.sessionDate&&s.sessionDate.length>=7)set.add(s.sessionDate.slice(0,7));
    });
    return Array.from(set).sort().reverse();
  },[history,invoices,agendaFeed,todayStr]);

  const normalizedSearch=search.toLocaleLowerCase('pt-BR').trim();
  const activeEntries=useMemo(()=>history.filter(e=>!e.voided_at),[history]);

  type UnifiedPaidItem =
    | { kindType: 'billing'; id: string; username: string; audience: 'athlete' | 'coach'; paidDate: string; amountCents: number; entry: any }
    | { kindType: 'agenda'; id: string; username: string; audience: 'athlete'; paidDate: string; amountCents: number; closing: AgendaClosingItem };

  const monthBillingPaidEntries=useMemo(()=>{
    if(monthOrigin==='agenda')return [];
    return activeEntries.filter(e=>{
      const d=entryDateIso(e);
      const aud=(e.audience||subAudienceMap.get(e.subscription_id)||'athlete') as 'athlete'|'coach';
      if(selectedMonth!=='all'&&(!d||!d.startsWith(selectedMonth)))return false;
      if(monthAudience!=='all'&&aud!==monthAudience)return false;
      if(normalizedSearch&&!String(e.username||'').toLocaleLowerCase('pt-BR').includes(normalizedSearch))return false;
      return true;
    });
  },[activeEntries,selectedMonth,monthAudience,monthOrigin,normalizedSearch,subAudienceMap]);

  const monthAgendaClosings=useMemo(()=>{
    if(!agendaFeed || monthOrigin==='billing' || monthAudience==='coach')return [];
    return agendaFeed.closings.filter(c=>{
      if(selectedMonth!=='all'&&(!c.paidOn||!c.paidOn.startsWith(selectedMonth)))return false;
      if(normalizedSearch&&!c.studentName.toLocaleLowerCase('pt-BR').includes(normalizedSearch))return false;
      return true;
    });
  },[agendaFeed,selectedMonth,monthAudience,monthOrigin,normalizedSearch]);

  const monthUnifiedPaidItems=useMemo(()=>{
    const items: UnifiedPaidItem[]=[
      ...monthBillingPaidEntries.map(e=>({
        kindType:'billing' as const,
        id:`b:${e.id}`,
        username:String(e.username||''),
        audience:((e.audience||subAudienceMap.get(e.subscription_id)||'athlete')==='coach'?'coach':'athlete') as 'athlete'|'coach',
        paidDate:entryDateIso(e),
        amountCents:Number(e.amount_cents||0),
        entry:e,
      })),
      ...monthAgendaClosings.map(c=>({
        kindType:'agenda' as const,
        id:`a:${c.id}`,
        username:c.studentName,
        audience:'athlete' as const,
        paidDate:c.paidOn,
        amountCents:Number(c.amountCents||0),
        closing:c,
      })),
    ];
    return items.sort((a,b)=>{
      if(monthSort==='name_asc')return a.username.localeCompare(b.username,'pt-BR');
      if(monthSort==='amount_desc')return b.amountCents-a.amountCents;
      return b.paidDate.localeCompare(a.paidDate);
    });
  },[monthBillingPaidEntries,monthAgendaClosings,monthSort,subAudienceMap]);

  const monthPendingInvoices=useMemo(()=>{
    if(monthOrigin==='agenda')return [];
    return invoices.filter(i=>{
      if(i.status!=='pending')return false;
      const aud=subAudienceMap.get(i.subscription_id)||'athlete';
      if(monthAudience!=='all'&&aud!==monthAudience)return false;
      if(normalizedSearch&&!String(i.username||'').toLocaleLowerCase('pt-BR').includes(normalizedSearch))return false;
      if(selectedMonth!=='all'){
        const dueMonth=String(i.due_on||'').slice(0,7);
        const startMonth=String(i.period_start||'').slice(0,7);
        if(dueMonth!==selectedMonth&&startMonth!==selectedMonth)return false;
      }
      return true;
    });
  },[invoices,selectedMonth,monthAudience,monthOrigin,normalizedSearch,subAudienceMap]);

  type AgendaOpenGroup = {
    groupKey: string;
    studentKey: string;
    studentName: string;
    month: string;
    sessionsCount: number;
    amountCents: number;
    dates: string[];
  };

  const monthAgendaOpenGroups=useMemo(()=>{
    if(!agendaFeed || monthOrigin==='billing' || monthAudience==='coach')return [];
    const map=new Map<string,AgendaOpenGroup>();
    for(const s of agendaFeed.openSessions){
      const sMonth=s.sessionDate.slice(0,7);
      if(selectedMonth!=='all'&&sMonth!==selectedMonth)continue;
      if(normalizedSearch&&!s.studentName.toLocaleLowerCase('pt-BR').includes(normalizedSearch))continue;
      const gKey=selectedMonth==='all'?`${s.studentKey}::all`:`${s.studentKey}::${sMonth}`;
      const existing=map.get(gKey);
      if(existing){
        existing.sessionsCount+=1;
        existing.amountCents+=s.priceCents;
        existing.dates.push(s.sessionDate);
      }else{
        map.set(gKey,{
          groupKey:gKey,
          studentKey:s.studentKey,
          studentName:s.studentName,
          month:sMonth,
          sessionsCount:1,
          amountCents:s.priceCents,
          dates:[s.sessionDate],
        });
      }
    }
    return Array.from(map.values()).sort((a,b)=>b.amountCents-a.amountCents||a.studentName.localeCompare(b.studentName,'pt-BR'));
  },[agendaFeed,selectedMonth,monthAudience,monthOrigin,normalizedSearch]);

  const otherMonthsAgendaOpenSummary=useMemo(()=>{
    if(!agendaFeed || selectedMonth==='all' || monthOrigin==='billing' || monthAudience==='coach')return {count:0,cents:0};
    let count=0, cents=0;
    for(const s of agendaFeed.openSessions){
      if(s.sessionDate.slice(0,7)!==selectedMonth){
        if(!normalizedSearch || s.studentName.toLocaleLowerCase('pt-BR').includes(normalizedSearch)){
          count+=1;
          cents+=s.priceCents;
        }
      }
    }
    return {count,cents};
  },[agendaFeed,selectedMonth,monthAudience,monthOrigin,normalizedSearch]);

  const paidEntriesAllForMonth=useMemo(()=>activeEntries.filter(e=>{
    const d=entryDateIso(e);
    return selectedMonth==='all'||(d&&d.startsWith(selectedMonth));
  }),[activeEntries,selectedMonth]);

  const monthMensalidadesPaidTotal=monthBillingPaidEntries.filter(e=>e.kind!=='grant').reduce((acc,e)=>acc+Number(e.amount_cents||0),0);
  const monthAgendaPaidTotal=monthAgendaClosings.reduce((acc,c)=>acc+Number(c.amountCents||0),0);
  const monthPaidTotal=monthMensalidadesPaidTotal+monthAgendaPaidTotal;

  const monthAthletesUnified=monthUnifiedPaidItems.filter(item=>item.audience==='athlete');
  const monthCoachesUnified=monthUnifiedPaidItems.filter(item=>item.audience==='coach');
  const monthAthletesMensalidadesTotal=monthBillingPaidEntries.filter(e=>(e.audience||subAudienceMap.get(e.subscription_id)||'athlete')==='athlete'&&e.kind!=='grant').reduce((acc,e)=>acc+Number(e.amount_cents||0),0);
  const monthAthletesTotal=monthAthletesMensalidadesTotal+monthAgendaPaidTotal;
  const monthCoachesTotal=monthBillingPaidEntries.filter(e=>(e.audience||subAudienceMap.get(e.subscription_id)||'athlete')==='coach'&&e.kind!=='grant').reduce((acc,e)=>acc+Number(e.amount_cents||0),0);

  const monthPendingInvoicesTotal=monthPendingInvoices.reduce((acc,i)=>acc+Number(i.amount_cents||0),0);
  const monthAgendaOpenTotal=monthAgendaOpenGroups.reduce((acc,g)=>acc+g.amountCents,0);
  const monthPendingTotal=monthPendingInvoicesTotal+monthAgendaOpenTotal;
  const voidedEntries=useMemo(()=>history.filter(e=>Boolean(e.voided_at)&&(selectedMonth==='all'||entryDateIso(e).startsWith(selectedMonth))),[history,selectedMonth]);

  const activeAgendaMonth=selectedMonth==='all'?todayStr.slice(0,7):selectedMonth;
  const activeAgendaMonthClosedCents=useMemo(()=>agendaFeed?agendaFeed.closings.filter(c=>c.paidOn.startsWith(activeAgendaMonth)).reduce((acc,c)=>acc+c.amountCents,0):0,[agendaFeed,activeAgendaMonth]);
  const activeAgendaMonthOpenCents=useMemo(()=>agendaFeed?agendaFeed.openSessions.filter(s=>s.sessionDate.startsWith(activeAgendaMonth)).reduce((acc,s)=>acc+s.priceCents,0):0,[agendaFeed,activeAgendaMonth]);
  const activeAgendaMonthOpenCount=useMemo(()=>agendaFeed?agendaFeed.openSessions.filter(s=>s.sessionDate.startsWith(activeAgendaMonth)).length:0,[agendaFeed,activeAgendaMonth]);

  const combinedGlobalReceived=Number(summary.received)+Number(agendaFeed?.totals.currentMonthReceivedCents||0);
  const combinedGlobalPending=Number(summary.pending)+Number(agendaFeed?.totals.totalOpenCents||0);

  const statusTone = (status: string) =>
    status === 'active'
      ? 'is-ok'
      : status === 'grace' || status === 'pending'
        ? 'is-warn'
        : 'is-err';

  const renderEntryCard=(e:any)=>{
    const aud=e.audience||subAudienceMap.get(e.subscription_id)||'athlete';
    const planLabel=e.plan_name||subPlanMap.get(e.subscription_id)||'';
    const paidDateStr=entryDateIso(e);
    return <article key={`b:${e.id}`} className="lb-cfg-item">
      <div className="lb-cfg-item-head">
        <div className="min-w-0 flex-1">
          <h4 className="lb-cfg-item-title">{e.username}</h4>
          <p className="lb-cfg-item-sub">
            Mensalidade · {aud==='coach'?'Treinador':'Atleta'}{planLabel?` · ${planLabel}`:''}
          </p>
        </div>
        <div className="lb-cfg-item-amount">
          <span>{money(e.amount_cents)}</span>
          <span className="lb-cfg-item-amount-sub">{methodLabels[e.method]||e.method}</span>
        </div>
      </div>
      <div className="lb-cfg-meta">
        <span>Pago em <strong>{day(paidDateStr)}</strong></span>
        <span aria-hidden="true">·</span>
        <span className="is-ok">{e.kind==='grant'?'Cortesia / teste':'Pagamento'}</span>
      </div>
      {e.reason&&<p className="lb-cfg-hint">{e.reason}</p>}
      {data?.admin&&!e.voided_at&&e.source!=='provider'&&<div className="lb-cfg-item-actions">
        <button type="button" disabled={busy} className="lb-cfg-btn is-sm is-ok" onClick={()=>openEntryEditor(e)}>Editar data / pagamento</button>
        <button type="button" disabled={busy} className="lb-cfg-btn is-sm is-danger is-trailing" onClick={()=>openCancelModal({type:'entry',id:e.id,title:'Cancelar lançamento de pagamento',subtitle:`${e.username} · ${money(e.amount_cents)} em ${day(paidDateStr)}`,description:'O histórico será preservado como cancelado. Pagamentos cancelados não alteram o vencimento automaticamente.'})}>Excluir / cancelar</button>
      </div>}
    </article>;
  };

  const renderAgendaClosingCard=(c:AgendaClosingItem)=>{
    const shortDates=c.sessionDates.slice(0,6).map(d=>day(d).slice(0,5)).join(', ');
    const moreDatesCount=Math.max(0,c.sessionDates.length-6);
    return <article key={`a:${c.id}`} className="lb-cfg-item">
      <div className="lb-cfg-item-head">
        <div className="min-w-0 flex-1">
          <h4 className="lb-cfg-item-title">{c.studentName}</h4>
          <p className="lb-cfg-item-sub">
            Agenda · {c.sessionsCount} aula(s) · Ref. {formatMonthLabel(c.month)}
          </p>
        </div>
        <div className="lb-cfg-item-amount">
          <span>{money(c.amountCents)}</span>
          <span className="lb-cfg-item-amount-sub">{methodLabels[c.method]||c.method}</span>
        </div>
      </div>
      <div className="lb-cfg-meta">
        <span>Pago em <strong>{day(c.paidOn)}</strong></span>
        {shortDates&&<>
          <span aria-hidden="true">·</span>
          <span>Aulas: {shortDates}{moreDatesCount>0?` (+${moreDatesCount})`:''}</span>
        </>}
      </div>
      {c.note&&<p className="lb-cfg-hint">{c.note}</p>}
      <div className="lb-cfg-item-actions">
        <Link to={`/hub?tab=agenda&agendaTab=closing&month=${c.month}`} className="lb-cfg-btn is-sm is-ok">Ver / ajustar na Agenda</Link>
      </div>
    </article>;
  };

  const renderUnifiedPaidItem=(item:UnifiedPaidItem)=>item.kindType==='agenda'?renderAgendaClosingCard(item.closing):renderEntryCard(item.entry);

  return <main className="lb-cfg-shell"><div className="lb-cfg-inner">
    <header className="lb-cfg-header">
      <Link to="/configuracoes" className="lb-cfg-back">
        <ArrowLeft className="w-4 h-4" />
        Configurações
      </Link>
      <div className="lb-cfg-title-group">
        <div className="lb-cfg-icon-badge" aria-hidden="true">
          <Receipt className="w-5 h-5" />
        </div>
        <div>
          <h1 className="lb-cfg-title">{data?.admin?'Mensalidades e recebimentos':'Minha assinatura'}</h1>
          <p className="lb-cfg-subtitle">Acompanhe em um só lugar os fechamentos de aulas da Agenda (presencial) e os planos de alunos online e treinadores.</p>
        </div>
      </div>
    </header>

    {message && <p role="status" className="lb-cfg-banner is-ok"><CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true"/><span>{message}</span></p>}
    {data?.admin && !data.enforcementEnabled && (
      <p className="lb-cfg-banner is-warn">
        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true"/>
        <span>Fase de implantação: o bloqueio automático por vencimento e limite de atletas está desativado. As assinaturas registram as condições comerciais, sem interromper os acessos atuais.</span>
      </p>
    )}
    {error && !hasOpenModal && <p role="alert" className="lb-cfg-banner is-err"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true"/><span>{error}</span></p>}
    {!data && !error && <p className="lb-cfg-hint py-6 text-center">Carregando…</p>}

    {data?.admin && <>
      {/* Unified KPI Row (equal top label + value + footer breakdown alignment) */}
      <section className="lb-cfg-kpi-grid" aria-label="Resumo financeiro">
        <div className="lb-cfg-kpi">
          <span className="lb-cfg-kpi-label">Recebido no mês · Total</span>
          <strong className="lb-cfg-kpi-value">{money(combinedGlobalReceived)}</strong>
          <span className="lb-cfg-kpi-sub">Mensalidades: {money(Number(summary.received))} · Agenda: {money(Number(agendaFeed?.totals.currentMonthReceivedCents||0))}</span>
        </div>
        <div className={`lb-cfg-kpi ${combinedGlobalPending>0?'is-warn':'is-neutral'}`}>
          <span className="lb-cfg-kpi-label">A receber · Total</span>
          <strong className="lb-cfg-kpi-value">{money(combinedGlobalPending)}</strong>
          <span className="lb-cfg-kpi-sub">Mensalidades: {money(Number(summary.pending))} · Agenda: {money(Number(agendaFeed?.totals.totalOpenCents||0))} ({agendaFeed?.totals.totalOpenCount||0} aulas)</span>
        </div>
        <div className={`lb-cfg-kpi ${summary.overdue>0?'is-warn':'is-neutral'}`}>
          <span className="lb-cfg-kpi-label">Cobranças vencidas</span>
          <strong className="lb-cfg-kpi-value">{summary.overdue}</strong>
          <span className="lb-cfg-kpi-sub">Em Mensalidades</span>
        </div>
      </section>

      {/* Symmetric Primary Action Cards */}
      <section className="grid md:grid-cols-2 gap-4 items-stretch">
        <div className="lb-cfg-card h-full">
          <div>
            <h2 className="lb-cfg-card-title">Planos e liberação (Online e Treinadores)</h2>
            <p className="lb-cfg-card-desc">Cadastre alunos online ou treinadores com início, vencimento e recebimento independentes.</p>
          </div>
          <div className="mt-auto pt-1">
            <button type="button" className="lb-cfg-btn is-primary" onClick={openSetup}>
              <Plus className="w-4 h-4" />
              Cadastrar mensalidade
            </button>
          </div>
        </div>

        <div className="lb-cfg-card h-full">
          <div>
            <h2 className="lb-cfg-card-title">Agenda de Aulas & Fechamento Presencial</h2>
            <p className="lb-cfg-card-desc">Os fechamentos feitos na Agenda entram automaticamente nos recebimentos e no saldo a receber abaixo.</p>
            {agendaFeed && (
              <div className="lb-cfg-meta mt-3">
                <span>{formatMonthLabel(activeAgendaMonth)}:</span>
                <span className="is-ok">Fechado {money(activeAgendaMonthClosedCents)}</span>
                <span aria-hidden="true">·</span>
                <span className={activeAgendaMonthOpenCount>0?'is-warn':''}>Em aberto {money(activeAgendaMonthOpenCents)} ({activeAgendaMonthOpenCount} aulas)</span>
              </div>
            )}
          </div>
          <div className="mt-auto pt-1">
            <Link to={`/hub?tab=agenda&agendaTab=closing&month=${activeAgendaMonth}`} className="lb-cfg-btn is-ok">
              <CalendarDays className="w-4 h-4" />
              Abrir Fechamento da Agenda
            </Link>
          </div>
        </div>
      </section>

      <details id="pacotes" open={location.hash==='#planos'} className="lb-cfg-details scroll-mt-4">
        <summary>
          <span className="inline-flex items-center gap-2">
            <Package className="w-4 h-4 opacity-75" aria-hidden="true" />
            Pacotes cadastrados · {data.plans.length}
          </span>
          <ChevronDown className="w-4 h-4 opacity-70" aria-hidden="true" />
        </summary>
        <div className="lb-cfg-details-body">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="lb-cfg-card-desc">Você pode manter os pacotes sem valor fixo e definir o valor combinado individualmente para cada atleta.</p>
            <button type="button" className="lb-cfg-btn is-sm is-secondary" onClick={openCreatingPlan}>
              <Plus className="w-3.5 h-3.5" />
              Novo pacote (sem valor fixo)
            </button>
          </div>
          {data.plans.map(p=>(
            <div key={p.id} className={`lb-cfg-item ${p.archived?'is-muted':''}`}>
              <div className="lb-cfg-item-head">
                <div className="min-w-0 flex-1">
                  <h4 className="lb-cfg-item-title">{p.name}{p.archived?' (Arquivado)':''}</h4>
                  <p className="lb-cfg-item-sub">
                    {p.audience==='coach'?'Treinador':'Aluno'} · {durationText(p)} · {p.athlete_limit ? `${p.athlete_limit} atletas` : 'Sem limite de atletas'}
                  </p>
                </div>
                <div className="lb-cfg-item-amount">
                  <span>{p.price_cents>0?money(p.price_cents):'Combinado'}</span>
                  <span className="lb-cfg-item-amount-sub">{p.price_cents>0?'valor fixo':'por atleta'}</span>
                </div>
              </div>
              <div className="lb-cfg-meta">
                <span><strong>Entregas:</strong> {p.deliveries || 'Não informadas'}</span>
              </div>
              <div className="lb-cfg-meta">
                <span><strong>Recursos:</strong> {p.resources || 'Não informados'}</span>
              </div>
              {!p.archived&&<div className="lb-cfg-item-actions">
                <button type="button" disabled={busy} onClick={()=>openEditingPlan(p)} className="lb-cfg-btn is-sm is-ok">Editar</button>
                <button type="button" disabled={busy} onClick={()=>openCancelModal({type:'plan',id:p.id,title:`Arquivar pacote ${p.name}`,subtitle:p.audience==='coach'?'Treinador':'Aluno',description:'O pacote deixará de aparecer para novas assinaturas, mantendo o histórico existente.'})} className="lb-cfg-btn is-sm is-danger is-trailing">Excluir / arquivar</button>
              </div>}
            </div>
          ))}
          {!data.plans.length && <p className="lb-cfg-hint py-2 text-center">Crie o primeiro pacote acima. Para a mentoria, use um nome como “Mentoria + Aplicativo”.</p>}
        </div>
      </details>
    </>}

    {/* Mensalidades cadastradas */}
    <section id="cobrancas" className="lb-cfg-card scroll-mt-4">
      <div>
        <h2 className="lb-cfg-card-title">Mensalidades cadastradas</h2>
        <p className="lb-cfg-card-desc">Consulte os vencimentos, edite datas de início ou vencimento e gere ou receba cobranças com valor combinado.</p>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <label className="lb-cfg-label">Buscar aluno ou treinador<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Nome" className="lb-cfg-field"/></label>
        <label className="lb-cfg-label">Filtrar situação<select value={filter} onChange={e=>setFilter(e.target.value)} className="lb-cfg-field"><option value="all">Todos</option>{Object.entries(labels).map(([key,value])=><option key={key} value={key}>{value}</option>)}</select></label>
      </div>

      {data?.subscriptions.length===0 && <p className="lb-cfg-hint py-4 text-center">Nenhuma assinatura cadastrada.</p>}

      <div className="space-y-3">
        {data?.subscriptions.filter(s=>(filter==='all'||s.status===filter)&&s.username.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))).map(s=>{
          const pendingInvoice=invoices.find(i=>i.subscription_id===s.id&&i.status==='pending');
          return <article key={s.id} className={`lb-cfg-item ${pendingInvoice?'is-warn':''}`}>
            <div className="lb-cfg-item-head">
              <div className="min-w-0 flex-1">
                <h3 className="lb-cfg-item-title">{s.username}</h3>
                <p className="lb-cfg-item-sub">{s.audience==='coach'?'Treinador':'Aluno'} · {s.plan_name} · {durationText(s)}</p>
              </div>
              <div className="lb-cfg-item-amount">
                <span>{s.price_cents>0?money(s.price_cents):'Combinado'}</span>
                <span className="lb-cfg-item-amount-sub">{s.price_cents>0?'valor do plano':'por cobrança'}</span>
              </div>
            </div>
            <div className="lb-cfg-meta">
              <span className={statusTone(s.status)}>{labels[s.status]||s.status}</span>
              <span aria-hidden="true">·</span>
              <span>Vencimento: <strong>{day(s.valid_until)}</strong></span>
              {s.registered_on&&<><span aria-hidden="true">·</span><span>Início: {day(s.registered_on)}</span></>}
            </div>
            {pendingInvoice&&<p className="lb-cfg-banner is-warn">Cobrança pendente: {day(pendingInvoice.period_start)} a {day(pendingInvoice.period_end)} · <strong className="tabular-nums">{money(pendingInvoice.amount_cents)}</strong></p>}
            {data.admin && <div className="lb-cfg-item-actions">
              {pendingInvoice&&<button type="button" disabled={busy} className="lb-cfg-btn is-sm is-primary is-mobile-grow" onClick={()=>openReceiving(pendingInvoice)}>Registrar recebimento</button>}
              <button type="button" disabled={busy} className="lb-cfg-btn is-sm is-ok" onClick={()=>openDateEditor({entity:"subscriptions",action:"edit",id:s.id,date:localIso(s.valid_until)||today(),label:`Editar vencimento de ${s.username}`,subtitle:`${s.plan_name} · ${s.audience==='coach'?'Treinador':'Atleta'}`})}>Editar vencimento</button>
              <button type="button" disabled={busy} className="lb-cfg-btn is-sm is-secondary" onClick={()=>openManagingSub(s)}>Editar / Liberar</button>
              <button type="button" disabled={busy} className="lb-cfg-btn is-sm is-secondary" onClick={()=>openNewPeriod(s)}>Novo período</button>
              {!pendingInvoice&&<button type="button" disabled={busy} className="lb-cfg-btn is-sm is-secondary" onClick={()=>openIssuing(s)}>Gerar próxima cobrança</button>}
            </div>}
          </article>;
        })}
      </div>
    </section>

    {/* Cobranças e recebimentos */}
    <section className="lb-cfg-card">
      <div className="lb-cfg-card-head">
        <div>
          <h2 className="lb-cfg-card-title">Cobranças e recebimentos</h2>
          <p className="lb-cfg-card-desc">Baixe cobranças pendentes ou consulte as já pagas e canceladas.</p>
        </div>
        <label className="lb-cfg-label min-w-[200px]">Situação
          <select className="lb-cfg-field" value={invoiceFilter} onChange={e=>setInvoiceFilter(e.target.value)}>
            <option value="all">Todas</option>
            <option value="pending">Pendentes / vencidas</option>
            <option value="paid">Pagas</option>
            <option value="cancelled">Canceladas</option>
          </select>
        </label>
      </div>

      <div className="space-y-3">
        {invoices.filter(i=>(invoiceFilter==='all'||i.status===invoiceFilter)&&i.username.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))).map(i=>(
          <article key={i.id} className={`lb-cfg-item ${i.status==='pending'?'is-warn':i.status==='cancelled'?'is-muted':''}`}>
            <div className="lb-cfg-item-head">
              <div className="min-w-0 flex-1">
                <h3 className="lb-cfg-item-title">{i.username}</h3>
                <p className="lb-cfg-item-sub">{i.plan_name}</p>
              </div>
              <div className="lb-cfg-item-amount">
                <span>{money(i.amount_cents)}</span>
              </div>
            </div>
            <div className="lb-cfg-meta">
              <span className={i.status==='paid'?'is-ok':i.status==='cancelled'?'is-err':i.due_on<today()?'is-err':'is-warn'}>
                {i.status==='paid'?'Pago em '+day(i.paid_on):i.status==='cancelled'?'Cancelada':i.due_on<today()?'Vencida':'Pendente'}
              </span>
              <span aria-hidden="true">·</span>
              <span>Início {day(i.period_start)}</span>
              <span aria-hidden="true">·</span>
              <span>Vencimento {day(i.period_end)}</span>
            </div>
            {data?.admin&&i.status==='pending'&&<div className="lb-cfg-item-actions">
              <button type="button" className="lb-cfg-btn is-sm is-primary is-mobile-grow" disabled={busy} onClick={()=>openReceiving(i)}>Registrar recebimento</button>
              <button type="button" className="lb-cfg-btn is-sm is-danger is-trailing" disabled={busy} onClick={()=>openCancelModal({type:'invoice',id:i.id,title:`Cancelar cobrança de ${i.username}`,subtitle:`${i.plan_name} · ${money(i.amount_cents)}`,description:'A cobrança será marcada como cancelada e sairá das pendências em aberto.'})}>Cancelar cobrança</button>
            </div>}
          </article>
        ))}
        {!invoices.some(i=>(invoiceFilter==='all'||i.status===invoiceFilter)&&i.username.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR')))&&<p className="lb-cfg-hint py-4 text-center">Nenhuma cobrança nesta seleção.</p>}
      </div>
    </section>

    {/* Pagamentos do mês (Agenda + Mensalidades) */}
    <section id="pagamentos" className="lb-cfg-card scroll-mt-4">
      <div className="lb-cfg-card-head">
        <div>
          <h2 className="lb-cfg-card-title">Pagamentos do mês (Agenda + Mensalidades)</h2>
          <p className="lb-cfg-card-desc">Visão integrada de quem pagou e quem está em aberto — presencial pela Agenda, online e treinadores por Mensalidades.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="lb-cfg-btn is-sm is-secondary" aria-label="Mês anterior" onClick={()=>setSelectedMonth(m=>m==='all'?todayStr.slice(0,7):shiftMonth(m,-1))}>
            <ChevronLeft className="w-4 h-4" />
          </button>
          <select aria-label="Selecionar mês" value={selectedMonth} onChange={e=>setSelectedMonth(e.target.value)} className="lb-cfg-field lb-cfg-inline-field">
            {availableMonths.map(ym=><option key={ym} value={ym}>{formatMonthLabel(ym)}</option>)}
            <option value="all">Todos os meses</option>
          </select>
          <button type="button" className="lb-cfg-btn is-sm is-secondary" aria-label="Próximo mês" onClick={()=>setSelectedMonth(m=>m==='all'?todayStr.slice(0,7):shiftMonth(m,1))}>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <label className="lb-cfg-label">Perfil
          <select value={monthAudience} onChange={e=>setMonthAudience(e.target.value as any)} className="lb-cfg-field">
            <option value="all">Atletas e Treinadores</option>
            <option value="athlete">Somente Atletas</option>
            <option value="coach">Somente Treinadores</option>
          </select>
        </label>
        <label className="lb-cfg-label">Origem
          <select value={monthOrigin} onChange={e=>setMonthOrigin(e.target.value as any)} className="lb-cfg-field">
            <option value="all">Todas (Agenda + Mensalidades)</option>
            <option value="agenda">Somente Agenda (Presencial)</option>
            <option value="billing">Somente Mensalidades (Online e Treinadores)</option>
          </select>
        </label>
        <label className="lb-cfg-label">Situação no mês
          <select value={monthStatus} onChange={e=>setMonthStatus(e.target.value as any)} className="lb-cfg-field">
            <option value="all">Pagos e pendentes</option>
            <option value="paid">Somente quem pagou</option>
            <option value="pending">Somente pendentes / em aberto</option>
          </select>
        </label>
        <label className="lb-cfg-label">Ordenar por
          <select value={monthSort} onChange={e=>setMonthSort(e.target.value as any)} className="lb-cfg-field">
            <option value="date_desc">Data do pagamento (mais recente)</option>
            <option value="name_asc">Nome (A–Z)</option>
            <option value="amount_desc">Maior valor</option>
          </select>
        </label>
      </div>

      <div className="lb-cfg-kpi-grid" aria-label="Resumo do mês selecionado">
        <div className="lb-cfg-kpi">
          <span className="lb-cfg-kpi-label">Recebido · {formatMonthLabel(selectedMonth)}</span>
          <strong className="lb-cfg-kpi-value">{money(monthPaidTotal)}</strong>
          <span className="lb-cfg-kpi-sub">{monthUnifiedPaidItems.length} lançamento(s) · Mensalidades: {money(monthMensalidadesPaidTotal)} · Agenda: {money(monthAgendaPaidTotal)}</span>
        </div>
        <div className="lb-cfg-kpi is-neutral">
          <span className="lb-cfg-kpi-label">Por perfil no mês</span>
          <strong className="lb-cfg-kpi-value">{money(monthAthletesTotal + monthCoachesTotal)}</strong>
          <span className="lb-cfg-kpi-sub">Atletas: {money(monthAthletesTotal)} ({monthAthletesUnified.length}) · Treinadores: {money(monthCoachesTotal)} ({monthCoachesUnified.length})</span>
        </div>
        <div className={`lb-cfg-kpi ${monthPendingTotal>0?'is-warn':'is-neutral'}`}>
          <span className="lb-cfg-kpi-label">Em aberto · {formatMonthLabel(selectedMonth)}</span>
          <strong className="lb-cfg-kpi-value">{money(monthPendingTotal)}</strong>
          <span className="lb-cfg-kpi-sub">Mensalidades: {money(monthPendingInvoicesTotal)} · Agenda: {money(monthAgendaOpenTotal)}</span>
        </div>
      </div>

      {monthStatus!=='pending' && <div className="space-y-4">
        <h3 className="lb-cfg-section-title">Quem pagou · {formatMonthLabel(selectedMonth)} ({monthUnifiedPaidItems.length})</h3>
        {!monthUnifiedPaidItems.length && <p className="lb-cfg-hint py-4 text-center">Nenhum pagamento ou fechamento registrado para os filtros selecionados.</p>}
        {monthAudience==='all' && monthAthletesUnified.length>0 && <div className="space-y-2.5">
          <p className="lb-cfg-section-kicker tabular-nums">Atletas ({monthAthletesUnified.length} · {money(monthAthletesTotal)}) · Mensalidades: {money(monthAthletesMensalidadesTotal)} · Agenda: {money(monthAgendaPaidTotal)}</p>
          <div className="space-y-2.5">{monthAthletesUnified.map(renderUnifiedPaidItem)}</div>
        </div>}
        {monthAudience==='all' && monthCoachesUnified.length>0 && <div className="space-y-2.5">
          <p className="lb-cfg-section-kicker tabular-nums">Treinadores ({monthCoachesUnified.length} · {money(monthCoachesTotal)})</p>
          <div className="space-y-2.5">{monthCoachesUnified.map(renderUnifiedPaidItem)}</div>
        </div>}
        {monthAudience!=='all' && <div className="space-y-2.5">{monthUnifiedPaidItems.map(renderUnifiedPaidItem)}</div>}
      </div>}

      {monthStatus!=='paid' && data?.admin && <div className="space-y-3 pt-4 lb-cfg-divider">
        <h3 className="lb-cfg-section-title">Em aberto / pendentes · {formatMonthLabel(selectedMonth)} ({monthPendingInvoices.length + monthAgendaOpenGroups.length})</h3>
        {!monthPendingInvoices.length && !monthAgendaOpenGroups.length && <p className="lb-cfg-hint py-4 text-center">Nenhuma cobrança pendente ou aula em aberto neste período.</p>}

        {monthAgendaOpenGroups.length>0 && <div className="space-y-2.5">
          <p className="lb-cfg-section-kicker tabular-nums">Aulas realizadas na Agenda sem fechamento ({monthAgendaOpenGroups.length} aluno(s) · {money(monthAgendaOpenTotal)})</p>
          {monthAgendaOpenGroups.map(g=>{
            const shortDates=g.dates.slice(0,6).map(d=>day(d).slice(0,5)).join(', ');
            const moreCount=Math.max(0,g.dates.length-6);
            return <article key={g.groupKey} className="lb-cfg-item is-warn">
              <div className="lb-cfg-item-head">
                <div className="min-w-0 flex-1">
                  <h4 className="lb-cfg-item-title">{g.studentName}</h4>
                  <p className="lb-cfg-item-sub">Agenda · {g.sessionsCount} aula(s) OK em aberto</p>
                </div>
                <div className="lb-cfg-item-amount">
                  <span>{money(g.amountCents)}</span>
                </div>
              </div>
              <div className="lb-cfg-meta">
                <span>Datas: {shortDates}{moreCount>0?` (+${moreCount})`:''}</span>
              </div>
              <div className="lb-cfg-item-actions">
                <Link to={`/hub?tab=agenda&agendaTab=closing&month=${g.month}`} className="lb-cfg-btn is-sm is-primary">Fechar na Agenda</Link>
              </div>
            </article>;
          })}
        </div>}

        {otherMonthsAgendaOpenSummary.count>0 && (
          <p className="lb-cfg-banner is-warn">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Há também {otherMonthsAgendaOpenSummary.count} aula(s) OK em aberto na Agenda em outros meses ({money(otherMonthsAgendaOpenSummary.cents)}). Selecione “Todos os meses” acima ou <Link to={`/hub?tab=agenda&agendaTab=closing&month=${activeAgendaMonth}`} className="underline font-bold">abra o Fechamento da Agenda</Link> para incluir no fechamento.
            </span>
          </p>
        )}

        {monthPendingInvoices.length>0 && <div className="space-y-2.5">
          {monthAgendaOpenGroups.length>0 && <p className="lb-cfg-section-kicker pt-1 tabular-nums">Cobranças pendentes de Mensalidades ({monthPendingInvoices.length} · {money(monthPendingInvoicesTotal)})</p>}
          {monthPendingInvoices.map(i=>{
            const aud=subAudienceMap.get(i.subscription_id)||'athlete';
            return <article key={i.id} className="lb-cfg-item is-warn">
              <div className="lb-cfg-item-head">
                <div className="min-w-0 flex-1">
                  <h4 className="lb-cfg-item-title">{i.username}</h4>
                  <p className="lb-cfg-item-sub">Mensalidade · {aud==='coach'?'Treinador':'Atleta'} · {i.plan_name}</p>
                </div>
                <div className="lb-cfg-item-amount">
                  <span>{money(i.amount_cents)}</span>
                </div>
              </div>
              <div className="lb-cfg-meta">
                <span className={i.due_on<today()?'is-err':'is-warn'}>{i.due_on<today()?'Vencida':'Pendente'}</span>
                <span aria-hidden="true">·</span>
                <span>Início: {day(i.period_start)}</span>
                <span aria-hidden="true">·</span>
                <span>Vencimento: <strong>{day(i.period_end)}</strong></span>
              </div>
              <div className="lb-cfg-item-actions">
                <button type="button" disabled={busy} className="lb-cfg-btn is-sm is-primary is-mobile-grow" onClick={()=>openReceiving(i)}>Registrar recebimento</button>
                <button type="button" disabled={busy} className="lb-cfg-btn is-sm is-danger is-trailing" onClick={()=>openCancelModal({type:'invoice',id:i.id,title:`Cancelar cobrança de ${i.username}`,subtitle:`${i.plan_name} · ${money(i.amount_cents)}`,description:'A cobrança será marcada como cancelada e sairá das pendências em aberto.'})}>Cancelar cobrança</button>
              </div>
            </article>;
          })}
        </div>}
      </div>}

      {voidedEntries.length>0 && <details className="pt-4 lb-cfg-divider"><summary className="cursor-pointer text-sm font-bold opacity-80">Lançamentos cancelados no período ({voidedEntries.length})</summary><div className="space-y-2 pt-3">{voidedEntries.map(e=><div key={e.id} className="lb-cfg-item is-muted text-xs">{`CANCELADO · ${e.username} · ${money(e.amount_cents)} · ${day(entryDateIso(e))} · ${methodLabels[e.method]||e.method} · ${e.reason}`}</div>)}</div></details>}
      {paidEntriesAllForMonth.length===0&&monthAgendaClosings.length===0&&monthPendingInvoices.length===0&&monthAgendaOpenGroups.length===0&&selectedMonth!=='all'&&<p className="lb-cfg-hint text-center">Dica: use as setas de mês acima para navegar entre meses anteriores ou futuros.</p>}
    </section>

    {data?.admin && showSetup && (
      <BillingModal title="Cadastrar mensalidade" subtitle="Defina o plano, datas separadas de início e vencimento e o valor combinado com o atleta." error={error} onClose={closeAllModals}>
        <SimpleMembershipForm inModal users={data.users} plans={data.plans} subscriptions={data.subscriptions} busy={busy} onSave={saveSimpleMembership} onCancel={closeAllModals}/>
      </BillingModal>
    )}

    {data?.admin && newPeriod && (
      <BillingModal title={`Novo período · ${newPeriod.username}`} subtitle={`${newPeriod.plan_name} · ${newPeriod.audience==='coach'?'Treinador':'Atleta'}`} error={error} onClose={closeAllModals}>
        <SimpleMembershipForm inModal key={newPeriod.id} initial={newPeriod} users={data.users} plans={data.plans} subscriptions={data.subscriptions} busy={busy} onSave={saveSimpleMembership} onCancel={closeAllModals}/>
      </BillingModal>
    )}

    {data?.admin && creatingPlan && (
      <BillingModal title="Novo pacote cadastrado" subtitle="Deixe o valor em branco para definir um valor combinado individualmente por atleta." error={error} onClose={closeAllModals}>
        <form className="space-y-3" onSubmit={createPlan}>
          <label className="lb-cfg-label">Nome do pacote<input name="name" required maxLength={100} placeholder="Ex.: Treinamento Personalizado" className="lb-cfg-field"/></label>
          <label className="lb-cfg-label">Público<select name="audience" defaultValue="athlete" className="lb-cfg-field"><option value="athlete">Aluno</option><option value="coach">Treinador</option></select></label>
          <label className="lb-cfg-label">Duração padrão<select value={newPlanPeriod} onChange={e=>setNewPlanPeriod(e.target.value as any)} className="lb-cfg-field"><option value="monthly">Mensal</option><option value="quarterly">Trimestral</option><option value="half_year">Semestral</option><option value="yearly">Anual</option><option value="periodization">Por periodização</option><option value="custom">Dias personalizados</option></select></label>
          {newPlanPeriod==='custom'&&<label className="lb-cfg-label">Duração em dias<input name="days" type="number" min="1" max="366" required defaultValue={30} className="lb-cfg-field"/></label>}
          <label className="lb-cfg-label">Valor fixo (R$) — opcional<input name="price" type="text" inputMode="decimal" defaultValue="" placeholder="Deixe vazio para combinar o valor por atleta" className="lb-cfg-field"/></label>
          <p className="lb-cfg-hint">Deixe em branco para não prender o plano a um valor fixo.</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="lb-cfg-label">Tolerância em dias<input name="grace" type="number" min="0" max="30" required defaultValue={3} className="lb-cfg-field"/></label>
            <label className="lb-cfg-label">Limite de atletas (opcional)<input name="limit" type="number" min="1" className="lb-cfg-field"/></label>
          </div>
          <label className="lb-cfg-label">Entregas<textarea name="deliveries" maxLength={5000} rows={3} className="lb-cfg-field"/></label>
          <label className="lb-cfg-label">Recursos<textarea name="resources" maxLength={5000} rows={3} className="lb-cfg-field"/></label>
          <div className="flex flex-wrap gap-2.5 pt-2"><button disabled={busy} className="lb-cfg-btn is-primary is-mobile-grow">Salvar pacote</button><button type="button" disabled={busy} className="lb-cfg-btn is-secondary" onClick={closeAllModals}>Cancelar</button></div>
        </form>
      </BillingModal>
    )}

    {data?.admin && editingPlan && (
      <BillingModal title={`Editar ${editingPlan.name}`} subtitle={editingPlan.audience==='coach'?'Treinador':'Aluno'} error={error} onClose={closeAllModals}>
        <form key={editingPlan.id} className="space-y-3" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);const rawPrice=String(f.get('price')||'').trim();const parsedPrice=rawPrice===''?0:parseMoneyToCents(rawPrice);if(parsedPrice===null){setError('Informe um valor válido ou deixe em branco para plano sem valor fixo.');return;}void manage('plans',editingPlan.id,'edit',{name:f.get('name'),audience:f.get('audience'),priceCents:parsedPrice,durationDays:Number(f.get('days')),graceDays:Number(f.get('grace')),athleteLimit:f.get('limit')?Number(f.get('limit')):null,deliveries:f.get('deliveries'),resources:f.get('resources'),reason:f.get('reason')});}}>
          <label className="lb-cfg-label">Nome<input name="name" type="text" defaultValue={editingPlan.name} className="lb-cfg-field"/></label>
          <label className="lb-cfg-label">Valor fixo R$ — opcional<input name="price" type="text" inputMode="decimal" defaultValue={editingPlan.price_cents>0?formatInputMoney(editingPlan.price_cents):''} placeholder="Sem valor fixo (combinado por atleta)" className="lb-cfg-field"/></label>
          <div className="grid sm:grid-cols-3 gap-3">
            {[['days','Duração (dias)',editingPlan.duration_days,'number'],['grace','Tolerância (dias)',editingPlan.grace_days,'number'],['limit','Limite de atletas',editingPlan.athlete_limit??'','number']].map(([name,label,value,type])=><label key={String(name)} className="lb-cfg-label">{label}<input name={String(name)} type={String(type)} step="1" defaultValue={value} className="lb-cfg-field"/></label>)}
          </div>
          <label className="lb-cfg-label">Público<select name="audience" defaultValue={editingPlan.audience} className="lb-cfg-field"><option value="athlete">Aluno</option><option value="coach">Treinador</option></select></label>
          <label className="lb-cfg-label">Entregas<textarea name="deliveries" defaultValue={editingPlan.deliveries} maxLength={5000} rows={3} className="lb-cfg-field"/></label>
          <label className="lb-cfg-label">Recursos<textarea name="resources" defaultValue={editingPlan.resources} maxLength={5000} rows={3} className="lb-cfg-field"/></label>
          <label className="lb-cfg-label">Motivo da edição<input name="reason" required maxLength={500} placeholder="Motivo da edição" className="lb-cfg-field"/></label>
          <p className="lb-cfg-hint">Se o valor ficar em branco, o pacote permanece sem valor fixo e você informa o valor combinado com cada atleta. Recebimentos e vencimentos anteriores são preservados.</p>
          <div className="flex flex-wrap gap-2.5 pt-2"><button disabled={busy} className="lb-cfg-btn is-primary is-mobile-grow">Confirmar edição</button><button type="button" disabled={busy} onClick={closeAllModals} className="lb-cfg-btn is-secondary">Cancelar</button></div>
        </form>
      </BillingModal>
    )}

    {dateEdit && (
      <BillingModal title={dateEdit.label} subtitle={dateEdit.subtitle} error={error} onClose={closeAllModals}>
        <form id="date-editor" key={dateEdit.entity+dateEdit.action+dateEdit.id} className="space-y-3" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);if(dateEdit.action==='edit'){void manage('subscriptions',dateEdit.id,'edit',{validUntil:f.get('date'),reason:f.get('reason')});}else{void manage(dateEdit.entity,dateEdit.id,'date',{date:f.get('date'),reason:f.get('reason')});}}}>
          <div className="lb-cfg-label">{dateEdit.action==='edit'?'Novo vencimento do plano (DD/MM/AAAA)':'Data correta (DD/MM/AAAA)'}<BrazilianDateInput name="date" required defaultValue={dateEdit.date} className="lb-cfg-field"/></div>
          <label className="lb-cfg-label">Motivo da correção<input name="reason" required maxLength={500} defaultValue="Correção de data" className="lb-cfg-field"/></label>
          <p className="lb-cfg-hint">{dateEdit.action==='edit'?'Ajusta diretamente a data de vencimento do plano deste aluno.':'Ajusta esta data sem alterar o vencimento do plano. Use “Editar vencimento” para alterar a validade.'}</p>
          <div className="flex flex-wrap gap-2.5 pt-2"><button disabled={busy} className="lb-cfg-btn is-primary is-mobile-grow">Salvar data</button><button type="button" disabled={busy} className="lb-cfg-btn is-secondary" onClick={closeAllModals}>Cancelar</button></div>
        </form>
      </BillingModal>
    )}

    {editingEntry && (
      <BillingModal title="Editar data e dados do pagamento" subtitle={`${editingEntry.username}${subPlanMap.get(editingEntry.subscription_id)?` · ${subPlanMap.get(editingEntry.subscription_id)}`:''}`} error={error} onClose={closeAllModals}>
        <form id="entry-editor" key={editingEntry.id} className="space-y-3" onSubmit={e=>{
          e.preventDefault();
          const amountCents=parseMoneyToCents(entryAmount);
          if(amountCents===null){setError('Informe um valor válido (ex.: 350,00 ou 0,00 para cortesia/teste).');return;}
          if(!validBillingDate(entryDate)){setError('Informe uma data de pagamento válida.');return;}
          void manage('entries',editingEntry.id,'edit',{date:entryDate,amountCents,method:entryMethod,reason:entryReason.trim()||'Correção de lançamento'});
        }}>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="lb-cfg-label">Data em que recebeu (DD/MM/AAAA)<BrazilianDateInput required value={entryDate} onChange={setEntryDate} className="lb-cfg-field"/></div>
            <label className="lb-cfg-label">Valor recebido (R$)<input required inputMode="decimal" value={entryAmount} onChange={e=>setEntryAmount(e.target.value)} className="lb-cfg-field"/></label>
          </div>
          <label className="lb-cfg-label">Forma de pagamento<select value={entryMethod} onChange={e=>setEntryMethod(e.target.value)} className="lb-cfg-field"><option value="pix">Pix</option><option value="cash">Dinheiro</option><option value="transfer">Transferência</option><option value="payment_link">Link de pagamento</option><option value="courtesy">Cortesia (R$ 0)</option><option value="trial">Teste (R$ 0)</option></select></label>
          <label className="lb-cfg-label">Motivo / observação<input required maxLength={500} value={entryReason} onChange={e=>setEntryReason(e.target.value)} className="lb-cfg-field"/></label>
          <div className="flex flex-wrap gap-2.5 pt-2"><button disabled={busy} className="lb-cfg-btn is-primary is-mobile-grow">Salvar alterações</button><button type="button" disabled={busy} className="lb-cfg-btn is-secondary" onClick={closeAllModals}>Cancelar</button></div>
        </form>
      </BillingModal>
    )}

    {data?.admin && issuing && (
      <BillingModal title="Gerar próxima cobrança" subtitle={`${issuing.username} · ${issuing.plan_name} · ${durationText(issuing)}`} error={error} onClose={closeAllModals}>
        <form id="issue-charge" key={issuing.id} className="space-y-4" onSubmit={e=>{
          e.preventDefault();
          const amountCents=parseMoneyToCents(issueAmount);
          if(amountCents===null){setError('Informe um valor válido combinado com este atleta (ex.: 350,00 ou 0,00).');return;}
          if(!validBillingDate(issueStart)||!validBillingDate(issueEnd)||issueEnd<issueStart){setError('Informe datas válidas de início e vencimento do plano.');return;}
          void invoiceAction(issuing.id,'issue',{amountCents,periodStart:issueStart,periodEnd:issueEnd,dueOn:issueEnd});
        }}>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="lb-cfg-label">Início do período<BrazilianDateInput required value={issueStart} onChange={v=>{setIssueStart(v);const next=suggestDueDate(v,durationKey(issuing));if(next)setIssueEnd(next);}} className="lb-cfg-field"/></div>
            <div className="lb-cfg-label">Vencimento do plano<BrazilianDateInput required min={issueStart} value={issueEnd} onChange={setIssueEnd} className="lb-cfg-field"/></div>
          </div>
          <label className="lb-cfg-label">Valor combinado para esta cobrança (R$)<input required inputMode="decimal" value={issueAmount} onChange={e=>setIssueAmount(e.target.value)} placeholder="Ex.: 350,00 (ou 0,00 para cortesia)" className="lb-cfg-field"/></label>
          <div className="flex flex-wrap gap-2.5 pt-2"><button disabled={busy} className="lb-cfg-btn is-primary is-mobile-grow">Gerar cobrança</button><button type="button" disabled={busy} className="lb-cfg-btn is-secondary" onClick={closeAllModals}>Cancelar</button></div>
        </form>
      </BillingModal>
    )}

    {receiving && (
      <BillingModal title="Registrar recebimento" subtitle={`${receiving.username} · ${receiving.plan_name} · Início em ${day(receiving.period_start)}`} error={error} onClose={closeAllModals}>
        <form id="manual-receipt" key={receiving.id} className="space-y-4" onSubmit={e=>{
          e.preventDefault();
          if(parsedReceiveCents===null){setError('Informe o valor combinado recebido (ex.: 350,00 ou 0,00 para cortesia/teste).');return;}
          if(!validBillingDate(receivePeriodEnd)||receivePeriodEnd<receiving.period_start){setError('Informe um vencimento válido igual ou posterior ao início do período.');return;}
          const f=new FormData(e.currentTarget);
          void invoiceAction(receiving.id,'receive',{paidOn:f.get('paidOn'),method:receiveMethod,note:f.get('note'),confirmed:f.get('confirmed')==='on',amountCents:parsedReceiveCents,periodEnd:receivePeriodEnd});
        }}>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="lb-cfg-label">Data em que recebeu o pagamento<BrazilianDateInput required name="paidOn" defaultValue={today()} max={today()} className="lb-cfg-field"/></div>
            <div className="lb-cfg-label">Vencimento do plano<BrazilianDateInput required min={receiving.period_start} value={receivePeriodEnd} onChange={setReceivePeriodEnd} className="lb-cfg-field"/></div>
          </div>
          <p className="lb-cfg-hint">A data do recebimento pode ser diferente do início e do vencimento do plano.</p>
          <label className="lb-cfg-label">Valor combinado / recebido (R$)<input required inputMode="decimal" value={receiveAmount} onChange={e=>setReceiveAmount(e.target.value)} placeholder="Ex.: 350,00" className="lb-cfg-field"/></label>
          <label className="lb-cfg-label">Forma de pagamento<select name="method" value={receiveMethod} onChange={e=>setReceiveMethod(e.target.value)} className="lb-cfg-field"><option value="pix">Pix</option><option value="cash">Dinheiro</option><option value="transfer">Transferência</option><option value="payment_link">Link de pagamento (já recebido)</option>{parsedReceiveCents===0&&<><option value="courtesy">Cortesia</option><option value="trial">Teste</option></>}</select></label>
          <label className="lb-cfg-label">Observação<input name="note" maxLength={500} className="lb-cfg-field"/></label>
          <label className="flex gap-3 items-start text-sm cursor-pointer"><input required type="checkbox" name="confirmed" className="mt-1"/><span>Confirmo o recebimento integral de {parsedReceiveCents!==null?money(parsedReceiveCents):'valor informado'}.</span></label>
          <div className="flex flex-wrap gap-2.5 pt-2"><button disabled={busy} className="lb-cfg-btn is-primary is-mobile-grow">Confirmar recebimento</button><button disabled={busy} type="button" className="lb-cfg-btn is-secondary" onClick={closeAllModals}>Cancelar</button></div>
        </form>
      </BillingModal>
    )}

    {data?.admin && activeManagingSub && (
      <BillingModal title={`Gerenciar assinatura · ${activeManagingSub.username}`} subtitle={`${activeManagingSub.plan_name} · ${activeManagingSub.audience==='coach'?'Treinador':'Aluno'} · Vence em ${day(activeManagingSub.valid_until)}`} error={error} onClose={closeAllModals}>
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2.5">
            <button type="button" disabled={busy} className="lb-cfg-btn is-sm is-ok" onClick={()=>openDateEditor({entity:"subscriptions",action:"date",id:activeManagingSub.id,date:localIso(activeManagingSub.registered_on)||today(),label:`Editar início do plano de ${activeManagingSub.username}`,subtitle:activeManagingSub.plan_name})}>Editar início do plano</button>
            <button type="button" disabled={busy} className="lb-cfg-btn is-sm is-ok" onClick={()=>openDateEditor({entity:"subscriptions",action:"edit",id:activeManagingSub.id,date:localIso(activeManagingSub.valid_until)||today(),label:`Editar vencimento do plano de ${activeManagingSub.username}`,subtitle:activeManagingSub.plan_name})}>Editar vencimento do plano</button>
          </div>

          {activeManagingPending&&<p className="lb-cfg-banner is-warn">Há uma cobrança pendente de {money(activeManagingPending.amount_cents)}. Para baixar essa cobrança diretamente, clique em “Registrar recebimento”.</p>}

          <form className="space-y-3 lb-cfg-divider pt-4" onSubmit={e=>{
            e.preventDefault();
            const f=new FormData(e.currentTarget);
            const amountCents=parseMoneyToCents(String(f.get('amount')||''));
            if(amountCents===null){setError('Informe um valor válido combinado com o atleta (ex.: 350,00 ou 0,00 para cortesia).');return;}
            const body:any={amountCents,method:f.get('method'),paidOn:f.get('paidOn'),reason:f.get('reason')};
            const path=`subscriptions/${activeManagingSub.id}/renew`;
            const key=path+JSON.stringify(body);
            let reqId=requests.current.get(key);
            if(!reqId){reqId=crypto.randomUUID();requests.current.set(key,reqId);}
            body.requestId=reqId;
            const form=e.currentTarget;
            setBusy(true);setError('');setMessage('');
            void request(path,body).then(async()=>{requests.current.delete(key);await load();form.reset();setManagingSub(null);setMessage('Recebimento e renovação registrados.');}).catch(err=>setError((err as Error).message)).finally(()=>setBusy(false));
          }}>
            <h3 className="lb-cfg-section-title">Registrar pagamento e renovar período</h3>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="lb-cfg-label">Valor combinado (R$)<input required name="amount" type="text" inputMode="decimal" placeholder="Ex.: 350,00" defaultValue={activeManagingPending?formatInputMoney(activeManagingPending.amount_cents):activeManagingSub.price_cents>0?formatInputMoney(activeManagingSub.price_cents):''} className="lb-cfg-field"/></label>
              <label className="lb-cfg-label">Forma<select name="method" className="lb-cfg-field"><option value="pix">Pix</option><option value="cash">Dinheiro</option><option value="transfer">Transferência</option><option value="payment_link">Link de pagamento</option><option value="courtesy">Cortesia (R$ 0)</option><option value="trial">Teste (R$ 0)</option></select></label>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="lb-cfg-label">Data do recebimento<BrazilianDateInput required name="paidOn" defaultValue={today()} max={today()} className="lb-cfg-field"/></div>
              <label className="lb-cfg-label">Referência ou motivo<input required name="reason" maxLength={500} className="lb-cfg-field"/></label>
            </div>
            <button disabled={busy} className="lb-cfg-btn is-primary">Registrar e renovar</button>
          </form>

          <form className="space-y-3 lb-cfg-divider pt-4" onSubmit={e=>submit(e,`subscriptions/${activeManagingSub.id}/plan`,f=>({planId:f.get('planId'),reason:f.get('reason')}),'Pacote da assinatura atualizado.')}>
            <h3 className="lb-cfg-section-title">Trocar pacote</h3>
            <select required name="planId" className="lb-cfg-field"><option value="">Selecione o novo plano</option>{data.plans.filter(p=>!p.archived).map(p=><option key={p.id} value={p.id}>{p.name} — {p.audience==='coach'?'Treinador':'Aluno'} · {p.price_cents>0?money(p.price_cents):'Sem valor fixo'}</option>)}</select>
            <input required name="reason" maxLength={500} placeholder="Motivo da troca" className="lb-cfg-field"/>
            <p className="lb-cfg-hint">A troca mantém o vencimento atual. O plano deve corresponder ao perfil da conta e comportar seus atletas.</p>
            <button disabled={busy} className="lb-cfg-btn is-primary">Alterar pacote</button>
          </form>

          <form className="space-y-3 lb-cfg-divider pt-4" onSubmit={e=>submit(e,`subscriptions/${activeManagingSub.id}/action`,f=>({action:f.get('action'),reason:f.get('reason')}),'Status da assinatura atualizado.')}>
            <h3 className="lb-cfg-section-title">Situação da assinatura</h3>
            <div className="grid sm:grid-cols-2 gap-3">
              <select name="action" className="lb-cfg-field"><option value="suspend">Suspender</option><option value="resume">Reativar</option><option value="cancel-renewal">Cancelar renovação</option></select>
              <input required name="reason" placeholder="Motivo" className="lb-cfg-field"/>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <button disabled={busy} className="lb-cfg-btn is-sm is-secondary">Aplicar status</button>
              <button type="button" disabled={busy} className="lb-cfg-btn is-sm is-danger" onClick={()=>openCancelModal({type:'subscription',id:activeManagingSub.id,title:`Cancelar assinatura de ${activeManagingSub.username}`,subtitle:activeManagingSub.plan_name,description:'A assinatura será encerrada preservando todo o histórico financeiro.'})}>Cancelar assinatura</button>
            </div>
          </form>
        </div>
      </BillingModal>
    )}

    {cancelModal && (
      <BillingModal title={cancelModal.title} subtitle={cancelModal.subtitle} error={error} onClose={closeAllModals}>
        <form className="space-y-4" onSubmit={e=>{
          e.preventDefault();
          const note=cancelReason.trim();
          if(!note){setError('Informe o motivo para registrar no histórico.');return;}
          if(cancelModal.type==='invoice'){
            void invoiceAction(cancelModal.id,'cancel',{note});
          }else{
            const entity=cancelModal.type==='entry'?'entries':cancelModal.type==='plan'?'plans':'subscriptions';
            void manage(entity,cancelModal.id,'remove',{reason:note});
          }
        }}>
          <p className="lb-cfg-card-desc">{cancelModal.description}</p>
          <label className="lb-cfg-label">Motivo do cancelamento<input required maxLength={500} value={cancelReason} onChange={e=>setCancelReason(e.target.value)} placeholder="Ex.: Lançamento duplicado / solicitação do atleta" className="lb-cfg-field"/></label>
          <div className="flex flex-wrap gap-2.5 pt-2">
            <button disabled={busy} className="lb-cfg-btn is-danger is-mobile-grow">Confirmar cancelamento</button>
            <button type="button" disabled={busy} className="lb-cfg-btn is-secondary" onClick={closeAllModals}>Voltar</button>
          </div>
        </form>
      </BillingModal>
    )}
  </div></main>;
}
