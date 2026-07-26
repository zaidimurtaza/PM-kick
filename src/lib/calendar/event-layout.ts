import type { CalendarEventView } from "./constants";

export interface PositionedCalendarEvent {
  ev: CalendarEventView;
  top: number;
  height: number;
  leftPct: number;
  widthPct: number;
  column: number;
  zIndex: number;
}

interface TimedEvent {
  ev: CalendarEventView;
  startMin: number;
  endMin: number;
  top: number;
  height: number;
  column: number;
}

/**
 * Lays out same-day events side-by-side when they overlap (Google Calendar style).
 * @param {CalendarEventView[]} dayEvents - Events on one day column
 * @param {number} hourStart - First visible hour
 * @param {number} hourEnd - Last visible hour
 * @param {number} hourHeight - Pixel height per hour
 * @returns {PositionedCalendarEvent[]} Positioned blocks
 */
export function layoutOverlappingDayEvents(
  dayEvents: CalendarEventView[],
  hourStart: number,
  hourEnd: number,
  hourHeight: number,
): PositionedCalendarEvent[] {
  if (!dayEvents.length) return [];

  const timed: TimedEvent[] = dayEvents.map(ev => {
    const start = new Date(ev.startsAt);
    const end = new Date(ev.endsAt);
    const startMin = start.getHours() * 60 + start.getMinutes();
    const endMin = Math.max(startMin + 15, end.getHours() * 60 + end.getMinutes());
    const topMin = Math.max(0, startMin - hourStart * 60);
    const endMinClamped = Math.min((hourEnd - hourStart) * 60, endMin - hourStart * 60);
    const heightMin = Math.max(20, endMinClamped - topMin);
    return {
      ev,
      startMin,
      endMin,
      top: (topMin / 60) * hourHeight,
      height: (heightMin / 60) * hourHeight,
      column: 0,
    };
  }).sort((a, b) => a.startMin - b.startMin || (b.endMin - b.startMin) - (a.endMin - a.startMin));

  // Greedy column assignment — overlapping events get adjacent columns
  const columnEnds: number[] = [];
  for (const item of timed) {
    let col = columnEnds.findIndex(end => end <= item.startMin);
    if (col === -1) {
      col = columnEnds.length;
      columnEnds.push(item.endMin);
    } else {
      columnEnds[col] = item.endMin;
    }
    item.column = col;
  }

  return timed.map(item => {
    const peers = timed.filter(
      o => o.startMin < item.endMin && o.endMin > item.startMin,
    );
    const totalColumns = Math.max(1, ...peers.map(p => p.column + 1));
    const widthPct = 100 / totalColumns;
    const leftPct = item.column * widthPct;

    return {
      ev: item.ev,
      top: item.top,
      height: item.height,
      leftPct,
      widthPct,
      column: item.column,
      zIndex: 5 + item.column,
    };
  });
}
