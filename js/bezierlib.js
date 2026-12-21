'use strict';
import * as Vector from './vectorlib.js';
import * as Utils from './utillib.js';
/** A 3D vector
 * @typedef {Object} Vector
 * @property {number} x
 * @property {number} y
 * @property {number} z
 */

/** Estimate the grade of the bezier.
 * @param {Vector} p1 - Start
 * @param {Vector} h1 - Handle 1
 * @param {Vector} h2 - Handle 2
 * @param {Vector} p2 - End
 * @param {number} iterationCount - How many steps along the bezier to check
 * @returns {number} Grade as a decimal
 */
export function estimateGrade(p1, h1, h2, p2, iterationCount = 50){
    let grade = 0;
    let totalGrade = 0;
    for(let i=0; i<=iterationCount; i++){
        let tan = evaluateVelocity(p1, h1, h2, p2, i/iterationCount);
        let newGrade = Math.abs(tan.y)/Math.sqrt(tan.x*tan.x + tan.z*tan.z);
        if(!Number.isNaN(newGrade)){
            grade = Math.max(grade, newGrade);
            totalGrade += newGrade;
        }
    }
    if(!grade) return 0;
    return grade;
}

/** Estimate the length of the bezier.
 * @param {Vector} p1 - Start
 * @param {Vector} h1 - Handle 1
 * @param {Vector} h2 - Handle 2
 * @param {Vector} p2 - End
 * @param {number} iterationCount - How many steps along the bezier to check
 * @returns {number} Length
 */
export function estimateLength(p1, h1, h2, p2, iterationCount = 50){
    let length = 0;
    let prevPos = p1;
    let curPos = {};
    for(let i=1; i<=iterationCount; i++){
        curPos = evaluatePoint(p1, h1, h2, p2, i/iterationCount);
        length += Vector.distance(prevPos, curPos);
        prevPos = curPos;
    }
    return length;
}

/** Estimate the 3D curvature of the bezier.
 * @param {Vector} p1 - Start
 * @param {Vector} h1 - Handle 1
 * @param {Vector} h2 - Handle 2
 * @param {Vector} p2 - End
 * @param {number} iterationCount - How many steps along the bezier to check
 * @returns {number} Curvature, take `1/curvature` to get radius.
 */
export function estimateCurvature(p1, h1, h2, p2, iterationCount = 50){
    let curvature = 0;
    let t = 0;
    let vel = {};
    let totalCount = 0;
    for(let i=0; i<iterationCount; i++){
        t = i/iterationCount;
        vel = evaluateVelocity(p1, h1, h2, p2, t);
        let newCurvature = 
            Vector.length(Vector.cross(vel, evaluateAcceleration(p1, h1, h2, p2, t)))
            /Math.pow(Vector.length(vel),3);
        if(!Number.isNaN(newCurvature)){
            curvature += newCurvature;
            totalCount++;
        }
    }
    if(!curvature) return 0.00000001;
    return curvature/totalCount;
}

/** Evaluate the bezier at `t`, getting position.
 * @param {Vector} p1 - Start
 * @param {Vector} h1 - Handle 1
 * @param {Vector} h2 - Handle 2
 * @param {Vector} p2 - End
 * @param {number} t - 0 to 1 of how far into the curve to check.
 * @returns {Vector}
 */
export function evaluatePoint(p1, h1, h2, p2, t){
    let result = {};
    let t3 = t*t*t;
    let t2 = t*t;
    let p1v = -t3 + 3*t2 - 3*t + 1;
    let h1v = 3*t3 - 6*t2 + 3*t;
    let h2v = -3*t3 + 3*t2;
    for(const axis of ['x', 'y', 'z']){
        result[axis] = p1[axis]*p1v + h1[axis]*h1v + h2[axis]*h2v + p2[axis]*t3;
    }
    return result;
}

/** Evaluate the bezier's first derivative at `t`, getting velocity.
 * @param {Vector} p1 - Start
 * @param {Vector} h1 - Handle 1
 * @param {Vector} h2 - Handle 2
 * @param {Vector} p2 - End
 * @param {number} t - 0 to 1 of how far into the curve to check.
 * @returns {Vector}
 */
export function evaluateVelocity(p1, h1, h2, p2, t){
    let result = {};
    let t2 = t*t;
    let p1v = -3*t2 + 6*t -3;
    let h1v = 9*t2 - 12*t +3;
    let h2v = -9*t2 + 6*t;
    let p2v = 3*t2;
    for(const axis of ['x', 'y', 'z']){
        result[axis] = p1[axis]*p1v + h1[axis]*h1v + h2[axis]*h2v + p2[axis]*p2v;
    }
    return result;
}

/** Evaluate the bezier's second derivative at `t`, getting acceleration.
 * @param {Vector} p1 - Start
 * @param {Vector} h1 - Handle 1
 * @param {Vector} h2 - Handle 2
 * @param {Vector} p2 - End
 * @param {number} t - 0 to 1 of how far into the curve to check.
 * @returns {Vector}
 */
