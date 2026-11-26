import { TrendModel, TrendRange, trendLabel } from '../../services/energy-trend';
import { energyCurve } from '../../services/energy-curve';
interface Context {
    font: string; textAlign: string; fillStyle: string; strokeStyle: string; lineWidth: number;
    scale(x: number, y: number): void; clearRect(x: number, y: number, width: number, height: number): void;
    beginPath(): void; moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; stroke(): void; fill(): void;
    bezierCurveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void;
    arc(x: number, y: number, radius: number, start: number, end: number): void; fillText(text: string, x: number, y: number): void; setLineDash(values: number[]): void;
}
interface Canvas { width: number; height: number; getContext(kind: string): Context }
interface State { canvas?: Canvas; context?: Context; width: number; height: number; left: number; selected: number; resize?: () => void }
const states = new WeakMap<object, State>();
Component({
    properties: { model: { type: Object, value: {} }, range: { type: String, value: 'day' } },
    data: { empty: true },
    observers: { 'model,range'() { const state = states.get(this);if (state) state.selected = 0;this.draw(); } },
    lifetimes: {
        ready() {
            const state: State = { width: 0, height: 0, left: 0, selected: 0 };
            states.set(this, state);state.resize = () => this.initialize();
            if (typeof wx.onWindowResize === 'function') wx.onWindowResize(state.resize);
            this.initialize();
        },
        detached() { const state = states.get(this);if (state?.resize && typeof wx.offWindowResize === 'function') wx.offWindowResize(state.resize);states.delete(this); },
    },
    methods: {
        initialize() {
            this.createSelectorQuery().select('#trend').fields({ node: true, size: true, rect: true }).exec(results => {
                const result = results[0] as { node?: Canvas; width: number; height: number; left: number };
                const state = states.get(this);if (!state || !result?.node || !result.width || !result.height) return;
                const ratio = wx.getSystemInfoSync().pixelRatio || 1;
                state.canvas = result.node;state.width = result.width;state.height = result.height;state.left = result.left || 0;
                result.node.width = result.width * ratio;result.node.height = result.height * ratio;
                state.context = result.node.getContext('2d');state.context.scale(ratio, ratio);this.draw();
            });
        },
        draw() {
            const state = states.get(this), model = this.properties.model as TrendModel | null;
            if (!state?.context || !model || !Array.isArray(model.points)) return;
            const context = state.context, width = state.width, height = state.height, left = 43, right = width - 12, top = 12, bottom = height - 28;
            const x = (at: number) => left + (at - model.start) / Math.max(1, model.end - model.start) * (right - left);
            const y = (kwh: number) => bottom - (kwh - model.lower) / Math.max(0.001, model.upper - model.lower) * (bottom - top);
            this.setData({ empty: !model.points.length });context.clearRect(0, 0, width, height);context.font = '11px sans-serif';context.lineWidth = 1;
            for (let i = 0; i < 4; i++) {
                const value = model.lower + (model.upper - model.lower) * i / 3, at = model.start + (model.end - model.start) * i / 3;
                context.strokeStyle = '#e8ebf1';context.beginPath();context.moveTo(left, y(value));context.lineTo(right, y(value));context.stroke();
                context.fillStyle = '#8e8e93';context.textAlign = 'right';context.fillText(value.toFixed(1), left - 7, y(value) + 4);
                context.textAlign = i === 0 ? 'left' : i === 3 ? 'right' : 'center';context.fillText(trendLabel(at, this.properties.range as TrendRange), x(at), height - 8);
            }
            context.lineWidth = 2.5;
            energyCurve(model.points).forEach(edge => {
                context.strokeStyle = '#007aff';context.setLineDash(edge.missing ? [4, 4] : []);
                context.beginPath();context.moveTo(x(edge.from.x), y(edge.from.y));
                if (edge.increase) {
                    // The actual recharge time is unknown: place the jump at
                    // the first higher observation, never imply an exact event time.
                    context.lineTo(x(edge.to.x), y(edge.from.y));context.stroke();
                    context.strokeStyle = '#ed971f';context.setLineDash([]);context.beginPath();context.moveTo(x(edge.to.x), y(edge.from.y));context.lineTo(x(edge.to.x), y(edge.to.y));
                } else context.bezierCurveTo(x(edge.control1.x), y(edge.control1.y), x(edge.control2.x), y(edge.control2.y), x(edge.to.x), y(edge.to.y));
                context.stroke();
            });
            context.setLineDash([]);
            if (model.points.length === 1) { const point = model.points[0];context.fillStyle = '#007aff';context.beginPath();context.arc(x(point.at), y(point.kwh), 3.5, 0, Math.PI * 2);context.fill(); }
            const selected = model.points.find(point => point.at === state.selected);
            if (selected) {
                context.strokeStyle = '#8e8e93';context.lineWidth = 1;context.setLineDash([3, 3]);context.beginPath();context.moveTo(x(selected.at), top);context.lineTo(x(selected.at), bottom);context.stroke();context.setLineDash([]);
                context.fillStyle = '#007aff';context.beginPath();context.arc(x(selected.at), y(selected.kwh), 4.5, 0, Math.PI * 2);context.fill();
            }
        },
        touch(event: WechatMiniprogram.TouchEvent) {
            const state = states.get(this), model = this.properties.model as TrendModel | null, touch = event.touches[0] as { x?: number; clientX: number } | undefined;
            if (!state || !model?.points.length || !touch) return;
            const position = typeof touch.x === 'number' ? touch.x : touch.clientX - state.left;
            const at = model.start + Math.max(0, Math.min(1, (position - 43) / Math.max(1, state.width - 55))) * (model.end - model.start);
            const selected = model.points.reduce((a, b) => Math.abs(a.at - at) < Math.abs(b.at - at) ? a : b);
            state.selected = selected.at;this.triggerEvent('select', { at: selected.at });this.draw();
        },
    },
});
