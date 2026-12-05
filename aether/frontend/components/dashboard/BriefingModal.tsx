"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface BriefingModalProps {
  isOpen: boolean;
  onClose: () => void;
  briefingLoading: boolean;
  briefingText: string;
  speaking: boolean;
  onToggleSpeak: (text: string) => void;
}

export function BriefingModal({
  isOpen,
  onClose,
  briefingLoading,
  briefingText,
  speaking,
  onToggleSpeak,
}: BriefingModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[1200] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="glass-card p-5 w-full max-w-xl max-h-[85vh] overflow-y-auto border border-white/10 shadow-2xl flex flex-col gap-3 rounded-2xl animate-slide-up bg-gray-950">
        <div className="flex items-center justify-between border-b border-white/5 pb-3">
          <h3 className="font-bold text-sm text-orange-400 uppercase tracking-wider flex items-center gap-2">
            ✨ AI Strategic Briefing
          </h3>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-gray-300 text-sm p-1 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {briefingLoading ? (
          <div className="py-12 text-center text-xs text-gray-500 space-y-2">
            <div className="w-6 h-6 border-2 border-orange-500 border-t-transparent rounded-full animate-spin mx-auto" />
            <p>Synthesizing strategic parameters...</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="text-xs text-gray-300 leading-relaxed prose prose-invert prose-xs max-w-none [&_h1]:text-orange-400 [&_h1]:text-sm [&_h1]:font-bold [&_h1]:uppercase [&_h1]:tracking-wider [&_h1]:mb-2 [&_h2]:text-orange-300 [&_h2]:text-xs [&_h2]:font-semibold [&_h2]:mb-1 [&_h3]:text-slate-300 [&_h3]:text-xs [&_h3]:font-semibold [&_strong]:text-white [&_strong]:font-bold [&_ul]:space-y-1 [&_li]:text-gray-300 [&_li]:text-xs [&_p]:text-gray-300 [&_p]:text-xs [&_p]:leading-relaxed [&_code]:bg-slate-800 [&_code]:px-1 [&_code]:rounded [&_code]:text-orange-300 [&_code]:font-mono [&_code]:text-[10px]">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{briefingText}</ReactMarkdown>
            </div>
            <div className="flex gap-2 pt-3 border-t border-white/5">
              <button
                onClick={() => onToggleSpeak(briefingText)}
                className={`flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  speaking
                    ? "bg-red-600 hover:bg-red-500 text-white"
                    : "bg-gray-800 hover:bg-gray-700 text-orange-400 border border-gray-700"
                }`}
              >
                {speaking ? "⏹️ Stop Voice" : "🔊 Listen to Briefing"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
