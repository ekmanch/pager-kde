#version 440

// Draws the pills style: the row of inactive dots, the active pill and the
// animation between two desktops.
// Build with:
//   qsb --glsl "100 es,120,150" --hlsl 50 --msl 12 -o pills.frag.qsb pills.frag

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
    // Runs from move to move + 1, animated on the render thread.
    float phase;
    float move;
    // Desktops the move goes between, as indexes. Equal when nothing moves.
    float fromIndex;
    float toIndex;
    // 1 = liquid handoff, 2 = orbit, 3 = spring hop, 4 = cartwheel.
    float animation;
    float count;
    float dotSize;
    float pitch;
    float pillLength;
    float pillThickness;
    // Where the row starts, and the middle of the panel across it.
    vec2 origin;
    // Space from the middle of the panel to its edge.
    float room;
    float vertical;
    vec2 area;
    vec4 activeColor;
    vec4 inactiveColor;
};

const float PI = 3.14159265;

vec4 result;
// Position relative to the pill the move starts from, along the move.
vec2 pos;
// Size of one device pixel.
float px;

float ramp(float t, float a, float b)
{
    float x = clamp((t - a) / (b - a), 0.0, 1.0);
    return x * x * (3.0 - 2.0 * x);
}

float pulse(float t, float a, float b)
{
    float x = sin(PI * clamp((t - a) / (b - a), 0.0, 1.0));
    return x * x;
}

// Shapes replace what is under them instead of blending with it, so that
// nothing shows through a translucent one. Colours arrive premultiplied.
void paint(float coverage, float light)
{
    result = mix(result, mix(inactiveColor, activeColor, clamp(light, 0.0, 1.0)), coverage);
}

float barCoverage(vec2 center, vec2 size, float degrees)
{
    if (min(size.x, size.y) < 0.02 * dotSize) {
        return 0.0;
    }
    float a = radians(degrees);
    vec2 q = pos - center;
    q = vec2(cos(a) * q.x + sin(a) * q.y, cos(a) * q.y - sin(a) * q.x);
    float r = min(size.x, size.y) * 0.5;
    float d = length(max(abs(q) - size * 0.5 + r, 0.0)) - r;
    return clamp(0.5 - d / px, 0.0, 1.0);
}

void bar(vec2 center, vec2 size, float light, float degrees)
{
    paint(barCoverage(center, size, degrees), light);
}

float bezier(float a, float b, float c, float d, float t)
{
    float s = 1.0 - t;
    return s * s * s * a + 3.0 * s * s * t * b + 3.0 * s * t * t * c + t * t * t * d;
}

// Coverage of the area between a curve and its mirror image across the axis.
// Its x values have to be increasing.
float neckCoverage(vec4 x, vec4 y)
{
    if (pos.x < x.x || pos.x > x.w) {
        return 0.0;
    }
    float low = 0.0;
    float high = 1.0;
    for (int i = 0; i < 12; ++i) {
        float t = (low + high) * 0.5;
        if (bezier(x.x, x.y, x.z, x.w, t) < pos.x) {
            low = t;
        } else {
            high = t;
        }
    }
    float t = (low + high) * 0.5;
    float t0 = max(t - 0.01, 0.0);
    float t1 = min(t + 0.01, 1.0);
    float slope = (bezier(y.x, y.y, y.z, y.w, t1) - bezier(y.x, y.y, y.z, y.w, t0))
        / max(bezier(x.x, x.y, x.z, x.w, t1) - bezier(x.x, x.y, x.z, x.w, t0), 0.0001);
    // A neck about to snap crosses the axis, the area in between still counts.
    float d = (abs(pos.y) - abs(bezier(y.x, y.y, y.z, y.w, t))) / sqrt(1.0 + slope * slope);
    return clamp(0.5 - d / px, 0.0, 1.0);
}

