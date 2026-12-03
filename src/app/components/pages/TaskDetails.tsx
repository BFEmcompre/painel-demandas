import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Textarea } from '../ui/textarea';
import { Label } from '../ui/label';
import {
  ArrowLeft,
  Upload,
  CheckCircle,
  Clock,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../lib/supabase';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import {
  PRIORITY_LEVELS,
  priorityLabel,
  priorityBadgeClass,
  normalizePriority,
  type PriorityLevel,
} from '../../lib/priority';
import { awardTaskCompletionPoints } from '../../lib/gamification';
import { CustomTimesEditor } from '../CustomTimesEditor';

type Task = {
  id: string;
  title: string;
  description: string;
  responsible_name: string;
  deadline: string;
  date: string;
  status: 'pending' | 'completed' | 'overdue';
  completed_at: string | null;
  photo_url: string | null;
  observation: string | null;
  recurring_parent_id?: string | null;
  is_recurring?: boolean | null;
  priority?: number | null;
  requires_photo?: boolean | null;
};

type ChecklistItem = {
  id: string;
  text: string;
  completed: boolean;
  check_mode?: 'simple' | 'shift' | 'weekly' | 'biweekly' | 'monthly' | 'interval' | 'times' | null;
  custom_times?: string[] | null;
  time_completions?: Record<string, string> | null;
  requires_morning_check?: boolean | null;
  morning_cutoff?: string | null;
  morning_completed_at?: string | null;
  requires_afternoon_check?: boolean | null;
  afternoon_cutoff?: string | null;
  afternoon_completed_at?: string | null;
  monthly_day?: number | null;
  period_key?: string | null;
  interval_hours?: number | null;
  interval_window_start?: string | null;
  interval_window_end?: string | null;
  interval_completions?: string[] | null;
};

const CHECK_MODE_GROUPS: Array<{ mode: NonNullable<ChecklistItem['check_mode']> | 'simple'; label: string }> = [
  { mode: 'interval', label: 'Contínuo' },
  { mode: 'times', label: 'Horários' },
  { mode: 'simple', label: 'Diário' },
  { mode: 'shift', label: 'Manhã e Tarde' },
  { mode: 'weekly', label: 'Semanal' },
  { mode: 'biweekly', label: 'Quinzenal' },
  { mode: 'monthly', label: 'Mensal' },
];

const BRAZIL_TZ = 'America/Sao_Paulo';

