import { api } from '../api/endpoints'
import { useShellCourse } from '../app/shell-context'
import { useResource } from './useApi'

/** Dersin kendisi: ders kabuğundaysa kabuğun çektiği veri, dışındaysa kendi isteği. */
export function useCourse(courseId) {
  const shell = useShellCourse()
  const inShell = Boolean(shell)
  const own = useResource((signal) => (inShell ? Promise.resolve(null) : api.course(courseId, signal)), [courseId, inShell])
  if (!shell) return own
  // Başka dersin verisi (adres yeni değişti) gösterilmez.
  const data = shell.data?.id === courseId ? shell.data : null
  return { ...shell, data, loading: !data && !shell.error }
}
