import QtQuick

// The pills style: dots with a pill for the active desktop, and the animations
// between desktops. Like the dots style it is a shader whose move runs on the
// render thread, so that other widgets keeping the panel busy cannot stall it.
ShaderEffect {
    id: pills

    // The desktop to show. Changing it starts the animation.
    required property int index
    required property real count
    required property real dotSize
    required property real spacing
    required property real pillLength
    required property real pillThickness
    required property color activeColor
    required property color inactiveColor
    // 0 = none, 1 = liquid handoff, 2 = orbit, 3 = spring hop, 4 = cartwheel.
    required property real animation
    required property bool isVertical
    // Extra room around the row, for motion that goes past its ends.
    required property real overshoot
    property int duration: 290

    // Moves are numbered, and the phase runs from this move's number to the
    // next. If a frame still has the phase of the previous move, the new one just
    // has not started yet. The render thread animates the phase, this copy is
    // only brought up to date when the animation stops.
    property real phase: 0
    property real move: 0
    property real fromIndex: -1
    property real toIndex: -1
    // The desktop to go on to once the current move is over, or -1.
    property int queued: -1
    property bool backwards: false

    readonly property real pitch: dotSize + spacing
    readonly property real rowLength: Math.max(0, count - 1) * pitch + pillLength
    readonly property real room: (isVertical ? width : height) / 2
    readonly property vector2d origin: Qt.vector2d(
        Math.round(((isVertical ? height : width) - rowLength) / 2), Math.round(room))
    readonly property real vertical: isVertical ? 1 : 0
    readonly property size area: Qt.size(width, height)

    function jumpTo(target) {
        animator.stop();
        queued = -1;
        backwards = false;
        fromIndex = toIndex = target;
    }

    function begin(target) {
        // A reversed move ended where it came from.
        fromIndex = backwards ? fromIndex : toIndex;
        toIndex = target;
        backwards = false;
        queued = -1;
        move += 1;
        run(move, move + 1, duration);
    }

    function run(from, to, time) {
        animator.from = from;
        animator.to = to;
        animator.duration = Math.max(1, Math.round(Math.abs(to - from) * time));
        animator.start();
    }

    function moveTo(target) {
        if (animation < 1 || toIndex < 0 || target < 0) {
            jumpTo(target);
            return;
        }
        if (!animator.running) {
            if (target !== (backwards ? fromIndex : toIndex)) {
                begin(target);
            }
            return;
        }
        animator.stop();
        const now = Math.max(move, Math.min(move + 1, phase));
        if (target === fromIndex || target === toIndex) {
            // Turn around, or carry on.
            queued = -1;
            backwards = target === fromIndex;
            run(now, backwards ? move : move + 1, duration);
        } else {
            // Finish this move quickly, then go on to the next.
            queued = target;
            run(now, backwards ? move : move + 1, 65);
        }
    }

    onIndexChanged: moveTo(index)
    onAnimationChanged: jumpTo(index)
    onCountChanged: {
        if (Math.max(fromIndex, toIndex) >= count) {
            jumpTo(index);
        }
    }
    Component.onCompleted: jumpTo(index)

    blending: true
    fragmentShader: Qt.resolvedUrl("shaders/pills.frag.qsb")

    UniformAnimator {
        id: animator
        target: pills
        uniform: "phase"
        onFinished: {
            if (pills.queued >= 0) {
                pills.begin(pills.queued);
            }
        }
    }
}
