import { useState } from 'react';
import { Plus, X } from 'lucide-react';

// Lista editável de horários "HH:MM" (ex.: 08:00, 11:30, 16:00, 17:00).
export function CustomTimesEditor({
  times,
  onChange,
}: {
  times: string[];
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState('');

  function add() {
    if (!/^\d{2}:\d{2}$/.test(draft)) return;
    if (!times.includes(draft)) onChange([...times, draft].sort());
    setDraft('');
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-[#A1A1A1]">
      <span>Lembrar às</span>

      {times.length === 0 && <span className="italic opacity-70">nenhum horário ainda</span>}

      {times.map((time) => (
        <span
          key={time}
          className="inline-flex items-center gap-1 rounded-full border border-blue-300/50 bg-blue-500/10 px-2.5 py-1 font-bold text-blue-700 dark:text-blue-300"
        >
          {time}
          <button
            type="button"
            onClick={() => onChange(times.filter((item) => item !== time))}
            className="rounded-full p-0.5 hover:bg-red-500/20"
            aria-label={`Remover ${time}`}
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}

      <input
        type="time"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        className="h-7 w-24 rounded border border-gray-300 bg-white px-2 text-xs text-gray-900 dark:border-[#2A2A2A] dark:bg-[#181818] dark:text-white"
      />
      <button
        type="button"
        onClick={add}
        disabled={!draft}
        className="inline-flex h-7 items-center gap-1 rounded border border-gray-300 px-2 font-bold hover:bg-gray-100 disabled:opacity-40 dark:border-[#2A2A2A] dark:hover:bg-white/5"
      >
        <Plus className="h-3 w-3" />
        Adicionar horário
      </button>
    </div>
  );
}
