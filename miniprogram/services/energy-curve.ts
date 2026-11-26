import type { TrendPoint } from './energy-trend';

export interface CurvePosition { x: number; y: number }
export interface CurveEdge {
    from: CurvePosition; to: CurvePosition;
    control1: CurvePosition; control2: CurvePosition;
    increase: boolean; missing: boolean;
}
// Horizontal end tangents keep the curve smooth at every observation and
// inside the two measured values. Curves are visual interpolation, not samples.
export function energyCurve(points: TrendPoint[]): CurveEdge[] {
    return points.slice(1).map((point, index) => {
        const previous = points[index], middle = previous.at + (point.at - previous.at) / 2;
        return {
            from: { x: previous.at, y: previous.kwh }, to: { x: point.at, y: point.kwh },
            control1: { x: middle, y: previous.kwh }, control2: { x: middle, y: point.kwh },
            increase: point.increase, missing: point.at - previous.at > 20 * 60000,
        };
    });
}
