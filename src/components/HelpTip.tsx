import { HelpCircle } from 'lucide-react';
import React, { useState } from 'react';

interface HelpTipProps {
  term: string;
  explanation: string;
}

export const HelpTip: React.FC<HelpTipProps> = ({ term, explanation }) => {
  const [open, setOpen] = useState(false);

  return (
    <span className="relative inline-flex items-center align-middle ml-1">
      <button
        type="button"
        aria-label={`Explain ${term}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setOpen(false)}
        className="inline-flex items-center justify-center w-4 h-4 rounded text-[#047857] hover:text-[#15803D]"
        title={`${term}: ${explanation}`}
      >
        <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute left-0 top-6 z-40 w-64 p-2.5 rounded-lg bg-white border border-[#86EFAC] shadow-lg text-xs font-normal text-[#0F291E] leading-relaxed"
        >
          <strong className="block text-[#064E3B] mb-0.5">{term}</strong>
          {explanation}
        </span>
      )}
    </span>
  );
};
