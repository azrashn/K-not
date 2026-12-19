import { createContext, useContext } from 'react'

// Ders kabuğunun içindeki sayfalar kabuğun başlığını ve menü düğmesini yinelemez:
// h1'i kabuk taşır, sayfalar kendi başlıklarını h2 olarak çizer.
// Değer: kabuğun ders kaynağı ({ data, error, loading, reload }); kabuk dışında null. Sekmeler dersi
// yeniden istemeden buradan okur.
export const ShellContext = createContext(null)
export const useShellCourse = () => useContext(ShellContext)
export const useInShell = () => Boolean(useContext(ShellContext))
export const useHeadingTag = () => (useInShell() ? 'h2' : 'h1')
