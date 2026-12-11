import { createContext, useContext } from 'react'

// Ders kabuğunun içindeki sayfalar kabuğun başlığını ve menü düğmesini yinelemez:
// h1'i kabuk taşır, sayfalar kendi başlıklarını h2 olarak çizer.
export const ShellContext = createContext(false)
export const useInShell = () => useContext(ShellContext)
export const useHeadingTag = () => (useInShell() ? 'h2' : 'h1')
