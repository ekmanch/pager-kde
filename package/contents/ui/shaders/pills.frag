#version 440

// Draws the pills style: the row of inactive dots, the active pill and the
// animation between two desktops. PillMotion.js plans the moves, and follows the
// same steps to find out where everything is: keep the two in line.
// Build with:
//   qsb --glsl "100 es,120,150" --hlsl 50 --msl 12 -o pills.frag.qsb pills.frag

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    // Dots that change during the move, see dotAt().
    mat4 mark0;
    mat4 mark1;
    mat4 mark2;
    mat4 mark3;
    mat4 mark4;
    mat4 mark5;
    // Shapes when the move began: x, y, width and height.
    vec4 pill0;
    vec4 partner0;
    vec4 flow0;
    vec4 activeColor;
    vec4 inactiveColor;
    vec2 area;
    // Where the row starts, and the middle of the panel across it.
    vec2 rowStart;
    float qt_Opacity;
    // Runs from move to move + 1, animated on the render thread.
    float phase;
    float move;
    float moving;
    // Desktops, as indexes. Liquid handoff may start in between two.
    float origin;
    float target;
    // 1 if the pill was already on its way when the move began.
    float midway;
    float direction;
    float slope;
    float height0;
    float angle0;
    float hasPartner;
    float partnerAngle0;
    // 1 = liquid handoff, 2 = orbit, 3 = spring hop, 4 = cartwheel.
    float animation;
    float swaps;
    float count;
    float dotSize;
    float pitch;
    float pillLength;
    float pillThickness;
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
void paint(float coverage, float light)
{
    result = mix(result, mix(inactiveColor, activeColor, clamp(light, 0.0, 1.0)), coverage);
}

