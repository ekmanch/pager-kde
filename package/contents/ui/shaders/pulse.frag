#version 440

// Draws the pulse animation of the pills and dots styles: every desktop stays in
// its place, the one that is left shrinks to a small dot and the one that is
// entered swells before it settles. PulseRow.qml follows the same steps to find
// out what everything looks like: keep the two in line.
// Build with:
//   qsb --glsl "100 es,120,150" --hlsl 50 --msl 12 -o pulse.frag.qsb pulse.frag

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    // Desktops that change during the move, two in each, see markAt().
    mat4 marks0;
    mat4 marks1;
    mat4 marks2;
    mat4 marks3;
    mat4 marks4;
    mat4 marks5;
    vec4 activeColor;
    vec4 inactiveColor;
    vec2 area;
    // The centre of the first desktop, along and across the row.
    vec2 first;
    float qt_Opacity;
    // Runs from move to move + 1, animated on the render thread.
    float phase;
    float move;
    float moving;
    float target;
    float count;
    float dotSize;
    float pitch;
    // The active desktop. The same as the dot size in the dots style.
    float activeLength;
    float activeThickness;
    // 1 for the pills style, 0 for dots.
    float isPill;
    // Space from the middle of the panel to its edge.
    float room;
    float vertical;
};

const float PI = 3.14159265;

vec4 result;
// Position along and across the row.
vec2 pos;
// Size of one device pixel.
float px;

float ease(float t)
{
    float x = clamp(t, 0.0, 1.0);
    return x * x * (3.0 - 2.0 * x);
}

float ramp(float t, float a, float b)
{
    return ease((t - a) / (b - a));
}

float bump(float t, float a, float b)
{
    float x = sin(PI * clamp((t - a) / (b - a), 0.0, 1.0));
    return x * x;
}

// Shapes replace what is under them instead of blending with it, so that
// nothing shows through a translucent one. Colours arrive premultiplied.
void bar(float index, vec3 shape)
{
    // Thin panels keep it smaller, so that nothing gets cut off.
    vec2 size = max(shape.xy, 0.0);
    size *= min(1.0, 2.0 * room / max(size.y, 0.0001));
    float r = min(size.x, size.y) * 0.5;
    vec2 q = abs(pos - vec2(pitch * index, 0.0)) - size * 0.5 + r;
    float d = length(max(q, 0.0)) - r;
    result = mix(result, mix(inactiveColor, activeColor, clamp(shape.z, 0.0, 1.0)),
                 clamp(0.5 - d / px, 0.0, 1.0));
}

// Shapes are the length, the thickness and how far the colour is the active one.
// The motion was designed for 22 px dots.

vec3 leaving(float t)
{
    float u = dotSize / 22.0;
    float light = 1.0 - ramp(t, 0.0, 0.45);
    float settle = 1.6 * bump(t, 0.66, 1.0);
    if (isPill < 0.5) {
        return vec3(vec2(dotSize + (settle - 9.8 * bump(t, 0.0, 0.76)) * u), light);
    }
    return vec3(mix(activeLength, dotSize, ramp(t, 0.0, 0.355)) + (settle - 9.7 * bump(t, 0.0, 0.745)) * u,
                mix(activeThickness, dotSize, ramp(t, 0.09, 0.52)) + (settle - 7.2 * bump(t, 0.03, 0.76)) * u,
                light);
}

vec3 entering(float t)
{
    float u = dotSize / 22.0;
    float light = ramp(t, 0.06, 0.47);
    if (isPill < 0.5) {
        return vec3(vec2(dotSize + (9.8 * bump(t, 0.04, 0.844) - 1.3 * bump(t, 0.61, 1.0)) * u), light);
    }
    return vec3(mix(dotSize, activeLength, ramp(t, 0.10, 0.65))
                    + (7.0 * bump(t, 0.34, 0.89) - 1.5 * bump(t, 0.78, 1.0)) * u,
                mix(dotSize, activeThickness, ramp(t, 0.15, 0.515))
                    + (3.3 * bump(t, 0.0, 0.63) - 1.3 * bump(t, 0.405, 0.85)) * u,
                light);
}

// `from` is the shape when the move began and the desktop, `speed` how fast the
// shape was changing. A desktop that was only halfway active, or inactive, when
// it is left or entered pulses that much less, and what is left of an
// interrupted move fades out early in this one.
void markAt(vec4 from, vec3 speed, float t)
{
    if (from.w < -0.5) {
        return;
    }
    vec3 dot0 = vec3(dotSize, dotSize, 0.0);
    vec3 active0 = vec3(activeLength, activeThickness, 1.0);
    bool enters = abs(from.w - target) < 0.5;
    vec3 start = mix(dot0, active0, from.z);
    vec3 shape = enters ? mix(active0, entering(t), 1.0 - from.z) : mix(dot0, leaving(t), from.z);
    float k = clamp(t / 0.4, 0.0, 1.0);
    shape += (from.xyz - start) * (1.0 - ease(k)) + speed * t * (1.0 - k) * (1.0 - k);
    bar(from.w, shape);
}

void marksAt(mat4 marks, float t)
{
    markAt(marks[0], marks[1].xyz, t);
    markAt(marks[2], marks[3].xyz, t);
}

bool has(mat4 marks, float index)
{
    return abs(marks[0].w - index) < 0.5 || abs(marks[2].w - index) < 0.5;
}

bool changes(float index)
{
    return has(marks0, index) || has(marks1, index) || has(marks2, index)
        || has(marks3, index) || has(marks4, index) || has(marks5, index);
}

void main()
{
    vec2 p = qt_TexCoord0 * area;
    px = max(length(vec2(dFdx(p.x), dFdy(p.x))), 0.0001);
    pos = (vertical > 0.5 ? p.yx : p) - first;
    result = vec4(0.0);

    float t = clamp(phase - move, 0.0, 1.0);
    bool busy = moving > 0.5 && t < 1.0;

    for (int i = 0; i < 32; ++i) {
        float j = float(i);
        if (j >= count) {
            break;
        }
        if (busy ? !changes(j) : abs(j - target) > 0.5) {
            bar(j, vec3(dotSize, dotSize, 0.0));
        }
    }
    if (busy) {
        // The desktop that is entered comes last, on top of the others.
        marksAt(marks0, t);
        marksAt(marks1, t);
        marksAt(marks2, t);
        marksAt(marks3, t);
        marksAt(marks4, t);
        marksAt(marks5, t);
    } else if (target > -0.5) {
        bar(target, vec3(activeLength, activeThickness, 1.0));
    }

    fragColor = result * qt_Opacity;
}
