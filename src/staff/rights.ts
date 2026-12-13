import { backendOn } from '../backend'
import { useRemote } from './remote'
import { roleCan, useStaff } from './store'
import type { Right } from './store'

/** May the signed-in staff member do this in the branch on screen? A manager (and the demo, with no sign-in) always;
 *  a barista or a supervisor what the branch's manager switched on for the role (Tools, Roles). The database keeps the
 *  same limits, so this only decides what is shown. */
export function useCan(): (r: Right) => boolean {
  const remote = useRemote()
  const data = useStaff()
  const role = backendOn && remote.staff && remote.staff.role !== 'manager' ? remote.staff.role : null
  return (r) => !role || roleCan(data.branch, role, r)
}
