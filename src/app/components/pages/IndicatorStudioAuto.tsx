import { ChangeEvent, PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  BarChart3, Check, ChevronLeft, ChevronRight, Copy, FileImage, Grip, ImagePlus, LayoutDashboard,
  Loader2, Maximize2, MonitorPlay, Plus, Presentation, RefreshCcw, Save,
  Send, Settings2, Sparkles, Trash2, Type, UploadCloud,
} from 'lucide-react';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { supabase } from '../../lib/supabase';
import { buildSmartPresentationBlocks } from '../../lib/indicatorPresentationLayout';
import { getPlatformTheme, platformStageBackground } from '../../lib/platformTheme';

type Platform={id:string;name:string;responsible_id:string;responsible_name:string;display_order:number;upload_deadline:string};
type Metric={id:string;platform_id:string;name:string;unit:string;source_section:string|null;target_value:number|null;display_order:number};
type Measurement={indicator_id:string;reference_date:string;value:number};
type Submission={id:string;platform_id:string;reference_date:string;status:string;is_late:boolean;upload_completed_at:string|null;sent_at:string|null;confirmed_at:string|null};
type SubmissionImage={id:string;submission_id:string;image_url:string;storage_path:string|null;original_name:string|null;display_order:number};
type Extracted={indicator_id:string;name:string;section:string|null;unit:string;found:boolean;value:number|null;confidence:number;raw_text:string};
type Report={id:string;platform_id:string;reference_date:string;title:string;status:string};
type Block={id:string;report_id:string;block_type:string;title:string|null;content:any;x:number;y:number;width:number;height:number;z_index:number;style:any};
type Gesture={id:string;mode:'drag'|'resize';startX:number;startY:number;x:number;y:number;width:number;height:number}|null;

const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
const accents=['emerald','cyan','violet','amber','rose','blue'];

function formatValue(value:number|null|undefined,unit:string){
  if(value===null||value===undefined)return '—';
  if(unit==='%')return `${Number(value).toLocaleString('pt-BR')}%`;
  if(unit==='R$')return Number(value).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  if(unit==='nota')return Number(value).toLocaleString('pt-BR',{maximumFractionDigits:2});
  return Number(value).toLocaleString('pt-BR');
}

function accentClasses(accent:string){
  const map:Record<string,string>={
    emerald:'from-emerald-400/20 via-emerald-400/[.07] to-transparent border-teal-200',
    cyan:'from-cyan-400/20 via-cyan-400/[.07] to-transparent border-cyan-300/20',
    violet:'from-violet-400/20 via-violet-400/[.07] to-transparent border-violet-300/20',
    amber:'from-amber-400/20 via-amber-400/[.07] to-transparent border-amber-300/20',
    rose:'from-rose-400/20 via-rose-400/[.07] to-transparent border-rose-200',
    blue:'from-blue-400/20 via-blue-400/[.07] to-transparent border-blue-300/20',
  };
  return map[accent]||map.emerald;
}