// Transforma o texto cru do log ("marcou (horário 16:30)") numa frase clara +
// a hora exata em que a pessoa marcou e, nos horários personalizados, quanto
// tempo depois (ou antes) do horário previsto isso aconteceu.
function describeLog(log: { action: string; created_at: string }) {
  const unmarked = log.action.startsWith('desmarcou');
  const verb = unmarked ? 'Desmarcou' : 'Marcou';
  const detail = log.action.match(/\(([^)]+)\)/)?.[1] || '';
  const created = new Date(log.created_at);

  const time = created.toLocaleTimeString('pt-BR', {
    timeZone: BRAZIL_TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const date = created.toLocaleDateString('pt-BR', {
    timeZone: BRAZIL_TZ,
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  let sentence = `${verb} o item`;
  let lag: { text: string; late: boolean } | null = null;

  const slot = detail.match(/^horário (\d{2}):(\d{2})$/);
  if (slot) {
    sentence = `${verb} o horário das ${slot[1]}:${slot[2]}`;
    if (!unmarked) {
      const nowHM = created
        .toLocaleTimeString('pt-BR', { timeZone: BRAZIL_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .split(':')
        .map(Number);
      const diff = nowHM[0] * 60 + nowHM[1] - (Number(slot[1]) * 60 + Number(slot[2]));
      if (diff > 5) lag = { text: `${diff} min depois do horário`, late: true };
      else if (diff < 0) lag = { text: `${-diff} min antes do horário`, late: false };
      else lag = { text: 'no horário', late: false };
    }
  } else if (detail === 'manhã' || detail === 'tarde') {
    sentence = `${verb} o turno da ${detail}`;
  } else if (detail === 'checagem contínua') {
    sentence = 'Fez uma checagem contínua';
  }

  return { sentence, time, date, lag, unmarked };
}

type LogRow = { id: string; user_name: string; action: string; created_at: string };

// Uma ação registrada: quem fez, o quê e a hora exata em que foi registrada.
function LogEntry({ log }: { log: LogRow }) {
  const info = describeLog(log);
  return (
    <div className="mb-2 border-b border-white/10 pb-2 last:border-b-0">
      <div style={{ color: '#1f1d1a' }}>
        <strong>{log.user_name}</strong>{' '}
        <span style={{ color: info.unmarked ? '#c2415a' : '#1f1d1a' }}>{info.sentence}</span>
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className="rounded px-1.5 py-0.5 font-bold"
          style={{
            background: 'rgba(34,211,238,.14)',
            color: '#67e8f9',
            border: '1px solid rgba(34,211,238,.35)',
          }}
        >
          registrado às {info.time}
        </span>
        <span style={{ color: '#78726a' }}>{info.date}</span>
        {info.lag && (
          <span className="font-bold" style={{ color: info.lag.late ? '#fbbf24' : '#6ee7b7' }}>
            • {info.lag.text}
          </span>
        )}
      </div>
    </div>
  );
}

// Resumo de um item "Horários fixos": uma linha por horário, na ordem do dia
// (08:00, 10:30, 14:00...), mostrando quando foi marcado e com quanto atraso.
function TimesLogSummary({ item, itemLogs }: { item: ChecklistItem; itemLogs: LogRow[] }) {
  const slots = [...(item.custom_times || [])].sort();
  const completions = item.time_completions || {};

  return (
    <div>
      <p className="mb-1 text-[11px] font-bold uppercase tracking-wide" style={{ color: '#78726a' }}>
        Situação de cada horário
      </p>
      {slots.map((slot) => {
        const doneAt = completions[slot];
        const lastMark = [...itemLogs]
          .filter((log) => log.action === `marcou (horário ${slot})`)
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];
        const source = lastMark || (doneAt ? { action: `marcou (horário ${slot})`, created_at: doneAt, id: '', user_name: '' } : null);
        const info = doneAt && source ? describeLog(source) : null;

        return (
          <div
            key={slot}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-white/10 py-1.5 last:border-b-0"
          >
            <span
              className="min-w-[52px] rounded px-2 py-0.5 text-center font-black"
              style={{ background: 'rgba(255,255,255,.07)', color: '#e0f2fe' }}
            >
              {slot}
            </span>

            {info ? (
              <>
                <span className="font-bold" style={{ color: '#6ee7b7' }}>
                  ✓ marcado às {info.time}
                </span>
                {info.lag && (
                  <span className="font-bold" style={{ color: info.lag.late ? '#fbbf24' : '#6ee7b7' }}>
                    • {info.lag.text}
                  </span>
                )}
                <span style={{ color: '#78726a' }}>
                  {info.date}
                  {lastMark?.user_name ? ` • ${lastMark.user_name}` : ''}
                </span>
              </>
            ) : (
              <span className="font-bold" style={{ color: '#fbbf24' }}>
                ○ ainda não marcado
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

type TaskPhoto = {
  id: string;
  photo_url: string;
};

type NewPhoto = {
  file: File;
  preview: string;
};

export function TaskDetails() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [task, setTask] = useState<Task | null>(null);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [savedPhotos, setSavedPhotos] = useState<TaskPhoto[]>([]);
  const [newPhotos, setNewPhotos] = useState<NewPhoto[]>([]);
  const [observation, setObservation] = useState('');
  const [editingTask, setEditingTask] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editDeadline, setEditDeadline] = useState('');
  const [editPriority, setEditPriority] = useState<PriorityLevel>(3);
  const [editRequiresPhoto, setEditRequiresPhoto] = useState(true);
  const [editChecklist, setEditChecklist] = useState<ChecklistItem[]>([]);
  const [newChecklistText, setNewChecklistText] = useState('');

  const [isAdmin, setIsAdmin] = useState(false);
  const [logs, setLogs] = useState<any[]>([]);

  const [updatingChecklistId, setUpdatingChecklistId] =
    useState<string | null>(null);

  const [clickedChecklistId, setClickedChecklistId] =
    useState<string | null>(null);

  const [hoveredLogItemId, setHoveredLogItemId] =
    useState<string | null>(null);

  const [pinnedLogItemId, setPinnedLogItemId] =
    useState<string | null>(null);

  useEffect(() => {
    loadTask();
  }, []);

  // Re-renderiza a cada 30s pra os horários personalizados "liberarem" sozinhos.
  const [, setClockTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setClockTick((n) => n + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);

  async function loadTask() {
    const { data: authData } = await supabase.auth.getUser();

    if (authData?.user) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', authData.user.id)
        .single();

      const admin = ['admin', 'manager', 'gestor'].includes(
        String(profile?.role).toLowerCase()
      );

      setIsAdmin(admin);
    }

    const { data: logsData } = await supabase
      .from('checklist_item_logs')
      .select('*')
      .eq('task_id', id)
      .order('created_at', { ascending: false });

    setLogs(logsData || []);

    const { data: taskData } = await supabase
      .from('tasks')
      .select('*')
      .eq('id', id)
      .single();

    const { data: checklistData } = await supabase
      .from('checklist_items')
      .select('*')
      .eq('task_id', id);

    const { data: photosData } = await supabase
      .from('task_photos')
      .select('id, photo_url')
      .eq('task_id', id)
      .order('created_at', { ascending: true });

    setTask(taskData);
    setChecklist(checklistData || []);
    setEditChecklist(checklistData || []);
    setSavedPhotos(photosData || []);
    setObservation(taskData?.observation || '');
    setEditTitle(taskData?.title || '');
    setEditDescription(taskData?.description || '');
    setEditDeadline(taskData?.deadline?.split('T')[1]?.slice(0, 5) || '');
    setEditPriority(normalizePriority(taskData?.priority));
    setEditRequiresPhoto(taskData?.requires_photo !== false);

  }

  if (!task) {
    return (
      <p className="text-gray-600 dark:text-[#A1A1A1]">
        Carregando...
      </p>
    );
  }

  const handlePhotoUpload = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);

    if (files.length === 0) return;

    const photos = files.map((file) => ({
      file,
      preview: URL.createObjectURL(file),
    }));

    setNewPhotos((current) => [...current, ...photos]);

    toast.success(`${files.length} foto(s) adicionada(s)`);
  };

  const removeNewPhoto = (index: number) => {
    setNewPhotos((current) =>
      current.filter((_, i) => i !== index)
    );
  };

  const toggleChecklist = async (
    itemId: string,
    current: boolean
  ) => {
    if (!task || updatingChecklistId === itemId) return;

    const nextValue = !current;

    setUpdatingChecklistId(itemId);
    setClickedChecklistId(itemId);

    setChecklist((currentItems) =>
      currentItems.map((item) =>
        item.id === itemId
          ? { ...item, completed: nextValue }
          : item
      )
    );

    setTimeout(() => {
      setClickedChecklistId((currentId) =>
        currentId === itemId ? null : currentId
      );
    }, 500);

    try {
      const { data: authData } =
        await supabase.auth.getUser();

      if (!authData?.user) {
        throw new Error('Usuário não autenticado');
      }

      const { data: profile } = await supabase
        .from('profiles')
        .select('name')
        .eq('id', authData.user.id)
        .single();

      const { error: updateError } = await supabase
        .from('checklist_items')
        .update({ completed: nextValue })
        .eq('id', itemId);

      if (updateError) {
        throw updateError;
      }

      const { error: logError } = await supabase
        .from('checklist_item_logs')
        .insert({
          checklist_item_id: itemId,
          task_id: task.id,
          user_id: authData.user.id,
          user_name: profile?.name || 'Usuário',
          action: nextValue ? 'marcou' : 'desmarcou',
        });

      if (logError) {
        console.error(logError);
      }

      await loadTask();
    } catch (error: any) {
      setChecklist((currentItems) =>
        currentItems.map((item) =>
          item.id === itemId
            ? { ...item, completed: current }
            : item
        )
      );

      toast.error(
        error?.message || 'Erro ao atualizar checklist'
      );
    } finally {
      setUpdatingChecklistId(null);
    }
  };

  const toggleChecklistShift = async (
    itemId: string,
    shift: 'morning' | 'afternoon',
    currentValue: boolean
  ) => {
    if (!task || updatingChecklistId === itemId) return;

    const item = checklist.find((current) => current.id === itemId);
    if (!item) return;

    const nextValue = !currentValue;
    const field = shift === 'morning' ? 'morning_completed_at' : 'afternoon_completed_at';
    const nowIso = nextValue ? new Date().toISOString() : null;
    const nextMorning = shift === 'morning' ? nowIso : item.morning_completed_at;
    const nextAfternoon = shift === 'afternoon' ? nowIso : item.afternoon_completed_at;
    const morningOk = !item.requires_morning_check || Boolean(nextMorning);
    const afternoonOk = !item.requires_afternoon_check || Boolean(nextAfternoon);
    const nextCompleted = morningOk && afternoonOk;

    setUpdatingChecklistId(itemId);

    setChecklist((currentItems) =>
      currentItems.map((current) =>
        current.id === itemId ? { ...current, [field]: nowIso, completed: nextCompleted } : current
      )
    );

    try {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData?.user) throw new Error('Usuário não autenticado');

      const { data: profile } = await supabase
        .from('profiles')
        .select('name')
        .eq('id', authData.user.id)
        .single();

      const { error: updateError } = await supabase
        .from('checklist_items')
        .update({ [field]: nowIso, completed: nextCompleted })
        .eq('id', itemId);

      if (updateError) throw updateError;

      const shiftLabel = shift === 'morning' ? 'manhã' : 'tarde';
      const { error: logError } = await supabase
        .from('checklist_item_logs')
        .insert({
          checklist_item_id: itemId,
          task_id: task.id,
          user_id: authData.user.id,
          user_name: profile?.name || 'Usuário',
          action: `${nextValue ? 'marcou' : 'desmarcou'} (${shiftLabel})`,
        });

      if (logError) {
        console.error(logError);
      }

      await loadTask();
    } catch (error: any) {
      setChecklist((currentItems) =>
        currentItems.map((current) => (current.id === itemId ? item : current))
      );
      toast.error(error?.message || 'Erro ao atualizar checklist');
    } finally {
      setUpdatingChecklistId(null);
    }
  };

  function nowHHMMBrazil() {
    return new Date().toLocaleTimeString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  }

  const toggleChecklistTimeSlot = async (itemId: string, slot: string, currentlyDone: boolean) => {
    if (!task || updatingChecklistId === itemId) return;

    const item = checklist.find((current) => current.id === itemId);
    if (!item) return;

    const nextCompletions: Record<string, string> = { ...(item.time_completions || {}) };
    if (currentlyDone) delete nextCompletions[slot];
    else nextCompletions[slot] = new Date().toISOString();

    const slots = item.custom_times || [];
    const nextCompleted = slots.length > 0 && slots.every((s) => Boolean(nextCompletions[s]));

    setUpdatingChecklistId(itemId);
    setChecklist((currentItems) =>
      currentItems.map((current) =>
        current.id === itemId ? { ...current, time_completions: nextCompletions, completed: nextCompleted } : current
      )
    );

    try {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData?.user) throw new Error('Usuário não autenticado');

      const { data: profile } = await supabase
        .from('profiles')
        .select('name')
        .eq('id', authData.user.id)
        .single();

      const { error: updateError } = await supabase
        .from('checklist_items')
        .update({ time_completions: nextCompletions, completed: nextCompleted })
        .eq('id', itemId);

      if (updateError) throw updateError;

      const { error: logError } = await supabase.from('checklist_item_logs').insert({
        checklist_item_id: itemId,
        task_id: task.id,
        user_id: authData.user.id,
        user_name: profile?.name || 'Usuário',
        action: `${currentlyDone ? 'desmarcou' : 'marcou'} (horário ${slot})`,
      });

      if (logError) console.error(logError);

      await loadTask();
    } catch (error: any) {
      setChecklist((currentItems) => currentItems.map((current) => (current.id === itemId ? item : current)));
      toast.error(error?.message || 'Erro ao atualizar checklist');
    } finally {
      setUpdatingChecklistId(null);
    }
  };

  function isMonthlyItemDue(item: ChecklistItem) {
    if (!item.monthly_day) return true;
    const todayDay = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: 'numeric' });
    return Number(todayDay) === item.monthly_day;
  }

  function todayWeekdayBR() {
    const todayBR = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    return new Date(`${todayBR}T12:00:00`).getDay();
  }

  // Semanal fica ativo o expediente inteiro (não esmaece) — só mostramos um
  // aviso de "vencido" se chegou fim de semana e ninguém marcou ainda.
  function isWeeklyOverdue(item: ChecklistItem) {
    if (item.completed) return false;
    const weekday = todayWeekdayBR();
    return weekday === 0 || weekday === 6;
  }

  function biweeklyHalfLabel(item: ChecklistItem) {
    if (!item.period_key) return '';
    return item.period_key.endsWith('H1') ? '1ª metade do mês' : '2ª metade do mês';
  }

  function nextIntervalDueAt(item: ChecklistItem): Date | null {
    const hours = item.interval_hours || 2;
    const completions = item.interval_completions || [];
    if (completions.length === 0) return null;
    const last = new Date(completions[completions.length - 1]);
    return new Date(last.getTime() + hours * 60 * 60 * 1000);
  }

  function canMarkIntervalNow(item: ChecklistItem) {
    const due = nextIntervalDueAt(item);
    return !due || due.getTime() <= Date.now();
  }

  const markIntervalCheck = async (itemId: string) => {
    if (!task || updatingChecklistId === itemId) return;

    const item = checklist.find((current) => current.id === itemId);
    if (!item) return;

    const nowIso = new Date().toISOString();
    const nextCompletions = [...(item.interval_completions || []), nowIso];

    setUpdatingChecklistId(itemId);

    setChecklist((currentItems) =>
      currentItems.map((current) =>
        current.id === itemId ? { ...current, interval_completions: nextCompletions } : current
      )
    );

    try {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData?.user) throw new Error('Usuário não autenticado');

      const { data: profile } = await supabase
        .from('profiles')
        .select('name')
        .eq('id', authData.user.id)
        .single();

      const { error: updateError } = await supabase
        .from('checklist_items')
        .update({ interval_completions: nextCompletions })
        .eq('id', itemId);

      if (updateError) throw updateError;

      const { error: logError } = await supabase
        .from('checklist_item_logs')
        .insert({
          checklist_item_id: itemId,
          task_id: task.id,
          user_id: authData.user.id,
          user_name: profile?.name || 'Usuário',
          action: 'marcou (checagem contínua)',
        });

      if (logError) {
        console.error(logError);
      }

      await loadTask();
    } catch (error: any) {
      setChecklist((currentItems) =>
        currentItems.map((current) => (current.id === itemId ? item : current))
      );
      toast.error(error?.message || 'Erro ao atualizar checklist');
    } finally {
      setUpdatingChecklistId(null);
    }
  };

  const handleCompleteTask = async () => {
    if (isReadOnlyFixedDailyTask) {
      toast.error(
        'Essa tarefa fixa é de um dia anterior e está disponível apenas para consulta.'
      );

      return;
    }

    const photoIsRequired = task.requires_photo !== false;

    const hasAnyPhoto =
      savedPhotos.length > 0 || newPhotos.length > 0;

    if (photoIsRequired && !hasAnyPhoto) {
      toast.error(
        'Envie pelo menos uma foto antes de concluir'
      );

      return;
    }

    const hasIncompleteChecklist = checklist.some((item) => {
      if (item.check_mode === 'interval') return false;
      if (item.check_mode === 'monthly' && !isMonthlyItemDue(item)) return false;
      return !item.completed;
    });

    if (hasIncompleteChecklist) {
      toast.error(
        'Marque todos os itens do checklist antes de concluir a tarefa'
      );

      return;
    }

    const uploadedPhotos: {
      task_id: string;
      photo_url: string;
    }[] = [];

    for (const photo of newPhotos) {
      const fileExtension =
        photo.file.name.split('.').pop() || 'jpg';

      const fileName = `${task.id}-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2)}.${fileExtension}`;

      const { error: uploadError } =
        await supabase.storage
          .from('task-photos')
          .upload(fileName, photo.file);

      if (uploadError) {
        console.error(uploadError);

        toast.error(
          uploadError.message ||
            'Erro ao enviar uma das fotos'
        );

        return;
      }

      const { data } = supabase.storage
        .from('task-photos')
        .getPublicUrl(fileName);

      uploadedPhotos.push({
        task_id: task.id,
        photo_url: data.publicUrl,
      });
    }

    if (uploadedPhotos.length > 0) {
      const { error: photoError } = await supabase
        .from('task_photos')
        .insert(uploadedPhotos);

      if (photoError) {
        toast.error('Erro ao salvar fotos da tarefa');
        return;
      }
    }

    const firstPhotoUrl =
      savedPhotos[0]?.photo_url ||
      uploadedPhotos[0]?.photo_url ||
      task.photo_url;

    const completedAt = new Date().toLocaleString(
      'sv-SE',
      {
        timeZone: 'America/Sao_Paulo',
      }
    );

    const { error } = await supabase
      .from('tasks')
      .update({
        status: 'completed',
        photo_url: firstPhotoUrl,
        completed_at: completedAt,
        observation,
      })
      .eq('id', task.id);

    if (error) {
      toast.error('Erro ao concluir tarefa');
      return;
    }

    const { data: authData } = await supabase.auth.getUser();

    let successMessage = 'Tarefa concluída!';

    if (authData.user) {
      const rewardResult = await awardTaskCompletionPoints({
        taskId: task.id,
        title: task.title,
        priority: task.priority,
        deadline: task.deadline,
        completedAt: new Date().toISOString(),
        userId: authData.user.id,
      });

      if (!rewardResult.skipped && !rewardResult.error && rewardResult.totalAwarded !== 0) {
        const sign = rewardResult.totalAwarded > 0 ? '+' : '';
        successMessage = `${successMessage} ${sign}${rewardResult.totalAwarded} pontos registrados.`;
      }
    }

    toast.success(successMessage);

    navigate('/minhas-demandas');
  };

  const totalPhotos =
    savedPhotos.length + newPhotos.length;

  const todayBrazil = new Date().toLocaleDateString(
    'sv-SE',
    {
      timeZone: 'America/Sao_Paulo',
    }
  );

  const isFixedDailyTask = Boolean(
    task?.recurring_parent_id
  );

  const isPastTask = task
    ? task.date < todayBrazil
    : false;

  const isReadOnlyFixedDailyTask =
    isFixedDailyTask && isPastTask;

  const canInteractWithTask =
    task?.status !== 'completed' &&
    !isReadOnlyFixedDailyTask;

  function updateEditChecklistText(itemId: string, value: string) {
    setEditChecklist((current) =>
      current.map((item) =>
        item.id === itemId ? { ...item, text: value } : item
      )
    );
  }

  function updateEditChecklistItem(itemId: string, patch: Partial<ChecklistItem>) {
    setEditChecklist((current) =>
      current.map((item) =>
        item.id === itemId ? { ...item, ...patch } : item
      )
    );
  }

  // Copia o tipo de checagem e a configuração dele do item escolhido pra todos
  // os outros (o texto de cada item é preservado). Só vale ao salvar.
  function applyEditRuleToAll(sourceId: string) {
    setEditChecklist((current) => {
      const source = current.find((item) => item.id === sourceId);
      if (!source) return current;
      return current.map((item) => ({
        ...item,
        check_mode: source.check_mode,
        requires_morning_check: source.requires_morning_check,
        morning_cutoff: source.morning_cutoff,
        requires_afternoon_check: source.requires_afternoon_check,
        afternoon_cutoff: source.afternoon_cutoff,
        monthly_day: source.monthly_day,
        interval_hours: source.interval_hours,
        interval_window_start: source.interval_window_start,
        interval_window_end: source.interval_window_end,
        custom_times: source.custom_times ? [...source.custom_times] : null,
      }));
    });
    toast.success('Regra aplicada a todos os itens — clique em "Salvar alterações" pra confirmar.');
  }

  function computePeriodKey(mode: 'weekly' | 'biweekly', date: Date) {
    if (mode === 'weekly') {
      const target = new Date(date.getTime());
      const day = (target.getDay() + 6) % 7;
      target.setDate(target.getDate() - day + 3);
      const firstThursday = new Date(target.getFullYear(), 0, 4);
      const week = 1 + Math.round(((target.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getDay() + 6) % 7)) / 7);
      return `${target.getFullYear()}-${String(week).padStart(2, '0')}`;
    }

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const half = date.getDate() <= 15 ? '1' : '2';
    return `${year}-${month}-H${half}`;
  }

  async function handleAddChecklistItem() {
    if (!task) return;

    if (!newChecklistText.trim()) {
      toast.error('Digite o texto do novo item');
      return;
    }

    const { data, error } = await supabase
      .from('checklist_items')
      .insert({
        task_id: task.id,
        text: newChecklistText.trim(),
        completed: false,
      })
      .select()
      .single();

    if (error || !data) {
      toast.error(error?.message || 'Erro ao adicionar item');
      return;
    }

    setEditChecklist((current) => [...current, data]);
    setChecklist((current) => [...current, data]);
    setNewChecklistText('');
    toast.success('Item adicionado');
  }

  async function handleDeleteChecklistItem(itemId: string) {
    const confirmDelete = window.confirm(
      'Excluir este item do checklist?'
    );

    if (!confirmDelete) return;

    await supabase
      .from('checklist_item_logs')
      .delete()
      .eq('checklist_item_id', itemId);

    const { error } = await supabase
      .from('checklist_items')
      .delete()
      .eq('id', itemId);

    if (error) {
      toast.error(error.message || 'Erro ao excluir item');
      return;
    }

    setEditChecklist((current) =>
      current.filter((item) => item.id !== itemId)
    );

    setChecklist((current) =>
      current.filter((item) => item.id !== itemId)
    );

    toast.success('Item excluído');
  }

  async function handleUpdateTask() {
    if (!task) return;

    if (task.status === 'completed') {
      toast.error('Não é possível editar uma tarefa já concluída.');
      return;
    }

    if (!editTitle || !editDeadline) {
      toast.error('Preencha título e horário limite');
      return;
    }

    const deadlineFull = `${task.date}T${editDeadline}`;

    const updateData: any = {
      title: editTitle,
      description: editDescription,
      deadline: deadlineFull,
      priority: editPriority,
      requires_photo: editRequiresPhoto,
    };

    if (task.is_recurring) {
      updateData.recurring_deadline = editDeadline;
    }

    const { error: taskError } = await supabase
      .from('tasks')
      .update(updateData)
      .eq('id', task.id);

    if (taskError) {
      toast.error(taskError.message || 'Erro ao editar demanda');
      return;
    }

    const recurringTemplateId = task.is_recurring
      ? task.id
      : task.recurring_parent_id;

    if (recurringTemplateId) {
      const templateUpdateData: any = {
        title: editTitle,
        description: editDescription,
        priority: editPriority,
        requires_photo: editRequiresPhoto,
        recurring_deadline: editDeadline,
      };

      await supabase
        .from('tasks')
        .update(templateUpdateData)
        .eq('id', recurringTemplateId);

      const { data: futureChildren } = await supabase
        .from('tasks')
        .select('id, date')
        .eq('recurring_parent_id', recurringTemplateId)
        .gte('date', task.date)
        .neq('status', 'completed');

      if (futureChildren && futureChildren.length > 0) {
        for (const childTask of futureChildren) {
          await supabase
            .from('tasks')
            .update({
              title: editTitle,
              description: editDescription,
              priority: editPriority,
              requires_photo: editRequiresPhoto,
              deadline: `${childTask.date}T${editDeadline}`,
            })
            .eq('id', childTask.id);
        }
      }
    }

    for (const item of editChecklist) {
      if (!item.text.trim()) {
        toast.error('Nenhum item do checklist pode ficar vazio');
        return;
      }

      const mode = item.check_mode || 'simple';

      if (mode === 'times' && (item.custom_times || []).length === 0) {
        toast.error('Adicione ao menos um horário nos itens do tipo "Horários fixos"');
        return;
      }

      const timeSlots = mode === 'times' ? item.custom_times || [] : null;

      const itemUpdate: any = {
        text: item.text.trim(),
        check_mode: mode,
        ...(timeSlots
          ? {
              custom_times: timeSlots,
              completed: timeSlots.every((slot) => Boolean((item.time_completions || {})[slot])),
            }
          : {}),
        requires_morning_check: mode === 'shift' ? Boolean(item.requires_morning_check) : false,
        morning_cutoff: mode === 'shift' && item.requires_morning_check ? item.morning_cutoff : null,
        requires_afternoon_check: mode === 'shift' ? Boolean(item.requires_afternoon_check) : false,
        afternoon_cutoff: mode === 'shift' && item.requires_afternoon_check ? item.afternoon_cutoff : null,
        monthly_day: mode === 'monthly' ? (item.monthly_day || 1) : null,
        interval_hours: mode === 'interval' ? (item.interval_hours || 2) : null,
        interval_window_start: mode === 'interval' ? (item.interval_window_start || '08:00') : null,
        interval_window_end: mode === 'interval' ? (item.interval_window_end || '18:00') : null,
        period_key:
          mode === 'weekly' || mode === 'biweekly'
            ? item.period_key || computePeriodKey(mode, new Date(`${task.date}T12:00:00`))
            : null,
      };

      const { error: itemError } = await supabase
        .from('checklist_items')
        .update(itemUpdate)
        .eq('id', item.id);

      if (itemError) {
        toast.error(itemError.message || 'Erro ao editar checklist');
        return;
      }
    }

    toast.success('Demanda atualizada com sucesso!');
    setEditingTask(false);
    await loadTask();
  }

  async function deleteTaskRelations(taskIds: string[]) {
    if (taskIds.length === 0) return;

    await supabase.from('checklist_item_logs').delete().in('task_id', taskIds);
    await supabase.from('checklist_items').delete().in('task_id', taskIds);
    await supabase.from('task_photos').delete().in('task_id', taskIds);
    await supabase.from('task_alert_views').delete().in('task_id', taskIds);
    await supabase.from('task_responsibles').delete().in('task_id', taskIds);
  }

  async function handleDeleteEverything() {
    if (!task) return;

    const isFixedTask = Boolean(task.is_recurring || task.recurring_parent_id);

    const confirmMessage = isFixedTask
      ? `Tem certeza que deseja excluir completamente a demanda fixa "${task.title}"?\n\nIsso apagará o modelo fixo e todas as repetições já geradas dela.`
      : `Tem certeza que deseja excluir completamente a demanda "${task.title}"?\n\nEssa ação não pode ser desfeita.`;

    const confirmDelete = window.confirm(confirmMessage);

    if (!confirmDelete) return;

    let taskIds: string[] = [task.id];

    if (isFixedTask) {
      const recurringId = task.recurring_parent_id || task.id;

      const { data: relatedTasks, error: relatedError } = await supabase
        .from('tasks')
        .select('id')
        .or(`id.eq.${recurringId},recurring_parent_id.eq.${recurringId}`);

      if (relatedError) {
        toast.error(relatedError.message || 'Erro ao buscar demandas relacionadas');
        return;
      }

      taskIds = relatedTasks?.map((item) => item.id) || [];
    }

    if (taskIds.length === 0) {
      toast.error('Nenhuma demanda encontrada para excluir');
      return;
    }

    await deleteTaskRelations(taskIds);

    const { error } = await supabase
      .from('tasks')
      .delete()
      .in('id', taskIds);

    if (error) {
      toast.error(error.message || 'Erro ao excluir demanda');
      return;
    }

    toast.success('Demanda excluída com sucesso!');
    navigate('/');
  }

  return (
    <div className="max-w-3xl min-h-screen bg-white dark:bg-[#0B0B0B] text-gray-900 dark:text-white p-1">

      <button
        onClick={() => navigate(-1)}
        className="
          flex
          items-center
          gap-2
          text-gray-600
          dark:text-[#A1A1A1]
          hover:text-black
          dark:hover:text-white
          mb-6
          transition-colors
        "
      >
        <ArrowLeft className="w-4 h-4" />
        Voltar
      </button>

      <Card className="
        p-6
        mb-6
        bg-white
        dark:bg-[#121212]
        border
        border-gray-200
        dark:border-[#1F1F1F]
      ">

        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">
            {task.title}
          </h1>

          <span className={`px-2 py-1 text-xs rounded-full font-medium ${priorityBadgeClass(task.priority)}`}>
            {priorityLabel(task.priority)}
          </span>
        </div>

        <p className="text-gray-600 dark:text-[#A1A1A1] mt-2">
          {task.description}
        </p>

        <p className="text-sm mt-3 text-gray-600 dark:text-[#A1A1A1]">
          Prazo:{' '}
          {new Date(task.deadline).toLocaleTimeString(
            'pt-BR',
            {
              hour: '2-digit',
              minute: '2-digit',
            }
          )}
        </p>

        {task.status === 'overdue' &&
          !isReadOnlyFixedDailyTask && (
            <p className="text-sm text-red-600 dark:text-red-400 mt-2">
              Tarefa atrasada — ainda pode ser concluída.
            </p>
          )}

        {task.status === 'overdue' &&
          isReadOnlyFixedDailyTask && (
            <p className="text-sm text-red-600 dark:text-red-400 mt-2">
              Tarefa fixa atrasada — disponível apenas para consulta.
            </p>
          )}
      </Card>

      {isAdmin && (
        <Card className="p-6 mb-6 bg-white dark:bg-[#121212] border border-gray-200 dark:border-[#1F1F1F]">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="font-semibold text-gray-900 dark:text-white">
                Ações do ADM
              </h2>
              <p className="text-sm text-gray-500 dark:text-[#A1A1A1]">
                Edite ou exclua completamente esta demanda.
              </p>
            </div>

            {task.status !== 'completed' && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingTask((current) => !current)}
              >
                {editingTask ? 'Cancelar edição' : 'Editar demanda'}
              </Button>
            )}
          </div>

          {task.status === 'completed' && (
            <div className="p-3 mb-4 rounded-lg bg-gray-100 dark:bg-[#181818] border border-gray-200 dark:border-[#1F1F1F] text-sm text-gray-700 dark:text-[#A1A1A1]">
              Esta tarefa já foi concluída, por isso não pode ser editada.
            </div>
          )}

          {editingTask && task.status !== 'completed' && (
            <div className="flow-task-edit-scroll space-y-5">
              <div>
                <Label className="text-gray-900 dark:text-white">
                  Título
                </Label>
                <input
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full border rounded px-3 py-2 mt-1 bg-white border-gray-300 text-gray-900 dark:bg-[#181818] dark:border-[#2A2A2A] dark:text-white"
                />
              </div>

              <div>
                <Label className="text-gray-900 dark:text-white">
                  Descrição
                </Label>
                <Textarea
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="mt-1 bg-white border-gray-300 text-gray-900 dark:bg-[#181818] dark:border-[#2A2A2A] dark:text-white"
                />
              </div>

              <div>
                <Label className="text-gray-900 dark:text-white">
                  Horário limite
                </Label>
                <input
                  type="time"
                  value={editDeadline}
                  onChange={(e) => setEditDeadline(e.target.value)}
                  className="w-full border rounded px-3 py-2 mt-1 bg-white border-gray-300 text-gray-900 dark:bg-[#181818] dark:border-[#2A2A2A] dark:text-white"
                />
              </div>

              <div>
                <Label className="text-gray-900 dark:text-white">
                  Prioridade
                </Label>

                <Select
                  value={String(editPriority)}
                  onValueChange={(value) =>
                    setEditPriority(Number(value) as PriorityLevel)
                  }
                >
                  <SelectTrigger className="w-full mt-1 bg-white border-gray-300 text-gray-900 dark:bg-[#181818] dark:border-[#2A2A2A] dark:text-white">
                    <SelectValue placeholder="Prioridade" />
                  </SelectTrigger>

                  <SelectContent className="dark:bg-[#181818] dark:border-[#2A2A2A]">
                    {PRIORITY_LEVELS.map((level) => (
                      <SelectItem key={level} value={String(level)}>
                        {priorityLabel(level)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center gap-3 p-3 bg-blue-50 dark:bg-[#181818] border border-blue-100 dark:border-[#2A2A2A] rounded-lg">
                <Checkbox
                  checked={editRequiresPhoto}
                  onCheckedChange={(checked) =>
                    setEditRequiresPhoto(Boolean(checked))
                  }
                />

                <div>
                  <p className="font-medium text-gray-900 dark:text-white">
                    Exigir foto para concluir
                  </p>

                  <p className="text-sm text-gray-600 dark:text-[#A1A1A1]">
                    Se desmarcado, o responsável poderá concluir sem anexar foto.
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <Label className="text-gray-900 dark:text-white">
                  Checklist
                </Label>

                {editChecklist.length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-[#A1A1A1]">
                    Nenhum item no checklist.
                  </p>
                ) : (
                  editChecklist.map((item) => {
                    const mode = item.check_mode || 'simple';
                    return (
                      <div key={item.id} className="space-y-2 rounded-2xl border border-gray-200 p-3 dark:border-[#2A2A2A]">
                        <div className="flex gap-2">
                          <input
                            value={item.text}
                            onChange={(e) =>
                              updateEditChecklistText(item.id, e.target.value)
                            }
                            className="flex-1 border rounded px-3 py-2 bg-white border-gray-300 text-gray-900 dark:bg-[#181818] dark:border-[#2A2A2A] dark:text-white"
                          />

                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => handleDeleteChecklistItem(item.id)}
                            className="text-red-600 dark:text-red-400 border-red-200 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/30"
                          >
                            Remover
                          </Button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pl-1">
                          <Label className="text-xs text-gray-600 dark:text-[#A1A1A1]">Frequência</Label>
                          <Select
                            value={mode}
                            onValueChange={(value) => updateEditChecklistItem(item.id, { check_mode: value as ChecklistItem['check_mode'] })}
                          >
                            <SelectTrigger className="h-8 w-48 bg-white text-xs dark:bg-[#181818] border-gray-300 dark:border-[#2A2A2A] text-gray-900 dark:text-white">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="interval">Contínuo (a cada X horas)</SelectItem>
                              <SelectItem value="times">Horários fixos (lembretes)</SelectItem>
                              <SelectItem value="simple">Diário (uma marcação)</SelectItem>
                              <SelectItem value="shift">Manhã e Tarde</SelectItem>
                              <SelectItem value="weekly">Semanal (segunda a sexta)</SelectItem>
                              <SelectItem value="biweekly">Quinzenal (1ª e 2ª metade do mês)</SelectItem>
                              <SelectItem value="monthly">Mensal (um dia do mês)</SelectItem>
                            </SelectContent>
                          </Select>

                          {editChecklist.length > 1 && (
                            <button
                              type="button"
                              onClick={() => applyEditRuleToAll(item.id)}
                              className="h-8 rounded-md border border-blue-400/40 bg-blue-500/10 px-3 text-xs font-bold text-blue-600 transition-colors hover:bg-blue-500/20 dark:text-blue-300"
                            >
                              Aplicar esta regra a todos os itens
                            </button>
                          )}
                        </div>

                        {mode === 'shift' && (
                          <div className="flex flex-wrap items-center gap-4 pl-1 text-xs text-gray-600 dark:text-[#A1A1A1]">
                            <label className="flex items-center gap-1.5">
                              <Checkbox
                                checked={Boolean(item.requires_morning_check)}
                                onCheckedChange={(checked) => updateEditChecklistItem(item.id, { requires_morning_check: Boolean(checked) })}
                              />
                              Manhã, até
                              <input
                                type="time"
                                disabled={!item.requires_morning_check}
                                value={item.morning_cutoff || '12:00'}
                                onChange={(e) => updateEditChecklistItem(item.id, { morning_cutoff: e.target.value })}
                                className="h-7 w-24 rounded border px-2 text-xs bg-white border-gray-300 dark:bg-[#181818] dark:border-[#2A2A2A] text-gray-900 dark:text-white"
                              />
                            </label>

                            <label className="flex items-center gap-1.5">
                              <Checkbox
                                checked={Boolean(item.requires_afternoon_check)}
                                onCheckedChange={(checked) => updateEditChecklistItem(item.id, { requires_afternoon_check: Boolean(checked) })}
                              />
                              Tarde, até
                              <input
                                type="time"
                                disabled={!item.requires_afternoon_check}
                                value={item.afternoon_cutoff || '18:00'}
                                onChange={(e) => updateEditChecklistItem(item.id, { afternoon_cutoff: e.target.value })}
                                className="h-7 w-24 rounded border px-2 text-xs bg-white border-gray-300 dark:bg-[#181818] dark:border-[#2A2A2A] text-gray-900 dark:text-white"
                              />
                            </label>
                          </div>
                        )}

                        {mode === 'weekly' && (
                          <p className="pl-1 text-xs text-gray-600 dark:text-[#A1A1A1]">
                            Fica ativo o expediente inteiro, de segunda a sexta — uma marcação resolve a semana toda.
                          </p>
                        )}

                        {mode === 'biweekly' && (
                          <p className="pl-1 text-xs text-gray-600 dark:text-[#A1A1A1]">
                            Precisa de uma marcação por metade do mês (dias 1–15 e 16–fim).
                          </p>
                        )}

                        {mode === 'monthly' && (
                          <div className="flex flex-wrap items-center gap-2 pl-1 text-xs text-gray-600 dark:text-[#A1A1A1]">
                            <span>Libera pra marcar no dia</span>
                            <input
                              type="number"
                              min={1}
                              max={31}
                              value={item.monthly_day || 1}
                              onChange={(e) => updateEditChecklistItem(item.id, { monthly_day: Math.min(31, Math.max(1, Number(e.target.value) || 1)) })}
                              className="h-7 w-16 rounded border px-2 text-xs bg-white border-gray-300 dark:bg-[#181818] dark:border-[#2A2A2A] text-gray-900 dark:text-white"
                            />
                            <span>de cada mês</span>
                          </div>
                        )}

                        {mode === 'times' && (
                          <div className="pl-1">
                            <CustomTimesEditor
                              times={item.custom_times || []}
                              onChange={(next) => updateEditChecklistItem(item.id, { custom_times: next })}
                            />
                          </div>
                        )}

                        {mode === 'interval' && (
                          <div className="flex flex-wrap items-center gap-2 pl-1 text-xs text-gray-600 dark:text-[#A1A1A1]">
                            <span>Precisa marcar a cada</span>
                            <input
                              type="number"
                              min={1}
                              max={12}
                              value={item.interval_hours || 2}
                              onChange={(e) => updateEditChecklistItem(item.id, { interval_hours: Math.max(1, Number(e.target.value) || 1) })}
                              className="h-7 w-16 rounded border px-2 text-xs bg-white border-gray-300 dark:bg-[#181818] dark:border-[#2A2A2A] text-gray-900 dark:text-white"
                            />
                            <span>hora(s), entre</span>
                            <input
                              type="time"
                              value={item.interval_window_start || '08:00'}
                              onChange={(e) => updateEditChecklistItem(item.id, { interval_window_start: e.target.value })}
                              className="h-7 w-24 rounded border px-2 text-xs bg-white border-gray-300 dark:bg-[#181818] dark:border-[#2A2A2A] text-gray-900 dark:text-white"
                            />
                            <span>e</span>
                            <input
                              type="time"
                              value={item.interval_window_end || '18:00'}
                              onChange={(e) => updateEditChecklistItem(item.id, { interval_window_end: e.target.value })}
                              className="h-7 w-24 rounded border px-2 text-xs bg-white border-gray-300 dark:bg-[#181818] dark:border-[#2A2A2A] text-gray-900 dark:text-white"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })
                )}

                <div className="flex gap-2">
                  <input
                    value={newChecklistText}
                    onChange={(e) => setNewChecklistText(e.target.value)}
                    placeholder="Novo item do checklist"
                    className="flex-1 border rounded px-3 py-2 bg-white border-gray-300 text-gray-900 dark:bg-[#181818] dark:border-[#2A2A2A] dark:text-white"
                  />

                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleAddChecklistItem}
                  >
                    Adicionar
                  </Button>
                </div>
              </div>

              <div className="flow-task-edit-actions">
                <Button
                  type="button"
                  onClick={handleUpdateTask}
                  className="flow-primary-button"
                >
                  Salvar alterações
                </Button>
              </div>
            </div>
          )}

          <div className="flex justify-end mt-5 pt-5 border-t border-gray-200 dark:border-[#1F1F1F]">
            <Button
              type="button"
              variant="outline"
              onClick={handleDeleteEverything}
              className="text-red-700 dark:text-red-300 border-red-300 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-950/30"
            >
              Excluir demanda completamente
            </Button>
          </div>
        </Card>
      )}

      <Card className="
        p-6
        mb-6
        bg-white
        dark:bg-[#121212]
        border
        border-gray-200
        dark:border-[#1F1F1F]
      ">

        <h2 className="font-semibold mb-3 text-gray-900 dark:text-white">
          Checklist
        </h2>

        {isReadOnlyFixedDailyTask && (
          <div className="
            p-3
            bg-gray-100
            dark:bg-[#181818]
            border
            border-gray-200
            dark:border-[#1F1F1F]
            rounded-lg
            text-sm
            text-gray-700
            dark:text-[#A1A1A1]
          ">
            Esta é uma tarefa fixa de um dia anterior.
            Ela está disponível apenas para consulta.
          </div>
        )}

        {CHECK_MODE_GROUPS.map((group) => {
          const groupItems = checklist.filter((c) => (c.check_mode || 'simple') === group.mode);
          if (groupItems.length === 0) return null;

          return (
            <div key={group.mode} className="mb-4">
              <p className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-gray-500 dark:text-[#707070]">
                {group.label}
              </p>

              {groupItems.map((item) => {
          const itemLogs = logs.filter(
            (log) =>
              log.checklist_item_id === item.id
          );

          const isUpdating =
            updatingChecklistId === item.id;

          const wasClicked =
            clickedChecklistId === item.id;

          const showLog =
            isAdmin &&
            itemLogs.length > 0 &&
            (hoveredLogItemId === item.id ||
              pinnedLogItemId === item.id);

          return (
            <div
              key={item.id}
              className="relative mb-2"
              onMouseEnter={() =>
                setHoveredLogItemId(item.id)
              }
              onMouseLeave={() =>
                setHoveredLogItemId(null)
              }
            >
              <div
                className={`
                  flex
                  items-center
                  gap-2
                  rounded-lg
                  p-2
                  transition-all
                  ${
                    wasClicked
                      ? 'bg-blue-50 dark:bg-blue-500/10 ring-1 ring-blue-200 dark:ring-blue-500/20'
                      : ''
                  }
                  ${isUpdating ? 'opacity-80' : ''}
                `}
              >
                {item.check_mode === 'times' ? (
                  <div className="flex flex-1 flex-col gap-2">
                    <span
                      className={
                        item.completed
                          ? 'line-through text-gray-500 dark:text-[#707070]'
                          : 'text-gray-900 dark:text-white'
                      }
                    >
                      {item.text}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {(item.custom_times || []).map((slot) => {
                        const doneAt = (item.time_completions || {})[slot];
                        const reached = nowHHMMBrazil() >= slot;
                        const doneLabel = doneAt
                          ? new Date(doneAt).toLocaleTimeString('pt-BR', {
                              timeZone: 'America/Sao_Paulo',
                              hour: '2-digit',
                              minute: '2-digit',
                              hourCycle: 'h23',
                            })
                          : '';
                        const late = !doneAt && reached;
                        return (
                          <button
                            key={slot}
                            type="button"
                            disabled={!canInteractWithTask || isUpdating || (!doneAt && !reached)}
                            onClick={() => toggleChecklistTimeSlot(item.id, slot, Boolean(doneAt))}
                            title={doneAt ? `Marcado às ${doneLabel} (clique pra desmarcar)` : reached ? 'Marcar este horário' : 'Ainda não chegou o horário'}
                            className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition-all hover:brightness-125 disabled:cursor-not-allowed"
                            style={
                              doneAt
                                ? {
                                    color: '#6ee7b7',
                                    borderColor: 'rgba(52,211,153,.6)',
                                    background: 'rgba(16,185,129,.18)',
                                  }
                                : late
                                  ? {
                                      color: '#fde68a',
                                      borderColor: '#f59e0b',
                                      background: 'rgba(245,158,11,.24)',
                                      boxShadow: '0 0 14px rgba(245,158,11,.35)',
                                    }
                                  : {
                                      color: '#78726a',
                                      borderColor: 'rgba(138,164,191,.35)',
                                      background: 'transparent',
                                      opacity: 0.8,
                                    }
                            }
                          >
                            {doneAt ? '✓' : late ? '●' : '○'} {slot}
                            {doneAt && <span className="font-normal opacity-70">(feito {doneLabel})</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : item.check_mode === 'shift' ? (
                  <div className="flex flex-1 flex-wrap items-center gap-x-4 gap-y-1">
                    <span
                      className={
                        item.completed
                          ? 'line-through text-gray-500 dark:text-[#707070]'
                          : 'text-gray-900 dark:text-white'
                      }
                    >
                      {item.text}
                    </span>

                    {item.requires_morning_check && (
                      <label className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-[#A1A1A1]">
                        <Checkbox
                          checked={Boolean(item.morning_completed_at)}
                          onCheckedChange={() =>
                            toggleChecklistShift(item.id, 'morning', Boolean(item.morning_completed_at))
                          }
                          disabled={!canInteractWithTask || isUpdating}
                        />
                        Manhã{item.morning_cutoff ? ` (até ${item.morning_cutoff.slice(0, 5)})` : ''}
                      </label>
                    )}

                    {item.requires_afternoon_check && (
                      <label className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-[#A1A1A1]">
                        <Checkbox
                          checked={Boolean(item.afternoon_completed_at)}
                          onCheckedChange={() =>
                            toggleChecklistShift(item.id, 'afternoon', Boolean(item.afternoon_completed_at))
                          }
                          disabled={!canInteractWithTask || isUpdating}
                        />
                        Tarde{item.afternoon_cutoff ? ` (até ${item.afternoon_cutoff.slice(0, 5)})` : ''}
                      </label>
                    )}
                  </div>
                ) : item.check_mode === 'weekly' ? (
                  (() => {
                    const overdue = isWeeklyOverdue(item);
                    return (
                      <div className="flex flex-1 items-center gap-2">
                        <Checkbox
                          checked={item.completed}
                          onCheckedChange={() => toggleChecklist(item.id, item.completed)}
                          disabled={!canInteractWithTask || isUpdating}
                        />
                        <span className={item.completed ? 'line-through text-gray-500 dark:text-[#707070]' : 'text-gray-900 dark:text-white'}>
                          {item.text}
                        </span>
                        <span className={`text-xs ${overdue ? 'font-bold text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-[#707070]'}`}>
                          {overdue ? '(vencido — não marcado até sexta)' : '(vale a semana toda, até sexta)'}
                        </span>
                      </div>
                    );
                  })()
                ) : item.check_mode === 'biweekly' ? (
                  <div className="flex flex-1 items-center gap-2">
                    <Checkbox
                      checked={item.completed}
                      onCheckedChange={() => toggleChecklist(item.id, item.completed)}
                      disabled={!canInteractWithTask || isUpdating}
                    />
                    <span className={item.completed ? 'line-through text-gray-500 dark:text-[#707070]' : 'text-gray-900 dark:text-white'}>
                      {item.text}
                    </span>
                    <span className="text-xs text-gray-500 dark:text-[#707070]">
                      ({biweeklyHalfLabel(item)})
                    </span>
                  </div>
                ) : item.check_mode === 'monthly' ? (
                  (() => {
                    const due = isMonthlyItemDue(item);
                    return (
                      <div className={`flex flex-1 items-center gap-2 ${due ? '' : 'opacity-40'}`}>
                        <Checkbox
                          checked={item.completed}
                          onCheckedChange={() => toggleChecklist(item.id, item.completed)}
                          disabled={!due || !canInteractWithTask || isUpdating}
                        />
                        <span className={item.completed ? 'line-through text-gray-500 dark:text-[#707070]' : 'text-gray-900 dark:text-white'}>
                          {item.text}
                        </span>
                        <span className="text-xs text-gray-500 dark:text-[#707070]">
                          {due ? '(disponível hoje)' : `(disponível dia ${item.monthly_day})`}
                        </span>
                      </div>
                    );
                  })()
                ) : item.check_mode === 'interval' ? (
                  (() => {
                    const completions = item.interval_completions || [];
                    const canMarkNow = canMarkIntervalNow(item);
                    const due = nextIntervalDueAt(item);
                    return (
                      <div className="flex flex-1 flex-wrap items-center gap-3">
                        <span className="text-gray-900 dark:text-white">{item.text}</span>
                        <span className="text-xs text-gray-500 dark:text-[#707070]">
                          {completions.length}x hoje
                          {!canMarkNow && due ? ` · próxima às ${due.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => markIntervalCheck(item.id)}
                          disabled={!canMarkNow || !canInteractWithTask || isUpdating}
                          className="h-7 bg-white text-xs dark:bg-[#181818] border-gray-300 dark:border-[#2A2A2A]"
                        >
                          Marcar checagem
                        </Button>
                      </div>
                    );
                  })()
                ) : (
                  <>
                    <div
                      className={`transition-transform ${
                        wasClicked
                          ? 'scale-110'
                          : 'scale-100'
                      }`}
                    >
                      <Checkbox
                        checked={item.completed}
                        onCheckedChange={() =>
                          toggleChecklist(
                            item.id,
                            item.completed
                          )
                        }
                        disabled={
                          !canInteractWithTask ||
                          isUpdating
                        }
                      />
                    </div>

                    <span
                      className={
                        item.completed
                          ? 'line-through text-gray-500 dark:text-[#707070]'
                          : 'text-gray-900 dark:text-white'
                      }
                    >
                      {item.text}
                    </span>
                  </>
                )}

                {isUpdating && (
                  <span className="text-xs text-blue-600 dark:text-blue-400 ml-2">
                    Salvando...
                  </span>
                )}

                {isAdmin &&
                  itemLogs.length > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();

                        setPinnedLogItemId(
                          (current) =>
                            current === item.id
                              ? null
                              : item.id
                        );
                      }}
                      className="
                        ml-auto
                        text-xs
                        text-blue-600
                        dark:text-blue-400
                        hover:underline
                      "
                    >
                      {pinnedLogItemId === item.id
                        ? 'Desfixar log'
                        : 'Fixar log'}
                    </button>
                  )}
              </div>

              {showLog && (
                <div className="
                  ml-8
                  mt-1
                  mb-3
                  max-h-72
                  overflow-y-auto
                  bg-white
                  dark:bg-[#181818]
                  border
                  border-gray-200
                  dark:border-[#1F1F1F]
                  shadow-lg
                  rounded-lg
                  p-3
                  z-50
                  text-xs
                ">

                  <div className="flex items-center justify-between mb-2">

                    <strong className="text-gray-900 dark:text-white">
                      Histórico do checklist{' '}
                      <span style={{ color: '#78726a', fontWeight: 400 }}>
                        {item.check_mode === 'times'
                          ? `(${itemLogs.length} ações • por horário)`
                          : `(${itemLogs.length} • mais recente primeiro)`}
                      </span>
                    </strong>

                    {pinnedLogItemId === item.id && (
                      <button
                        type="button"
                        onClick={() =>
                          setPinnedLogItemId(null)
                        }
                        className="
                          text-gray-500
                          dark:text-[#A1A1A1]
                          hover:text-black
                          dark:hover:text-white
                        "
                      >
                        Fechar
                      </button>
                    )}

                  </div>

                  {item.check_mode === 'times' ? (
                    <>
                      <TimesLogSummary item={item} itemLogs={itemLogs} />
                      <details className="mt-2">
                        <summary
                          className="cursor-pointer text-[11px]"
                          style={{ color: '#78726a' }}
                        >
                          Ver todas as ações ({itemLogs.length}), da mais antiga pra mais recente
                        </summary>
                        <div className="mt-2">
                          {[...itemLogs]
                            .sort(
                              (a, b) =>
                                new Date(a.created_at).getTime() -
                                new Date(b.created_at).getTime()
                            )
                            .map((log) => (
                              <LogEntry key={log.id} log={log} />
                            ))}
                        </div>
                      </details>
                    </>
                  ) : (
                    [...itemLogs]
                      .sort(
                        (a, b) =>
                          new Date(b.created_at).getTime() -
                          new Date(a.created_at).getTime()
                      )
                      .map((log) => <LogEntry key={log.id} log={log} />)
                  )}
                </div>
              )}
            </div>
          );
              })}
            </div>
          );
        })}

        <div className="
          mt-4
          p-3
          bg-blue-50
          dark:bg-blue-950/20
          border
          border-blue-100
          dark:border-blue-900/30
          rounded-lg
          flex
          items-center
          gap-2
          text-sm
          text-blue-800
          dark:text-blue-300
        ">

          <Clock className="w-4 h-4" />

          <span>
            {
              checklist.filter((c) => c.completed)
                .length
            }{' '}
            de {checklist.length} itens concluídos
          </span>

        </div>
      </Card>
               <Card className="p-6 mb-6 bg-white dark:bg-[#121212] border border-gray-200 dark:border-[#1F1F1F]">
        <h2 className="font-semibold mb-3 text-gray-900 dark:text-white">
          Imagens para verificação
        </h2>

        {totalPhotos > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
            {savedPhotos.map((photo) => (
              <a
                key={photo.id}
                href={photo.photo_url}
                target="_blank"
                rel="noreferrer"
                className="block border border-gray-200 dark:border-[#1F1F1F] rounded-lg overflow-hidden"
              >
                <img
                  src={photo.photo_url}
                  className="w-full h-32 object-cover"
                  alt="Comprovação"
                />
              </a>
            ))}

            {newPhotos.map((photo, index) => (
              <div
                key={photo.preview}
                className="relative border border-gray-200 dark:border-[#1F1F1F] rounded-lg overflow-hidden"
              >
                <img
                  src={photo.preview}
                  className="w-full h-32 object-cover"
                  alt="Nova comprovação"
                />

                {task.status !== 'completed' && (
                  <button
                    type="button"
                    onClick={() => removeNewPhoto(index)}
                    className="absolute top-2 right-2 bg-white dark:bg-[#181818] rounded-full p-1 shadow"
                  >
                    <X className="w-4 h-4 text-red-600 dark:text-red-400" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {canInteractWithTask && (
          <label className="block">
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={handlePhotoUpload}
              className="hidden"
            />

            <div className="border-2 border-dashed border-gray-300 dark:border-[#2A2A2A] rounded-lg p-8 text-center hover:border-gray-400 dark:hover:border-[#3A3A3A] hover:bg-gray-50 dark:hover:bg-[#181818] transition-colors cursor-pointer">
              <Upload className="w-10 h-10 mx-auto mb-3 text-gray-400 dark:text-[#707070]" />

              <p className="text-gray-600 dark:text-white font-medium">
                Clique para enviar uma ou mais fotos
              </p>

              <p className="text-sm text-gray-500 dark:text-[#A1A1A1]">
                PNG, JPG ou WEBP
              </p>
            </div>
          </label>
        )}

        {task.requires_photo !== false ? (
          <div className="mt-4 p-3 bg-yellow-50 dark:bg-yellow-500/10 border border-yellow-200 dark:border-yellow-500/20 rounded-lg">
            <p className="text-sm text-yellow-800 dark:text-yellow-300 font-medium">
              É obrigatório enviar pelo menos uma foto para concluir.
            </p>
          </div>
        ) : (
          <div className="mt-4 p-3 bg-gray-100 dark:bg-[#181818] border border-gray-200 dark:border-[#1F1F1F] rounded-lg">
            <p className="text-sm text-gray-600 dark:text-[#A1A1A1]">
              O envio de foto é opcional para esta demanda.
            </p>
          </div>
        )}
      </Card>

      <Card className="p-6 mb-6 bg-white dark:bg-[#121212] border border-gray-200 dark:border-[#1F1F1F]">
        <Label className="text-gray-900 dark:text-white">
          Observação
        </Label>

        <Textarea
          value={observation}
          onChange={(e) => setObservation(e.target.value)}
          disabled={!canInteractWithTask}
          className="mt-2 bg-white border-gray-300 text-gray-900 dark:bg-[#181818] dark:border-[#2A2A2A] dark:text-white"
        />
      </Card>

      {canInteractWithTask && (
        <Button
          onClick={handleCompleteTask}
          className="bg-green-600 hover:bg-green-700 text-white"
        >
          <CheckCircle className="w-4 h-4 mr-2" />
          Concluir Tarefa
        </Button>
      )}
    </div>
  );
}
