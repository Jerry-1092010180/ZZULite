const origins = [
    'https://cas.s.zzu.edu.cn',
    'https://jwxt.zzu.edu.cn',
    'https://ecard.v.zzu.edu.cn',
    'https://payment.v.zzu.edu.cn',
];
// Match the complete authority before a path. Reject userinfo, suffix hosts,
// non-default ports, IP aliases, control characters and URL parser ambiguity.
export function schoolOrigin(url: unknown): string {
    if (typeof url !== 'string' || /[\u0000-\u0020\u007f\\]/.test(url) || /%0[ad]/i.test(url)) return '';
    return origins.find(origin => url === origin || ['/', '?', '#'].some(separator => url.startsWith(origin + separator))) || '';
}
export function isSchoolApiUrl(url: unknown): boolean {
    return typeof url === 'string' && !url.includes('#') && !!schoolOrigin(url);
}
