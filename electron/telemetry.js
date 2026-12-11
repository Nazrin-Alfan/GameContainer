const os = require('node:os');
const { powerMonitor } = require('electron');

let prevCpuSnapshot = null;

function takeCpuSnapshot() {
  const cpus = os.cpus() || [];
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    const times = cpu.times || {};
    idle += times.idle || 0;
    total += (times.user || 0) + (times.nice || 0) + (times.sys || 0) + (times.irq || 0) + (times.idle || 0);
  }
  return { idle, total };
}

function getCpuPercent() {
  const current = takeCpuSnapshot();
  if (!prevCpuSnapshot) {
    prevCpuSnapshot = current;
    return 0;
  }
  const idleDelta = current.idle - prevCpuSnapshot.idle;
  const totalDelta = current.total - prevCpuSnapshot.total;
  prevCpuSnapshot = current;
  if (totalDelta <= 0) return 0;
  const busy = 1 - idleDelta / totalDelta;
  return Math.max(0, Math.min(100, Math.round(busy * 100)));
}

function getSystemTelemetry() {
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  const totalGb = Number((totalBytes / (1024 ** 3)).toFixed(1));
  const usedGb = Number((usedBytes / (1024 ** 3)).toFixed(1));

  let onBattery = false;
  try {
    onBattery = Boolean(powerMonitor.isOnBatteryPower());
  } catch {
    onBattery = false;
  }

  return {
    cpuPercent: getCpuPercent(),
    ramUsedGb: usedGb,
    ramTotalGb: totalGb,
    ramPercent: totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0,
    onBattery,
  };
}

module.exports = {
  getSystemTelemetry,
};
