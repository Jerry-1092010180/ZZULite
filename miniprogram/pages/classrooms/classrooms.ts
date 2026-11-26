import { pageSharing, enablePageSharing } from '../../services/page-share';
import { ready, identity } from '../../services/auth';
import * as campus from '../../services/campus';
import { classroomSlots, classroomDates, roomRow, Slot, RoomRow } from '../../services/classroom-grid';
import { campusDate, syncLabel } from '../../services/schedule-cache';
Page({
    ...pageSharing('classrooms'),
    data: { logged: false, loading: false, error: '', date: campusDate(), dates: classroomDates(campusDate()), campuses: [] as campus.NamedItem[], buildings: [] as campus.NamedItem[], campusIndex: 0, buildingIndex: 0, slots: classroomSlots([]), gridWidth: 686, rows: [] as RoomRow[], selected: [] as string[], search: '', onlyFree: false, queried: false, more: false, loaded: 0, updated: '', detailName: '', details: [] as string[] },
    _rows: [] as RoomRow[], _slots: classroomSlots([]) as Slot[], _page: 1, _request: 0, _owner: '', _visible: false,
    async onShow() {
        enablePageSharing(true); this._visible = true;
        await ready(); if (!this._visible) return;
        const owner = identity();this.setData({ logged: !!owner });
        if (owner !== this._owner) { this._request++;this._rows = [];this._owner = owner;this.setData({ rows: [], campuses: [], buildings: [], queried: false, more: false, error: '', detailName: '', loaded: 0 }); }
        if (owner && !this.data.campuses.length) await this.load();
    },
    onHide() { this._visible = false;this._request++;this.setData({ loading: false }); },
    onUnload() { this.onHide(); },
    login() { wx.navigateTo({ url: '/pages/login/login' }); },
    valid(attempt: number, owner: string) { return this._visible && attempt === this._request && identity() === owner; },
    async load() {
        if (this.data.loading) return;
        const owner = identity();if (!owner) { this.login();return; }
        const attempt = ++this._request;this.setData({ loading: true, error: '' });
        try {
            const [campuses, periods] = await Promise.all([campus.campuses(), campus.courseUnits().catch(() => [])]);
            if (!this.valid(attempt, owner)) return;
            this._slots = classroomSlots(periods);this.setData({ campuses, campusIndex: 0, slots: this._slots, gridWidth: Math.max(686, this._slots.length * 88), selected: [] });
            const buildings = campuses.length ? await campus.buildings(campuses[0].id) : [];
            if (this.valid(attempt, owner)) this.setData({ buildings, buildingIndex: 0 });
        } catch (error) { if (this.valid(attempt, owner)) this.setData({ error: error instanceof Error ? error.message : '读取校区失败' }); }
        finally { if (this._visible && attempt === this._request) this.setData({ loading: false }); }
        if (this.valid(attempt, owner) && this.data.buildings.length) await this.query();
    },
    async changeCampus(event: WechatMiniprogram.PickerChange) {
        const item = this.data.campuses[Number(event.detail.value)];if (!item) return;
        const owner = identity(), attempt = ++this._request;this._rows = [];
        this.setData({ campusIndex: Number(event.detail.value), buildingIndex: 0, buildings: [], rows: [], loading: true, queried: false, more: false, loaded: 0, error: '', detailName: '' });
        try { const buildings = await campus.buildings(item.id);if (this.valid(attempt, owner)) this.setData({ buildings }); }
        catch (error) { if (this.valid(attempt, owner)) this.setData({ error: error instanceof Error ? error.message : '读取楼栋失败' }); }
        finally { if (this._visible && attempt === this._request) this.setData({ loading: false }); }
        if (this.valid(attempt, owner) && this.data.buildings.length) await this.query();
    },
    changeBuilding(event: WechatMiniprogram.PickerChange) { this.setData({ buildingIndex: Number(event.detail.value) });void this.query(); },
    chooseDate(event: WechatMiniprogram.TouchEvent) { this.setDate(String(event.currentTarget.dataset.date)); },
    changeDate(event: WechatMiniprogram.PickerChange) { this.setDate(String(event.detail.value)); },
    setDate(date: string) { if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;this.setData({ date, dates: classroomDates(date) });void this.query(); },
    search(event: WechatMiniprogram.Input) { this.setData({ search: event.detail.value });this.filter(); },
    toggleFree() { this.setData({ onlyFree: !this.data.onlyFree });this.filter(); },
    chooseSlot(event: WechatMiniprogram.TouchEvent) {
        const key = String(event.currentTarget.dataset.key), selected = this.data.selected.includes(key) ? this.data.selected.filter(value => value !== key) : this.data.selected.concat(key);
        this.setData({ selected, slots: this._slots.map(slot => ({ ...slot, selected: selected.includes(slot.key) })) });this.filter();
    },
    filter() {
        const search = this.data.search.trim().toLowerCase(), selected = this.data.selected;
        this.setData({ rows: this._rows.filter(room => (!search || room.name.toLowerCase().includes(search)) && (!this.data.onlyFree || room.cells.filter(cell => !selected.length || selected.includes(cell.key)).every(cell => cell.state === 'free'))), loaded: this._rows.length });
    },
    query() { return this.fetchRooms(false); },
    next() { if (this.data.more && !this.data.loading) return this.fetchRooms(true);return Promise.resolve(); },
    async fetchRooms(append: boolean) {
        const owner = identity(), building = this.data.buildings[this.data.buildingIndex];
        if (!owner) { this.login();return; }if (!building) return;
        const attempt = ++this._request, page = append ? this._page + 1 : 1, date = this.data.date;
        if (!append) this._rows = [];
        this.setData({ loading: true, error: '', detailName: '', ...(!append ? { rows: [], queried: false, more: false, loaded: 0, updated: '' } : {}) });
        try {
            const result = await campus.rooms(building.id, date, page);
            if (!this.valid(attempt, owner)) return;
            const rows = result.data.map(room => roomRow(room, this._slots));
            this._rows = append ? this._rows.concat(rows) : rows;this._page = page;
            this.setData({ queried: true, more: result._page_ ? page < result._page_.totalPages : rows.length === 30, updated: syncLabel(Date.now()) });this.filter();
        } catch (error) { if (this.valid(attempt, owner)) this.setData({ error: error instanceof Error ? error.message : '查询教室失败' }); }
        finally { if (this._visible && attempt === this._request) this.setData({ loading: false }); }
    },
    detail(event: WechatMiniprogram.TouchEvent) { const row = this._rows.find(room => room.id === Number(event.currentTarget.dataset.id));if (row) this.setData({ detailName: row.name, details: row.cells.map(cell => '第 ' + cell.key + ' 节 · ' + cell.detail) }); },
    closeDetail() { this.setData({ detailName: '', details: [] }); },
});