// Two bars joined by a liquid neck; link is how strong the neck is.
void fluid(float x1, vec2 size1, float light1, float x2, vec2 size2, float light2, float link)
{
    float r1 = min(size1.x, size1.y) * 0.5;
    float r2 = min(size2.x, size2.y) * 0.5;
    float c1 = x1 + size1.x * 0.5 - r1;
    float c2 = x2 - size2.x * 0.5 + r2;
    float s = 0.94 * link;
    float c = sqrt(1.0 - s * s);
    float a = c1 + r1 * c;
    float b = c2 - r2 * c;
    float gap = b - a;
    if (link < 0.015 || gap <= 0.0) {
        bar(vec2(x1, 0.0), size1, light1, 0.0);
        bar(vec2(x2, 0.0), size2, light2, 0.0);
        return;
    }
    float mid = (a + b) * 0.5;
    float neck = min(r1, r2) * 0.51 * link;
    float h1 = min(gap * 0.22, r1 * 0.55);
    float h2 = min(gap * 0.22, r2 * 0.55);
    float coverage = max(barCoverage(vec2(x1, 0.0), size1, 0.0), barCoverage(vec2(x2, 0.0), size2, 0.0));
    coverage = max(coverage, neckCoverage(vec4(a, a + h1 * s, mid - gap * 0.24, mid),
                                          vec4(r1 * s, r1 * s - h1 * c, neck, neck)));
    coverage = max(coverage, neckCoverage(vec4(mid, mid + gap * 0.24, b - h2 * s, b),
                                          vec4(neck, neck, r2 * s - h2 * c, r2 * s)));
    float g = clamp((pos.x - x1) / max(x2 - x1, 0.0001), 0.0, 1.0);
    paint(coverage, g < 0.52 ? mix(light1, 1.0, g / 0.52) : mix(1.0, light2, (g - 0.52) / 0.48));
}

