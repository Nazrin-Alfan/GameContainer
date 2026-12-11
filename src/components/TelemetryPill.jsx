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
      className={`hidden lg:inline-flex items-center gap-2 px-2.5 h-[30px] rounded-[9px] bg-[#0D2405]/75 backdrop-blur-md border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] unr-terminal text-[16px] leading-none text-[#DCEBD2] ${className}`}
      title="Telemetri Sistem Live"
    >
      {stats && (
        <>
          <span className="inline-flex items-center gap-1.5 tabular-nums">
            <span className="w-1.5 h-1.5 rounded-full bg-[#D8FF3D] shadow-[0_0_8px_#D8FF3D]" />
            <span className="text-[#DCEBD2]">CPU</span>
            <span className="text-[#D8FF3D]">{stats.cpuPercent}%</span>
          </span>
          <span className="text-[#303F2A]">·</span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <span className="text-[#DCEBD2]">RAM</span>
            <span className="text-[#D8FF3D]">{stats.ramUsedGb}G</span>
          </span>
          {stats.onBattery && (
            <>
              <span className="text-[#303F2A]">·</span>
              <span className="text-[#FFB020]">BAT</span>
            </>
          )}
        </>
      )}
      {gamepadConnected && (
        <>
          {stats && <span className="text-[#303F2A]">·</span>}
          <span className="inline-flex items-center gap-1 text-[#D8FF3D]">
            <GamepadIcon className="w-3.5 h-3.5" />
            PAD
          </span>
        </>
      )}
    </div>
  );
}
