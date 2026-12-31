let colors = new WeakMap<object, string>();
let nextColor = 0;

export function getReleaseColor(release: object): string {
    let color = colors.get(release);
    if (!color) {
        const hue = (220 + nextColor++ * 50) % 360;
        color = `hsl(${hue} 40% 35%)`;
        colors.set(release, color);
    }
    return color;
}

export function resetReleaseColors(releases: readonly object[]) {
    colors = new WeakMap();
    nextColor = 0;
    releases.forEach(getReleaseColor);
}
