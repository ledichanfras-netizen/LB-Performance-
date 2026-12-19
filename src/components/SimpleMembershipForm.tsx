import React,{useState} from 'react';
import BrazilianDateInput from './BrazilianDateInput';
import {billingDurations,BillingDuration,shiftBillingDate,parseMoneyToCents,suggestDueDate,validBillingDate} from '../utils/billingPeriod';
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
const localDate=(value:string)=>new Date(value).toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
const formatMoney=(cents:number)=>(cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export default function SimpleMembershipForm({users,plans,subscriptions,initial,onSave,onCancel,busy,inModal}:{users:any[];plans:any[];subscriptions:any[];initial?:any;onSave:(body:any)=>Promise<boolean>;onCancel:()=>void;busy:boolean;inModal?:boolean}){
 const defaultStart=(id:string)=>{const selected=users.find(u=>u.id===id);const sub=subscriptions.find(s=>selected?.athlete_id?s.athlete_id===selected.athlete_id:s.user_id===(selected?.user_id||id))||(initial&&(!id||id===(initial.athlete_id?'athlete:'+initial.athlete_id:'user:'+initial.user_id))?initial:undefined);if(sub?.valid_until)return shiftBillingDate(localDate(sub.valid_until),1);if(sub?.registered_on)return sub.registered_on.slice(0,10);return today();};
 const initialDuration=(p:any):BillingDuration=>p?.by_periodization?'periodization':({1:'monthly',3:'quarterly',6:'half_year',12:'yearly'} as any)[p?.calendar_months]||({90:'quarterly',180:'half_year',365:'yearly',366:'yearly'} as any)[p?.duration_days]||'monthly';
 const initStart=defaultStart(initial?(initial.athlete_id?'athlete:'+initial.athlete_id:'user:'+initial.user_id):'');
 const initDur=initialDuration(initial);
 const [search,setSearch]=useState(''),[userId,setUserId]=useState(initial?(initial.athlete_id?'athlete:'+initial.athlete_id:'user:'+initial.user_id):''),[template,setTemplate]=useState(initial?.plan_id||'');
 const [name,setName]=useState(initial?.plan_name||'Acompanhamento LB Performance'),[duration,setDuration]=useState<BillingDuration>(initDur);
 const [amount,setAmount]=useState(initial&&initial.price_cents>0?(initial.price_cents/100).toFixed(2).replace('.',','):'');
 const [amountTouched,setAmountTouched]=useState(false);
 const [flexiblePlan,setFlexiblePlan]=useState(()=>!initial||initial.price_cents===0);
 const [start,setStart]=useState(initStart),[end,setEnd]=useState(()=>suggestDueDate(initStart,initDur)),[endTouched,setEndTouched]=useState(false);
 const [grace,setGrace]=useState(String(initial?.grace_days||0)),[courtesy,setCourtesy]=useState(initial?.complimentary_until||''),[required,setRequired]=useState(initial?.payment_required===true);
 const [received,setReceived]=useState(false),[method,setMethod]=useState('pix'),[paidOn,setPaidOn]=useState(today()),[error,setError]=useState('');
 const [requestId,setRequestId]=useState(()=>crypto.randomUUID());
 const updateStart=(nextStart:string)=>{setStart(nextStart);if(!endTouched)setEnd(suggestDueDate(nextStart,duration));};
 const updateDuration=(nextDur:BillingDuration)=>{setDuration(nextDur);setEndTouched(false);setEnd(suggestDueDate(start,nextDur));};
 let periodDays=0,previewError='';
 if(!validBillingDate(start)){previewError='Informe uma data de início válida.';}
 else if(!validBillingDate(end)||end<start){previewError='Informe a data de vencimento do plano (igual ou posterior ao início).';}
 else{
  periodDays=Math.round((Date.parse(end+'T12:00:00Z')-Date.parse(start+'T12:00:00Z'))/86400000)+1;
  if(periodDays>366)previewError='O período deve ter até 366 dias.';
 }
 const previewValid=!previewError&&periodDays>0;
 const parsedAmountCents=parseMoneyToCents(amount);
 const cents=()=>{if(parsedAmountCents===null)throw Error('Informe o valor combinado com este atleta (ex.: 450,00 ou 0,00 para cortesia/teste).');return parsedAmountCents;};
 const choosePlan=(id:string)=>{
  setTemplate(id);
  if(!id){setFlexiblePlan(true);return;}
  const p=plans.find(p=>p.id===id);
  if(p){
   const nextDur=initialDuration(p);
   setName(p.name);
   setDuration(nextDur);
   if(!endTouched)setEnd(suggestDueDate(start,nextDur));
   setGrace(String(p.grace_days||0));
   setFlexiblePlan(p.price_cents===0);
   if(p.price_cents>0){setAmount((p.price_cents/100).toFixed(2).replace('.',','));setAmountTouched(false);}
   else if(!amountTouched){setAmount('');}
  }
 };
 return <form id="simple-membership" className={inModal?'space-y-4':'lb-cfg-card'} onSubmit={async e=>{e.preventDefault();if(busy)return;setError('');try{const ok=await onSave({requestId,athleteId:users.find(u=>u.id===userId)?.athlete_id||undefined,userId:users.find(u=>u.id===userId)?.athlete_id?undefined:(users.find(u=>u.id===userId)?.user_id||userId.replace(/^user:/,'')),planId:template||undefined,name,duration,startOn:start,endOn:end,amountCents:cents(),flexiblePrice:flexiblePlan,graceDays:Number(grace),complimentaryUntil:courtesy||null,paymentRequired:required,received,paidOn:received?paidOn:undefined,method:received?method:undefined,confirmed:received});if(ok)setRequestId(crypto.randomUUID());}catch(e:any){setError(e.message);}}}>
  {!inModal&&<h2 className="lb-cfg-card-title">{initial?'Novo período':'Novo plano'}</h2>}
  <label className="lb-cfg-label">Buscar aluno<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Digite o nome" className="lb-cfg-field"/></label>
  <label className="lb-cfg-label">Aluno ou treinador<select required value={userId} disabled={!!initial} onChange={e=>{const nextStart=defaultStart(e.target.value);setUserId(e.target.value);setStart(nextStart);setEndTouched(false);setEnd(suggestDueDate(nextStart,duration));setTemplate('');}} className="lb-cfg-field"><option value="">Selecione</option>{users.filter(u=>u.id===userId||u.username.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))).map(u=><option key={u.id} value={u.id}>{u.username}{u.role==='coach'?' · Treinador':''}</option>)}</select></label>
  <p className="lb-cfg-hint">Você pode cadastrar o plano mesmo que o aluno ainda não tenha acesso ao aplicativo.</p>
  <label className="lb-cfg-label">Plano<select value={template} onChange={e=>choosePlan(e.target.value)} className="lb-cfg-field"><option value="">Personalizado (sem valor fixo)</option>{plans.filter(p=>!p.archived&&p.audience===(users.find(u=>u.id===userId)?.role||'athlete')).map(p=><option key={p.id} value={p.id}>{p.name} · {p.price_cents>0?formatMoney(p.price_cents):'Sem valor fixo'}</option>)}</select></label>
  <label className="lb-cfg-label">Nome do plano<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)} className="lb-cfg-field"/></label>
  <label className="lb-cfg-label">Duração do plano<select value={duration} onChange={e=>updateDuration(e.target.value as BillingDuration)} className="lb-cfg-field">{Object.entries(billingDurations).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
  <div className="grid sm:grid-cols-2 gap-4">
   <div className="lb-cfg-label">Início dos treinos / plano<BrazilianDateInput required value={start} onChange={updateStart} className="lb-cfg-field"/></div>
   <div className="lb-cfg-label">Vencimento do plano<BrazilianDateInput required min={start} value={end} onChange={v=>{setEnd(v);setEndTouched(true);}} className="lb-cfg-field"/></div>
  </div>
  {previewValid?<p className="lb-cfg-banner is-ok tabular-nums">Início em {start.split('-').reverse().join('/')} · Vencimento em {end.split('-').reverse().join('/')} ({periodDays} dias)</p>:<p role="status" className="lb-cfg-banner is-warn">{previewError}</p>}
  <label className="lb-cfg-label">Valor combinado com o atleta (R$)<input required inputMode="decimal" value={amount} onChange={e=>{setAmount(e.target.value);setAmountTouched(true);}} placeholder="Ex.: 450,00 (ou 0,00 para cortesia)" className="lb-cfg-field"/></label>
  <label className="flex gap-3 items-start text-sm cursor-pointer"><input type="checkbox" className="mt-1" checked={flexiblePlan} onChange={e=>setFlexiblePlan(e.target.checked)}/><span>Manter assinatura sem valor fixo (definir ou ajustar o valor a cada nova cobrança)</span></label>
  <details className="lb-cfg-item"><summary className="cursor-pointer font-bold text-sm">Liberação e tolerância (opcional)</summary><div className="space-y-4 pt-3 mt-3 lb-cfg-divider"><label className="lb-cfg-label">Tolerância após período pago (dias)<input type="number" min="0" max="30" required value={grace} onChange={e=>setGrace(e.target.value)} className="lb-cfg-field"/></label><div className="lb-cfg-label">Liberação de cortesia até<BrazilianDateInput value={courtesy} onChange={setCourtesy} className="lb-cfg-field"/></div><label className="flex gap-3 items-center text-sm cursor-pointer"><input type="checkbox" checked={required} onChange={e=>setRequired(e.target.checked)}/><span>Exigir período pago para acessar o aplicativo</span></label></div></details>
  <label className="flex gap-3 items-center font-bold text-sm cursor-pointer"><input type="checkbox" checked={received} onChange={e=>setReceived(e.target.checked)}/><span>Já recebi este pagamento</span></label>
  {received&&<div className="lb-cfg-item space-y-4"><div className="lb-cfg-label">Data em que recebeu o pagamento<BrazilianDateInput required max={today()} value={paidOn} onChange={setPaidOn} className="lb-cfg-field"/></div><p className="lb-cfg-hint">Pode ser diferente da data de início dos treinos e do vencimento do plano.</p><label className="lb-cfg-label">Forma de pagamento<select value={method} onChange={e=>setMethod(e.target.value)} className="lb-cfg-field"><option value="pix">Pix</option><option value="cash">Dinheiro</option><option value="transfer">Transferência</option><option value="payment_link">Link de pagamento (já recebido)</option>{parsedAmountCents===0&&<><option value="courtesy">Cortesia</option><option value="trial">Teste</option></>}</select></label><label className="flex gap-3 items-start text-sm cursor-pointer"><input required type="checkbox" className="mt-1"/><span>Confirmo que recebi o valor integral informado{parsedAmountCents!==null?` (${formatMoney(parsedAmountCents)})`:''}.</span></label></div>}
  {error&&<p role="alert" className="lb-cfg-banner is-err">{error}</p>}
  <div className="flex flex-wrap gap-2.5 pt-2"><button disabled={busy||!previewValid} className="lb-cfg-btn is-primary is-mobile-grow">{busy?'Salvando…':received?'Salvar e registrar pagamento':'Salvar plano'}</button><button type="button" disabled={busy} className="lb-cfg-btn is-secondary" onClick={onCancel}>Cancelar</button></div>
 </form>;
}
