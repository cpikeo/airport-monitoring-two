import { migrateVehicles } from './vehicleMigration'
import { shallowRef } from 'vue'
import type { BadgeState } from './badgeRegistry'
import type { DirectoryState } from './directoryRegistry'
import type { TerminalState } from './terminalRegistry'
import type { VehicleState } from './vehicleRegistry'
import type { DepartmentState } from './departments'
import type { RoleState } from './systemRoles'
import type { HolidayState } from './holidayCalendar'
import type { PlanState } from './admissionPlans'
import { initialEmployees } from './personnel'

export const airportAccount = import.meta.env.VITE_DEMO_LOGIN_ACCOUNT || 'admin'
export const airportStorageKey = 'baoshan-airport-organization-v1:' + encodeURIComponent(airportAccount)
export interface AirportState {
  directory?: DirectoryState; badges?: BadgeState; terminals?: TerminalState; vehicles?: VehicleState
  departments?: DepartmentState; roles?: RoleState
  holidays?: HolidayState
  plans?: PlanState
}
export const airportState = shallowRef<AirportState>({})
let saved: string | null = null
export const newLocalId = () => crypto.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')

export function readAirport() {
  const raw = localStorage.getItem(airportStorageKey)
  if (raw !== saved) {
    const data = raw ? JSON.parse(raw) as AirportState : {}
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('本地管理数据格式无效。')
    if (migrateVehicles(data)) writeAirport(data)
    else {
      saved = raw
      airportState.value = data
    }
  }
  return airportState.value
}

export function writeAirport(next: AirportState) {
  const raw = JSON.stringify(next)
  localStorage.setItem(airportStorageKey, raw)
  saved = raw
  airportState.value = next
}

export function employeeRecords() {
  return airportState.value.directory?.employees ?? initialEmployees
}
