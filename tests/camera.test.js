import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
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

test('Camera easing is monotone and holds still beyond both endpoints', () => {
  near(ease(-0.25), 0)
  near(ease(0), 0)
  near(ease(0.5), 0.5)
  near(ease(1), 1)
  near(ease(1.25), 1)
  for (let i = 1; i <= 100; i++) assert.ok(ease(i / 100) > ease((i - 1) / 100))
})
