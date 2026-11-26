// Fixed public metadata prevents WeChat from sharing a screenshot of account data.
const title = '郑大轻享 · 课表与校园查询';
const imageUrl = '/assets/share-cover.png';
type SharePage = 'today' | 'schedule' | 'more' | 'campus' | 'grades' | 'electricity' | 'demo' | 'classrooms';

export function pageSharing(page: SharePage) {
    return {
        onShareAppMessage() {
            return { title, imageUrl, path: `/pages/${page}/${page}` };
        },
        onShareTimeline() {
            // Override the current page's launch query, including any incoming referral parameters.
            return { title, imageUrl, query: '' };
        },
    };
}

// Login and payment pages forward the app entry instead of a session or order.
// Timeline sharing uses the current route, so it is only enabled on ordinary pages.
export function shareEntry() {
    return {
        onShareAppMessage() {
            return { title, imageUrl, path: '/pages/today/today' };
        },
    };
}

export function enablePageSharing(includeTimeline: boolean) {
    wx.showShareMenu({
        menus: includeTimeline ? ['shareAppMessage', 'shareTimeline'] : ['shareAppMessage'],
        fail() { /* An unavailable menu must not block the page's normal lifecycle. */ },
    });
}
