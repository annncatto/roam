import { toast } from './ui'
const key = 'roam.trips.v1'
// A full or disabled storage area must not leave the newest drive out of an
// export. Retain a session copy until a subsequent write succeeds.
let pending
export const storagePending = () => pending != null
export function readTrips() {
  if (pending) return pending
  try {
    const trips = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(trips) ? trips : []
  } catch {
    return []
  }
}
export function saveTrips(trips) {
  try {
    localStorage.setItem(key, JSON.stringify(trips))
    pending = null
    return true
  } catch {
    pending = trips
    toast('本机存储不可用，请在关闭前导出备份')
    return false
  }
}
export function persist(trip) {
  const others = readTrips().filter((t) => t.id !== trip.id)
  return saveTrips([trip, ...others])
}