void main()
{
    vec2 p = qt_TexCoord0 * area;
    px = max(length(vec2(dFdx(p.x), dFdy(p.x))), 0.0001);
    p = (vertical > 0.5 ? p.yx : p) - origin;

    float dir = toIndex < fromIndex ? -1.0 : 1.0;
    pos = vec2(dir * (p.x - fromIndex * pitch - pillLength * 0.5), p.y);

    float t = fromIndex == toIndex ? 0.0 : clamp(phase - move, 0.0, 1.0);
    float span = abs(toIndex - fromIndex) * pitch;
    float D = dotSize;
    float L = pillLength;
    float T = pillThickness;
    // How much longer the pill is than a dot, and how much thicker the dot.
    float E = L - D;
    float F = D - T;
    // The motion was designed for 22 px dots.
    float u = D / 22.0;
    bool liquid = animation < 1.5;
    bool orbit = animation > 1.5 && animation < 2.5;
    bool hop = animation > 2.5 && animation < 3.5;

    result = vec4(0.0);

    float progress = ramp(t, 0.08, 0.82);
    for (int i = 0; i < 32; ++i) {
        float j = float(i);
        if (j >= count) {
            break;
        }
        if (j == fromIndex || j == toIndex) {
            continue;
        }
        float base = dir * pitch * (j - fromIndex);
        float x = base + dir * E * 0.5 * mix(sign(j - fromIndex), sign(j - toIndex), progress);
        // Dots the pill passes get out of its way.
        bool inside = base > 0.0 && base < span;
        float duck = inside ? pulse(t, 0.0, 0.91) : 0.0;
        float k = 1.0 - duck * (orbit ? 0.55 : 0.93);
        bar(vec2(x, orbit ? min(10.0 * u, max(room - D * 0.5, 0.0)) * duck : 0.0), vec2(D * k), 0.0, 0.0);
    }

    if (fromIndex == toIndex) {
        bar(vec2(0.0), vec2(L, T), 1.0, 0.0);
    } else if (liquid) {
        float give = ramp(t, 0.27, 0.68);
        float take = ramp(t, 0.32, 0.78);
        float bounce = pulse(t, 0.57, 0.97);
        float stretch = pulse(t, 0.0, 0.50);
        vec2 size1 = vec2(L + (9.0 * stretch - 3.0 * bounce) * u - E * give,
                          T + (3.0 * bounce - 3.0 * stretch) * u + F * give);
        vec2 size2 = vec2(D + E * take + (7.0 * bounce + 4.0 * stretch) * u,
                          D - F * take - (2.5 * bounce + 2.0 * stretch) * u);
        float x1 = -L * 0.5 + size1.x * 0.5 + 4.0 * stretch * u;
        float x2 = span + L * 0.5 - size2.x * 0.5 - 6.0 * stretch * u;
        if (abs(toIndex - fromIndex) < 1.5) {
            float link = ramp(t, 0.13, 0.32) * (1.0 - ramp(t, 0.45, 0.67));
            fluid(x1, size1, 1.0 - ramp(t, 0.38, 0.67), x2, size2, ramp(t, 0.12, 0.43), link);
        } else {
            // Too far for a neck: a drop travels between them.
            bar(vec2(x1, 0.0), size1, 1.0 - ramp(t, 0.3, 0.6), 0.0);
            bar(vec2(x2, 0.0), size2, ramp(t, 0.46, 0.74), 0.0);
            float swell = pulse(t, 0.14, 0.77);
            bar(vec2(mix(x1, x2, ramp(t, 0.14, 0.77)), 0.0), vec2(L - 2.0 * u, T - u) * swell, 1.0, 0.0);
        }
    } else if (orbit) {
        float f = ramp(t, 0.0, 0.89);
        float arc = sin(PI * f);
        float roll = sin(2.0 * PI * f);
        float fall = pulse(t, 0.70, 1.0);
        // Thin panels flatten the arcs, so that nothing gets cut off.
        float lift = clamp((room - 10.0 * u) / (15.0 * u), 0.0, 1.0);
        bar(vec2(mix(span + E * 0.5, -E * 0.5, f), 13.0 * lift * arc * u),
            vec2(D + 5.0 * arc * u, D - 5.0 * arc * u), 0.0, 18.0 * roll);
        bar(vec2(span * f, -15.0 * lift * arc * u),
            vec2(L + (4.0 * fall - 10.0 * arc) * u, T + (4.0 * arc - 1.5 * fall) * u), 1.0, -21.0 * roll);
    } else {
        float wind = pulse(t, 0.0, 0.23);
        float f = ramp(t, 0.08, 0.80);
        float air = sin(PI * f);
        float leave = ramp(t, 0.22, 0.52);
        float into = 1.0 - ramp(t, 0.46, 0.76);
        float echo = pulse(t, 0.46, 0.77);
        float landing = pulse(t, 0.65, 0.92);
        float returning = pulse(t, 0.82, 1.0);
        bar(vec2(-E * 0.5, 0.0), vec2((D + 3.0 * echo * u) * leave), 0.0, 0.0);
        bar(vec2(span + E * 0.5 - 6.0 * (1.0 - into) * u, 2.0 * (1.0 - into) * u),
            vec2(D + 10.0 * (1.0 - into) * u, D - 10.0 * (1.0 - into) * u) * into, 0.0, 0.0);
        if (hop) {
            float lift = clamp((room - 11.0 * u) / (17.0 * u), 0.0, 1.0);
            float round = ramp(t, 0.10, 0.39) * (1.0 - ramp(t, 0.50, 0.78));
            bar(vec2(span * f + 2.0 * landing * u,
                     (-17.0 * lift * air + 1.6 * wind + 1.4 * landing - 1.2 * returning) * u),
                vec2(L - E * round + (5.0 * wind + 8.0 * landing - 2.0 * returning) * u,
                     T + F * round + (returning - 2.0 * wind - 3.0 * landing) * u), 1.0, 0.0);
        } else {
            float lift = clamp((room - 0.5 * L + 3.0 * u) / (13.0 * u), 0.0, 1.0);
            float roll = 180.0 * f - 9.0 * wind + 10.0 * landing - 2.0 * returning;
            bar(vec2(span * f + (2.0 * landing - 1.5 * wind) * u, (landing - 13.0 * lift * air) * u),
                vec2(L + (3.0 * landing - 6.0 * air) * u, T + (1.5 * air - 1.5 * landing) * u), 1.0, roll);
        }
    }

    fragColor = result * qt_Opacity;
}
