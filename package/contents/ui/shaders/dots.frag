#version 440

// Draws the dots style: the row of inactive dots with the marker on top.
// Build with:
//   qsb --glsl "100 es,120,150" --hlsl 50 --msl 12 -o dots.frag.qsb dots.frag

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
    // Runs from move to move + 1, animated on the render thread.
    float phase;
    float move;
    // Marker ends when the move began and the desktop it goes to, as indexes.
    float fromStart;
    float fromEnd;
    float target;
    float count;
    float dotSize;
    float pitch;
    float padding;
    float vertical;
    vec2 area;
    vec4 markerColor;
    vec4 dotColor;
};

// Moves from a position towards the target by at most the given distance.
float approach(float from, float dist)
{
    float d = max(0.0, dist);
    return from < target ? min(target, from + d) : max(target, from - d);
}

// Coverage of a round-ended bar between two positions on the row's axis.
float bar(vec2 p, float a, float b, float px)
{
    float d = length(vec2(p.x - clamp(p.x, a, b), p.y)) - dotSize * 0.5;
    return clamp(0.5 - d / px, 0.0, 1.0);
}

void main()
{
    vec2 pos = qt_TexCoord0 * area - vec2(padding + dotSize * 0.5);
    float px = max(length(vec2(dFdx(pos.x), dFdy(pos.x))), 0.0001);
    vec2 p = vertical > 0.5 ? pos.yx : pos;

    // The front end uses up its distance before the back end starts. If the
    // move is reversed halfway, the front is already there and the back end
    // starts at once.
    bool forward = target * 2.0 >= fromStart + fromEnd;
    float lead = abs(target - (forward ? fromEnd : fromStart));
    float tail = abs(target - (forward ? fromStart : fromEnd));
    float travelled = clamp(phase - move, 0.0, 1.0) * (lead + tail);
    float start = approach(fromStart, forward ? travelled - lead : travelled);
    float end = approach(fromEnd, forward ? travelled : travelled - lead);

    float nearest = clamp(floor(p.x / pitch + 0.5), 0.0, count - 1.0) * pitch;
    float dots = bar(p, nearest, nearest, px);
    float marker = target < 0.0 ? 0.0 : bar(p, start * pitch, end * pitch, px);

    // The marker replaces what is under it, so that dots do not show through
    // a translucent marker. Colours arrive premultiplied.
    fragColor = (markerColor * marker + dotColor * dots * (1.0 - marker)) * qt_Opacity;
}
