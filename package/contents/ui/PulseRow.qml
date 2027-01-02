import QtQuick
import "PillMotion.js" as Motion

// The pulse animation, for both the pills and the dots style. Every desktop stays
// in its place: the one that is left shrinks to a small dot, as if it handed its
// energy to the one that is entered, which swells before it settles. However far
// the move goes, the desktops in between do not change. Like the other animations
// it is a shader whose move runs on the render thread, so that other widgets
// keeping the panel busy cannot stall it.
ShaderEffect {
    id: pulse

    // Whether this is the animation in use. If not, it just keeps up.
    required property bool running
    // The desktop to show. Changing it starts the animation.
    required property int index
    required property real count
    required property real dotSize
    // Between the centres of two desktops.
    required property real pitch
    // The active desktop, the same as the dot size in the dots style.
    required property real activeLength
    required property real activeThickness
    required property bool pill
    required property color activeColor
    required property color inactiveColor
    required property bool isVertical
    // The centre of the first desktop, along and across the row.
    required property vector2d first
    // The same for every distance, as nothing travels.
    property int duration: 280

    // Moves are numbered, and the phase runs from this move's number to the
    // next. If a frame still has the phase of the previous move, the new one just
    // has not started yet. The render thread animates the phase, this copy is
    // only brought up to date when the animation stops.
    property real phase: 0
    property real move: 0
    property real moving: 0
    property real target: -1

    // Desktops that change during the move: { index, from, speed }, where a shape
    // is [length, thickness, how far the colour is the active one]. The shader
    // gets two of them in each matrix.
    property var marks: []
    readonly property int maxMarks: 12
    property matrix4x4 marks0
    property matrix4x4 marks1
    property matrix4x4 marks2
    property matrix4x4 marks3
    property matrix4x4 marks4
    property matrix4x4 marks5

    readonly property real isPill: pill ? 1 : 0
    readonly property real vertical: isVertical ? 1 : 0
    readonly property real room: (isVertical ? width : height) / 2
    readonly property size area: Qt.size(width, height)

    readonly property var dotShape: [dotSize, dotSize, 0]
    readonly property var activeShape: [activeLength, activeThickness, 1]

    // The next three follow the same steps as in pulse.frag.

    function leaving(t) {
        const u = dotSize / 22;
        const light = 1 - Motion.ramp(t, 0, 0.45);
        const settle = 1.6 * Motion.bump(t, 0.66, 1);
        if (!pill) {
            const size = dotSize + (settle - 9.8 * Motion.bump(t, 0, 0.76)) * u;
            return [size, size, light];
        }
        return [Motion.mix(activeLength, dotSize, Motion.ramp(t, 0, 0.355))
                    + (settle - 9.7 * Motion.bump(t, 0, 0.745)) * u,
                Motion.mix(activeThickness, dotSize, Motion.ramp(t, 0.09, 0.52))
                    + (settle - 7.2 * Motion.bump(t, 0.03, 0.76)) * u,
                light];
    }

    function entering(t) {
        const u = dotSize / 22;
        const light = Motion.ramp(t, 0.06, 0.47);
        if (!pill) {
            const size = dotSize + (9.8 * Motion.bump(t, 0.04, 0.844) - 1.3 * Motion.bump(t, 0.61, 1)) * u;
            return [size, size, light];
        }
        return [Motion.mix(dotSize, activeLength, Motion.ramp(t, 0.10, 0.65))
                    + (7 * Motion.bump(t, 0.34, 0.89) - 1.5 * Motion.bump(t, 0.78, 1)) * u,
                Motion.mix(dotSize, activeThickness, Motion.ramp(t, 0.15, 0.515))
                    + (3.3 * Motion.bump(t, 0, 0.63) - 1.3 * Motion.bump(t, 0.405, 0.85)) * u,
                light];
    }

    function shapeAt(mark, t) {
        const light = mark.from[2];
        const start = Motion.blend(dotShape, activeShape, light);
        const shape = mark.index === target ? Motion.blend(activeShape, entering(t), 1 - light)
                                            : Motion.blend(dotShape, leaving(t), light);
        const k = Motion.clamp(t / 0.4, 0, 1);
        const now = shape.map((value, i) => value + (mark.from[i] - start[i]) * (1 - Motion.ease(k))
                                                  + mark.speed[i] * t * (1 - k) * (1 - k));
        return [Math.max(0, now[0]), Math.max(0, now[1]), Motion.clamp(now[2], 0, 1)];
    }

    function jumpTo(index) {
        animator.stop();
        moving = 0;
        marks = [];
        target = index;
    }

    // Desktops that are still changing carry on from what they look like now.
    function moveTo(index) {
        if (!running || target < 0 || index < 0 || target >= count || index >= count) {
            jumpTo(index);
            return;
        }
        if (index === target) {
            return;
        }
        const midway = animator.running;
        animator.stop();

        const still = [0, 0, 0];
        let others = [{ index: target, from: activeShape, speed: still }];
        if (midway) {
            const t = Motion.clamp(phase - move, 0, 1);
            const step = 0.01;
            others = marks.map(mark => {
                const now = shapeAt(mark, t);
                const next = shapeAt(mark, t + step);
                return { index: mark.index, from: now, speed: next.map((value, i) => (value - now[i]) / step) };
            });
        }
        const entered = others.find(mark => mark.index === index)
            ?? { index: index, from: dotShape, speed: still };
        // Should there be too many, the ones closest to rest can do without.
        const unrest = mark => mark.from[2] + Math.abs(mark.from[0] / dotSize - 1)
            + Math.abs(mark.from[1] / dotSize - 1) + (Math.abs(mark.speed[0]) + Math.abs(mark.speed[1])) / dotSize * 0.06;
        others = others.filter(mark => mark.index !== index && unrest(mark) > 0.01)
            .sort((a, b) => unrest(b) - unrest(a)).slice(0, maxMarks - 1);

        target = index;
        marks = [...others, entered];
        const none = { index: -1, from: still, speed: still };
        const pair = i => {
            const a = marks[i] ?? none;
            const b = marks[i + 1] ?? none;
            return Qt.matrix4x4(a.from[0], a.speed[0], b.from[0], b.speed[0],
                                a.from[1], a.speed[1], b.from[1], b.speed[1],
                                a.from[2], a.speed[2], b.from[2], b.speed[2],
                                a.index, 0, b.index, 0);
        };
        marks0 = pair(0);
        marks1 = pair(2);
        marks2 = pair(4);
        marks3 = pair(6);
        marks4 = pair(8);
        marks5 = pair(10);

        moving = 1;
        move += 1;
        animator.from = move;
        animator.to = move + 1;
        animator.start();
    }

    onIndexChanged: moveTo(index)
    onRunningChanged: jumpTo(index)
    onPillChanged: jumpTo(index)
    onPitchChanged: jumpTo(index)
    onDotSizeChanged: jumpTo(index)
    onActiveLengthChanged: jumpTo(index)
    onCountChanged: jumpTo(index)
    Component.onCompleted: jumpTo(index)

    blending: true
    fragmentShader: Qt.resolvedUrl("shaders/pulse.frag.qsb")

    UniformAnimator {
        id: animator
        target: pulse
        uniform: "phase"
        duration: pulse.duration
    }
}
