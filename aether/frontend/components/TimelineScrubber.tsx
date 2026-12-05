"use client";

import { useState, useEffect, useRef } from "react";
import { Play, Pause, RotateCcw, FastForward, Clock } from "lucide-react";

interface TimelineScrubberProps {
  currentOffset: number; // in hours: -24 to +72 (0 is live now)
  onChangeOffset: (offset: number) => void;
  city: string;
}

export function TimelineScrubber({
  currentOffset,
  onChangeOffset,
  city,
}: TimelineScrubberProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 2 | 5>(1);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const currentOffsetRef = useRef(currentOffset);

  useEffect(() => {
    currentOffsetRef.current = currentOffset;
  }, [currentOffset]);

  // Auto-play interval
  useEffect(() => {
    if (isPlaying) {
      const intervalMs = 1200 / playbackSpeed;
      timerRef.current = setInterval(() => {
        const next = currentOffsetRef.current + 1;
        if (next >= 72) {
          setIsPlaying(false);
          onChangeOffset(72);
        } else {
          onChangeOffset(next);
        }
      }, intervalMs);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isPlaying, playbackSpeed, onChangeOffset]);

  // Compute label text for current offset
  const getOffsetLabel = () => {
    if (currentOffset === 0) return "🔴 LIVE STREAM";
    if (currentOffset < 0) return `⏪ HISTORICAL (${Math.abs(currentOffset)}h ago)`;
    return `⏩ FORECAST (+${currentOffset}h)`;
  };

  // Compute actual date/time string
  const computedTime = new Date();
  computedTime.setHours(computedTime.getHours() + currentOffset);
  const formattedTime = computedTime.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
  const formattedDate = computedTime.toLocaleDateString([], {
    month: "short",
    day: "numeric",
  });

  return (
    <div className="absolute bottom-4 left-4 right-4 z-[450] pointer-events-auto">
      <div className="bg-[#080d16]/90 backdrop-blur-md border border-white/10 rounded-xl p-3 shadow-2xl flex flex-col gap-2 max-w-4xl mx-auto transition-all">
        {/* Top Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsPlaying(!isPlaying)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500/20 text-orange-400 border border-orange-500/30 hover:bg-orange-500/30 transition-all font-medium cursor-pointer"
              title={isPlaying ? "Pause playback" : "Play timeline"}
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              <span>{isPlaying ? "Pause" : "Play Sim"}</span>
            </button>

            {/* Speed Multiplier */}
            <div className="flex items-center bg-white/5 border border-white/10 rounded-lg p-0.5">
              {([1, 2, 5] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setPlaybackSpeed(s)}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors ${
                    playbackSpeed === s
                      ? "bg-orange-500 text-white font-bold"
                      : "text-gray-400 hover:text-white"
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>

            {/* Reset to live */}
            {currentOffset !== 0 && (
              <button
                onClick={() => {
                  setIsPlaying(false);
                  onChangeOffset(0);
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/20 hover:bg-blue-500/20 transition-all text-xs font-medium cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Jump to Live</span>
              </button>
            )}
          </div>

          {/* Time and Status Badge */}
          <div className="flex items-center gap-3">
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-semibold font-mono tracking-wider ${
                currentOffset === 0
                  ? "bg-red-500/20 text-red-400 border border-red-500/30 animate-pulse"
                  : currentOffset < 0
                  ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                  : "bg-blue-500/20 text-blue-300 border border-blue-500/30"
              }`}
            >
              {getOffsetLabel()}
            </span>

            <div className="flex items-center gap-1.5 text-gray-300 font-mono text-xs" suppressHydrationWarning>
              <Clock className="w-3.5 h-3.5 text-orange-400" />
              <span className="text-white font-semibold" suppressHydrationWarning>{formattedTime}</span>
              <span className="text-gray-500" suppressHydrationWarning>• {formattedDate}</span>
            </div>
          </div>
        </div>

        {/* Range Slider Track */}
        <div className="relative flex items-center px-1">
          <input
            type="range"
            min={-24}
            max={72}
            step={1}
            value={currentOffset}
            onChange={(e) => {
              setIsPlaying(false);
              onChangeOffset(Number(e.target.value));
            }}
            className="w-full h-2 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-orange-500 focus:outline-none"
          />
        </div>

        {/* Timeline Tick Labels */}
        <div className="flex justify-between text-[10px] text-gray-400 font-mono px-1">
          <span className="hover:text-white cursor-pointer" onClick={() => onChangeOffset(-24)}>
            -24h
          </span>
          <span className="hover:text-white cursor-pointer" onClick={() => onChangeOffset(-12)}>
            -12h
          </span>
          <span
            className={`font-bold cursor-pointer transition-colors ${
              currentOffset === 0 ? "text-orange-400 underline underline-offset-4" : "text-gray-300 hover:text-white"
            }`}
            onClick={() => onChangeOffset(0)}
          >
            NOW
          </span>
          <span className="hover:text-white cursor-pointer" onClick={() => onChangeOffset(24)}>
            +24h
          </span>
          <span className="hover:text-white cursor-pointer" onClick={() => onChangeOffset(48)}>
            +48h
          </span>
          <span className="hover:text-white cursor-pointer" onClick={() => onChangeOffset(72)}>
            +72h
          </span>
        </div>
      </div>
    </div>
  );
}
