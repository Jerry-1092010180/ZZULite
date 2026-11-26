import type { Cache, Session } from './schedule';
import { campusDate, coursesOn, dayNumber } from './schedule-cache';

export interface AgendaCourse extends Session {
    occurrenceDate: string;
    dateLabel: string;
    periodLabel: string;
    state: 'current' | 'upcoming' | 'finished' | 'unknown';
    stateLabel: string;
}
function dateString(day: number): string {
    return new Date(day * 86400000).toISOString().slice(0, 10);
}
function label(date: string, today: string): string {
    const day = dayNumber(date), difference = day - dayNumber(today);
    const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][new Date(day * 86400000).getUTCDay()];
    const prefix = difference === 0 ? '今天' : difference === 1 ? '明天' : date.slice(0, 4) === today.slice(0, 4) ? date.slice(5).replace('-', '月') + '日' : date;
    return prefix + ' · ' + weekday;
}
function timed(course: Session, date: string, today: string, now: number): AgendaCourse {
    const match = /^(\d{2}:\d{2})–(\d{2}:\d{2})$/.exec(course.time || '');
    const start = match ? Date.parse(date + 'T' + match[1] + ':00+08:00') : NaN;
    const end = match ? Date.parse(date + 'T' + match[2] + ':00+08:00') : NaN;
    const state = !Number.isFinite(start) || !Number.isFinite(end) ? 'unknown' : now >= end ? 'finished' : now >= start ? 'current' : 'upcoming';
    return { ...course, occurrenceDate: date, dateLabel: label(date, today), periodLabel: course.start > 0 ? '第 ' + course.start + '–' + course.end + ' 节' : '节次待定', state, stateLabel: ({ current: '正在上课', upcoming: '接下来', finished: '已结束', unknown: '时间待确认' })[state] };
}
// Pure local calculation: opening the app or crossing a lesson boundary never
// requires a school session. Explicit dates take precedence over week numbers.
export function courseAgenda(cache: Cache | null, now = new Date()): { featured: AgendaCourse | null; remaining: AgendaCourse[]; finished: AgendaCourse[]; total: number } {
    const today = campusDate(now);
    const courses = cache ? coursesOn(cache, today).map(course => timed(course, today, today, now.getTime())) : [];
    const remaining = courses.filter(course => course.state !== 'finished').sort((a, b) => {
        const rank = { current: 0, upcoming: 1, unknown: 2, finished: 3 };
        return rank[a.state] - rank[b.state] || (a.time || '').localeCompare(b.time || '') || a.start - b.start;
    });
    const finished = courses.filter(course => course.state === 'finished');
    let featured = remaining[0] || null;
    if (!featured && cache) {
        const firstDay = dayNumber(today), start = dayNumber(cache.semester.startDate || '');
        // Only look at dates represented in this snapshot. Never invent classes
        // beyond its semester or carry historical semesters into the present.
        const dates = new Set<number>();
        cache.sessions.forEach(course => {
            if (course.date) dates.add(dayNumber(course.date));
            else if (Number.isFinite(start) && course.week > 0 && course.day >= 1 && course.day <= 7) {
                const weekStart = start + (course.week - 1) * 7;
                dates.add(weekStart + ((course.day - (((weekStart + 3) % 7 + 7) % 7 + 1) + 7) % 7));
            }
        });
        for (const day of Array.from(dates).filter(day => Number.isFinite(day) && day > firstDay).sort((a, b) => a - b)) {
            const date = dateString(day);
            const candidates = coursesOn(cache, date).map(course => timed(course, date, today, now.getTime()));
            featured = candidates.filter(course => course.state === 'upcoming' || course.state === 'unknown').sort((a, b) => Number(a.state === 'unknown') - Number(b.state === 'unknown') || (a.time || '').localeCompare(b.time || '') || a.start - b.start)[0] || null;
            if (featured) break;
        }
    }
    return { featured, remaining, finished, total: courses.length };
}
