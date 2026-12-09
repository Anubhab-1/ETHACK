"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  maxHeightClass?: string;
}

/**
 * Mobile-first bottom sheet overlay (< 768px) with drag handle, backdrop,
 * Escape-to-close, and 250ms ease-out slide animation respecting prefers-reduced-motion.
 */
export function BottomSheet({
  open,
  onClose,
  title,
  children,
  maxHeightClass = "max-h-[72dvh]",
}: BottomSheetProps) {
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[10050] md:hidden" role="dialog" aria-modal="true" aria-label={title || "Panel"}>
          <motion.div
            initial={{ opacity: prefersReduced ? 1 : 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReduced ? 0 : 0.2, ease: "easeOut" }}
            className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={onClose}
          />
          <motion.div
            initial={{ y: prefersReduced ? 0 : "100%" }}
            animate={{ y: 0 }}
            exit={{ y: prefersReduced ? 0 : "100%" }}
            transition={{ duration: prefersReduced ? 0 : 0.25, ease: "easeOut" }}
            className={`absolute inset-x-0 bottom-0 ${maxHeightClass} bg-surface-2 border-t border-border-subtle rounded-t-2xl shadow-2xl flex flex-col overflow-hidden`}
          >
            <div className="flex flex-col items-center pt-2 pb-1 px-4 border-b border-border-subtle flex-none">
              <div className="w-10 h-1 rounded-full bg-border-hover mb-2" />
              <div className="w-full flex items-center justify-between pb-1.5">
                <h2 className="text-xs font-bold text-text-primary tracking-tight">{title}</h2>
                <button
                  onClick={onClose}
                  aria-label="Close panel"
                  className="p-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-elevated cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-4 pb-[calc(5rem+env(safe-area-inset-bottom))]">
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}