// Um único ambiente: anexar prints, conferir a extração do Gemini, montar a
// apresentação (arrastar/redimensionar blocos) e enviar — tudo nesta mesma
// tela, sem trocar de rota no meio do fluxo.
export function IndicatorStudioAuto(){
  const navigate=useNavigate();
  const [params,setParams]=useSearchParams();
  const [platforms,setPlatforms]=useState<Platform[]>([]);
  const [metrics,setMetrics]=useState<Metric[]>([]);
  const [measurements,setMeasurements]=useState<Measurement[]>([]);
  const [submission,setSubmission]=useState<Submission|null>(null);
  const [images,setImages]=useState<SubmissionImage[]>([]);
  const [extracted,setExtracted]=useState<Extracted[]>([]);
  const [reviewValues,setReviewValues]=useState<Record<string,string>>({});
  const [warnings,setWarnings]=useState<string[]>([]);
  const [uploading,setUploading]=useState(false);
  const [extracting,setExtracting]=useState(false);
  const [confirming,setConfirming]=useState(false);
  const [sending,setSending]=useState(false);

  const [report,setReport]=useState<Report|null>(null);
  const [blocks,setBlocks]=useState<Block[]>([]);
  const [selectedId,setSelectedId]=useState('');
  const [page,setPage]=useState(1);
  const [savingBlock,setSavingBlock]=useState(false);
  const [gesture,setGesture]=useState<Gesture>(null);
  const canvasRef=useRef<HTMLDivElement|null>(null);

  const date=params.get('date')||today();
  const platformId=params.get('platform')||'';
  const platform=platforms.find(p=>p.id===platformId);
  const platformMetrics=useMemo(()=>metrics.filter(m=>m.platform_id===platformId).sort((a,b)=>a.display_order-b.display_order),[metrics,platformId]);
  const wasSent=submission?.status==='sent'&&!!submission.sent_at;
  const theme=useMemo(()=>getPlatformTheme(platform?.name),[platform?.name]);
  const selected=blocks.find(b=>b.id===selectedId)||null;
  const pages=Math.max(1,...blocks.map(b=>Number(b.style?.page||1)));
  const visibleBlocks=blocks.filter(b=>Number(b.style?.page||1)===page).sort((a,b)=>a.z_index-b.z_index);

  useEffect(()=>{void bootstrap()},[]);
  useEffect(()=>{if(platformId)void loadDay(platformId)},[platformId,date]);
  useEffect(()=>{if(page>pages)setPage(pages)},[pages,page]);

  function goPlatform(id:string){
    const next=new URLSearchParams(params);next.set('platform',id);setParams(next);
  }

  async function bootstrap(){
    const {data:auth}=await supabase.auth.getUser();if(!auth.user)return;
    const {data:profile}=await supabase.from('profiles').select('role').eq('id',auth.user.id).single();
    const isAdmin=['manager','admin','gestor'].includes(String(profile?.role||'').toLowerCase());
    let query=supabase.from('platforms').select('id,name,responsible_id,responsible_name,display_order,upload_deadline').eq('active',true).order('display_order');
    if(!isAdmin)query=query.eq('responsible_id',auth.user.id);
    const [{data:p},{data:m},{data:h}]=await Promise.all([
      query,
      supabase.from('indicator_definitions').select('id,platform_id,name,unit,source_section,target_value,display_order').eq('active',true).order('display_order'),
      supabase.from('indicator_measurements').select('indicator_id,reference_date,value').order('reference_date',{ascending:true}).limit(5000),
    ]);
    const ps=(p||[]) as Platform[];setPlatforms(ps);setMetrics((m||[]) as Metric[]);setMeasurements((h||[]) as Measurement[]);
    if(!params.get('platform')&&ps[0])goPlatform(ps[0].id);
  }

  async function reloadMetricsAndHistory(){
    const [{data:m},{data:h}]=await Promise.all([
      supabase.from('indicator_definitions').select('id,platform_id,name,unit,source_section,target_value,display_order').eq('active',true).order('display_order'),
      supabase.from('indicator_measurements').select('indicator_id,reference_date,value').order('reference_date',{ascending:true}).limit(5000),
    ]);
    setMetrics((m||[]) as Metric[]);setMeasurements((h||[]) as Measurement[]);
  }

  async function loadDay(pid:string){
    setExtracted([]);setReviewValues({});setWarnings([]);setSelectedId('');setPage(1);
    const [{data:s},{data:r}]=await Promise.all([
      supabase.from('indicator_submissions').select('id,platform_id,reference_date,status,is_late,upload_completed_at,sent_at,confirmed_at').eq('platform_id',pid).eq('reference_date',date).maybeSingle(),
      supabase.from('indicator_reports').select('id,platform_id,reference_date,title,status').eq('platform_id',pid).eq('report_type','daily').eq('reference_date',date).maybeSingle(),
    ]);
    setSubmission((s||null) as Submission|null);
    setReport((r||null) as Report|null);
    if(s){const {data:i}=await supabase.from('indicator_submission_images').select('*').eq('submission_id',s.id).order('display_order');setImages((i||[]) as SubmissionImage[]);}else setImages([]);
    if(r){const {data:b}=await supabase.from('indicator_report_blocks').select('*').eq('report_id',r.id).order('z_index');setBlocks((b||[]) as Block[]);}else setBlocks([]);
  }

  async function ensureSubmission(){
    if(!platform)return null;if(submission)return submission;
    const {data,error}=await supabase.from('indicator_submissions').upsert({platform_id:platform.id,responsible_id:platform.responsible_id,reference_date:date,status:'draft'},{onConflict:'platform_id,reference_date'}).select('id,platform_id,reference_date,status,is_late,upload_completed_at,sent_at,confirmed_at').single();
    if(error){alert(error.message);return null;}setSubmission(data as Submission);return data as Submission;
  }

  async function uploadPrints(e:ChangeEvent<HTMLInputElement>){
    const files=Array.from(e.target.files||[]);if(!files.length||!platform)return;setUploading(true);
    const s=await ensureSubmission();if(!s){setUploading(false);return;}
    const {data:auth}=await supabase.auth.getUser();const uid=auth.user?.id||'unknown';const rows:any[]=[];
    for(let index=0;index<files.length;index++){
      const file=files[index];const safe=file.name.replace(/[^a-zA-Z0-9._-]/g,'_');const path=`${uid}/${platform.id}/${date}/${Date.now()}-${index}-${safe}`;
      const {error}=await supabase.storage.from('platform-indicators').upload(path,file);if(error){alert(error.message);continue;}
      const {data:url}=supabase.storage.from('platform-indicators').getPublicUrl(path);
      rows.push({submission_id:s.id,image_url:url.publicUrl,storage_path:path,original_name:file.name,display_order:images.length+index});
    }
    if(rows.length){await supabase.from('indicator_submission_images').insert(rows);await supabase.from('indicator_submissions').update({status:'uploaded',upload_completed_at:new Date().toISOString(),sent_at:null,is_late:false}).eq('id',s.id);}
    setUploading(false);e.target.value='';await loadDay(platform.id);
  }

  async function extractData(){
    if(!submission||!images.length)return;setExtracting(true);setWarnings([]);
    const {data,error}=await supabase.functions.invoke('extract-indicators',{body:{submission_id:submission.id}});
    if(error||data?.error){alert(data?.error||error?.message||'Falha ao extrair dados');setExtracting(false);return;}
    const result=(data.metrics||[]) as Extracted[];setExtracted(result);setWarnings(data.warnings||[]);
    const next:Record<string,string>={};result.forEach(item=>{if(item.found&&item.value!==null)next[item.indicator_id]=String(item.value)});setReviewValues(next);
    await reloadMetricsAndHistory();setExtracting(false);
  }

  async function confirmExtraction(){
    if(!submission||!platform)return;setConfirming(true);const {data:auth}=await supabase.auth.getUser();
    const rows=extracted.flatMap(item=>{const raw=reviewValues[item.indicator_id]?.trim();if(!raw)return[];const value=Number(raw.replace(',','.'));if(Number.isNaN(value))return[];return[{indicator_id:item.indicator_id,reference_date:date,value,source_type:'image',submission_id:submission.id,confidence:item.confidence,raw_text:item.raw_text,source_metadata:{images:images.map(i=>i.id)},created_by:auth.user?.id||null}]});
    if(rows.length){const {error}=await supabase.from('indicator_measurements').upsert(rows,{onConflict:'indicator_id,reference_date'});if(error){alert(error.message);setConfirming(false);return;}}
    await supabase.from('indicator_submissions').update({status:'confirmed',confirmed_at:new Date().toISOString(),sent_at:null,is_late:false}).eq('id',submission.id);
    const {data:r,error:rError}=await supabase.from('indicator_reports').upsert({platform_id:platform.id,responsible_id:platform.responsible_id,report_type:'daily',reference_date:date,title:`${platform.name} • ${date}`,status:'ready'},{onConflict:'platform_id,report_type,reference_date'}).select('id').single();
    if(rError){alert(rError.message);setConfirming(false);return;}
    await createDefaultBlocks(r as Report,extracted,images);
    await reloadMetricsAndHistory();setConfirming(false);await loadDay(platform.id);
  }

  async function createDefaultBlocks(rep:Report,items:Extracted[],pics:SubmissionImage[]){
    const {count}=await supabase.from('indicator_report_blocks').select('id',{count:'exact',head:true}).eq('report_id',rep.id);if((count||0)>0)return;
    const rows:any[]=[];let y=5;
    items.slice(0,8).forEach((item,index)=>{rows.push({report_id:rep.id,block_type:'kpi',title:item.name,content:{indicator_id:item.indicator_id},x:index%2===0?4:52,y,width:44,height:18,z_index:rows.length+1,style:{page:1,accent:accents[index%accents.length],depth:2,radius:22}});if(index%2===1)y+=22});
    if(pics[0])rows.push({report_id:rep.id,block_type:'image',title:'Print original',content:{image_id:pics[0].id,image_url:pics[0].image_url},x:4,y:y+2,width:44,height:34,z_index:rows.length+1,style:{page:1,accent:'cyan',depth:2,radius:22}});
    if(items[0])rows.push({report_id:rep.id,block_type:'chart',title:`Evolução • ${items[0].name}`,content:{indicator_id:items[0].indicator_id,chart_type:'area'},x:52,y:y+2,width:44,height:34,z_index:rows.length+1,style:{page:1,accent:'emerald',depth:2,radius:22}});
    if(rows.length)await supabase.from('indicator_report_blocks').insert(rows);
  }

  async function deactivateMetric(id:string,name:string){
    if(!confirm(`Remover "${name}" da lista de indicadores? Ele some dos gráficos e da apresentação (o histórico não é apagado).`))return;
    const {error}=await supabase.from('indicator_definitions').update({active:false}).eq('id',id);
    if(error){alert(error.message);return;}
    await reloadMetricsAndHistory();
  }

  async function sendPresentation(){
    if(!submission||!platform)return;
    if(!submission.confirmed_at){alert('Confirme os dados extraídos antes de enviar.');return;}
    if(wasSent){alert('A apresentação de hoje já foi enviada.');return;}
    setSending(true);
    const {error}=await supabase.from('indicator_submissions').update({status:'sent',sent_at:new Date().toISOString()}).eq('id',submission.id);
    if(error){alert(error.message);setSending(false);return;}
    await supabase.from('indicator_reports').update({status:'presented'}).eq('platform_id',platform.id).eq('report_type','daily').eq('reference_date',date);
    setSending(false);await loadDay(platform.id);
  }

  const previous=(id:string)=>[...measurements.filter(m=>m.indicator_id===id&&m.reference_date<date)].sort((a,b)=>b.reference_date.localeCompare(a.reference_date))[0];
  const current=(id:string)=>measurements.find(m=>m.indicator_id===id&&m.reference_date===date);
  const series=(id:string,days=30)=>measurements.filter(m=>m.indicator_id===id&&m.reference_date<=date).sort((a,b)=>a.reference_date.localeCompare(b.reference_date)).slice(-days).map(m=>({date:m.reference_date.slice(5),value:Number(m.value)}));
  const weekCurrent=(id:string)=>measurements.filter(m=>m.indicator_id===id&&m.reference_date<=date).sort((a,b)=>b.reference_date.localeCompare(a.reference_date)).slice(0,7);
  const weekPrevious=(id:string)=>measurements.filter(m=>m.indicator_id===id&&m.reference_date<=date).sort((a,b)=>b.reference_date.localeCompare(a.reference_date)).slice(7,14);
  const avg=(rows:Measurement[])=>rows.length?rows.reduce((sum,m)=>sum+Number(m.value),0)/rows.length:undefined;

  // ---------- Editor de apresentação (blocos arrastáveis) ----------

  async function regenerate(){
    if(!report||!confirm('Regenerar o layout automático? Os blocos atuais serão substituídos, mas os dados extraídos permanecem salvos.'))return;
    setSavingBlock(true);
    await supabase.from('indicator_report_blocks').delete().eq('report_id',report.id);
    const smart=buildSmartPresentationBlocks(report.id,platformMetrics,images);
    const {error}=await supabase.from('indicator_report_blocks').insert(smart);
    setSavingBlock(false);if(error){alert(error.message);return;}await loadDay(platformId);
  }

  async function movePage(fromPage:number,toPosition:number){
    if(!report||fromPage===toPosition)return;
    const order=Array.from({length:pages},(_,i)=>i+1);
    const idx=order.indexOf(fromPage);
    if(idx===-1)return;
    order.splice(idx,1);
    order.splice(clamp(toPosition,1,order.length+1)-1,0,fromPage);
    const pageMap:Record<number,number>={};
    order.forEach((oldPage,i)=>{pageMap[oldPage]=i+1});
    const affected=blocks.filter(b=>{const cur=Number(b.style?.page||1);return pageMap[cur]!==cur});
    if(!affected.length)return;
    setSavingBlock(true);
    await Promise.all(affected.map(b=>supabase.from('indicator_report_blocks').update({style:{...(b.style||{}),page:pageMap[Number(b.style?.page||1)]}}).eq('id',b.id)));
    setSavingBlock(false);
    setPage(toPosition);
    await loadDay(platformId);
  }

  async function addBlock(type:'kpi'|'chart'|'image'|'text'|'insight'){
    if(!report)return;
    const metric=platformMetrics[0];
    if((type==='kpi'||type==='chart')&&!metric){alert('Nenhum indicador disponível.');return;}
    const image=images[0];if(type==='image'&&!image){alert('Nenhum print disponível.');return;}
    const content=type==='kpi'?{indicator_id:metric.id,comparison_mode:'previous'}:type==='chart'?{indicator_id:metric.id,chart_type:'area',period_days:30}:type==='image'?{image_id:image.id,image_url:image.image_url}:{text:type==='insight'?'Descreva o que afetou os indicadores, causas, impactos e próximos passos.':'Novo bloco de texto'};
    const row={report_id:report.id,block_type:type,title:type==='kpi'||type==='chart'?metric.name:type==='image'?'Evidência':type==='insight'?'Análise e próximos passos':'Texto',content,x:6,y:8,width:type==='kpi'?28:42,height:type==='kpi'?22:type==='text'||type==='insight'?25:35,z_index:blocks.length+1,style:{page,accent:accents[blocks.length%accents.length],depth:2,radius:22}};
    const {error}=await supabase.from('indicator_report_blocks').insert(row);if(error)alert(error.message);else await loadDay(platformId);
  }

  async function duplicateBlock(){
    if(!selected||!report)return;
    const {id,...copy}=selected;const {error}=await supabase.from('indicator_report_blocks').insert({...copy,x:clamp(Number(copy.x)+3,0,94),y:clamp(Number(copy.y)+3,0,94),z_index:blocks.length+1});if(error)alert(error.message);else await loadDay(platformId);
  }
  async function deleteBlock(){if(!selected)return;await supabase.from('indicator_report_blocks').delete().eq('id',selected.id);setSelectedId('');await loadDay(platformId)}

  function startGesture(e:PointerEvent,id:string,mode:'drag'|'resize'){
    e.stopPropagation();const b=blocks.find(x=>x.id===id);if(!b)return;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);setSelectedId(id);setGesture({id,mode,startX:e.clientX,startY:e.clientY,x:Number(b.x),y:Number(b.y),width:Number(b.width),height:Number(b.height)});
  }
  function moveGesture(e:PointerEvent){
    if(!gesture||!canvasRef.current)return;const rect=canvasRef.current.getBoundingClientRect();const dx=(e.clientX-gesture.startX)/rect.width*100;const dy=(e.clientY-gesture.startY)/rect.height*100;
    setBlocks(prev=>prev.map(b=>b.id!==gesture.id?b:gesture.mode==='drag'?{...b,x:clamp(gesture.x+dx,0,96-Math.min(96,b.width)),y:clamp(gesture.y+dy,0,96-Math.min(96,b.height))}:{...b,width:clamp(gesture.width+dx,12,96-b.x),height:clamp(gesture.height+dy,10,96-b.y)}));
  }
  async function endGesture(){if(!gesture)return;const b=blocks.find(x=>x.id===gesture.id);setGesture(null);if(b)await supabase.from('indicator_report_blocks').update({x:b.x,y:b.y,width:b.width,height:b.height}).eq('id',b.id)}

  async function patchSelected(patch:Partial<Block>){
    if(!selected)return;setBlocks(prev=>prev.map(b=>b.id===selected.id?{...b,...patch}:b));setSavingBlock(true);const {error}=await supabase.from('indicator_report_blocks').update(patch).eq('id',selected.id);setSavingBlock(false);if(error)alert(error.message);
  }
  async function patchContent(key:string,value:any){if(!selected)return;await patchSelected({content:{...(selected.content||{}),[key]:value}})}
  async function patchStyle(key:string,value:any){if(!selected)return;await patchSelected({style:{...(selected.style||{}),[key]:value}})}

  function renderBlock(block:Block){
    if(block.block_type==='image')return <div className="h-full overflow-hidden rounded-[18px] bg-black/40"><img src={block.content?.image_url} draggable={false} onDragStart={e=>e.preventDefault()} style={{WebkitUserDrag:'none'} as any} className="h-full w-full object-contain"/></div>;
    if(block.block_type==='text'||block.block_type==='insight')return <div className="flex h-full flex-col justify-center p-5"><p className="text-[10px] font-black uppercase tracking-[.2em] text-white/35">{block.block_type==='insight'?'Análise':'Apresentação'}</p><h3 className="mt-2 text-xl font-black">{block.title}</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-white/60">{block.content?.text}</p></div>;
    const metric=platformMetrics.find(m=>m.id===block.content?.indicator_id);if(!metric)return <div className="p-4 text-white/40">Indicador não encontrado</div>;
    const c=current(metric.id);const p=previous(metric.id);const delta=c&&p?Number(c.value)-Number(p.value):undefined;
    const labelFmt=(v:number)=>formatValue(v,metric.unit);
    if(block.block_type==='kpi'){
      const currentWeek=avg(weekCurrent(metric.id)),prevWeek=avg(weekPrevious(metric.id));
      return <div className="flex h-full flex-col justify-between p-5"><div><p className="text-[10px] font-black uppercase tracking-[.18em] text-white/45">{block.title||metric.name}</p><div className="mt-2 flex items-end gap-3"><p className="text-4xl font-black tracking-tight">{formatValue(c?.value,metric.unit)}</p>{delta!==undefined&&<span className={`mb-1 rounded-full px-2 py-1 text-[10px] font-black ${delta>=0?'bg-emerald-400/10 text-emerald-300':'bg-rose-400/10 text-rose-300'}`}>{delta>=0?'▲':'▼'} {Math.abs(delta).toLocaleString('pt-BR')}</span>}</div></div><div className="grid grid-cols-2 gap-2 text-[10px]"><div className="rounded-xl bg-black/20 p-2"><span className="text-white/35">Ontem</span><p className="mt-1 font-bold">{formatValue(p?.value,metric.unit)}</p></div><div className="rounded-xl bg-black/20 p-2"><span className="text-white/35">Semana</span><p className="mt-1 font-bold">{currentWeek===undefined?'—':formatValue(currentWeek,metric.unit)}{prevWeek!==undefined&&currentWeek!==undefined?<span className="ml-1 text-white/35">vs {formatValue(prevWeek,metric.unit)}</span>:null}</p></div></div></div>;
    }
    const chartType=block.content?.chart_type||'area';const data=series(metric.id,Number(block.content?.period_days||30));
    const compareMode=block.content?.comparison_mode==='week'?'week':'previous';
    const compareLabels=compareMode==='week'?['Semana anterior','Semana atual']:['Ontem','Hoje'];
    const compareValues=compareMode==='week'?[avg(weekPrevious(metric.id))||0,avg(weekCurrent(metric.id))||0]:[p?Number(p.value):0,c?Number(c.value):0];
    const yHeadroom=(max:number)=>(max||1)*1.2;
    if(chartType==='pie'||chartType==='donut'){
      const d=[{name:compareLabels[0],value:compareValues[0]},{name:compareLabels[1],value:compareValues[1]}];
      const colors=['#5b6b7c',theme.accent];
      return <ChartShell title={block.title||metric.name}><ResponsiveContainer width="100%" height="100%"><PieChart margin={{top:6,right:6,bottom:6,left:6}}><Pie data={d} dataKey="value" nameKey="name" innerRadius={chartType==='donut'?'52%':0} outerRadius="72%" label={({value}:any)=>labelFmt(value)} labelLine={false}>{d.map((entry,i)=><Cell key={entry.name} fill={colors[i%colors.length]}/>)}</Pie><Legend verticalAlign="bottom" height={22} formatter={(value:string)=><span style={{color:'#93a4b8',fontSize:10}}>{value}</span>}/><Tooltip contentStyle={{background:'#06111b',border:'1px solid rgba(255,255,255,.12)',borderRadius:12}}/></PieChart></ResponsiveContainer></ChartShell>;
    }
    if(chartType==='comparison'){
      const d=[{label:compareLabels[0],value:compareValues[0]},{label:compareLabels[1],value:compareValues[1]}];
      return <ChartShell title={block.title||metric.name}><ResponsiveContainer width="100%" height="100%"><BarChart data={d} margin={{top:26,right:8,left:0,bottom:0}}><CartesianGrid strokeDasharray="3 3" opacity={.08}/><XAxis dataKey="label" tick={{fill:'#93a4b8',fontSize:10}} axisLine={false}/><YAxis tick={{fill:'#93a4b8',fontSize:10}} axisLine={false} domain={[0,yHeadroom]}/><Tooltip contentStyle={{background:'#06111b',border:'1px solid rgba(255,255,255,.12)',borderRadius:12}}/><Bar dataKey="value" fill={theme.accent} radius={[9,9,3,3]}><LabelList dataKey="value" position="top" formatter={labelFmt} fill="#fff" fontSize={11} fontWeight={700}/></Bar></BarChart></ResponsiveContainer></ChartShell>;
    }
    if(chartType==='bar')return <ChartShell title={block.title||metric.name}><ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{top:24,right:8,left:0,bottom:0}}><CartesianGrid strokeDasharray="3 3" opacity={.08}/><XAxis dataKey="date" tick={{fill:'#93a4b8',fontSize:9}} axisLine={false}/><YAxis tick={{fill:'#93a4b8',fontSize:9}} axisLine={false} domain={[0,yHeadroom]}/><Tooltip contentStyle={{background:'#06111b',border:'1px solid rgba(255,255,255,.12)',borderRadius:12}}/><Bar dataKey="value" fill="#a78bfa" radius={[6,6,2,2]}>{data.length<=14&&<LabelList dataKey="value" position="top" formatter={labelFmt} fill="#dcd4ff" fontSize={9} fontWeight={700}/>}</Bar></BarChart></ResponsiveContainer></ChartShell>;
    return <ChartShell title={block.title||metric.name}><ResponsiveContainer width="100%" height="100%"><AreaChart data={data} margin={{top:24,right:8,left:0,bottom:0}}><defs><linearGradient id={`g-${block.id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#5eead4" stopOpacity={.55}/><stop offset="100%" stopColor="#5eead4" stopOpacity={.02}/></linearGradient></defs><CartesianGrid strokeDasharray="3 3" opacity={.08}/><XAxis dataKey="date" tick={{fill:'#93a4b8',fontSize:9}} axisLine={false}/><YAxis tick={{fill:'#93a4b8',fontSize:9}} axisLine={false} domain={[0,yHeadroom]}/><Tooltip contentStyle={{background:'#06111b',border:'1px solid rgba(255,255,255,.12)',borderRadius:12}}/><Area type="monotone" dataKey="value" stroke="#5eead4" strokeWidth={3} fill={`url(#g-${block.id})`}>{data.length<=10&&<LabelList dataKey="value" position="top" formatter={labelFmt} fill="#eafff9" fontSize={10} fontWeight={700}/>}</Area></AreaChart></ResponsiveContainer></ChartShell>;
  }

  return <div className="space-y-6 text-gray-900">
    <section className="rounded-[28px] border border-gray-200 bg-white p-6 lg:p-8">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between"><div><p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-700">Meu Studio</p><h1 className="mt-2 text-3xl font-black">Envie os prints. O FLOW encontra os indicadores.</h1><p className="mt-2 max-w-3xl text-sm text-gray-500">Anexar, extrair, confirmar e personalizar são etapas de preparação — tudo nesta mesma tela. O envio só é registrado quando você clicar em Enviar apresentação.</p></div><div className="flex flex-wrap items-center gap-2"><span className="h-3 w-3 shrink-0 rounded-full" style={{background:theme.accent,boxShadow:`0 0 12px ${theme.accentSoft}`}} title="Cor identificadora desta plataforma"/><select value={platformId} onChange={e=>goPlatform(e.target.value)} className="h-10 rounded-xl border bg-gray-50 px-4 text-sm" style={{borderColor:theme.accentSoft}}>{platforms.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><Button variant="outline" onClick={()=>navigate('/indicadores/apresentacao')} className="border-gray-200 bg-gray-50 text-gray-900"><Presentation className="mr-2 h-4 w-4"/>Ver apresentação</Button></div></div>
      {platform&&<div className="mt-5 flex flex-wrap items-center gap-3 text-xs"><span className="text-gray-500">Responsável: {platform.responsible_name}</span><span className="text-gray-400">•</span><span className="text-gray-500">Prazo: {String(platform.upload_deadline).slice(0,5)}</span><span className="text-gray-400">•</span>{wasSent?<span className={`rounded-full px-3 py-1 font-black ${submission?.is_late?'bg-rose-50 text-rose-300':'bg-emerald-400/10 text-teal-700'}`}>{submission?.is_late?'ENVIADO COM ATRASO':'ENVIADO NO PRAZO'}</span>:<span className="rounded-full bg-amber-50 px-3 py-1 font-black text-amber-700">AINDA NÃO ENVIADO</span>}</div>}
    </section>

    <Card className="border-gray-200 bg-white p-5 text-gray-900">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"><div><h2 className="font-black">1. Prints do dia</h2><p className="mt-1 text-sm text-gray-500">Anexe todos os prints necessários para a plataforma.</p></div><div className="flex gap-2"><label className="cursor-pointer"><input type="file" multiple accept="image/png,image/jpeg,image/webp" className="hidden" onChange={uploadPrints}/><span className="inline-flex h-10 items-center rounded-md border border-gray-200 bg-gray-50 px-4 text-sm font-medium">{uploading?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<UploadCloud className="mr-2 h-4 w-4"/>}Anexar prints</span></label><Button disabled={!submission||!images.length||extracting} onClick={extractData} className="bg-emerald-400 text-black hover:bg-emerald-300">{extracting?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<Sparkles className="mr-2 h-4 w-4"/>}Extrair dados</Button></div></div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{images.map(image=><div key={image.id} className="overflow-hidden rounded-xl border border-gray-200 bg-gray-50"><img src={image.image_url} className="h-32 w-full object-cover"/><div className="truncate p-2 text-xs text-gray-500">{image.original_name||'Print'}</div></div>)}{images.length===0&&<div className="col-span-full rounded-xl border border-dashed border-gray-200 p-8 text-center text-sm text-gray-400"><ImagePlus className="mx-auto mb-2 h-6 w-6"/>Nenhum print anexado ainda.</div>}</div>
    </Card>

    {extracted.length>0&&<Card className="border-gray-200 bg-white p-5 text-gray-900"><div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"><div><h2 className="font-black">2. Conferir indicadores encontrados</h2><p className="mt-1 text-sm text-gray-500">Corrija somente se a leitura estiver errada.</p></div><Button disabled={confirming} onClick={confirmExtraction} className="bg-emerald-400 text-black hover:bg-emerald-300">{confirming?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<Check className="mr-2 h-4 w-4"/>}Confirmar dados</Button></div>{warnings.length>0&&<div className="mt-4 rounded-xl border border-amber-300/20 bg-amber-50 p-3 text-xs text-amber-100">{warnings.join(' • ')}</div>}<div className="mt-4 overflow-hidden rounded-xl border border-gray-200"><div className="grid grid-cols-[1fr_120px_100px_1.4fr] gap-3 bg-gray-50 px-4 py-3 text-[10px] font-bold uppercase tracking-[.12em] text-gray-400"><span>Indicador</span><span>Valor</span><span>Confiança</span><span>Trecho reconhecido</span></div>{extracted.map(item=><div key={item.indicator_id} className="grid grid-cols-[1fr_120px_100px_1.4fr] items-center gap-3 border-t border-gray-200 px-4 py-3 text-sm"><div><p className="font-bold">{item.name}</p>{item.section&&<p className="text-[11px] text-gray-400">{item.section}</p>}</div><Input value={reviewValues[item.indicator_id]||''} onChange={e=>setReviewValues(v=>({...v,[item.indicator_id]:e.target.value}))} className="border-gray-200 bg-white"/><span className="text-xs text-gray-500">{Math.round((item.confidence||0)*100)}%</span><span className="text-xs text-gray-500">{item.raw_text||'—'}</span></div>)}</div></Card>}

    {report&&<Card className="border-gray-200 bg-white p-5 text-gray-900">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-black">3. Personalizar apresentação</h2><p className="mt-1 text-sm text-gray-500">Arraste, redimensione, troque indicadores/gráficos e adicione blocos — direto aqui.</p></div><div className="flex flex-wrap items-center gap-2">{savingBlock&&<Save className="h-3.5 w-3.5 animate-pulse text-teal-700"/>}<Button variant="outline" onClick={regenerate} className="border-gray-200 bg-gray-50 text-gray-900"><RefreshCcw className="mr-2 h-4 w-4"/>Layout inteligente</Button><Button onClick={()=>navigate(`/indicadores/apresentacao?date=${date}&platform=${platformId}`)} className="bg-emerald-400 text-black hover:bg-emerald-300"><MonitorPlay className="mr-2 h-4 w-4"/>Apresentar</Button></div></div>

      <div className="grid gap-4 xl:grid-cols-[210px_minmax(0,1fr)_260px]">
        <aside className="rounded-[22px] border border-gray-200 bg-gray-50 p-4">
          <p className="text-[10px] font-black uppercase tracking-[.2em] text-gray-400">Componentes</p><div className="mt-3 grid gap-2">{[
            ['Indicador',LayoutDashboard,()=>addBlock('kpi')],['Gráfico',BarChart3,()=>addBlock('chart')],['Print',FileImage,()=>addBlock('image')],['Texto',Type,()=>addBlock('text')],['Análise',Sparkles,()=>addBlock('insight')],
          ].map(([label,Icon,onClick]:any)=><button key={label} onClick={onClick} className="group flex items-center gap-3 rounded-2xl border border-gray-200 bg-gray-50 p-3 text-left transition hover:-translate-y-0.5 hover:border-teal-200 hover:bg-teal-50"><span className="grid h-9 w-9 place-items-center rounded-xl bg-white shadow-inner"><Icon className="h-4 w-4 text-teal-700"/></span><span className="text-sm font-bold">{label}</span><Plus className="ml-auto h-3.5 w-3.5 text-gray-400 group-hover:text-teal-700"/></button>)}</div>
          <div className="mt-5 border-t border-gray-200 pt-4"><p className="text-[10px] font-black uppercase tracking-[.2em] text-gray-400">Páginas</p><p className="mt-1 text-[10px] text-gray-400">Use o número à direita pra mudar a ordem (ex: jogar a página 4 pra posição 1).</p><div className="mt-2 grid gap-2">{Array.from({length:pages},(_,i)=>i+1).map(n=><div key={n} className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold transition ${page===n?'bg-emerald-400 text-black':'bg-gray-50 text-gray-500 hover:bg-gray-100'}`}>
              <button type="button" onClick={()=>setPage(n)} className="flex-1 text-left">Página {n} <span className="opacity-60">({blocks.filter(b=>Number(b.style?.page||1)===n).length})</span></button>
              <select value={n} onClick={e=>e.stopPropagation()} onChange={e=>movePage(n,Number(e.target.value))} title="Mover para a posição" className={`h-6 rounded border text-[10px] ${page===n?'border-black/20 bg-white text-black':'border-gray-200 bg-gray-50 text-gray-900'}`}>
                {Array.from({length:pages},(_,i)=>i+1).map(pos=><option key={pos} value={pos}>{pos}º</option>)}
              </select>
            </div>)}
            <button onClick={()=>setPage(pages+1)} className="flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-gray-200 px-3 py-2 text-xs font-bold text-gray-500 transition hover:border-teal-200 hover:text-teal-700"><Plus className="h-3.5 w-3.5"/>Nova página</button>
          </div></div>
        </aside>

        <main className="min-w-0">
          <div className="mb-3 flex items-center justify-between"><div className="flex items-center gap-2 text-xs text-gray-500"><Grip className="h-4 w-4"/><span>Arraste os blocos. Use o canto inferior direito para redimensionar.</span></div><div className="flex items-center gap-2"><Button variant="outline" size="sm" disabled={page<=1} onClick={()=>setPage(p=>p-1)} className="border-gray-200 bg-gray-50 text-gray-900"><ChevronLeft className="h-4 w-4"/></Button><span className="text-xs font-bold text-gray-500">{page}/{pages}</span><Button variant="outline" size="sm" disabled={page>=pages} onClick={()=>setPage(p=>p+1)} className="border-gray-200 bg-gray-50 text-gray-900"><ChevronRight className="h-4 w-4"/></Button></div></div>
          <div className="[perspective:1600px]"><div ref={canvasRef} onPointerMove={moveGesture} onPointerUp={endGesture} onPointerCancel={endGesture} onPointerDown={()=>setSelectedId('')} style={{background:platformStageBackground(theme),borderColor:theme.accentSoft,boxShadow:`0 40px 120px rgba(0,0,0,.55), 0 0 90px ${theme.accentSoft}, inset 0 1px 0 rgba(255,255,255,.06)`}} className="relative aspect-video w-full overflow-hidden rounded-[30px] border [transform:rotateX(.45deg)] [transform-style:preserve-3d]">
            <div className="pointer-events-none absolute inset-0 opacity-[.11]" style={{backgroundImage:'linear-gradient(rgba(255,255,255,.14) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.14) 1px,transparent 1px)',backgroundSize:'34px 34px'}}/>
            <div className="pointer-events-none absolute left-6 top-5 z-[200] text-[10px] font-black uppercase tracking-[.22em] text-white/20">{platform?.name} • {date}</div>
            {!visibleBlocks.length&&<div className="absolute inset-0 grid place-items-center"><div className="text-center text-white/30"><ImagePlus className="mx-auto mb-3 h-8 w-8"/><p>Esta página está vazia.</p><button onClick={e=>{e.stopPropagation();void regenerate()}} className="mt-2 text-emerald-300">Gerar layout inteligente</button></div></div>}
            {visibleBlocks.map(block=>{const isSelected=selectedId===block.id;const accent=String(block.style?.accent||'emerald');return <div key={block.id} onPointerDown={e=>startGesture(e,block.id,'drag')} style={{left:`${block.x}%`,top:`${block.y}%`,width:`${block.width}%`,height:`${block.height}%`,zIndex:block.z_index,transform:`translateZ(${Number(block.style?.depth||2)*6}px)`}} className={`absolute cursor-grab select-none rounded-[22px] border bg-gradient-to-br ${accentClasses(accent)} bg-[#07121c]/82 shadow-[0_20px_55px_rgba(0,0,0,.36),inset_0_1px_0_rgba(255,255,255,.055)] backdrop-blur-2xl transition-[box-shadow,border-color] ${isSelected?'ring-2 ring-emerald-300/65 shadow-[0_25px_70px_rgba(16,185,129,.18)]':'hover:border-white/20'}`}>
              <div className="h-full overflow-hidden rounded-[20px]">{renderBlock(block)}</div>{isSelected&&<><div className="pointer-events-none absolute -inset-px rounded-[22px] border border-emerald-300/40"/><button onPointerDown={e=>startGesture(e,block.id,'resize')} className="absolute -bottom-2 -right-2 z-20 grid h-5 w-5 cursor-nwse-resize place-items-center rounded-md border border-emerald-200/40 bg-emerald-400 text-black shadow-lg"><Maximize2 className="h-3 w-3"/></button></>}</div>})}
          </div></div>
        </main>

        <aside className="rounded-[22px] border border-gray-200 bg-gray-50 p-4">
          <div className="flex items-center gap-2"><Settings2 className="h-4 w-4 text-teal-700"/><p className="text-[10px] font-black uppercase tracking-[.2em] text-gray-400">Propriedades</p></div>
          {!selected?<div className="mt-8 text-center text-sm text-gray-400">Selecione um bloco no canvas para personalizar.</div>:<div className="mt-4 space-y-4"><div><label className="text-[10px] font-bold uppercase tracking-[.15em] text-gray-400">Título</label><Input value={selected.title||''} onChange={e=>patchSelected({title:e.target.value})} className="mt-1 border-gray-200 bg-white"/></div>
            {(selected.block_type==='kpi'||selected.block_type==='chart')&&<div><label className="text-[10px] font-bold uppercase tracking-[.15em] text-gray-400">Indicador</label><select value={selected.content?.indicator_id||''} onChange={e=>patchContent('indicator_id',e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm">{platformMetrics.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></div>}
            {selected.block_type==='chart'&&<><div><label className="text-[10px] font-bold uppercase tracking-[.15em] text-gray-400">Tipo de gráfico</label><select value={selected.content?.chart_type||'area'} onChange={e=>patchContent('chart_type',e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm"><option value="area">Linha / área (evolução)</option><option value="bar">Barras por período</option><option value="comparison">Comparação (barras)</option><option value="pie">Comparação (pizza)</option><option value="donut">Comparação (rosca)</option></select></div>
              {['comparison','pie','donut'].includes(selected.content?.chart_type)&&<div><label className="text-[10px] font-bold uppercase tracking-[.15em] text-gray-400">Comparar com</label><select value={selected.content?.comparison_mode==='week'?'week':'previous'} onChange={e=>patchContent('comparison_mode',e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm"><option value="previous">Ontem x hoje</option><option value="week">Semana anterior x semana atual</option></select></div>}
              {selected.content?.chart_type!=='comparison'&&selected.content?.chart_type!=='pie'&&selected.content?.chart_type!=='donut'&&<div><label className="text-[10px] font-bold uppercase tracking-[.15em] text-gray-400">Período do gráfico</label><select value={Number(selected.content?.period_days||30)} onChange={e=>patchContent('period_days',Number(e.target.value))} className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm"><option value={7}>7 dias</option><option value={14}>14 dias</option><option value={30}>30 dias</option><option value={60}>60 dias</option><option value={90}>90 dias</option></select></div>}</>}
            {(selected.block_type==='text'||selected.block_type==='insight')&&<div><label className="text-[10px] font-bold uppercase tracking-[.15em] text-gray-400">Conteúdo</label><Textarea value={selected.content?.text||''} onChange={e=>patchContent('text',e.target.value)} rows={7} className="mt-1 border-gray-200 bg-white"/></div>}
            {selected.block_type==='image'&&<div><label className="text-[10px] font-bold uppercase tracking-[.15em] text-gray-400">Print</label><select value={selected.content?.image_id||''} onChange={e=>{const img=images.find(i=>i.id===e.target.value);if(img)void patchSelected({content:{...selected.content,image_id:img.id,image_url:img.image_url}})}} className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm">{images.map((i,index)=><option key={i.id} value={i.id}>{i.original_name||`Print ${index+1}`}</option>)}</select></div>}
            <div><label className="text-[10px] font-bold uppercase tracking-[.15em] text-gray-400">Acento 3D</label><div className="mt-2 flex flex-wrap gap-2">{accents.map(a=><button key={a} onClick={()=>patchStyle('accent',a)} className={`h-7 w-7 rounded-full border-2 ${selected.style?.accent===a?'border-white':'border-gray-200'} ${a==='emerald'?'bg-emerald-400':a==='cyan'?'bg-cyan-400':a==='violet'?'bg-violet-400':a==='amber'?'bg-amber-400':a==='rose'?'bg-rose-400':'bg-blue-400'}`}/>)}</div></div>
            <div><label className="text-[10px] font-bold uppercase tracking-[.15em] text-gray-400">Página</label><select value={Number(selected.style?.page||1)} onChange={e=>{const v=e.target.value;patchStyle('page',v==='new'?pages+1:Number(v));if(v==='new')setPage(pages+1);}} className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm">{Array.from({length:pages},(_,i)=>i+1).map(n=><option key={n} value={n}>Página {n}</option>)}<option value="new">+ Nova página ({pages+1})</option></select></div>
            <div className="grid grid-cols-2 gap-2"><Button variant="outline" onClick={duplicateBlock} className="border-gray-200 bg-gray-50 text-gray-900"><Copy className="mr-2 h-4 w-4"/>Duplicar</Button><Button variant="outline" onClick={deleteBlock} className="border-rose-200 bg-rose-50 text-rose-700"><Trash2 className="mr-2 h-4 w-4"/>Excluir</Button></div>
          </div>}
        </aside>
      </div>
    </Card>}

    {submission?.confirmed_at&&<Card className="border-teal-200 bg-teal-50 p-5 text-gray-900"><div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"><div><h2 className="font-black">4. Enviar apresentação</h2><p className="mt-1 text-sm text-gray-500">Os dados já foram conferidos e a apresentação está pronta para envio.</p></div><div className="flex gap-2"><Button variant="outline" onClick={()=>navigate('/indicadores/apresentacao')} className="border-gray-200 bg-gray-50 text-gray-900"><Presentation className="mr-2 h-4 w-4"/>Pré-visualizar</Button><Button disabled={sending||wasSent} onClick={sendPresentation} className="bg-emerald-400 text-black hover:bg-emerald-300 disabled:opacity-50">{sending?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<Send className="mr-2 h-4 w-4"/>}{wasSent?'Já enviado':'Enviar apresentação'}</Button></div></div></Card>}

    {platformMetrics.length>0&&<Card className="border-gray-200 bg-white p-5 text-gray-900"><div className="mb-4"><h2 className="font-black">Histórico já reconhecido</h2><p className="mt-1 text-sm text-gray-500">Os indicadores descobertos nos prints ficam salvos e alimentam os comparativos. Se o Gemini pegou algo que não é indicador de verdade, dá pra remover aqui.</p></div><div className="grid gap-4 xl:grid-cols-2">{platformMetrics.map(metric=>{const c=current(metric.id);const p=previous(metric.id);const delta=c&&p?Number(c.value)-Number(p.value):null;return <div key={metric.id} className="rounded-2xl border border-gray-200 bg-gray-50 p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs text-gray-500">{metric.source_section||'Indicador'}</p><h3 className="mt-1 truncate font-black">{metric.name}</h3><p className="mt-2 text-2xl font-black">{formatValue(c?.value,metric.unit)}</p><p className="mt-1 text-xs text-gray-500">{delta===null?'Sem comparação anterior':`${delta>=0?'+':''}${delta.toLocaleString('pt-BR')} vs. anterior`}</p></div><div className="flex shrink-0 flex-col items-end gap-2"><button type="button" onClick={()=>deactivateMetric(metric.id,metric.name)} title="Remover indicador" className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-300 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5"/></button><div className="h-24 w-32"><ResponsiveContainer width="100%" height="100%"><AreaChart data={series(metric.id)}><CartesianGrid strokeDasharray="3 3" opacity={.05}/><XAxis dataKey="date" hide/><YAxis hide/><Tooltip contentStyle={{background:'#06111b',border:'1px solid rgba(255,255,255,.12)',borderRadius:10}}/><Area type="monotone" dataKey="value" stroke="#5eead4" strokeWidth={2} fill="#10b981" fillOpacity={.1}/></AreaChart></ResponsiveContainer></div></div></div></div>})}</div></Card>}
  </div>;
}

function ChartShell({title,children}:{title:string;children:any}){
  return <div className="flex h-full flex-col p-4"><div className="mb-2 flex items-center justify-between"><p className="truncate text-sm font-black">{title}</p><span className="rounded-full bg-white/5 px-2 py-1 text-[9px] font-black uppercase tracking-[.16em] text-white/35">Comparativo</span></div><div className="min-h-0 flex-1">{children}</div></div>;
}