float barCoverage(vec2 center, vec2 size, float degrees)
{
    if (min(size.x, size.y) < 0.007 * dotSize || abs(pos.x - center.x) > size.x + size.y) {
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

float place(float index)
{
    return pillLength * 0.5 + pitch * index;
}

bool changes(float index)
{
    return abs(mark0[2].y - index) < 0.5 || abs(mark1[2].y - index) < 0.5
        || abs(mark2[2].y - index) < 0.5 || abs(mark3[2].y - index) < 0.5
        || abs(mark4[2].y - index) < 0.5 || abs(mark5[2].y - index) < 0.5;
}

// A dot on its way from one shape to a size in its own place. The columns are
// the shape; its angle, the size and when it changes; and whether that is by
// distance from the pill instead of by time, and the desktop.
void dotAt(mat4 mark, float t, float pillX)
{
    if (mark[2].y < -0.5) {
        return;
    }
    float x = place(mark[2].y);
    float k = ramp(mark[2].x > 0.5 ? abs(pillX - x) : t, mark[1].z, mark[1].w);
    vec4 shape = mix(mark[0], vec4(x, 0.0, vec2(mark[1].y)), k);
    bar(shape.xy, shape.zw, 0.0, mark[1].x * (1.0 - k));
}

void main()
{
    vec2 p = qt_TexCoord0 * area;
    px = max(length(vec2(dFdx(p.x), dFdy(p.x))), 0.0001);
    pos = (vertical > 0.5 ? p.yx : p) - rowStart;
    result = vec4(0.0);

    float D = dotSize;
    float L = pillLength;
    float T = pillThickness;
    // The motion was designed for 22 px dots.
    float u = D / 22.0;
    float t = clamp(phase - move, 0.0, 1.0);
    bool busy = moving > 0.5 && t < 1.0;

    if (swaps < 0.5) {
        // The pill flows along the row, dots change sides as it passes.
        float at = target;
        float stretch = 0.0;
        float land = 0.0;
        if (busy) {
            float r = clamp(t / 0.85, 0.0, 1.0);
            float delta = target - origin;
            at = origin + delta * ease(r) + slope * r * (1.0 - r) * (1.0 - r);
            stretch = mix(flow0.y, min(1.52, 0.74 + 0.26 * abs(delta)), ease(r / 0.48))
                * (1.0 - ease((r - 0.48) / 0.52));
            land = flow0.z * (1.0 - ease(r / 0.52)) + bump(t, 0.70, 1.0) * height0;
        }
        float x = place(at);
        float reach = (20.0 + 14.0 * stretch) * u;
        for (int i = 0; i < 31; ++i) {
            float j = float(i);
            if (j >= count - 1.0) {
                break;
            }
            float right = j * pitch + pitch + L - D * 0.5;
            float left = j * pitch + D * 0.5;
            float dotX = mix(right, left, ease(at - j));
            float k = busy ? ease((abs(x - dotX) - reach) / (23.0 * u)) : 1.0;
            bar(vec2(dotX, 0.0), vec2(D * k), 0.0, 0.0);
        }
        if (stretch < 0.0001 && land < 0.0001) {
            bar(vec2(x, 0.0), vec2(L, T), 1.0, 0.0);
        } else {
            // A short liquid neck travels with the pill.
            float w = L + (24.0 * stretch + 5.0 * land) * u;
            float h = T * 0.5 + (3.4 * min(stretch, 1.0) - land) * u;
            float neck = h * (1.0 - 0.76 * clamp(stretch, 0.0, 1.0));
            float half0 = w * 0.5 - h;
            float shoulder = half0 * 0.52;
            pos.x -= x;
            float coverage = max(barCoverage(vec2(-half0, 0.0), vec2(2.0 * h), 0.0),
                                 barCoverage(vec2(half0, 0.0), vec2(2.0 * h), 0.0));
            coverage = max(coverage, neckCoverage(vec4(-half0, shoulder - half0, -shoulder, 0.0),
                                                  vec4(h, h, neck, neck)));
            coverage = max(coverage, neckCoverage(vec4(0.0, shoulder, half0 - shoulder, half0),
                                                  vec4(neck, neck, h, h)));
            paint(coverage, 1.0);
        }
        fragColor = result * qt_Opacity;
        return;
    }

    // The pill trades places with the dot of the desktop it goes to.
    for (int i = 0; i < 32; ++i) {
        float j = float(i);
        if (j >= count) {
            break;
        }
        if (busy ? !changes(j) : abs(j - target) > 0.5) {
            bar(vec2(place(j), 0.0), vec2(D), 0.0, 0.0);
        }
    }

    float end = place(target);
    vec2 center = vec2(end, 0.0);
    vec2 size = vec2(L, T);
    float angle = 0.0;
    if (busy) {
        bool orbit = animation < 2.5;
        if (animation < 3.5) {
            float q = clamp(orbit ? t / 0.96 : midway > 0.5 ? t / 0.77 : (t - 0.09) / 0.68, 0.0, 1.0);
            float f = ease(q);
            center.x = mix(pill0.x, end, f) + direction * slope * q * (1.0 - q) * (1.0 - q);
            // Catches up with the new arc from wherever it was.
            float flight = -mix(-pill0.y, max(height0, -pill0.y), ramp(q, 0.0, 0.40)) * (1.0 - ramp(q, 0.6, 1.0));
            if (orbit) {
                float arc = max(sin(PI * q), 0.0);
                float swing = height0 * pow(max(arc, 0.000001), 0.77);
                float bank = sin(2.0 * PI * q);
                float squash = bump(t, 0.80, 1.0);
                center.y = midway > 0.5 ? flight : -swing;
                size = mix(pill0.zw, size, f) + vec2(2.0 * squash - 4.0 * arc, 2.0 * arc - squash) * u;
                angle = mix(angle0, -direction * 13.0 * bank, ramp(q, 0.0, 0.18));
                if (hasPartner > 0.5) {
                    bar(vec2(mix(partner0.x, place(origin), f), partner0.y * (1.0 - f) + swing),
                        mix(partner0.zw, vec2(D), f) + vec2(3.0, -2.0) * arc * u, 0.0,
                        partnerAngle0 * (1.0 - f) + direction * 12.0 * bank);
                }
            } else {
                float wind = midway > 0.5 ? 0.0 : bump(t, 0.0, 0.20);
                float land = bump(t, 0.68, 0.90);
                float echo = bump(t, 0.82, 1.0);
                float round0 = ramp(q, 0.0, 0.29) * (1.0 - ramp(q, 0.73, 1.0));
                center.y = (midway > 0.5 ? flight : -height0 * 4.0 * q * (1.0 - q))
                    + (2.0 * wind + 2.0 * land - 3.0 * echo) * u;
                size = mix(mix(pill0.zw, size, ramp(q, 0.0, 0.24)), vec2(21.0 * u), round0)
                    + vec2(6.0 * wind + 9.0 * land - 3.0 * echo, 1.5 * echo - 2.0 * wind - 3.0 * land) * u;
            }
        } else {
            float r = 0.16;
            float top = 1.0 / (1.0 - r);
            float way = abs(pill0.x - end);
            float extra = slope * r * top * 0.5;
            float q = t < r ? top * (slope * t + (1.0 - slope) * t * t / (2.0 * r))
                : (t > 1.0 - r ? 1.0 - top * (1.0 - t) * (1.0 - t) / (2.0 * r) : top * (t - r * 0.5)) + extra;
            center.x = mix(pill0.x, end, q / (1.0 + extra));
            angle = angle0 + 180.0 * (center.x - pill0.x) / pitch;
            float tall = abs(sin(radians(angle)));
            float slack = max(min(28.0 * u, way * 0.5), 0.0001);
            float lift = mix(-pill0.y, (22.0 + 7.0 * tall * tall) * u, ramp(abs(center.x - pill0.x), 0.0, slack))
                * ramp(abs(end - center.x), 0.0, slack);
            size -= vec2(10.0, 1.6) * clamp(lift / (22.0 * u), 0.0, 1.0) * u;
            // Thin panels keep it lower, so that nothing gets cut off.
            center.y = -min(lift, max(0.0, room - (size.y + (size.x - size.y) * tall) * 0.5));
        }
    }
    if (busy) {
        dotAt(mark0, t, center.x);
        dotAt(mark1, t, center.x);
        dotAt(mark2, t, center.x);
        dotAt(mark3, t, center.x);
        dotAt(mark4, t, center.x);
        dotAt(mark5, t, center.x);
    }
    bar(center, size, 1.0, angle);

    fragColor = result * qt_Opacity;
}
