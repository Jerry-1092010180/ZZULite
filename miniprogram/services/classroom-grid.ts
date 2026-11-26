import { clock, Period } from './course-time';
import type { Classroom } from './campus';
import { campusDate, dayNumber } from './schedule-cache';
export interface Slot { key: string; label: string; start: number; end: number; time: string }
export interface RoomRow { id: number; name: string; cells: { key: string; label: string; state: 'occupied' | 'free' | 'unknown'; detail: string }[]; details: string[] }
function minutes(value: unknown): number {
    const time = clock(value); if (!time) return NaN;
    return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}
export function classroomSlots(periods: Period[]): Slot[] {
    const seen = new Set<number>();
    const slots = periods.filter(period => period && Number.isInteger(period.indexNo) && period.indexNo > 0 && Number.isFinite(minutes(period.startTime)) && minutes(period.endTime) > minutes(period.startTime)).sort((a, b) => a.indexNo - b.indexNo).filter(period => { if (seen.has(period.indexNo)) return false;seen.add(period.indexNo);return true; }).map(period => ({ key: String(period.indexNo), label: String(period.indexNo), start: minutes(period.startTime), end: minutes(period.endTime), time: clock(period.startTime) + '–' + clock(period.endTime) }));
    if (slots.length) return slots;
    // Verified two-lesson boundaries only. Never invent individual period times.
    return [['1–2', '08:00', '09:40'], ['3–4', '10:10', '11:50'], ['5–6', '14:00', '15:40'], ['7–8', '16:00', '17:40'], ['9–10', '19:00', '20:40']].map(([key, start, end]) => ({ key, label: key, start: minutes(start), end: minutes(end), time: start + '–' + end }));
}
export function roomRow(room: Classroom, slots: Slot[]): RoomRow {
    if (!room || !Number.isFinite(room.id) || typeof room.nameZh !== 'string') throw new Error('学校教室数据不完整，请重新查询');
    const records = Array.isArray(room.roomOccupationInfoVms) ? room.roomOccupationInfoVms : null;
    const periods = (records || []).map(period => ({ start: minutes(period?.startTime), end: minutes(period?.endTime), time: clock(period?.startTime) + '–' + clock(period?.endTime), type: ({ Lesson: '课程', Exam: '考试', RoomBorrow: '借用', ScheduleChange: '调课' } as Record<string, string>)[period?.activityType || ''] || '占用' }));
    const invalid = !records || periods.some(period => !Number.isFinite(period.start) || !Number.isFinite(period.end) || period.end <= period.start);
    return { id: room.id, name: room.nameZh || '未命名教室', details: periods.map(period => period.time + ' · ' + period.type), cells: slots.map(slot => {
        const occupied = periods.filter(period => period.start < slot.end && period.end > slot.start);
        const state = occupied.length ? 'occupied' : invalid ? 'unknown' : 'free';
        return { key: slot.key, state, label: state === 'occupied' ? '占' : state === 'unknown' ? '?' : '空', detail: slot.time + ' · ' + (occupied.length ? occupied.map(period => period.type).join('、') : invalid ? '占用数据不完整' : '学校无占用记录') };
    }) };
}
export function classroomDates(date: string): { date: string; label: string; weekday: string }[] {
    const chosen = dayNumber(date), today = campusDate(), monday = chosen - (((chosen + 3) % 7 + 7) % 7);
    if (!Number.isFinite(chosen)) return [];
    return Array.from({ length: 7 }, (_unused, offset) => {
        const day = new Date((monday + offset) * 86400000).toISOString().slice(0, 10);
        return { date: day, label: day.slice(5).replace('-', '/'), weekday: day === today ? '今天' : ['周一', '周二', '周三', '周四', '周五', '周六', '周日'][offset] };
    });
}
