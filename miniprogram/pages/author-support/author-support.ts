// Author-supplied original, bundled locally without modifying the code image.
const appreciationCode = '/assets/author-appreciation.jpg';
Page({
    data: { code: appreciationCode },
    preview() {
        if (!this.data.code) return;
        wx.previewImage({
            current: this.data.code, urls: [this.data.code],
            fail: () => wx.showToast({ title: '暂时无法打开图片，请重试', icon: 'none' }),
        });
    },
    imageError() { this.setData({ code: '' }); },
});
