.pragma library

// Plans the moves of the pills style. A move starts from a snapshot of
// everything on the row, so it can begin while another one is still going on.
//
// pills.frag draws what plan() returns. The poses here follow the same steps,
// they are only needed to take a snapshot: keep the two in line.
//
// Lengths are along the row from its start, and across it from the middle of
// the panel. A shape is [x, y, width, height, degrees].

const LIQUID = 1;
const ORBIT = 2;
const HOP = 3;
const CARTWHEEL = 4;

function clamp(x, low, high) {
    return Math.max(low, Math.min(high, x));
}

function mix(a, b, t) {
    return a + (b - a) * t;
}

function ease(t) {
    const x = clamp(t, 0, 1);
    return x * x * (3 - 2 * x);
}

function ramp(t, a, b) {
    return ease((t - a) / (b - a));
}

function bump(t, a, b) {
    return Math.pow(Math.sin(Math.PI * clamp((t - a) / (b - a), 0, 1)), 2);
}

function blend(from, to, k) {
    return from.map((value, i) => mix(value, to[i], k));
}

// The row `g` has: count, dot, length, thickness, pitch, room (from the middle
// of the panel to its edge), unit (the motion was designed for 22 px dots) and
// time (ms for a move to the next desktop).

function place(g, index) {
    return g.length / 2 + g.pitch * index;
}

function resting(g, index) {
    const marks = [];
    for (let i = 0; i < g.count; ++i) {
        const size = i === index ? 0 : g.dot;
        marks.push([place(g, i), 0, size, size, 0]);
    }
    return {
        p: index, v: 0, origin: index, goal: index, marks: marks, speed: 0,
        pill: [place(g, index), 0, g.length, g.thickness, 0],
        x: index, air: 0, stretch: 0, land: 0, load: 0
    };
}

function plan(animation, g, s, target) {
    return animation === LIQUID ? planLiquid(g, s, target) : planSwap(animation, g, s, target);
}

function pose(m, t) {
    if (t <= 0) {
        return m.from;
    }
    if (t >= 1) {
        return resting(m.row, m.target);
    }
    return m.animation === LIQUID ? poseLiquid(m, t) : poseSwap(m, t);
}

function duration(g, distance, midway) {
    return Math.round(midway ? Math.min(g.time, g.time * (0.48 + 0.18 * distance))
                             : g.time + g.time * 0.06 * Math.max(0, distance - 1));
}

// How far along the row a move is and how fast, for all animations alike. It
// decides what the next move takes over if this one is interrupted.
function drift(s, target, time) {
    const direction = Math.sign(target - s.p);
    return direction * Math.min(2.6 * Math.abs(target - s.p), Math.max(0, direction * s.v * time));
}

function progress(m, t) {
    const delta = m.target - m.from.p;
    return {
        p: m.from.p + delta * ease(t) + m.drift * t * (1 - t) * (1 - t),
        v: (6 * delta * t * (1 - t) + m.drift * (1 - t) * (1 - 3 * t)) / m.time,
        origin: m.origin, goal: m.target
    };
}

// Liquid handoff: the pill flows along the row, dots make room for it.

function planLiquid(g, s, target) {
    const delta = target - s.x;
    const distance = Math.abs(delta);
    const direction = Math.sign(delta) || 1;
    const time = duration(g, Math.abs(target - s.p), s.origin !== s.goal);
    const midway = s.air > 0.01 || Math.abs(s.speed) > 0.00001 || s.land > 0.01 || s.load > 0.01;
    return {
        animation: LIQUID, row: g, from: s, target: target, time: time,
        origin: s.x, midway: midway, direction: direction, drift: drift(s, target, time),
        slope: direction * Math.min(2.6 * distance, Math.max(0, direction * s.speed * time * 0.85)),
        height: midway ? Math.max(s.air, Math.min(1, distance * 1.35)) : 1
    };
}