export function evaluateAcceleration(p1, h1, h2, p2, t){
    let result = {};
    let p1v = -6*t + 6;
    let h1v = 18*t -12;
    let h2v = -18*t + 6;
    let p2v = 6*t;
    for(const axis of ['x', 'y', 'z']){
        result[axis] = p1[axis]*p1v + h1[axis]*h1v + h2[axis]*h2v + p2[axis]*p2v;
    }
    return result;
}

/** Get the min and max bounds of a bezier.
 * @param {Vector} p1 
 * @param {Vector} h1 
 * @param {Vector} h2 
 * @param {Vector} p2 
 */
export function getBounds(p1, h1, h2, p2){
    // TODO: replace this with a not brute-forced version.
    let pos;
    let min = {x:Infinity, y:Infinity, z:Infinity};
    let max = {x:-Infinity, y:-Infinity, z:-Infinity};
    for(let i=0; i<=40; i++){
        pos = evaluatePoint(p1, h1, h2, p2, i/40);
        min.x = Math.min(pos.x, min.x);
        max.x = Math.max(pos.x, max.x);
        min.y = Math.min(pos.y, min.y);
        max.y = Math.max(pos.y, max.y);
        min.z = Math.min(pos.z, min.z);
        max.z = Math.max(pos.z, max.z);
    }
    return {min:min, max:max};
}

/** Get the closest point on the curve to `testPoint` in 2D space, as well as the distance.
 * (This means using the (x,z) coordinates of the bezier as (x,y))
 * @param {Vector} p1 
 * @param {Vector} h1 
 * @param {Vector} h2 
 * @param {Vector} p2 
 * @param {*} testPoint 
 * @returns {{point, distance, t}} `t` is how far into the bezier (0 to 1) the closest point is
 */
export function getNearestPoint2D(p1, h1, h2, p2, testPoint, iterationCount = 200){
    // TODO: replace this with a more accurate version
    let minDistance = Infinity;
    let bezEval;
    let evalDist;
    let closestPoint = {x:0, y:0};
    let closestT = 0;
    for(let i=0; i<=iterationCount; i++){
        bezEval = evaluatePoint(p1, h1, h2, p2, i/iterationCount);
        evalDist = Math.pow(testPoint.x-bezEval.x, 2) + Math.pow(testPoint.y-bezEval.z, 2);
        if(evalDist < minDistance){
            minDistance = evalDist;
            closestPoint.x = bezEval.x;
            closestPoint.y = bezEval.y;
            closestT = i/iterationCount;
        }
    }
    return {point:closestPoint, distance:Math.sqrt(minDistance), t:closestT};
}
/** Find how far into the bezier (`t`) a distance along it is.
 * @param {Vector} p1 - Start
 * @param {Vector} h1 - Handle 1
 * @param {Vector} h2 - Handle 2
 * @param {Vector} p2 - End
 * @param {number} distance - Meters from the start of the curve
 * @param {number} length - Length of the whole curve, the sampled distances are scaled to match it
 * @param {number} iterationCount - How many steps along the bezier to sample
 * @returns {number} 0 to 1
 */
export function distanceToT(p1, h1, h2, p2, distance, length, iterationCount = 50){
    if(distance <= 0) return 0;
    if(distance >= length) return 1;
    const sampled = [0];
    let prevPos = p1;
    for(let i=1; i<=iterationCount; i++){
        const curPos = evaluatePoint(p1, h1, h2, p2, i/iterationCount);
        sampled[i] = sampled[i-1] + Vector.distance(prevPos, curPos);
        prevPos = curPos;
    }
    const target = distance / length * sampled[iterationCount];
    for(let i=1; i<=iterationCount; i++){
        if(sampled[i] >= target){
            const stepLength = sampled[i] - sampled[i-1];
            return ((i-1) + (stepLength > 0 ? (target - sampled[i-1]) / stepLength : 0)) / iterationCount;
        }
    }
    return 1;
}

/** Get the part of a bezier between two points along it, as a bezier of its own (de Casteljau splitting).
 * The original is not changed.
 * @param {Vector} p1 - Start
 * @param {Vector} h1 - Handle 1
 * @param {Vector} h2 - Handle 2
 * @param {Vector} p2 - End
 * @param {number} t0 - 0 to 1, where the part starts
 * @param {number} t1 - 0 to 1, where the part ends
 * @returns {{start: Vector, h1: Vector, h2: Vector, end: Vector}}
 */
export function subCurve(p1, h1, h2, p2, t0, t1){
    const mix = (a, b, t) => ({x: a.x + (b.x-a.x)*t, y: a.y + (b.y-a.y)*t, z: a.z + (b.z-a.z)*t});
    // Keep the first t1 of the curve
    const a = mix(p1, h1, t1), b = mix(h1, h2, t1), c = mix(h2, p2, t1);
    const d = mix(a, b, t1), e = mix(b, c, t1);
    const left = {start: p1, h1: a, h2: d, end: mix(d, e, t1)};
    // From that, keep what comes after t0 (as a share of the part that is left)
    const u = t1 > 0 ? t0 / t1 : 0;
    const a2 = mix(left.start, left.h1, u), b2 = mix(left.h1, left.h2, u), c2 = mix(left.h2, left.end, u);
    const d2 = mix(a2, b2, u), e2 = mix(b2, c2, u);
    return {start: mix(d2, e2, u), h1: e2, h2: c2, end: left.end};
}
