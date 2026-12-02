import SimpleMembershipForm from '../components/SimpleMembershipForm';
import BrazilianDateInput from '../components/BrazilianDateInput';
import React, { useEffect, useState, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { UserWithPlan } from '../types';
import { parseMoneyToCents } from '../utils/billingPeriod';

type Plan = { id: string; name: string; price_cents: number; duration_days: number; grace_days:number; calendar_months?: number | null; by_periodization?: boolean; audience: string; athlete_limit: number | null; deliveries:string;resources:string;archived:boolean };
type Subscription = { id: string; user_id:string; athlete_id?: string | null; plan_id?: string; grace_days?: number; calendar_months?:number;by_periodization?:boolean; username: string; plan_name: string; status: string; valid_until: string | null; registered_on:string|null;price_cents:number;duration_days:number;audience:string };
const labels: Record<string,string> = { active:'Ativo', grace:'Em tolerância', expired:'Vencido', pending:'Aguardando liberação', suspended:'Suspenso' };
export default function Billing({ user }: { user: UserWithPlan }) {
  const [data, setData] = useState<{admin:boolean;enforcementEnabled:boolean;plans:Plan[];subscriptions:Subscription[];users:{id:string;username:string}[]} | null>(null);
  const [dateEdit,setDateEdit]=useState<{entity:string;action:'date'|'edit';id:string;date:string;label:string}|null>(null);
  const [editingPlan,setEditingPlan]=useState<Plan|null>(null);
  const [creatingPlan,setCreatingPlan]=useState(false);
  const [newPlanPeriod,setNewPlanPeriod]=useState<'monthly'|'quarterly'|'half_year'|'yearly'|'periodization'|'custom'>('monthly');
  useEffect(()=>{if(dateEdit)document.getElementById("date-editor")?.scrollIntoView({block:"center",behavior:"smooth"});},[dateEdit]);
  const location=useLocation();
  useEffect(()=>{if(data && location.hash)document.getElementById(location.hash==="#liberacoes"?"simple-membership":location.hash==="#planos"?"pacotes":location.hash.slice(1))?.scrollIntoView({block:"start"});},[data,location.hash]);
  const requests=useRef(new Map<string,string>());
  const [history,setHistory]=useState<any[]>([]);
  const [filter,setFilter]=useState('all');
  const [search,setSearch]=useState('');
  const [expanded,setExpanded]=useState<string|null>(null);
  const [showSetup,setShowSetup]=useState(false);
  useEffect(()=>{if(location.hash==='#liberacoes')setShowSetup(true);},[location.hash]);
  const [invoices,setInvoices]=useState<any[]>([]);
  const [invoiceFilter,setInvoiceFilter]=useState('all');
  const [receiving,setReceiving]=useState<any|null>(null);
  const [receiveAmount,setReceiveAmount]=useState('');
  const [receiveMethod,setReceiveMethod]=useState('pix');
  const [issuing,setIssuing]=useState<Subscription|null>(null);
  const [issueAmount,setIssueAmount]=useState('');
  const [newPeriod,setNewPeriod]=useState<Subscription|null>(null);
  useEffect(()=>{if(newPeriod)document.getElementById("simple-membership")?.scrollIntoView({behavior:"smooth",block:"start"});},[newPeriod]);
  const [message,setMessage]=useState('');
  const [summary,setSummary]=useState({received:0,pending:0,overdue:0});
  const money=(c:number)=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const formatInputMoney=(c:number)=>(c/100).toFixed(2).replace('.',',');
  const durationText=(item:{by_periodization?:boolean;calendar_months?:number|null;duration_days:number})=>item.by_periodization?'Por periodização':item.calendar_months===1?'Mensal':item.calendar_months===3?'Trimestral':item.calendar_months===6?'Semestral':item.calendar_months===12?'Anual':`${item.duration_days} dias`;
  const day=(d:string|null)=>d?new Date(d.length===10?d+'T12:00:00Z':d).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}):'Não liberado';
  const localIso=(d:string|null)=>d?(d.length===10?d:new Date(d).toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'})):'';
  const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
  const openReceiving=(inv:any)=>{
    setReceiving(inv);
    setReceiveAmount(inv.amount_cents>0?formatInputMoney(inv.amount_cents):'0,00');
    setReceiveMethod(inv.method&&['pix','cash','transfer','payment_link','courtesy','trial'].includes(inv.method)?inv.method:'pix');
  };
  const openIssuing=(s:Subscription)=>{
    const pending=invoices.find(i=>i.subscription_id===s.id&&i.status==='pending');
    if(pending){openReceiving(pending);return;}
    setIssuing(s);
    setIssueAmount(s.price_cents>0?formatInputMoney(s.price_cents):'');
  };
  const invoiceAction=async(id:string,action:string,body:any={})=>{
    setBusy(true);setError('');setMessage('');
    try{await request(`invoices/${id}/${action}`,body);await load();setReceiving(null);setIssuing(null);setNewPeriod(null);setMessage(action==='issue'?'Cobrança gerada. O pagamento continua pendente.':action==='receive'?'Recebimento confirmado e acesso atualizado.':'Cobrança cancelada.');}
    catch(e:any){setError(e.message);}finally{setBusy(false);}
  };
  useEffect(()=>{if(receiving)document.getElementById('manual-receipt')?.scrollIntoView({behavior:'smooth',block:'start'});},[receiving]);
  useEffect(()=>{if(issuing)document.getElementById('issue-charge')?.scrollIntoView({behavior:'smooth',block:'center'});},[issuing]);
  const [error,setError]=useState(''); const [busy,setBusy]=useState(false);
  const request = async (path:string, body?:unknown) => {
    const response=await fetch(`/api/billing/${path}`,{headers:{Authorization:`Bearer ${user.token}`, 'Content-Type':'application/json'},method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,cache:'no-store'});
    const result=await response.json(); if(!response.ok) throw Error(result.error || 'Falha ao carregar'); return result;
  };
  const load=async()=>{const [overview,entries,charges,totals]=await Promise.all([request('overview'),request('entries'),request('invoices'),request('invoices/summary')]);setData(overview);setHistory(entries);setInvoices(charges);setSummary(totals);};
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
  const submit=async(event:React.FormEvent<HTMLFormElement>,path:string,transform:(f:FormData)=>unknown)=>{
    event.preventDefault(); const form=event.currentTarget;setBusy(true);setError('');
    try{const body=transform(new FormData(form)) as any;let dedupeKey:string|undefined;
      if(path.endsWith('/renew')){const key=path+JSON.stringify(body);dedupeKey=key;let id=requests.current.get(key);if(!id){id=crypto.randomUUID();requests.current.set(key,id);}body.requestId=id;}
      await request(path,body);if(dedupeKey)requests.current.delete(dedupeKey);await load();form.reset();}catch(e){setError((e as Error).message);}finally{setBusy(false);}
  };
  const manage=async(entity:string,id:string,action:string,body:any)=>{
    if(!window.confirm(action==='remove'?'Confirmar cancelamento/arquivamento? O histórico será preservado.':'Confirmar edição deste registro?'))return;
    setBusy(true);setError('');try{await request(`manage/${entity}/${id}/${action}`,body);await load();setEditingPlan(null);setDateEdit(null);}catch(e:any){setError(e.message);}finally{setBusy(false);}
  };
  const remove=(entity:string,id:string)=>{const reason=window.prompt('Motivo do cancelamento/arquivamento. Pagamentos cancelados não alteram o vencimento e não devolvem dinheiro automaticamente.');if(reason?.trim())void manage(entity,id,'remove',{reason});};
  const parsedReceiveCents=parseMoneyToCents(receiveAmount);
  return <main className="min-h-screen billing-page bg-slate-950 text-slate-100 p-4 sm:p-6 space-y-6"><Link to="/configuracoes" className="text-green-400">← Configurações</Link>
    <h1 className="text-3xl font-bold">{data?.admin?'Mensalidades e recebimentos':'Minha assinatura'}</h1>
    <p>Organize pacotes sem valor fixo obrigatório, combine o valor por atleta em cada cobrança e registre os recebimentos confirmados.</p>
    {message && <p role="status" className="billing-success">{message}</p>}
    {data?.admin && !data.enforcementEnabled && <p className="bg-amber-100 text-amber-950 p-4 rounded-xl">Fase de implantação: o bloqueio automático por vencimento e limite de atletas está desativado. As assinaturas registram as condições comerciais, sem interromper os acessos atuais.</p>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
    {!data && !error && <p>Carregando…</p>}
    {data?.admin && <>
    <section className="billing-summary" aria-label="Resumo financeiro">
      <div><span>Recebido no mês</span><strong>{money(Number(summary.received))}</strong></div>
      <div><span>A receber</span><strong>{money(Number(summary.pending))}</strong></div>
      <div><span>Cobranças vencidas</span><strong>{summary.overdue}</strong></div>
    </section>
    <section className="billing-toolbar"><div><h2 className="text-xl font-bold">Planos e liberação</h2><p>Cadastre o aluno no plano e defina o valor combinado para ele.</p></div><button className="billing-primary" onClick={()=>setShowSetup(!showSetup)}>{showSetup?'Fechar cadastro':'Cadastrar mensalidade'}</button></section>
    </>}
    {data?.admin && showSetup && <SimpleMembershipForm users={data.users} plans={data.plans} subscriptions={data.subscriptions} busy={busy} onSave={saveSimpleMembership} onCancel={()=>setShowSetup(false)}/>}
    {data?.admin && <details id="pacotes" open={location.hash==='#planos'||creatingPlan||Boolean(editingPlan)} className="bg-slate-800 p-5 rounded-xl space-y-4 scroll-mt-4"><summary className="font-bold cursor-pointer">Pacotes cadastrados · {data.plans.length}</summary>
      <div className="billing-toolbar"><p className="text-sm">Você pode manter os pacotes sem valor fixo e definir o valor combinado individualmente para cada atleta.</p><button type="button" className="billing-secondary" onClick={()=>setCreatingPlan(!creatingPlan)}>{creatingPlan?'Fechar novo pacote':'+ Novo pacote (sem valor fixo)'}</button></div>
      {creatingPlan && <form className="border border-slate-600 rounded-xl p-4 space-y-3" onSubmit={createPlan}>
        <h3 className="text-lg font-bold">Novo pacote cadastrado</h3>
        <label className="block">Nome do pacote<input name="name" required maxLength={100} placeholder="Ex.: Treinamento Personalizado" className="billing-field w-full"/></label>
        <label className="block">Público<select name="audience" defaultValue="athlete" className="billing-field w-full"><option value="athlete">Aluno</option><option value="coach">Treinador</option></select></label>
        <label className="block">Duração padrão<select value={newPlanPeriod} onChange={e=>setNewPlanPeriod(e.target.value as any)} className="billing-field w-full"><option value="monthly">Mensal</option><option value="quarterly">Trimestral</option><option value="half_year">Semestral</option><option value="yearly">Anual</option><option value="periodization">Por periodização</option><option value="custom">Dias personalizados</option></select></label>
        {newPlanPeriod==='custom'&&<label className="block">Duração em dias<input name="days" type="number" min="1" max="366" required defaultValue={30} className="billing-field w-full"/></label>}
        <label className="block">Valor fixo (R$) — opcional<input name="price" type="text" inputMode="decimal" defaultValue="" placeholder="Deixe vazio para combinar o valor por atleta" className="billing-field w-full"/></label>
        <p className="text-sm">Deixe em branco para não prender o plano a um valor fixo.</p>
        <label className="block">Tolerância em dias<input name="grace" type="number" min="0" max="30" required defaultValue={3} className="billing-field w-full"/></label>
        <label className="block">Limite de atletas (opcional para treinador)<input name="limit" type="number" min="1" className="billing-field w-full"/></label>
        <label className="block">Entregas<textarea name="deliveries" maxLength={5000} rows={3} className="billing-field w-full"/></label>
        <label className="block">Recursos<textarea name="resources" maxLength={5000} rows={3} className="billing-field w-full"/></label>
        <div className="billing-actions"><button disabled={busy} className="billing-primary">Salvar pacote</button><button type="button" disabled={busy} className="billing-secondary" onClick={()=>setCreatingPlan(false)}>Cancelar</button></div>
      </form>}
      {data.plans.map(p=><div key={p.id} className="border border-slate-500 rounded-lg p-4 space-y-2"><p><strong>{p.name}{p.archived?' (Arquivado)':''}</strong> · {p.audience==='coach'?'Treinador':'Aluno'} · {p.price_cents>0?money(p.price_cents):'Sem valor fixo (valor combinado por atleta)'} · {durationText(p)} · {p.athlete_limit ? `${p.athlete_limit} atletas` : 'Sem limite de atletas'}</p><p className="whitespace-pre-wrap"><strong>Entregas: </strong>{p.deliveries || 'Não informadas'}</p><p className="whitespace-pre-wrap"><strong>Recursos: </strong>{p.resources || 'Não informados'}</p>{!p.archived&&<div className="flex gap-4"><button disabled={busy} onClick={()=>setEditingPlan(p)} className="text-green-300 font-bold">Editar</button><button disabled={busy} onClick={()=>remove('plans',p.id)} className="text-red-300 font-bold">Excluir / arquivar</button></div>}</div>)}{!data.plans.length && <p>Crie o primeiro pacote acima. Para a mentoria, use um nome como “Mentoria + Aplicativo”.</p>}</details>}
    {data?.admin && editingPlan && <form key={editingPlan.id} className="bg-slate-800 p-5 rounded-xl space-y-3" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);const rawPrice=String(f.get('price')||'').trim();const parsedPrice=rawPrice===''?0:parseMoneyToCents(rawPrice);if(parsedPrice===null){setError('Informe um valor válido ou deixe em branco para plano sem valor fixo.');return;}void manage('plans',editingPlan.id,'edit',{name:f.get('name'),audience:f.get('audience'),priceCents:parsedPrice,durationDays:Number(f.get('days')),graceDays:Number(f.get('grace')),athleteLimit:f.get('limit')?Number(f.get('limit')):null,deliveries:f.get('deliveries'),resources:f.get('resources'),reason:f.get('reason')});}}><h2 className="text-xl font-bold">Editar {editingPlan.name}</h2><label className="block">Nome<input name="name" type="text" defaultValue={editingPlan.name} className="billing-field w-full"/></label><label className="block">Valor fixo R$ — opcional (deixe vazio para sem valor fixo)<input name="price" type="text" inputMode="decimal" defaultValue={editingPlan.price_cents>0?formatInputMoney(editingPlan.price_cents):''} placeholder="Sem valor fixo (combinado por atleta)" className="billing-field w-full"/></label>{[['days','Duração em dias',editingPlan.duration_days,'number'],['grace','Tolerância em dias',editingPlan.grace_days,'number'],['limit','Limite de atletas',editingPlan.athlete_limit??'','number']].map(([name,label,value,type])=><label key={String(name)} className="block">{label}<input name={String(name)} type={String(type)} step="1" defaultValue={value} className="billing-field w-full"/></label>)}<label className="block">Público<select name="audience" defaultValue={editingPlan.audience} className="billing-field w-full"><option value="athlete">Aluno</option><option value="coach">Treinador</option></select></label><label className="block">Entregas<textarea name="deliveries" defaultValue={editingPlan.deliveries} maxLength={5000} rows={4} className="billing-field w-full"/></label><label className="block">Recursos<textarea name="resources" defaultValue={editingPlan.resources} maxLength={5000} rows={4} className="billing-field w-full"/></label><input name="reason" required maxLength={500} placeholder="Motivo da edição" className="billing-field w-full"/><p>Se o valor ficar em branco, o pacote permanece sem valor fixo e você informa o valor combinado com cada atleta. Recebimentos e vencimentos anteriores são preservados.</p><button disabled={busy} className="bg-green-600 px-5 py-3 rounded-lg">Confirmar edição</button><button type="button" onClick={()=>setEditingPlan(null)} className="ml-4">Cancelar</button></form>}
    {dateEdit && <form id="date-editor" key={dateEdit.entity+dateEdit.action+dateEdit.id} className="bg-slate-800 p-5 rounded-xl space-y-3" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);if(dateEdit.action==='edit'){void manage('subscriptions',dateEdit.id,'edit',{validUntil:f.get('date'),reason:f.get('reason')});}else{void manage(dateEdit.entity,dateEdit.id,'date',{date:f.get('date'),reason:f.get('reason')});}}}><h2 className="text-xl font-bold">{dateEdit.label}</h2><label className="block">{dateEdit.action==='edit'?'Novo vencimento (DD/MM/AAAA)':'Data correta (DD/MM/AAAA)'}<BrazilianDateInput name="date" required defaultValue={dateEdit.date} className="billing-field w-full"/></label><label className="block">Motivo da correção<input name="reason" required maxLength={500} className="billing-field w-full"/></label><p>{dateEdit.action==='edit'?'A correção ajusta diretamente a data de vencimento do acesso.':'A correção desta data mantém o vencimento atual. Use “Editar vencimento” para ajustar o prazo de acesso.'}</p><button disabled={busy} className="bg-green-600 px-5 py-3 rounded-lg">Salvar data</button><button type="button" onClick={()=>setDateEdit(null)} className="ml-4">Cancelar</button></form>}
    <h2 id="cobrancas" className="text-xl font-bold scroll-mt-4">Mensalidades cadastradas</h2>
    <label className="block">Buscar aluno ou treinador<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Nome" className="billing-field w-full"/></label>
    <p>Consulte os vencimentos e informe ou ajuste o valor combinado antes de gerar a cobrança ou confirmar o recebimento.</p>
    {data?.subscriptions.length===0 && <p>Nenhuma assinatura cadastrada.</p>}
    <label>Filtrar <select value={filter} onChange={e=>setFilter(e.target.value)} className="billing-field w-full"><option value="all">Todos</option>{Object.entries(labels).map(([key,value])=><option key={key} value={key}>{value}</option>)}</select></label>
    {data?.subscriptions.filter(s=>(filter==='all'||s.status===filter)&&s.username.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))).map(s=>{const pendingInvoice=invoices.find(i=>i.subscription_id===s.id&&i.status==='pending');return <section key={s.id} className="bg-slate-800 p-4 rounded space-y-3"><div className="billing-member-heading"><div><h3 className="text-xl font-bold">{s.username} · {s.audience==='coach'?'Treinador':'Aluno'}</h3><p>{s.price_cents>0?money(s.price_cents):'Valor combinado por cobrança'} · {s.plan_name} · {durationText(s)}</p><p>{labels[s.status]||s.status} · Liberado até {day(s.valid_until)}{s.registered_on?` · Registro: ${day(s.registered_on)}`:''}</p>{pendingInvoice&&<p>Cobrança pendente: {day(pendingInvoice.period_start)} a {day(pendingInvoice.period_end)} · {money(pendingInvoice.amount_cents)}</p>}</div></div>
      {data.admin && <div className="billing-actions">{pendingInvoice&&<button disabled={busy} className="billing-primary" onClick={()=>openReceiving(pendingInvoice)}>Registrar recebimento</button>}<button disabled={busy} className="billing-secondary" onClick={()=>setExpanded(expanded===s.id?null:s.id)}>Editar / Liberar</button><button disabled={busy} className="billing-secondary" onClick={()=>setNewPeriod(s)}>Novo período</button>{!pendingInvoice&&<button disabled={busy} className="billing-secondary" onClick={()=>openIssuing(s)}>Gerar próxima cobrança</button>}</div>}
      {expanded===s.id && <div className="billing-expanded"><p>A próxima cobrança usa a duração do plano e permite informar o valor combinado com este atleta. Para liberar manualmente sem cobrança prévia, registre o pagamento ou uma cortesia abaixo.</p>
      {data.admin && <div className="flex flex-wrap gap-4"><button disabled={busy} className="text-green-300 font-bold" onClick={()=>setDateEdit({entity:"subscriptions",action:"date",id:s.id,date:localIso(s.registered_on),label:"Editar data do registro da assinatura"})}>Editar data do registro</button><button disabled={busy} className="text-green-300 font-bold" onClick={()=>setDateEdit({entity:"subscriptions",action:"edit",id:s.id,date:localIso(s.valid_until),label:"Editar vencimento da assinatura"})}>Editar vencimento</button><button disabled={busy} className="text-red-300 font-bold" onClick={()=>remove('subscriptions',s.id)}>Cancelar assinatura</button></div>}
      {pendingInvoice&&<p className="text-sm text-amber-200">Há uma cobrança pendente de {money(pendingInvoice.amount_cents)}. Para receber com outro valor combinado, use “Registrar recebimento”.</p>}
      {data.admin && <form className="flex flex-wrap gap-3" onSubmit={e=>{
        e.preventDefault();
        const f=new FormData(e.currentTarget);
        const amountCents=parseMoneyToCents(String(f.get('amount')||''));
        if(amountCents===null){setError('Informe um valor válido combinado com o atleta (ex.: 350,00 ou 0,00 para cortesia).');return;}
        const body:any={amountCents,method:f.get('method'),paidOn:f.get('paidOn'),reason:f.get('reason')};
        const path=`subscriptions/${s.id}/renew`;
        const key=path+JSON.stringify(body);
        let reqId=requests.current.get(key);
        if(!reqId){reqId=crypto.randomUUID();requests.current.set(key,reqId);}
        body.requestId=reqId;
        const form=e.currentTarget;
        setBusy(true);setError('');
        void request(path,body).then(async()=>{requests.current.delete(key);await load();form.reset();}).catch(err=>setError((err as Error).message)).finally(()=>setBusy(false));
      }}>
        <label>Valor combinado R$ <input required name="amount" type="text" inputMode="decimal" placeholder="Ex.: 350,00" defaultValue={pendingInvoice?formatInputMoney(pendingInvoice.amount_cents):s.price_cents>0?formatInputMoney(s.price_cents):''} className="billing-field w-full sm:w-36" /></label>
        <label>Forma <select name="method" className="billing-field w-full"><option value="pix">Pix</option><option value="cash">Dinheiro</option><option value="transfer">Transferência</option><option value="payment_link">Link de pagamento</option><option value="courtesy">Cortesia (R$ 0)</option><option value="trial">Teste (R$ 0)</option></select></label>
        <label className="w-full sm:w-48">Data do pagamento <BrazilianDateInput required name="paidOn" defaultValue={today()} max={today()} className="billing-field w-full" /></label>
        <label>Referência ou motivo <input required name="reason" maxLength={500} className="billing-field w-full" /></label><button disabled={busy} className="bg-green-600 text-white font-semibold rounded-lg px-5 py-3 min-h-12 disabled:opacity-50">Registrar e renovar</button>
      </form>}
      {data.admin && <form className="space-y-3" onSubmit={e=>submit(e,`subscriptions/${s.id}/plan`,f=>({planId:f.get('planId'),reason:f.get('reason')}))}><h3 className="font-bold">Trocar pacote</h3><select required name="planId" className="billing-field w-full"><option value="">Selecione o novo plano</option>{data.plans.filter(p=>!p.archived).map(p=><option key={p.id} value={p.id}>{p.name} — {p.audience==='coach'?'Treinador':'Aluno'} · {p.price_cents>0?money(p.price_cents):'Sem valor fixo'}</option>)}</select><input required name="reason" maxLength={500} placeholder="Motivo da troca" className="billing-field w-full"/><p className="text-sm">A troca mantém o vencimento atual. O plano deve corresponder ao perfil da conta e comportar seus atletas.</p><button disabled={busy} className="bg-green-600 text-white px-5 py-3 rounded-lg font-semibold">Alterar pacote</button></form>}
      {data.admin && <form className="flex flex-wrap items-end gap-3" onSubmit={e=>submit(e,`subscriptions/${s.id}/action`,f=>({action:f.get('action'),reason:f.get('reason')}))}><select name="action" className="billing-field w-full"><option value="suspend">Suspender</option><option value="resume">Reativar</option><option value="cancel-renewal">Cancelar renovação</option></select><input required name="reason" placeholder="Motivo" className="billing-field w-full"/><button disabled={busy} className="bg-green-600 text-white font-semibold rounded-lg px-5 py-3 min-h-12 disabled:opacity-50">Aplicar</button></form>}
      </div>}
    </section>;})}
    {data?.admin && issuing && <form id="issue-charge" key={issuing.id} className="bg-slate-800 p-5 rounded-xl space-y-4" onSubmit={e=>{
      e.preventDefault();
      const amountCents=parseMoneyToCents(issueAmount);
      if(amountCents===null){setError('Informe um valor válido combinado com este atleta (ex.: 350,00 ou 0,00).');return;}
      void invoiceAction(issuing.id,'issue',{amountCents});
    }}>
      <h2 className="text-xl font-bold">Gerar próxima cobrança</h2>
      <p>{issuing.username} · {issuing.plan_name} · {durationText(issuing)}</p>
      {issuing.by_periodization ? <>
        <p className="text-sm text-amber-200">Este plano é por periodização. Use “Novo período” para definir as datas exatas e o valor combinado.</p>
        <div className="billing-actions"><button type="button" className="billing-primary" onClick={()=>{setNewPeriod(issuing);setIssuing(null);}}>Abrir Novo período</button><button type="button" className="billing-secondary" onClick={()=>setIssuing(null)}>Cancelar</button></div>
      </> : <>
        <label className="block">Valor combinado para esta cobrança (R$)<input required inputMode="decimal" value={issueAmount} onChange={e=>setIssueAmount(e.target.value)} placeholder="Ex.: 350,00 (ou 0,00 para cortesia)" className="billing-field w-full"/></label>
        <div className="billing-actions"><button disabled={busy} className="billing-primary">Gerar cobrança</button><button type="button" disabled={busy} className="billing-secondary" onClick={()=>setIssuing(null)}>Cancelar</button></div>
      </>}
    </form>}
    <section className="billing-invoices bg-slate-800 p-5 rounded-xl space-y-4">
      <h2 className="text-xl font-bold">Cobranças e recebimentos</h2>
      <label>Situação<select className="billing-field w-full" value={invoiceFilter} onChange={e=>setInvoiceFilter(e.target.value)}><option value="all">Todas</option><option value="pending">Pendentes / vencidas</option><option value="paid">Pagas</option><option value="cancelled">Canceladas</option></select></label>
      {invoices.filter(i=>(invoiceFilter==='all'||i.status===invoiceFilter)&&i.username.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))).map(i=><article key={i.id} className="billing-invoice"><div className="billing-toolbar"><h3 className="text-xl font-bold">{i.username}</h3><strong className="text-xl">{money(i.amount_cents)}</strong></div><p>{i.plan_name} · {day(i.period_start)} a {day(i.period_end)}</p><p>Vencimento: {day(i.due_on)} · {i.status==='paid'?'Pago em '+day(i.paid_on):i.status==='cancelled'?'Cancelada':i.due_on<today()?'Vencida':'Pendente'}</p>{data?.admin&&i.status==='pending'&&<div className="billing-actions"><button className="billing-primary" disabled={busy} onClick={()=>openReceiving(i)}>Registrar recebimento</button><button className="billing-secondary" disabled={busy} onClick={()=>{const note=window.prompt('Motivo do cancelamento');if(note?.trim())void invoiceAction(i.id,'cancel',{note});}}>Cancelar cobrança</button></div>}</article>)}
      {!invoices.some(i=>(invoiceFilter==='all'||i.status===invoiceFilter)&&i.username.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR')))&&<p>Nenhuma cobrança nesta seleção.</p>}
    </section>
    {data?.admin&&newPeriod&&<SimpleMembershipForm key={newPeriod.id} initial={newPeriod} users={data.users} plans={data.plans} subscriptions={data.subscriptions} busy={busy} onSave={saveSimpleMembership} onCancel={()=>setNewPeriod(null)}/>}
    {receiving&&<form id="manual-receipt" key={receiving.id} className="bg-slate-800 p-5 rounded-xl space-y-4" onSubmit={e=>{
      e.preventDefault();
      if(parsedReceiveCents===null){setError('Informe o valor combinado recebido (ex.: 350,00 ou 0,00 para cortesia/teste).');return;}
      const f=new FormData(e.currentTarget);
      void invoiceAction(receiving.id,'receive',{paidOn:f.get('paidOn'),method:receiveMethod,note:f.get('note'),confirmed:f.get('confirmed')==='on',amountCents:parsedReceiveCents});
    }}><h2 className="text-xl font-bold">Registrar recebimento</h2><p>{receiving.username} · {receiving.plan_name} · {day(receiving.period_start)} a {day(receiving.period_end)}</p><label className="block">Valor combinado / recebido (R$)<input required inputMode="decimal" value={receiveAmount} onChange={e=>setReceiveAmount(e.target.value)} placeholder="Ex.: 350,00" className="billing-field w-full"/></label><label className="block">Forma de pagamento<select name="method" value={receiveMethod} onChange={e=>setReceiveMethod(e.target.value)} className="billing-field w-full"><option value="pix">Pix</option><option value="cash">Dinheiro</option><option value="transfer">Transferência</option><option value="payment_link">Link de pagamento (já recebido)</option>{parsedReceiveCents===0&&<><option value="courtesy">Cortesia</option><option value="trial">Teste</option></>}</select></label><label className="block">Data do recebimento<BrazilianDateInput required name="paidOn" defaultValue={today()} max={today()} className="billing-field w-full"/></label><label className="block">Observação<input name="note" maxLength={500} className="billing-field w-full"/></label><label className="flex gap-3"><input required type="checkbox" name="confirmed"/>Confirmo o recebimento integral de {parsedReceiveCents!==null?money(parsedReceiveCents):'valor informado'}.</label><div className="billing-actions"><button disabled={busy} className="billing-primary">Confirmar recebimento</button><button disabled={busy} type="button" className="billing-secondary" onClick={()=>setReceiving(null)}>Cancelar</button></div></form>}
    <section id="pagamentos" className="scroll-mt-4"><h2 className="font-bold">Histórico de recebimentos e liberações</h2>{history.map(e=><div key={e.id} className="border-b border-slate-600 py-3"><p>{e.voided_at?'CANCELADO · ':''}{e.username} · {e.kind==='grant'?'Cortesia / teste':'Pagamento'} · {(e.amount_cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})} · {e.effective_on ? e.effective_on.slice(0,10).split('-').reverse().join('/') : new Date(e.created_at).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'})} · {e.method} · {e.reason}</p>{data?.admin&&!e.voided_at&&!String(e.request_id||'').startsWith('invoice-')&&<div className="flex flex-wrap gap-4 mt-2"><button disabled={busy} className="text-green-300 font-bold" onClick={()=>setDateEdit({entity:"entries",action:"date",id:e.id,date:localIso(e.effective_on),label:e.kind==='grant'?"Editar data da liberação":"Editar data do pagamento"})}>Editar data</button><button disabled={busy} className="text-green-300 font-bold" onClick={()=>{const amount=window.prompt('Valor correto em R$',String(e.amount_cents/100));if(amount===null)return;const method=window.prompt('Forma: pix, cash, transfer, payment_link, courtesy, trial',e.method);if(!method)return;const reason=window.prompt('Motivo da correção');if(reason)void manage('entries',e.id,'edit',{amountCents:Math.round(Number(amount.replace(',', '.'))*100),method,reason});}}>Editar lançamento</button><button disabled={busy} className="text-red-300 font-bold" onClick={()=>remove('entries',e.id)}>Excluir / cancelar lançamento</button></div>}</div>)}</section>
  </main>;
}
