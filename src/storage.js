import { toast } from './ui'
const key = 'roam.trips.v1'
export function readTrips() {
  try {
    return JSON.parse(localStorage.getItem(key) || '[]')
  } catch {
    return []
  }
}
export function saveTrips(trips) {
  try {
    localStorage.setItem(key, JSON.stringify(trips))
  } catch {
    toast('浏览器存储不可用，未能保存')
  }
}
export function persist(trip) {
  const others = readTrips().filter((t) => t.id !== trip.id)
  saveTrips([trip, ...others])
}
