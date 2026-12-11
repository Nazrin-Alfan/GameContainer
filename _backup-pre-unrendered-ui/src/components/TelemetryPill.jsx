import { useEffect, useState } from 'react';
import { GamepadIcon } from './Icons.jsx';

export function TelemetryPill({ suspended = false, gamepadConnected = false, className = '' }) {
  const [stats, setStats] = useState(null);

  useEffect(() => {
    if (suspended || !window.api?.getSystemTelemetry) return undefined;
    let alive = true;

    const sample = async () => {
      try {
        const res = await window.api.getSystemTelemetry();
        if (alive && res) setStats(res);
      } catch {
        // ignore telemetry read failure
      }
    };

    sample();
    const timer = setInterval(sample, 2500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [suspended]);

  if (!stats && !gamepadConnected) return null;

  return (
    <div
      className={`glass-pill hidden lg:inline-flex items-center gap-2.5 px-3 py-1 rounded-full text-[11px] font-medium text-[#A6B0C3] ${className}`}
      title="Telemetri Sistem Live"
    >
      {stats && (
        <>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <span className="w-1.5 h-1.5 rounded-full bg-[#60A5FA]" />
            <span className="text-[#F3F5F9] font-semibold">CPU</span> {stats.cpuPercent}%
          </span>
          <span className="text-white/20">•</span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <span className="text-[#F3F5F9] font-semibold">RAM</span> {stats.ramUsedGb}G
          </span>
          {stats.onBattery && (
            <>
              <span className="text-white/20">•</span>
              <span className="text-[#FBBF24] font-semibold">BAT</span>
            </>
          )}
        </>
      )}
      {gamepadConnected && (
        <>
          {stats && <span className="text-white/20">•</span>}
          <span className="inline-flex items-center gap-1 text-[#34D399] font-semibold">
            <GamepadIcon className="w-3 h-3" />
            Pad
          </span>
        </>
      )}
    </div>
  );
}
