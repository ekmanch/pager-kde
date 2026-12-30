import QtQuick
import "PillMotion.js" as Motion

// The pills style: dots with a pill for the active desktop, and the animations
// between desktops. Like the dots style it is a shader whose move runs on the
// render thread, so that other widgets keeping the panel busy cannot stall it.
ShaderEffect {
    id: pills

    // The desktop to show. Changing it starts the animation.
    required property int index
    required property real count
    required property real dotSize
    // Between the centres of two dots.
    required property real pitch
    required property real pillLength
    required property real pillThickness
    required property color activeColor
    required property color inactiveColor
    // 0 = none, 1 = liquid handoff, 2 = orbit, 3 = spring hop, 4 = cartwheel.
    required property real animation
    // Whether the pill sits in a dot's place. If not, the dots after it move
    // aside to make room for its length.
    required property bool inPlace
    required property bool isVertical
    // Extra room around the row, for motion that goes past its ends.
    required property real overshoot
    // For a move to the next desktop; longer ones take a little more.
    property int duration: 250

    // Moves are numbered, and the phase runs from this move's number to the
    // next. If a frame still has the phase of the previous move, the new one just
    // has not started yet. The render thread animates the phase, this copy is
    // only brought up to date when the animation stops.
    property real phase: 0
    property real move: 0

    // The current move, as planned by PillMotion.js, and what the shader needs
    // of it.
    property var current: null
    property real moving: 0
    property real origin: 0
    property real target: -1
    property real midway: 0
    property real direction: 1
    property real slope: 0
    property real height0: 0
    property vector4d pill0: Qt.vector4d(0, 0, 0, 0)
    property real angle0: 0
    // Orbit: the dot the pill trades places with.
    property real hasPartner: 0
    property vector4d partner0: Qt.vector4d(0, 0, 0, 0)
    property real partnerAngle0: 0
    // Liquid handoff: air, stretch, land and load when the move began.
    property vector4d flow0: Qt.vector4d(0, 0, 0, 0)
    // Dots that change during the move.
    property matrix4x4 mark0
    property matrix4x4 mark1
    property matrix4x4 mark2
    property matrix4x4 mark3
    property matrix4x4 mark4
    property matrix4x4 mark5

    readonly property real rowLength: Math.max(0, count - 1) * pitch + pillLength
    readonly property real room: (isVertical ? width : height) / 2
    readonly property vector2d rowStart: Qt.vector2d(
        Math.round(((isVertical ? height : width) - rowLength) / 2), Math.round(room))
    readonly property real vertical: isVertical ? 1 : 0
    readonly property real swaps: inPlace ? 1 : 0
    readonly property size area: Qt.size(width, height)

    function jumpTo(index) {
        animator.stop();
        moving = 0;
        current = null;
        target = index;
    }

    // Goes straight to a desktop. A pill that is already on its way carries on
    // from where it is.
    function moveTo(index) {
        if (animation < 1 || target < 0 || index < 0 || target >= count || index >= count) {
            jumpTo(index);
            return;
        }
        if (index === target) {
            return;
        }
        const running = animator.running;
        animator.stop();

        const state = running && current ? Motion.pose(current, Motion.clamp(phase - move, 0, 1))
            : Motion.resting({
                count: count, dot: dotSize, length: pillLength, thickness: pillThickness, pitch: pitch
            }, target);
        const m = Motion.plan(animation, {
            count: count, dot: dotSize, length: pillLength, thickness: pillThickness, pitch: pitch,
            room: room, unit: dotSize / 22, time: duration
        }, state, index);

        current = m;
        origin = m.origin;
        target = index;
        midway = m.midway ? 1 : 0;
        direction = m.direction;
        slope = m.slope;
        height0 = m.height;
        if (animation === Motion.LIQUID) {
            flow0 = Qt.vector4d(state.air, state.stretch, state.land, state.load);
        } else {
            const p = state.pill;
            pill0 = Qt.vector4d(p[0], p[1], p[2], p[3]);
            angle0 = p[4] % 360;
            hasPartner = m.partner ? 1 : 0;
            if (m.partner) {
                partner0 = Qt.vector4d(m.partner[0], m.partner[1], m.partner[2], m.partner[3]);
                partnerAngle0 = m.partner[4];
            }
            const marks = m.marks.map(c => Qt.matrix4x4(
                c.from[0], c.from[4], c.near, 0,
                c.from[1], c.size, c.index, 0,
                c.from[2], c.start, 0, 0,
                c.from[3], c.stop, 0, 0));
            const unused = Qt.matrix4x4(0, 0, 0, 0, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1, 0, 0);
            mark0 = marks[0] ?? unused;
            mark1 = marks[1] ?? unused;
            mark2 = marks[2] ?? unused;
            mark3 = marks[3] ?? unused;
            mark4 = marks[4] ?? unused;
            mark5 = marks[5] ?? unused;
        }
        moving = 1;
        move += 1;
        animator.from = move;
        animator.to = move + 1;
        animator.duration = m.time;
        animator.start();
    }

    onIndexChanged: moveTo(index)
    onAnimationChanged: jumpTo(index)
    onPitchChanged: jumpTo(index)
    onDotSizeChanged: jumpTo(index)
    onPillLengthChanged: jumpTo(index)
    onCountChanged: jumpTo(index)
    Component.onCompleted: jumpTo(index)

    blending: true
    fragmentShader: Qt.resolvedUrl("shaders/pills.frag.qsb")

    UniformAnimator {
        id: animator
        target: pills
        uniform: "phase"
    }
}
