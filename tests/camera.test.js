import { test } from 'node:test'
import assert from 'node:assert/strict'
import { geoDistance, geoProjection } from 'd3-geo'
import { approach } from '../src/approach.js'
import { orbitPose, drift } from '../src/orbit.js'
import {
  anchoredRotation,
  aperture,
  descent,
  earthRadius,
  ease,
  orbitDistance,
  perspective,
  radians,
} from '../src/camera.js'

function near(value, expected, tolerance = 1e-10) {
  assert.ok(
    Math.abs(value - expected) <= tolerance,
    `${value} should be within ${tolerance} of ${expected}`,
  )
}

test('Perspective projection round-trips visible longitudes and latitudes in radians', () => {
  const project = perspective(orbitDistance)
  for (const [lon, lat] of [
    [0, 0],
    [35, 22],
    [-23, 55],
    [12, -71],
    [-63, -33],
  ]) {
    const [x, y] = project(lon * radians, lat * radians)
    assert.ok(Math.hypot(x, y) < 1)
    const [lambda, phi] = project.invert(x, y)
    near(lambda, lon * radians)
    near(phi, lat * radians)
  }
  const [east, north] = project(30 * radians, 0)
  near(east, (aperture * 0.5) / (orbitDistance - Math.cos(30 * radians)))
  near(north, 0)
  assert.ok(project(0, 30 * radians)[1] > 0)
})

test('Zoom keeps the same geographic point under the cursor, including across the date line', () => {
  const projection = geoProjection(perspective(orbitDistance)).translate([0, 0])
  for (const [lon, lat, x, y, before, after] of [
    [90, 30, 0, 0, 1, 7],
    [0, 0, 0.45, 0.6, 1, 7],
    [179, 21, 0.4, -0.2, 1, 1.35],
    [-179, -46, -0.5, -0.32, 2, 1],
    [10, 76, -0.25, 0.4, 1, 1.5],
    [-40, -75, 0.2, -0.35, 1, 2],
    [10, 45, 0.975, -0.02, 1, 1.4],
  ]) {
    // D3 screen coordinates point down, while the camera's vertical axis points up.
    projection.scale(before).rotate([-lon, -lat])
    const anchor = projection.invert([x, y])
    const [nextLon, nextLat] = anchoredRotation(anchor, x / after, -y / after, lat)
    projection.scale(after).rotate([-nextLon, -nextLat])
    const [u, v] = projection(anchor)
    near(u, x)
    near(v, y)
    near(geoDistance(projection.invert([x, y]), anchor), 0)
  }
})

test('Anchoring beyond either pole stays on the nearest rotation and respects tilt limits', () => {
  const projection = geoProjection(perspective(orbitDistance)).translate([0, 0])
  for (const sign of [-1, 1]) {
    const lat = sign * 74
    const cursor = [0.1, -sign * 0.6]
    projection.scale(1).rotate([-170, -lat])
    const anchor = projection.invert(cursor)
    const [lon, tilt] = anchoredRotation(anchor, cursor[0] / 1.05, -cursor[1] / 1.05, lat)
    assert.ok(geoDistance([170, lat], [lon, tilt]) < 3 * radians)
    projection.scale(1.05).rotate([-lon, -tilt])
    near(geoDistance(projection.invert(cursor), anchor), 0)
    const [boundedLon, boundedTilt] = anchoredRotation(anchor, cursor[0] / 1.35, -cursor[1] / 1.35, lat)
    assert.ok(Number.isFinite(boundedLon))
    near(boundedTilt, sign * 80)
  }
})

test('A tangent ray meets the visible horizon at the unit circle', () => {
  for (const distance of [orbitDistance, 2, 1 + 5 / earthRadius]) {
    const project = perspective(distance)
    const horizon = Math.acos(1 / distance)
    near(project(horizon, 0)[0], 1)
    near(project(0, -horizon)[1], -1)
    for (const [x, y] of [
      [0, 1],
      [-1, 0],
      [0.6, -0.8],
    ]) {
      const [lambda, phi] = project.invert(x, y)
      near(Math.cos(phi) * Math.cos(lambda), 1 / distance)
      const [u, v] = project(lambda, phi)
      near(u, x)
      near(v, y)
    }
    // The near side, not the far intersection of the same viewing ray, is picked.
    const [angle] = project.invert(0.999, 0)
    assert.ok(angle > 0 && angle < horizon)
    near(project(angle, 0)[0], 0.999)
  }
})

test('Descent starts in orbit and ends at the local Web Mercator pixel scale', () => {
  for (const [lat, zoom, radius] of [
    [0, 11, 360],
    [36.0663, 12, 215],
    [-44, 13, 430],
    [70, 14, 285],
  ]) {
    const height = descent({ lat, zoom }, radius)
    near(height(0), earthRadius * (orbitDistance - 1))
    assert.ok(height(0) > height(0.5) && height(0.5) > height(1) && height(1) > 0)
    near(height(0.5), Math.sqrt(height(0) * height(1)))

    // Compare a projected one-metre step at touchdown with a map tile at that latitude.
    const distance = 1 + height(1) / earthRadius
    const screenRadius = (radius * aperture) / Math.sqrt(distance ** 2 - 1)
    const [step] = perspective(distance)(0.001 / earthRadius, 0)
    const parallelMetres = 2 * Math.PI * earthRadius * 1000 * Math.cos(lat * radians)
    near(step * screenRadius, (256 * 2 ** zoom) / parallelMetres, 1e-8)
  }
})

