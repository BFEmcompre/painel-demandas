import { X, AlertCircle, CheckCircle, Clock } from 'lucide-react';

interface AlertNotificationProps {
  message: string;
  type: 'overdue' | 'completed' | 'pending';
  onClose: () => void;
  onMarkAsViewed?: () => void;
}

// Cores em estilo inline de propósito: assim o aviso não depende das classes
// utilitárias de cor que o tema global pode ajustar.
const STYLES = {
  overdue: {
    icon: AlertCircle,
    accent: '#c2415a',
    soft: '#fbe9ec',
    text: '#1f1d1a',
    border: '#f3c9d1',
    button: '#c2415a',
    buttonHover: '#a63249',
  },
  completed: {
    icon: CheckCircle,
    accent: '#2f855a',
    soft: '#e4f3ea',
    text: '#1f1d1a',
    border: '#c4e3d1',
    button: '#2f855a',
    buttonHover: '#276b49',
  },
  pending: {
    icon: Clock,
    accent: '#b7791f',
    soft: '#fbf1dc',
    text: '#1f1d1a',
    border: '#efd9a8',
    button: '#b7791f',
    buttonHover: '#946018',
  },
};

export function AlertNotification({
  message,
  type,
  onClose,
  onMarkAsViewed,
}: AlertNotificationProps) {
  const style = STYLES[type];
  const Icon = style.icon;

  return (
    <div className="fixed top-20 right-6 z-50">
      <div
        className="relative w-[min(92vw,380px)] rounded-2xl bg-white p-4 pr-11"
        style={{
          border: `1px solid ${style.border}`,
          boxShadow:
            '0 2px 4px rgba(31,29,26,.04), 0 24px 56px -16px rgba(31,29,26,.22)',
        }}
        role="alert"
      >
        <div className="flex items-start gap-3">
          <span
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl"
            style={{ background: style.soft, color: style.accent }}
          >
            <Icon className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0 pt-0.5">
            <p className="text-sm font-semibold leading-snug" style={{ color: style.text }}>
              {message}
            </p>

            {onMarkAsViewed && (
              <button
                type="button"
                onClick={onMarkAsViewed}
                className="mt-3 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-colors"
                style={{ background: style.button }}
                onMouseEnter={(event) => {
                  event.currentTarget.style.background = style.buttonHover;
                }}
                onMouseLeave={(event) => {
                  event.currentTarget.style.background = style.button;
                }}
              >
                Marcar como visto
              </button>
            )}
          </div>
        </div>

        <button
          onClick={onClose}
          className="absolute right-3 top-3 rounded-md p-1 text-[#8a847b] transition-colors hover:bg-[#f1efea] hover:text-[#1f1d1a]"
          aria-label="Fechar aviso"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
