import { useEffect, useMemo, useRef, useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Pause, Pencil, Play, Presentation } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { supabase } from '../../lib/supabase';
import { getPlatformTheme, platformStageBackground } from '../../lib/platformTheme';

type Platform={id:string;name:string;responsible_name:string;display_order:number};
type Metric={id:string;platform_id:string;name:string;unit:string;target_value:number|null};
type Measurement={indicator_id:string;reference_date:string;value:number};
type Report={id:string;platform_id:string;reference_date:string;title:string;status:string;report_type:string};
type Block={id:string;report_id:string;block_type:string;title:string|null;content:any;x:number;y:number;width:number;height:number;z_index:number;style:any};

const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
const accentShadow:Record<string,string>={emerald:'rgba(16,185,129,.16)',cyan:'rgba(34,211,238,.16)',violet:'rgba(139,92,246,.16)',amber:'rgba(245,158,11,.16)',rose:'rgba(244,63,94,.16)',blue:'rgba(59,130,246,.16)'};

function format(v:number|undefined,unit:string){
  if(v===undefined)return '—';
  if(unit==='%')return `${Number(v).toLocaleString('pt-BR')}%`;
  if(unit==='R$')return Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  if(unit==='nota')return Number(v).toLocaleString('pt-BR',{maximumFractionDigits:2});
  return Number(v).toLocaleString('pt-BR');
}

