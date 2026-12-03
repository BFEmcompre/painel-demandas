import { useEffect, useState } from 'react';
import { CheckCircle2, Clock3, Columns3, List, AlertTriangle, Inbox, type LucideIcon } from 'lucide-react';
import { normalizePriority, priorityLabel } from '../lib/priority';

export type BoardTask = {
  id: string;
  title: string;
  description?: string | null;
  responsible_name?: string | null;
  deadline: string;
  status: 'pending' | 'completed' | 'overdue';
  priority?: number | null;
};

export type BoardColumn = {
  key: 'overdue' | 'pending' | 'completed';
  label: string;
  tasks: BoardTask[];
  emptyText?: string;
};

const TONES: Record<BoardColumn['key'], { icon: LucideIcon; hint: string }> = {
  overdue: { icon: AlertTriangle, hint: 'Precisam de atenção agora' },
  pending: { icon: Clock3, hint: 'Em andamento hoje' },
  completed: { icon: CheckCircle2, hint: 'Entregues hoje' },
};

function initials(name?: string | null) {
  const letters = (name || '')
    .split(' ')
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
  return letters || '—';
}

function formatTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

type TaskBoardProps = {
  columns: BoardColumn[];
  onOpen: (task: BoardTask) => void;
};

export function TaskBoard({ columns, onOpen }: TaskBoardProps) {
  return (
    <div
      className="flow-kanban"
      style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}
    >
      {columns.map((column) => {
        const tone = TONES[column.key];
        const Icon = tone.icon;
        return (
          <section key={column.key} className={`flow-kanban-col is-${column.key}`}>
            <header className="flow-kanban-head">
              <span className="flow-kanban-head-icon"><Icon className="h-4 w-4" /></span>
              <div className="min-w-0">
                <h3>{column.label}</h3>
                <p>{tone.hint}</p>
              </div>
              <span className="flow-kanban-count">{column.tasks.length}</span>
            </header>

            <div className="flow-kanban-list">
              {column.tasks.length === 0 ? (
                <div className="flow-kanban-empty">
                  <Inbox className="h-5 w-5" />
                  <span>{column.emptyText || 'Nada por aqui.'}</span>
                </div>
              ) : (
                column.tasks.map((task) => {
                  const priority = normalizePriority(task.priority);
                  return (
                    <article
                      key={task.id}
                      className={`flow-kanban-card priority-${priority}`}
                      onClick={() => onOpen(task)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          onOpen(task);
                        }
                      }}
                      role="button"
                      tabIndex={0}
                    >
                      <div className="flow-kanban-card-top">
                        {priority > 0 ? (
                          <span className={`flow-kanban-priority priority-${priority}`}>
                            <i /> {priorityLabel(priority)}
                          </span>
                        ) : (
                          <span className="flow-kanban-priority priority-0"><i /> Sem prioridade</span>
                        )}
                      </div>
                      <h4>{task.title}</h4>
                      {task.description ? <p>{task.description}</p> : null}
                      <footer>
                        <span className="flow-kanban-person" title={task.responsible_name || ''}>
                          <b>{initials(task.responsible_name)}</b>
                          <em>{(task.responsible_name || 'Sem responsável').split(' ')[0]}</em>
                        </span>
                        <span className="flow-kanban-time">
                          <Clock3 className="h-3 w-3" />
                          {formatTime(task.deadline)}
                        </span>
                      </footer>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export type TaskView = 'list' | 'board';

const STORAGE_KEY = 'flow-task-view';

/** Guarda a escolha (lista/quadro) no navegador para lembrar na próxima visita. */
export function useTaskView(): [TaskView, (view: TaskView) => void] {
  const [view, setView] = useState<TaskView>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'board' ? 'board' : 'list';
    } catch {
      return 'list';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, view);
    } catch {
      // armazenamento indisponível: segue sem persistir
    }
  }, [view]);

  return [view, setView];
}

export function TaskViewToggle({ view, onChange }: { view: TaskView; onChange: (view: TaskView) => void }) {
  return (
    <div className="flow-segmented" role="tablist" aria-label="Modo de visualização">
      <button type="button" role="tab" aria-selected={view === 'list'} className={view === 'list' ? 'is-active' : ''} onClick={() => onChange('list')}>
        <List className="h-3.5 w-3.5" /> Lista
      </button>
      <button type="button" role="tab" aria-selected={view === 'board'} className={view === 'board' ? 'is-active' : ''} onClick={() => onChange('board')}>
        <Columns3 className="h-3.5 w-3.5" /> Quadro
      </button>
    </div>
  );
}