test('Descent preserves the initial high zoom and reaches the same city scale without backing out', () => {
  const radius = 340
  const city = { lat: 69, zoom: 13 }
  const finalScale = (256 * 2 ** city.zoom) / (2 * Math.PI * earthRadius * Math.cos(city.lat * radians))
  for (const zoom of [1.35, 4, 7]) {
    const height = descent(city, radius, zoom)
    const distance = 1 + (height(0) * zoom) / earthRadius
    near(distance, orbitDistance)
    near((radius * aperture * zoom) / Math.sqrt(distance ** 2 - 1), radius * zoom)

    // The approach multiplies both focal length and altitude by the lens zoom.
    // Their ratio is the centre scale in screen pixels per kilometre.
    const scale = (t) => (radius * aperture) / height(t)
    near(scale(0), (radius * aperture * zoom) / (earthRadius * (orbitDistance - 1)))
    for (let i = 1; i <= 40; i++) assert.ok(scale(i / 40) > scale((i - 1) / 40))
    near(scale(0.5), Math.sqrt(scale(0) * finalScale))
    near(scale(1), finalScale)
  }
})

test('Camera easing is monotone and holds still beyond both endpoints', () => {
  near(ease(-0.25), 0)
  near(ease(0), 0)
  near(ease(0.5), 0.5)
  near(ease(1), 1)
  near(ease(1.25), 1)
  for (let i = 1; i <= 100; i++) assert.ok(ease(i / 100) > ease((i - 1) / 100))
})

test('A continuous orbit moves between the global lens and the horizon on both screen sizes', () => {
  for (const [w, h, cx, cy, r] of [
    [1360, 816, 864, 408, 372],
    [390, 844, 195, 440, 180],
  ]) {
    const wide = orbitPose(0, w, h, cx, cy, r)
    near(wide.x, cx)
    near(wide.y, cy)
    near(wide.distance, orbitDistance)
    near(wide.focal, r * aperture)
    let prev,
      prevTide,
      passes = 0
    for (let i = 0; i < 3600; i++) {
      const t = i / 30
      const s = drift(t).proximity
      const pose = orbitPose(s, w, h, cx, cy, r, 1, t)
      const { x, y, distance, radius, focal, sun } = pose
      near(Math.hypot(...sun), 1)
      near(focal / Math.sqrt(distance ** 2 - 1), radius, 1e-7)
      if (s > 0.75) {
        const gap = Math.hypot(sun[0], sun[1]) / -sun[2] - radius / focal
        assert.ok(Math.abs(gap) < 0.02)
        assert.ok(y - radius > 0 && y - radius < h * 0.5)
      }
      if (prev) {
        if (prevTide < 0.9 && s >= 0.9) passes++
        assert.ok(Math.hypot(x - prev.x, y - prev.y) < 12)
        assert.ok(Math.hypot(...sun.map((v, j) => v - prev.sun[j])) < 0.035)
      }
      prev = pose
      prevTide = s
    }
    assert.ok(passes >= 3)
  }
})
test('Landing from a close pass begins at the rendered projection centre and altitude', () => {
  const r = 372
  const pose = orbitPose(1, 1360, 816, 864, 408, r)
  const flight = approach(
    { lon: 139, lat: 35, zoom: 13 },
    [90, 30],
    r,
    pose.focal / (aperture * r),
    false,
    pose,
  )
  const frame = flight.sample(flight.start, 1360, 816, 864, 408)
  near(frame.distance, pose.distance)
  near(frame.dx + 864, pose.x)
  near(frame.dy + 408, pose.y)
  near(frame.zoom * r * aperture, pose.focal)
})

test('Descent follows the short arc across the date line and meets the map at its padded centre', () => {
  const city = { lon: -177, lat: 38, zoom: 13 }
  for (const repeat of [false, true]) {
    const lens = approach(city, [176, 42], 330, 3, repeat)
    assert.ok(repeat ? lens.duration <= 1300 : lens.duration < 2400)
    const sample = (t) => lens.sample(lens.start + t * lens.duration, 1360, 816, 864, 408)
    near(sample(0).zoom, 3)
    assert.ok(Math.abs(sample(0.14).point[0]) > 176)
    near(sample(0.5).point[0], city.lon)
    const end = sample(1.01)
    near(end.point[1], city.lat)
    near(end.dx + 864, 1360 / 2 + 183)
    near(end.dy, 0)
    near(end.scale, 1)
    const mobile = lens.sample(lens.start + lens.duration + 1, 390, 844, 195, 440)
    near(mobile.dy + 440, 844 * 0.3)
    near(mobile.dx, 0)
  }
})
