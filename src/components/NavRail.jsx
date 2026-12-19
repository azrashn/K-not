import { useEffect, useState } from 'react'
import { House, BookOpen, ListChecks, ClipboardText, ChatCircleText, ChartLineUp, SignOut, Moon, Sun } from '@phosphor-icons/react'
import { useAuth } from '../app/auth'

export const NAV = [
  { id: 'home', label: 'Bugün', Icon: House },
  { id: 'courses', label: 'Dersler', Icon: BookOpen },
  { id: 'quiz', label: 'Quiz', Icon: ListChecks },
  { id: 'exam', label: 'Sınav', Icon: ClipboardText },
  { id: 'selfcheck', label: 'Kendin Anlat', Icon: ChatCircleText },
  { id: 'results', label: 'Sonuçlarım', Icon: ChartLineUp },
]

export function KnotMark({ size = 32 }) {
  // K harfi: gövde + iki kol, kolların buluştuğu yerde düğüm.
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <rect x="0.5" y="0.5" width="31" height="31" rx="8" fill="var(--color-ink)" />
      <path d="M11 8v16M11 16.5L21.5 8M11 16.5L21.5 24" stroke="var(--color-white)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="11" cy="16.5" r="3" fill="var(--color-ink)" stroke="var(--color-accent)" strokeWidth="1.6" />
    </svg>
  )
}

export function NavButton({ item, current, onSelect, vertical = true }) {
  const { Icon } = item
  return (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      aria-label={item.label}
      title={item.label}
      aria-current={current ? 'page' : undefined}
      data-tone={item.id}
      className={`nav-tab press group flex ${vertical ? 'w-[88px] flex-col items-center gap-1 py-2' : 'nav-tab-row w-full flex-row items-center gap-3 px-3 py-2.5'} rounded-xl ${
        current ? 'bg-ink text-white' : 'text-ink-3 hover:bg-white/70 hover:text-ink'
      }`}
    >
      <Icon size={vertical ? 22 : 20} weight={current ? 'fill' : 'regular'} aria-hidden />
      <span aria-hidden className={vertical ? 'whitespace-nowrap text-[11px] font-medium leading-none tracking-[-0.01em]' : 'text-[14px] font-medium'}>{item.label}</span>
    </button>
  )
}

// Gündüz / gece masası. Tercih tarayıcıda saklanır; ilk boyamadan önce index.html uygular.
export function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark')
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    try { localStorage.setItem('knot-theme', dark ? 'dark' : 'light') } catch { /* özel mod */ }
  }, [dark])
  const label = dark ? 'Gündüz masasına geç' : 'Gece masasına geç'
  return (
    <button type="button" onClick={() => { const root = document.documentElement; root.classList.add('theme-fade'); window.setTimeout(() => root.classList.remove('theme-fade'), 400); setDark((d) => !d) }} aria-label={label} title={label} className="press mb-2 grid size-9 place-items-center rounded-lg text-ink-3 hover:bg-white/70 hover:text-ink">
      {dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
    </button>
  )
}

export default function NavRail({ current, onSelect }) {
  return (
    <nav aria-label="Ana gezinme" className="flex w-[100px] shrink-0 flex-col items-center bg-rail py-4">
      <button type="button" onClick={() => onSelect('home')} aria-label="K-not Bugün" className="press mb-5 rounded-lg"><KnotMark /></button>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {NAV.map((item) => (
          <li key={item.id}><NavButton item={item} current={current === item.id} onSelect={onSelect} /></li>
        ))}
      </ul>
      <div className="mt-auto flex flex-col items-center">
        <ThemeToggle />
        <UserBadge />
      </div>
    </nav>
  )
}

export const initials = (name) => (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toLocaleUpperCase('tr')).join('')

// Profil + çıkış. Oturum istemci tarafında sonlanır (JWT durumsuz; sunucuda iptal yok).
export function UserBadge({ vertical = true }) {
  const { user, logout } = useAuth()
  if (!user) return null
  return (
    <div className={`mt-auto flex ${vertical ? 'flex-col' : 'flex-row'} items-center gap-2`}>
      <div className="grid size-9 place-items-center rounded-full bg-ink/[0.06] font-mono text-[12px] font-semibold text-ink" title={user.display_name} aria-label={`Profil: ${user.display_name}`}>
        {initials(user.display_name)}
      </div>
      <button type="button" onClick={logout} aria-label="Çıkış yap" title="Çıkış yap" className="press grid size-9 place-items-center rounded-lg text-ink-3 hover:bg-white/70 hover:text-ink">
        <SignOut size={18} aria-hidden />
      </button>
    </div>
  )
}
