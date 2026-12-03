// Export voor de coach: een compact overzicht van de afgelopen weken (geen producten- of
// maaltijdenbibliotheek, geen NEVO-data). Bedoeld om in een vaste map (bijv. Google Drive) te zetten.

import * as store from './store.js';
import { today, addDays, sumN, MOMENTS, toISODate } from './util.js';

export const COACH_DAYS = 56; // 8 weken

const r0 = (n) => Math.round(n || 0);
const r1 = (n) => Math.round((n || 0) * 10) / 10;

function macros(n) {
  return { kcal: r0(n.kcal), prot: r1(n.prot), carb: r1(n.carb), fat: r1(n.fat), fiber: r1(n.fiber) };
}

function goalOut(g) {
  return g && Number.isFinite(g.kcal) ? { kcal: g.kcal, prot: g.prot, carb: g.carb, fat: g.fat } : null;
}

const WEEKDAYS = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];

export async function buildCoachExport(days = COACH_DAYS) {
  const to = today();
  const from = addDays(to, -(days - 1));
  const [settings, log, dayRecords, allWeights] = await Promise.all([
    store.getSettings(),
    store.logBetween(from, to),
    store.daysBetween(from, to),
    store.weights(),
  ]);
  const suppName = new Map(settings.supplements.map((s) => [s.id, s.name]));
  const checksByDate = new Map(dayRecords.map((d) => [d.date, d.checks || {}]));

  const out = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const entries = log
      .filter((e) => e.date === date)
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
    const { type, goal } = await store.goalsFor(date);
    const checks = checksByDate.get(date) || {};
    const day = {
      date,
      weekday: WEEKDAYS[new Date(`${date}T12:00:00`).getDay()],
      type,
      logged: entries.length > 0,
      total: macros(sumN(entries.map((e) => e.n || {}))),
      goal: goalOut(goal),
      supplements: Object.keys(checks).filter((k) => checks[k] && suppName.has(k)).map((k) => suppName.get(k)),
      meals: {},
    };
    for (const m of MOMENTS) {
      const list = entries.filter((e) => e.moment === m.id);
      if (!list.length) continue;
      day.meals[m.id] = list.map((e) => ({
        name: e.name,
        amount: e.kind === 'quick' ? null : `${r1(e.amount)}${e.unit ? ` ${e.unit}` : ''}`,
        ...macros(e.n || {}),
      }));
    }
    out.push(day);
  }

  // Gewicht: metingen in de periode plus 7-daags gemiddelde per meting.
  const weights = allWeights
    .filter((w) => w.date >= addDays(from, -6) && w.date <= to)
    .map((w, i, list) => {
      const win = list.filter((x) => x.date > addDays(w.date, -7) && x.date <= w.date);
      return { date: w.date, kg: w.kg, avg7: r1(win.reduce((s, x) => s + x.kg, 0) / win.length) };
    })
    .filter((w) => w.date >= from);

  return {
    app: 'macro-tracker',
    kind: 'coach-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    period: { from, to, days },
    settings: {
      goals: { training: goalOut(settings.goals.training), rust: goalOut(settings.goals.rust) },
      trainingDays: settings.trainingDays.map((d) => WEEKDAYS[d]),
      supplements: settings.supplements.map((s) => s.name),
    },
    units: { kcal: 'kcal', macros: 'g', weight: 'kg' },
    days: out,
    weights,
  };
}

export async function shareCoachExport() {
  const payload = await buildCoachExport();
  const name = `coach-export-${toISODate(new Date())}.json`;
  const file = new File([JSON.stringify(payload, null, 1)], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Export voor coach' });
      return 'shared';
    } catch (err) {
      if (err.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return 'downloaded';
}