export function IndicatorsPresentation(){
  const navigate=useNavigate();
  const [params,setParams]=useSearchParams();
  const [date,setDate]=useState(params.get('date')||today());
  const [platforms,setPlatforms]=useState<Platform[]>([]);
  const [metrics,setMetrics]=useState<Metric[]>([]);
  const [measurements,setMeasurements]=useState<Measurement[]>([]);
  const [reports,setReports]=useState<Report[]>([]);
  const [blocks,setBlocks]=useState<Block[]>([]);
  const [reportIndex,setReportIndex]=useState(0);
  const [page,setPage]=useState(1);
  const [isFullscreen,setIsFullscreen]=useState(false);
  const [recapPlaying,setRecapPlaying]=useState(true);
  const stageRef=useRef<HTMLDivElement|null>(null);

  useEffect(()=>{void load()},[date]);
  useEffect(()=>{
    const onFullscreen=()=>setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange',onFullscreen);
    return()=>document.removeEventListener('fullscreenchange',onFullscreen);
  },[]);
  useEffect(()=>{
    const handler=(e:KeyboardEvent)=>{
      if(e.key==='ArrowRight')next();
      if(e.key==='ArrowLeft')previous();
      if(e.key==='Escape'&&document.fullscreenElement)void document.exitFullscreen();
    };
    window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);
  });

  async function load(){
    const [{data:p},{data:m},{data:v},{data:r},{data:w}]=await Promise.all([
      supabase.from('platforms').select('id,name,responsible_name,display_order').eq('active',true).order('display_order'),
      supabase.from('indicator_definitions').select('id,platform_id,name,unit,target_value').eq('active',true),
      supabase.from('indicator_measurements').select('indicator_id,reference_date,value').lte('reference_date',date).order('reference_date'),
      supabase.from('indicator_reports').select('id,platform_id,reference_date,title,status,report_type').eq('report_type','daily').eq('reference_date',date).in('status',['ready','presented']),
      supabase.from('indicator_reports').select('id,platform_id,reference_date,title,status,report_type').eq('report_type','weekly').eq('period_end',date).in('status',['ready','presented']),
    ]);
    const ps=(p||[]) as Platform[];
    const byOrder=(a:Report,b:Report)=>(ps.find(x=>x.id===a.platform_id)?.display_order||0)-(ps.find(x=>x.id===b.platform_id)?.display_order||0);
    const dailyReports=((r||[]) as Report[]).sort(byOrder);
    const weeklyReports=((w||[]) as Report[]).sort(byOrder);
    // Os recaps semanais (sexta-feira) tocam por último, depois de todas as apresentações diárias do dia.
    const rs=[...dailyReports,...weeklyReports];
    setPlatforms(ps);setMetrics((m||[]) as Metric[]);setMeasurements((v||[]) as Measurement[]);setReports(rs);
    const wanted=params.get('platform');const idx=wanted?Math.max(0,rs.findIndex(x=>x.platform_id===wanted)):0;setReportIndex(idx);setPage(1);
    if(rs.length){const {data:b}=await supabase.from('indicator_report_blocks').select('*').in('report_id',rs.map(x=>x.id)).order('z_index');setBlocks((b||[]) as Block[])}else setBlocks([]);
  }

  const report=reports[reportIndex];
  const platform=platforms.find(p=>p.id===report?.platform_id);
  const theme=useMemo(()=>getPlatformTheme(platform?.name),[platform?.name]);
  const reportBlocks=useMemo(()=>blocks.filter(b=>b.report_id===report?.id),[blocks,report]);
  const pages=Math.max(1,...reportBlocks.map(b=>Number(b.style?.page||1)));
  const visible=reportBlocks.filter(b=>Number(b.style?.page||1)===page);

  const current=(id:string)=>measurements.find(m=>m.indicator_id===id&&m.reference_date===date);
  const previousValue=(id:string)=>[...measurements.filter(m=>m.indicator_id===id&&m.reference_date<date)].sort((a,b)=>b.reference_date.localeCompare(a.reference_date))[0];
  const series=(id:string,days=30)=>measurements.filter(m=>m.indicator_id===id&&m.reference_date<=date).sort((a,b)=>a.reference_date.localeCompare(b.reference_date)).slice(-days).map(m=>({date:m.reference_date.slice(5),value:Number(m.value)}));
  const weekCurrent=(id:string)=>measurements.filter(m=>m.indicator_id===id&&m.reference_date<=date).sort((a,b)=>b.reference_date.localeCompare(a.reference_date)).slice(0,7);
  const weekPrevious=(id:string)=>measurements.filter(m=>m.indicator_id===id&&m.reference_date<=date).sort((a,b)=>b.reference_date.localeCompare(a.reference_date)).slice(7,14);
  const avg=(rows:Measurement[])=>rows.length?rows.reduce((sum,m)=>sum+Number(m.value),0)/rows.length:undefined;

  function next(){
    if(page<pages){setPage(p=>p+1);return;}
    if(reportIndex<reports.length-1){setReportIndex(i=>i+1);setPage(1);}
  }
  function previous(){
    if(page>1){setPage(p=>p-1);return;}
    if(reportIndex>0){const prev=reports[reportIndex-1];const prevPages=Math.max(1,...blocks.filter(b=>b.report_id===prev?.id).map(b=>Number(b.style?.page||1)));setReportIndex(i=>i-1);setPage(prevPages);}
  }
  // Recap semanal toca sozinho, como um "melhores momentos" — avança a cada 6s.
  useEffect(()=>{
    if(report?.report_type!=='weekly'||!recapPlaying)return;
    const id=setTimeout(()=>{next()},6000);
    return()=>clearTimeout(id);
  },[reportIndex,page,pages,reports.length,recapPlaying,report?.report_type]);
  async function toggleFullscreen(){
    if(!document.fullscreenElement){await stageRef.current?.requestFullscreen?.()}else await document.exitFullscreen();
  }

  function renderBlock(block:Block){
    if(block.block_type==='image')return <div className="h-full overflow-hidden rounded-[18px] bg-black/35"><img src={block.content?.image_url} draggable={false} onDragStart={e=>e.preventDefault()} style={{WebkitUserDrag:'none'} as any} className="h-full w-full object-contain"/></div>;
    if(block.block_type==='text'||block.block_type==='insight')return <div className="flex h-full flex-col justify-center p-5"><p className="text-[10px] font-black uppercase tracking-[.2em] text-white/35">{block.block_type==='insight'?'Análise':'Apresentação'}</p><h3 className="mt-2 text-xl font-black">{block.title}</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-white/60">{block.content?.text}</p></div>;
    const metric=metrics.find(m=>m.id===block.content?.indicator_id);if(!metric)return null;
    const c=current(metric.id),p=previousValue(metric.id);const delta=c&&p?Number(c.value)-Number(p.value):undefined;
    const labelFmt=(v:number)=>format(v,metric.unit);
    if(block.block_type==='kpi'){
      const currentWeek=avg(weekCurrent(metric.id)),prevWeek=avg(weekPrevious(metric.id));
      return <div className="flex h-full flex-col justify-between p-5"><div><p className="text-[10px] font-black uppercase tracking-[.18em] text-white/45">{block.title||metric.name}</p><div className="mt-2 flex items-end gap-3"><p className="text-4xl font-black tracking-tight">{format(c?.value,metric.unit)}</p>{delta!==undefined&&<span className={`mb-1 rounded-full px-2 py-1 text-[10px] font-black ${delta>=0?'bg-emerald-400/10 text-emerald-300':'bg-rose-400/10 text-rose-300'}`}>{delta>=0?'▲':'▼'} {Math.abs(delta).toLocaleString('pt-BR')}</span>}</div></div><div className="grid grid-cols-2 gap-2 text-[10px]"><div className="rounded-xl bg-black/20 p-2"><span className="text-white/35">Ontem</span><p className="mt-1 font-bold">{format(p?.value,metric.unit)}</p></div><div className="rounded-xl bg-black/20 p-2"><span className="text-white/35">Semana</span><p className="mt-1 font-bold">{currentWeek===undefined?'—':format(currentWeek,metric.unit)}{prevWeek!==undefined&&currentWeek!==undefined?<span className="ml-1 text-white/35">vs {format(prevWeek,metric.unit)}</span>:null}</p></div></div></div>;
    }
    const chartType=block.content?.chart_type||'area';
    const compareMode=block.content?.comparison_mode==='week'?'week':'previous';
    const compareLabels=compareMode==='week'?['Semana anterior','Semana atual']:['Ontem','Hoje'];
    const compareValues=compareMode==='week'?[avg(weekPrevious(metric.id))||0,avg(weekCurrent(metric.id))||0]:[p?Number(p.value):0,c?Number(c.value):0];
    const yHeadroom=(max:number)=>(max||1)*1.2;
    if(chartType==='pie'||chartType==='donut'){
      const d=[{name:compareLabels[0],value:compareValues[0]},{name:compareLabels[1],value:compareValues[1]}];
      const colors=['#5b6b7c',theme.accent];
      return <Chart title={block.title||metric.name}><ResponsiveContainer width="100%" height="100%"><PieChart margin={{top:6,right:6,bottom:6,left:6}}><Pie data={d} dataKey="value" nameKey="name" innerRadius={chartType==='donut'?'52%':0} outerRadius="72%" label={({value}:any)=>labelFmt(value)} labelLine={false}>{d.map((entry,i)=><Cell key={entry.name} fill={colors[i%colors.length]}/>)}</Pie><Legend verticalAlign="bottom" height={22} formatter={(value:string)=><span style={{color:'#93a4b8',fontSize:10}}>{value}</span>}/><Tooltip contentStyle={{background:'#06111b',border:'1px solid rgba(255,255,255,.12)',borderRadius:12}}/></PieChart></ResponsiveContainer></Chart>;
    }
    if(chartType==='comparison'){
      const data=[{label:compareLabels[0],value:compareValues[0]},{label:compareLabels[1],value:compareValues[1]}];
      return <Chart title={block.title||metric.name}><ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{top:26,right:8,left:0,bottom:0}}><CartesianGrid strokeDasharray="3 3" opacity={.08}/><XAxis dataKey="label" tick={{fill:'#93a4b8',fontSize:10}} axisLine={false}/><YAxis tick={{fill:'#93a4b8',fontSize:10}} axisLine={false} domain={[0,yHeadroom]}/><Tooltip contentStyle={{background:'#06111b',border:'1px solid rgba(255,255,255,.12)',borderRadius:12}}/><Bar dataKey="value" fill={theme.accent} radius={[9,9,3,3]}><LabelList dataKey="value" position="top" formatter={labelFmt} fill="#fff" fontSize={11} fontWeight={700}/></Bar></BarChart></ResponsiveContainer></Chart>;
    }
    const data=series(metric.id,Number(block.content?.period_days||30));
    if(chartType==='bar')return <Chart title={block.title||metric.name}><ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{top:24,right:8,left:0,bottom:0}}><CartesianGrid strokeDasharray="3 3" opacity={.08}/><XAxis dataKey="date" tick={{fill:'#93a4b8',fontSize:9}} axisLine={false}/><YAxis tick={{fill:'#93a4b8',fontSize:9}} axisLine={false} domain={[0,yHeadroom]}/><Tooltip contentStyle={{background:'#06111b',border:'1px solid rgba(255,255,255,.12)',borderRadius:12}}/><Bar dataKey="value" fill="#a78bfa" radius={[6,6,2,2]}>{data.length<=14&&<LabelList dataKey="value" position="top" formatter={labelFmt} fill="#dcd4ff" fontSize={9} fontWeight={700}/>}</Bar></BarChart></ResponsiveContainer></Chart>;
    return <Chart title={block.title||metric.name}><ResponsiveContainer width="100%" height="100%"><AreaChart data={data} margin={{top:24,right:8,left:0,bottom:0}}><defs><linearGradient id={`pres-${block.id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#5eead4" stopOpacity={.52}/><stop offset="100%" stopColor="#5eead4" stopOpacity={.02}/></linearGradient></defs><CartesianGrid strokeDasharray="3 3" opacity={.08}/><XAxis dataKey="date" tick={{fill:'#93a4b8',fontSize:9}} axisLine={false}/><YAxis tick={{fill:'#93a4b8',fontSize:9}} axisLine={false} domain={[0,yHeadroom]}/><Tooltip contentStyle={{background:'#06111b',border:'1px solid rgba(255,255,255,.12)',borderRadius:12}}/><Area type="monotone" dataKey="value" stroke="#5eead4" strokeWidth={3} fill={`url(#pres-${block.id})`}>{data.length<=10&&<LabelList dataKey="value" position="top" formatter={labelFmt} fill="#eafff9" fontSize={10} fontWeight={700}/>}</Area></AreaChart></ResponsiveContainer></Chart>;
  }

  return <div ref={stageRef} className={isFullscreen?'h-screen w-screen overflow-auto bg-[#f7f6f3] p-4 text-gray-900':'space-y-4 text-gray-900'}>
    <div className={`flex flex-wrap items-center justify-between gap-3 ${isFullscreen?'mb-3':''}`}><div><p className="text-[10px] font-black uppercase tracking-[.22em] text-teal-700">FLOW / Apresentação executiva</p><h1 className="mt-1 flex items-center gap-3 text-3xl font-black">{platform&&<span className="h-3.5 w-3.5 shrink-0 rounded-full" style={{background:theme.accent,boxShadow:`0 0 14px ${theme.accentSoft}`}}/>}{platform?.name||'Nenhuma apresentação pronta'}{report?.report_type==='weekly'&&<span className="rounded-full bg-amber-50 px-3 py-1 text-[10px] font-black uppercase tracking-[.16em] text-amber-700">Recap da semana</span>}</h1>{platform&&<p className="mt-1 text-xs text-gray-500">{platform.responsible_name} • Plataforma {reportIndex+1}/{reports.length} • Página {page}/{pages}</p>}</div><div className="flex flex-wrap items-center gap-2"><Input type="date" value={date} onChange={e=>{setDate(e.target.value);setParams({date:e.target.value})}} className="w-auto border-gray-200 bg-white"/><Button variant="outline" onClick={()=>navigate(`/indicadores/studio?platform=${report?.platform_id||''}&date=${date}`)} className="border-gray-200 bg-gray-50 text-gray-900"><Pencil className="mr-2 h-4 w-4"/>Editar</Button>{report?.report_type==='weekly'&&<Button variant="outline" onClick={()=>setRecapPlaying(v=>!v)} className="border-gray-200 bg-gray-50 text-gray-900">{recapPlaying?<Pause className="mr-2 h-4 w-4"/>:<Play className="mr-2 h-4 w-4"/>}{recapPlaying?'Pausar recap':'Continuar recap'}</Button>}<Button variant="outline" disabled={reportIndex===0&&page===1} onClick={previous} className="border-gray-200 bg-gray-50 text-gray-900"><ChevronLeft className="h-4 w-4"/></Button><Button variant="outline" disabled={reportIndex>=reports.length-1&&page>=pages} onClick={next} className="border-gray-200 bg-gray-50 text-gray-900"><ChevronRight className="h-4 w-4"/></Button><Button onClick={toggleFullscreen} className="bg-emerald-400 text-black hover:bg-emerald-300">{isFullscreen?<Minimize2 className="mr-2 h-4 w-4"/>:<Maximize2 className="mr-2 h-4 w-4"/>}{isFullscreen?'Sair da tela cheia':'Tela cheia'}</Button></div></div>
    {!report?<div className="grid min-h-[65vh] place-items-center rounded-[28px] border border-dashed border-gray-200 bg-white text-center text-gray-400"><div><Presentation className="mx-auto mb-3 h-8 w-8"/><p>Nenhuma plataforma finalizou a apresentação nesta data.</p></div></div>:<div className="[perspective:1600px]"><div style={{background:platformStageBackground(theme),borderColor:theme.accentSoft,boxShadow:`0 40px 120px rgba(0,0,0,.58), 0 0 110px ${theme.accentSoft}, inset 0 1px 0 rgba(255,255,255,.06)`}} className={`${isFullscreen?'h-[calc(100vh-92px)]':'aspect-video'} relative w-full overflow-hidden rounded-[30px] border [transform:rotateX(.28deg)] [transform-style:preserve-3d]`}><div className="pointer-events-none absolute inset-0 opacity-[.10]" style={{backgroundImage:'linear-gradient(rgba(255,255,255,.14) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.14) 1px,transparent 1px)',backgroundSize:'34px 34px'}}/>{visible.map(block=>{const accent=String(block.style?.accent||'emerald');return <div key={block.id} style={{left:`${block.x}%`,top:`${block.y}%`,width:`${block.width}%`,height:`${block.height}%`,zIndex:block.z_index,transform:`translateZ(${Number(block.style?.depth||2)*7}px)`,boxShadow:`0 24px 70px rgba(0,0,0,.34), 0 0 45px ${accentShadow[accent]||accentShadow.emerald}, inset 0 1px 0 rgba(255,255,255,.055)`}} className="absolute overflow-hidden rounded-[22px] border border-white/10 bg-[#07121c]/82 backdrop-blur-2xl">{renderBlock(block)}</div>})}{!visible.length&&<div className="absolute inset-0 grid place-items-center text-white/30">Página vazia. Abra o editor para montar a apresentação.</div>}</div></div>}
  </div>;
}

function Chart({title,children}:{title:string;children:any}){return <div className="flex h-full flex-col p-4"><div className="mb-2 flex items-center justify-between"><p className="truncate text-sm font-black">{title}</p><span className="rounded-full bg-white/5 px-2 py-1 text-[9px] font-black uppercase tracking-[.16em] text-white/35">Comparativo</span></div><div className="min-h-0 flex-1">{children}</div></div>}
