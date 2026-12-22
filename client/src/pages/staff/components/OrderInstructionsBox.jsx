import { Flame } from 'lucide-react';

/**
 * Shared amber box for customer specialInstructions across staff cards and tables.
 */
export default function OrderInstructionsBox({ instructions, className = '' }) {
  const text = typeof instructions === 'string' ? instructions.trim() : '';
  if (!text) return null;

  return (
    <div
      className={`px-3 py-1.5 bg-amber-50/80 border border-amber-200/80 rounded-xl text-xs text-amber-900 font-medium flex items-start gap-1.5 ${className}`.trim()}
    >
      <Flame size={13} className="text-amber-600 flex-shrink-0 mt-0.5" />
      <span className="break-words min-w-0">{text}</span>
    </div>
  );
}
