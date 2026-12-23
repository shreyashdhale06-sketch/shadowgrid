/**
 * ShadowGrid — Built-in Play-Test Telemetry & Google Sheets CSV Export
 * Automatically tracks every round (CAUGHT / ESCAPED), persists to localStorage,
 * computes live Smart vs. Simple summary stats, and exports UTF-8 CSV.
 */

const STORAGE_KEY = 'shadowgrid_telemetry_v1';
const TESTER_KEY = 'shadowgrid_tester_id_v1';

function csvEscape(val) {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export class Telemetry {
  constructor() {
    this.records = [];
    this.testerId = 'Tester-01';
    this._load();
    this.onChange = null;
  }

  _load() {
    try {
      const savedTester = localStorage.getItem(TESTER_KEY);
      if (savedTester) this.testerId = savedTester;
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) this.records = parsed;
      }
    } catch {
      this.records = [];
    }
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.records));
      localStorage.setItem(TESTER_KEY, this.testerId);
    } catch {
      // Ignore storage quota issues
    }
  }

  setTesterId(id) {
    const clean = (id || '').trim() || 'Tester-01';
    this.testerId = clean;
    this._save();
    this.onChange?.();
  }

  recordRound({ levelName, mode, result, timeSec, firstDetection }) {
    const entry = {
      id: this.records.length + 1,
      testerId: this.testerId,
      level: levelName,
      mode,
      result,
      timeSec: Number(timeSec.toFixed(2)),
      firstDetection,
      recordedAt: new Date().toISOString(),
    };
    this.records.unshift(entry);
    this._save();
    this.onChange?.();
    return entry;
  }

  clear() {
    this.records = [];
    this._save();
    this.onChange?.();
  }

  getStats() {
    const summarize = (mode) => {
      const rows = this.records.filter((r) => r.mode === mode);
      const caught = rows.filter((r) => r.result === 'CAUGHT');
      const total = rows.length;
      const catchRate = total > 0 ? Math.round((caught.length / total) * 100) : null;
      const avgTimeToCatch =
        caught.length > 0
          ? Number((caught.reduce((a, b) => a + b.timeSec, 0) / caught.length).toFixed(1))
          : null;
      return { total, caught: caught.length, escaped: total - caught.length, catchRate, avgTimeToCatch };
    };
    return {
      SMART: summarize('SMART'),
      SIMPLE: summarize('SIMPLE'),
      totalRounds: this.records.length,
    };
  }

  exportCSV() {
    const headers = [
      'Tester Name/ID',
      'Level',
      'Mode (SMART/SIMPLE)',
      'Result (CAUGHT/ESCAPED)',
      'Time (sec)',
      'First Detection Type (SIGHT/SOUND/RADIO)',
      'Timestamp (ISO)',
    ];
    const lines = [headers.map(csvEscape).join(',')];
    // Chronological order for spreadsheet analysis
    const ordered = [...this.records].reverse();
    for (const r of ordered) {
      lines.push(
        [
          r.testerId,
          r.level,
          r.mode,
          r.result,
          r.timeSec.toFixed(2),
          r.firstDetection,
          r.recordedAt,
        ]
          .map(csvEscape)
          .join(',')
      );
    }

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const stamp = new Date().toISOString().slice(0, 10);
    a.download = `shadowgrid-playtest-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
}
