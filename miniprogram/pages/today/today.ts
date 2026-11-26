import { pageSharing, enablePageSharing } from '../../services/page-share';
// First render depends only on local storage, never auth restoration or network.
import { campusDate, todayCache, coversDate, syncLabel } from '../../services/schedule-cache';
import { courseAgenda, AgendaCourse } from '../../services/course-agenda';
Page({
    ...pageSharing('today'),

    demo() { wx.navigateTo({ url: '/pages/demo/demo' }); },
    data: { date: '', courses: [] as AgendaCourse[], finished: [] as AgendaCourse[], featured: null as AgendaCourse | null, total: 0, showFinished: false, hasCache: false, hasToday: false, updated: '', cacheHint: '', emptyMessage: '正在读取本机课表' },
    _clockTimer: 0,
    onLoad() { this.renderToday(); },
    onShow() { enablePageSharing(true); this.renderToday(); this.scheduleClock(); },
    onHide() { clearTimeout(this._clockTimer); },
    onUnload() { clearTimeout(this._clockTimer); },
    renderToday() {
        const now = new Date(), date = campusDate(now), cache = todayCache(date);
        const hasToday = !!cache && coversDate(cache, date);
        const agenda = courseAgenda(cache, now);
        this.setData({
            date, hasCache: !!cache, hasToday,
            courses: agenda.remaining, finished: agenda.finished, featured: agenda.featured, total: agenda.total,
            ...(date !== this.data.date ? { showFinished: false } : {}),
            updated: cache ? syncLabel(cache.updated) : '',
            cacheHint: cache ? '本机课表 · 无需联网查看' : '',
            emptyMessage: !cache ? '还没有本机课表，请在有网络时同步一次' : !hasToday ? '本机尚未缓存今天所属学期的课表，请联网同步当前学期' : '今天没有已缓存的课程安排',
        });
    },
    scheduleClock() {
        clearTimeout(this._clockTimer);
        this._clockTimer = setTimeout(() => { this.renderToday(); this.scheduleClock(); }, 60000 - Date.now() % 60000 + 50);
    },
    toggleFinished() { this.setData({ showFinished: !this.data.showFinished }); },
    grades() { wx.navigateTo({ url: '/pages/grades/grades' }); },
    schedule() { wx.switchTab({ url: '/pages/schedule/schedule' }); },
});