function poseLiquid(m, t) {
    const s = m.from;
    const delta = m.target - s.x;
    const r = clamp(t / 0.85, 0, 1);
    const carry = 1 - ease(r / 0.52);
    const next = progress(m, t);
    next.x = s.x + delta * ease(r) + m.slope * r * (1 - r) * (1 - r);
    next.speed = (6 * delta * r * (1 - r) + m.slope * (1 - r) * (1 - 3 * r)) / (m.time * 0.85);
    next.air = mix(s.air, m.height, ease(r / 0.4)) * (1 - ease((r - 0.4) / 0.6));
    next.stretch = mix(s.stretch, Math.min(1.52, 0.74 + 0.26 * Math.abs(delta)), ease(r / 0.48))
        * (1 - ease((r - 0.48) / 0.52));
    next.land = s.land * carry + bump(t, 0.70, 1) * m.height;
    next.load = s.load * carry + (m.midway ? 0 : bump(t, 0, 0.23));
    return next;
}

// The others: the pill trades places with the dot of the desktop it goes to.

function planSwap(animation, g, s, target) {
    const u = g.unit;
    const midway = s.origin !== s.goal;
    // Still where the last move began, for as long as it has not arrived.
    const origin = midway && Math.abs(s.p - s.goal) < 0.12 ? s.goal : s.origin;
    const steps = Math.abs(target - s.p);
    const time = duration(g, steps, midway);
    const end = place(g, target);
    const distance = Math.abs(s.pill[0] - end);
    const direction = Math.sign(end - s.pill[0]) || Math.sign(target - s.p) || 1;
    const far = Math.abs(target - origin) > 1;

    const m = {
        animation: animation, row: g, from: s, target: target, time: time,
        origin: origin, midway: midway, direction: direction,
        drift: drift(s, target, time),
        slope: 0, height: 0, partner: null, marks: []
    };

    // Dots that change. Each goes from a shape to a size at its own place, over a
    // part of the move or, if `near`, depending on how far away the pill is.
    const changes = {};
    const change = (i, from, size, start, stop, near) => {
        changes[i] = { index: i, from: from, size: size, start: start, stop: stop, near: near ? 1 : 0 };
    };
    s.marks.forEach((mark, i) => {
        const size = i === target ? 0 : g.dot;
        const same = mark[0] === place(g, i) && mark[1] === 0 && mark[2] === size && mark[3] === size;
        if (!same || i === target) {
            change(i, mark, size, 0, 0.36);
        }
    });
    const nothing = i => [place(g, i), 0, 0, 0, 0];

    if (animation === CARTWHEEL) {
        const top = 1 / 0.84;
        m.slope = midway ? Math.min(0.94, Math.max(0, direction * s.speed * time / (distance || 1) / top)) : 0;
        if (origin !== target) {
            if (midway) {
                change(origin, s.marks[origin], g.dot, 0.14, 0.40);
            } else {
                change(origin, nothing(origin), g.dot, 12 * u, 35 * u, true);
            }
            change(target, nothing(target), s.marks[target][2],
                   Math.min(12 * u, distance * 0.35), Math.min(35 * u, distance) || 35 * u, true);
        }
    } else {
        m.slope = Math.min(2.2 * distance, Math.max(0, s.v * time * g.pitch * direction));
        const wanted = animation === ORBIT ? (far ? 26 : 16) : (far ? 28 : 21);
        // Not higher than the panel has room for.
        m.height = Math.min(wanted * u, Math.max(0, g.room - 11 * u));
        if (origin !== target && animation === ORBIT) {
            m.partner = s.marks[target];
            const displaced = s.marks[origin];
            change(target, nothing(target), 0, 0, 1);
            change(origin, nothing(origin), 0, 0, 1);
            if (midway && displaced[2] > 0.01 * u && s.goal !== target && s.goal !== origin) {
                change(s.goal, displaced, g.dot, 0, 0.55);
            }
        } else if (origin !== target) {
            change(origin, s.marks[origin], g.dot, 0.14, 0.40);
            change(target, s.marks[target], 0, 0.54, 0.79);
        }
    }
    m.marks = Object.keys(changes).map(i => changes[i]);
    return m;
}

