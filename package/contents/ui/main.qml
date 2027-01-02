import QtQuick
import QtQuick.Layouts
import org.kde.kcmutils as KCM
import org.kde.kirigami as Kirigami
import org.kde.plasma.core as PlasmaCore
import org.kde.plasma.plasmoid
import org.kde.plasma.workspace.dbus as DBus
import org.kde.taskmanager as TaskManager

PlasmoidItem {
    id: root

    // Style values, matching the order of the drop-down in the settings.
    readonly property int stylePills: 0
    readonly property int styleDots: 1
    readonly property int styleNumbers: 2

    readonly property int style: Plasmoid.configuration.style
    readonly property bool vertical: Plasmoid.formFactor === PlasmaCore.Types.Vertical

    // Size, spacing and margin are stored per style.
    readonly property int cfgSize: style === styleNumbers ? Plasmoid.configuration.numbersSize
        : style === styleDots ? Plasmoid.configuration.dotsSize
        : Plasmoid.configuration.pillsSize
    readonly property int cfgSpacing: style === styleNumbers ? Plasmoid.configuration.numbersSpacing
        : style === styleDots ? Plasmoid.configuration.dotsSpacing
        : Plasmoid.configuration.pillsSpacing
    readonly property int cfgMargin: style === styleNumbers ? Plasmoid.configuration.numbersMargin
        : style === styleDots ? Plasmoid.configuration.dotsMargin
        : Plasmoid.configuration.pillsMargin

    readonly property int dotSize: Math.max(2, cfgSize)
    readonly property int pillLength: Math.max(dotSize, Plasmoid.configuration.pillLength)
    readonly property int pillThickness: Math.max(2, Math.round(dotSize * 0.6))
    // How strongly inactive pills and dots are filled, on top of the inactive
    // colour's own alpha. Translucent rather than a fixed grey, so it stays soft
    // over any panel or wallpaper and the active desktop stands out the most.
    // Lower for dots, where only the shade tells the active desktop apart.
    readonly property real inactiveFillAlpha: style === styleDots ? 0.35 : 0.5
    readonly property int spacing: Math.max(0, cfgSpacing)
    readonly property int margin: Math.max(0, cfgMargin)

    // The pulse animation is the same for pills and dots, and drawn by PulseRow.
    readonly property bool pulses: (style === stylePills && Plasmoid.configuration.pillsAnimation === 5)
        || (style === styleDots && Plasmoid.configuration.dotsAnimation === 2)

    // Most pill animations have the pill trade places with a dot, so it sits in a
    // dot's place, with the dots far enough apart for its length. Otherwise the
    // dots after it move aside.
    readonly property bool pillInPlace: style === stylePills && Plasmoid.configuration.pillsAnimation > 1
    readonly property int pillPitch: pillInPlace
        ? Math.round((dotSize + pillLength) / 2 + spacing * 15 / 22) : dotSize + spacing

    // Pills and dots default to white on translucent white; numbers need the
    // accent colour to tell the active desktop apart.
    readonly property color activeColor: Plasmoid.configuration.activeColor !== ""
        ? Plasmoid.configuration.activeColor
        : style === styleNumbers ? Kirigami.Theme.highlightColor : "#ffffff"
    readonly property color inactiveColor: Plasmoid.configuration.inactiveColor !== ""
        ? Plasmoid.configuration.inactiveColor : "#ffffff"
    readonly property real activeOpacity: Plasmoid.configuration.activeOpacity / 100
    readonly property real inactiveOpacity: Plasmoid.configuration.inactiveOpacity / 100

    // What pills and dots are drawn with: the colours above with everything that
    // makes them translucent worked in.
    readonly property color solidColor: Qt.rgba(activeColor.r, activeColor.g, activeColor.b,
                                                activeColor.a * activeOpacity)
    readonly property color dotColor: Qt.rgba(inactiveColor.r, inactiveColor.g, inactiveColor.b,
                                              inactiveColor.a * inactiveFillAlpha * inactiveOpacity)

    readonly property int desktopCount: desktopInfo.numberOfDesktops
    readonly property int currentIndex: desktopInfo.desktopIds.indexOf(desktopInfo.currentDesktop)

    // The desktop we have asked KWin to switch to but that it has not reported
    // yet. The pager shows it right away, and fast scrolling steps from it, so
    // quick wheel flicks neither lag nor drop steps.
    property int pendingIndex: -1
    readonly property int shownIndex: pendingIndex >= 0 ? pendingIndex : currentIndex

    onCurrentIndexChanged: {
        if (currentIndex === pendingIndex) {
            pendingIndex = -1;
        }
    }
    onDesktopCountChanged: pendingIndex = -1

    preferredRepresentation: fullRepresentation
    Plasmoid.backgroundHints: PlasmaCore.Types.NoBackground

    function switchTo(index) {
        if (index < 0 || index >= desktopCount || index === shownIndex) {
            return;
        }
        pendingIndex = index;
        pendingTimeout.restart();
        DBus.SessionBus.asyncCall({
            service: "org.kde.KWin",
            path: "/KWin",
            iface: "org.kde.KWin",
            member: "setCurrentDesktop",
            arguments: [new DBus.int32(index + 1)]
        });
    }

    function callDesktopManager(member, args) {
        DBus.SessionBus.asyncCall({
            service: "org.kde.KWin",
            path: "/VirtualDesktopManager",
            iface: "org.kde.KWin.VirtualDesktopManager",
            member: member,
            arguments: args
        });
    }

    // Adds a desktop after the last one.
    function addDesktop() {
        callDesktopManager("createDesktop", [
            new DBus.uint32(desktopCount),
            new DBus.string(i18n("Desktop %1", desktopCount + 1))
        ]);
    }

    // Removes the last desktop; KWin moves its windows to the one before it.
    function removeDesktop() {
        if (desktopCount < 2) {
            return;
        }
        callDesktopManager("removeDesktop", [
            new DBus.string(String(desktopInfo.desktopIds[desktopCount - 1]))
        ]);
    }

    Plasmoid.contextualActions: [
        PlasmaCore.Action {
            text: i18n("Add Virtual Desktop")
            icon.name: "list-add"
            onTriggered: root.addDesktop()
        },
        PlasmaCore.Action {
            text: i18n("Remove Virtual Desktop")
            icon.name: "list-remove"
            enabled: root.desktopCount > 1
            onTriggered: root.removeDesktop()
        },
        PlasmaCore.Action {
            text: i18n("Configure Virtual Desktops…")
            onTriggered: KCM.KCMLauncher.openSystemSettings("kcm_kwin_virtualdesktops")
        }
    ]

    function step(delta) {
        const n = desktopCount;
        if (n < 2 || shownIndex < 0) {
            return;
        }
        let next = shownIndex + delta;
        if (Plasmoid.configuration.wrapAround) {
            next = ((next % n) + n) % n;
        } else {
            next = Math.max(0, Math.min(n - 1, next));
        }
        switchTo(next);
    }

    TaskManager.VirtualDesktopInfo {
        id: desktopInfo
    }

    // Safety net: if KWin never confirms a switch, fall back to what it reports.
    Timer {
        id: pendingTimeout
        interval: 600
        onTriggered: root.pendingIndex = -1
    }

    fullRepresentation: Item {
        id: full

        readonly property real contentLength: {
            const n = root.desktopCount;
            if (n < 1) {
                return 0;
            }
            if (root.style === root.stylePills) {
                // Matches the length of PillRow.
                return (n - 1) * root.pillPitch + root.pillLength;
            }
            return root.vertical ? grid.implicitHeight : grid.implicitWidth;
        }
        readonly property real totalLength: contentLength + 2 * root.margin

        Layout.fillWidth: root.vertical
        Layout.fillHeight: !root.vertical
        Layout.minimumWidth: root.vertical ? -1 : totalLength
        Layout.preferredWidth: root.vertical ? -1 : totalLength
        Layout.maximumWidth: root.vertical ? Infinity : totalLength
        Layout.minimumHeight: root.vertical ? totalLength : -1
        Layout.preferredHeight: root.vertical ? totalLength : -1
        Layout.maximumHeight: root.vertical ? totalLength : Infinity

        Grid {
            id: grid

            anchors.centerIn: parent
            columns: root.vertical ? 1 : Math.max(1, root.desktopCount)
            spacing: root.style === root.stylePills ? root.pillPitch - root.dotSize : root.spacing
            horizontalItemAlignment: Grid.AlignHCenter
            verticalItemAlignment: Grid.AlignVCenter

            Repeater {
                id: repeater

                model: root.desktopCount

                Item {
                    id: cell

                    required property int index

                    readonly property bool active: index === root.shownIndex
                    readonly property bool isNumber: root.style === root.styleNumbers
                    readonly property real mainLength: {
                        if (isNumber) {
                            return root.vertical ? label.implicitHeight : label.implicitWidth;
                        }
                        if (root.style === root.stylePills) {
                            return active && !root.pillInPlace ? root.pillLength : root.dotSize;
                        }
                        return root.dotSize;
                    }
                    readonly property real crossLength: {
                        if (isNumber) {
                            return root.vertical ? label.implicitWidth : label.implicitHeight;
                        }
                        return root.dotSize;
                    }
                    readonly property color labelColor: active ? root.activeColor : root.inactiveColor

                    width: root.vertical ? crossLength : mainLength
                    height: root.vertical ? mainLength : crossLength

                    // Pills and dots are drawn by the shaders below, their cells only
                    // tell which desktop is under the mouse.
                    Text {
                        id: label

                        anchors.centerIn: parent
                        visible: cell.isNumber
                        opacity: cell.active ? root.activeOpacity : root.inactiveOpacity
                        text: cell.index + 1
                        // Panel recolouring widgets (e.g. Panel Colorizer) assign a
                        // colour to every Text in the panel. That would silently drop
                        // a binding, and when it writes the colour the label already
                        // has, no change signal fires to restore it. So the colour is
                        // pushed in imperatively instead, and taken back whenever
                        // something else changes it.
                        color: cell.labelColor
                        onColorChanged: {
                            if (!Qt.colorEqual(color, cell.labelColor)) {
                                color = cell.labelColor;
                            }
                        }
                        Connections {
                            target: cell
                            function onLabelColorChanged() {
                                label.color = cell.labelColor;
                            }
                        }
                        font.family: Kirigami.Theme.defaultFont.family
                        font.pixelSize: root.dotSize
                        textFormat: Text.PlainText
                    }
                }
            }
        }

        PillRow {
            anchors.fill: parent
            // Along the row; across it the panel's thickness is all there is.
            anchors.leftMargin: root.vertical ? 0 : -overshoot
            anchors.rightMargin: anchors.leftMargin
            anchors.topMargin: root.vertical ? -overshoot : 0
            anchors.bottomMargin: anchors.topMargin

            visible: root.style === root.stylePills && !root.pulses
            index: root.shownIndex
            count: root.desktopCount
            dotSize: root.dotSize
            pitch: root.pillPitch
            inPlace: root.pillInPlace
            pillLength: root.pillLength
            pillThickness: root.pillThickness
            activeColor: root.solidColor
            inactiveColor: root.dotColor
            animation: root.pulses ? 0 : Plasmoid.configuration.pillsAnimation
            isVertical: root.vertical
            overshoot: Math.ceil(root.dotSize / 2)
        }

        PulseRow {
            // Room for the pulse of the first and last desktop.
            readonly property real overshoot: Math.ceil(root.dotSize / 2)

            anchors.fill: parent
            anchors.leftMargin: root.vertical ? 0 : -overshoot
            anchors.rightMargin: anchors.leftMargin
            anchors.topMargin: root.vertical ? -overshoot : 0
            anchors.bottomMargin: anchors.topMargin

            visible: root.pulses
            running: root.pulses
            index: root.shownIndex
            count: root.desktopCount
            dotSize: root.dotSize
            pitch: pill ? root.pillPitch : root.dotSize + root.spacing
            pill: root.style === root.stylePills
            activeLength: pill ? root.pillLength : root.dotSize
            activeThickness: pill ? root.pillThickness : root.dotSize
            activeColor: root.solidColor
            inactiveColor: root.dotColor
            isVertical: root.vertical
            first: Qt.vector2d((root.vertical ? grid.y : grid.x) + root.dotSize / 2 + overshoot,
                               (root.vertical ? grid.x : grid.y) + root.dotSize / 2)
        }

        // Dots style: one solid marker moves between the dots. It first stretches
        // until it reaches the new dot, then its tail catches up.
        //
        // It is a shader so that the move can run on the render thread. Other
        // widgets may keep the panel's main thread busy for 100 ms or more right
        // when the desktop changes (Panel Colorizer applying a preset, for one),
        // and an ordinary animation freezes and then leaps ahead.
        ShaderEffect {
            id: dots

            // Moves are numbered, and the phase runs from this move's number to
            // the next. If a frame still has the phase of the interrupted move, the
            // new one just has not started yet, instead of flashing somewhere else.
            // The render thread animates the phase, this copy is only brought up
            // to date when the animation stops.
            property real phase: 1
            property real move: 0
            // The marker's ends when the move began and the desktop it goes to,
            // as desktop indexes: 1.5 is halfway between the second and third.
            property real fromStart: -1
            property real fromEnd: -1
            property real target: -1

            readonly property real count: root.desktopCount
            readonly property real dotSize: root.dotSize
            readonly property real pitch: root.dotSize + root.spacing
            // Room for the antialiased edge.
            readonly property real padding: 1
            readonly property real vertical: root.vertical ? 1 : 0
            readonly property size area: Qt.size(width, height)
            readonly property color markerColor: root.solidColor
            readonly property color dotColor: root.dotColor

            // Moves from a position towards the target by at most the given distance.
            function approach(from, distance) {
                const d = Math.max(0, distance);
                return from < target ? Math.min(target, from + d) : Math.max(target, from - d);
            }

            function moveTo(index) {
                moveAnimator.stop();
                if (target < 0 || index < 0 || Plasmoid.configuration.dotsAnimation !== 1) {
                    fromStart = fromEnd = target = index;
                    return;
                }
                // Continue from where the marker is now; same steps as in dots.frag.
                const forward = target * 2 >= fromStart + fromEnd;
                const lead = Math.abs(target - (forward ? fromEnd : fromStart));
                const tail = Math.abs(target - (forward ? fromStart : fromEnd));
                const travelled = Math.max(0, Math.min(1, phase - move)) * (lead + tail);
                const start = approach(fromStart, forward ? travelled - lead : travelled);
                const end = approach(fromEnd, forward ? travelled : travelled - lead);
                fromStart = start;
                fromEnd = end;
                target = index;
                move += 1;
                moveAnimator.from = move;
                moveAnimator.to = move + 1;
                moveAnimator.start();
            }

            visible: root.style === root.styleDots && !root.pulses
            x: grid.x - padding
            y: grid.y - padding
            width: grid.width + 2 * padding
            height: grid.height + 2 * padding
            blending: true
            fragmentShader: Qt.resolvedUrl("shaders/dots.frag.qsb")

            Component.onCompleted: moveTo(root.shownIndex)

            UniformAnimator {
                id: moveAnimator
                target: dots
                uniform: "phase"
                duration: 250
                easing.type: Easing.OutQuad
            }

            Connections {
                target: root
                function onShownIndexChanged() {
                    dots.moveTo(root.shownIndex);
                }
            }
        }

        // One area for both clicking and scrolling. It covers the whole applet:
        // the full panel thickness plus the margins, so neither needs precision.
        MouseArea {
            id: mouseArea

            property int wheelAccumulator: 0

            anchors.fill: parent
            acceptedButtons: Qt.LeftButton

            function indexAt(x, y) {
                const reach = Math.max(grid.spacing / 2, 2);
                for (let i = 0; i < repeater.count; ++i) {
                    const item = repeater.itemAt(i);
                    if (!item) {
                        continue;
                    }
                    const p = mapToItem(item, x, y);
                    const pos = root.vertical ? p.y : p.x;
                    const length = root.vertical ? item.height : item.width;
                    if (pos >= -reach && pos < length + reach) {
                        return i;
                    }
                }
                return -1;
            }

            onClicked: mouse => root.switchTo(indexAt(mouse.x, mouse.y))

            onWheel: wheel => {
                if (!Plasmoid.configuration.scrollEnabled) {
                    wheel.accepted = false;
                    return;
                }
                const delta = wheel.angleDelta.y !== 0 ? wheel.angleDelta.y : wheel.angleDelta.x;
                if (delta === 0) {
                    return;
                }
                // Accumulate so that one wheel notch (120) is exactly one desktop,
                // also for high-resolution wheels and touchpads.
                if (wheelAccumulator !== 0 && (delta > 0) !== (wheelAccumulator > 0)) {
                    wheelAccumulator = 0;
                }
                wheelAccumulator += delta;
                if (Math.abs(wheelAccumulator) >= 120) {
                    // Scrolling down goes to the next desktop.
                    root.step(wheelAccumulator > 0 ? -1 : 1);
                    wheelAccumulator %= 120;
                }
            }
        }
    }
}