function poseSwap(m, t) {
    const g = m.row;
    const u = g.unit;
    const s = m.from;
    const H = s.pill;
    const end = place(g, m.target);
    const next = progress(m, t);
    next.speed = 0;
    next.marks = resting(g, -1).marks;

    const path = q => mix(H[0], end, ease(q)) + m.direction * m.slope * q * (1 - q) * (1 - q);
    const flight = q => -mix(-H[1], Math.max(m.height, -H[1]), ramp(q, 0, 0.40)) * (1 - ramp(q, 0.6, 1));

    let partner = null;
    if (m.animation === ORBIT) {
        const q = clamp(t / 0.96, 0, 1);
        const f = ease(q);
        const arc = Math.sin(Math.PI * q);
        const bank = Math.sin(2 * Math.PI * q);
        const squash = bump(t, 0.80, 1) * u;
        next.pill = [path(q), m.midway ? flight(q) : -m.height * Math.pow(arc, 0.77),
                     mix(H[2], g.length, f) - 4 * arc * u + 2 * squash,
                     mix(H[3], g.thickness, f) + 2 * arc * u - squash,
                     mix(H[4], -m.direction * 13 * bank, ramp(q, 0, 0.18))];
        if (m.partner) {
            const d = m.partner;
            partner = [mix(d[0], place(g, m.origin), f), d[1] * (1 - f) + m.height * Math.pow(arc, 0.77),
                       mix(d[2], g.dot, f) + 3 * arc * u, mix(d[3], g.dot, f) - 2 * arc * u,
                       mix(d[4], 0, f) + m.direction * 12 * bank];
        }
    } else if (m.animation === HOP) {
        const q = clamp((t - (m.midway ? 0 : 0.09)) / (m.midway ? 0.77 : 0.68), 0, 1);
        const wind = m.midway ? 0 : bump(t, 0, 0.20) * u;
        const round = ramp(q, 0, 0.29) * (1 - ramp(q, 0.73, 1));
        const land = bump(t, 0.68, 0.90) * u;
        const echo = bump(t, 0.82, 1) * u;
        const recover = ramp(q, 0, 0.24);
        next.pill = [path(q), (m.midway ? flight(q) : -m.height * 4 * q * (1 - q)) + 2 * wind + 2 * land - 3 * echo,
                     mix(mix(H[2], g.length, recover), 21 * u, round) + 6 * wind + 9 * land - 3 * echo,
                     mix(mix(H[3], g.thickness, recover), 21 * u, round) - 2 * wind - 3 * land + 1.5 * echo, 0];
    } else {
        const r = 0.16;
        const top = 1 / (1 - r);
        const distance = Math.abs(H[0] - end);
        const even = t < r ? top * t * t / (2 * r)
            : t > 1 - r ? 1 - top * (1 - t) * (1 - t) / (2 * r) : top * (t - r / 2);
        const extra = m.slope * r * top / 2;
        const q = m.slope > 0 && t < r
            ? top * (m.slope * t + (1 - m.slope) * t * t / (2 * r)) / (1 + extra) : (even + extra) / (1 + extra);
        const x = mix(H[0], end, q);
        next.speed = m.direction * distance / m.time * top / (1 + extra)
            * (t < r ? m.slope + (1 - m.slope) * t / r : t > 1 - r ? (1 - t) / r : 1);
        const angle = H[4] + 180 * (x - H[0]) / g.pitch;
        const tall = Math.pow(Math.sin(angle * Math.PI / 180), 2);
        const slack = Math.min(28 * u, distance * 0.50) || u;
        let lift = mix(-H[1], (22 + 7 * tall) * u, ramp(Math.abs(x - H[0]), 0, slack))
            * ramp(Math.abs(end - x), 0, slack);
        const airborne = clamp(lift / (22 * u), 0, 1);
        const w = g.length - 10 * airborne * u;
        const h = g.thickness - 1.6 * airborne * u;
        lift = Math.min(lift, Math.max(0, g.room - (h + (w - h) * Math.sqrt(tall)) / 2));
        next.pill = [x, -lift, w, h, angle];
    }

    for (const c of m.marks) {
        const k = c.near ? ramp(Math.abs(next.pill[0] - place(g, c.index)), c.start, c.stop)
                         : ramp(t, c.start, c.stop);
        next.marks[c.index] = blend(c.from, [place(g, c.index), 0, c.size, c.size, 0], k);
    }
    if (partner) {
        next.marks[m.origin] = partner;
    }
    return next;
}
