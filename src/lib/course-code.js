// Sunucunun otomatik ürettiği ders kimliği (P-39b7bfc3-…) kullanıcıya gösterilmez.
export const visibleCode = (code) => (/^P-[0-9a-f]{8}-/.test(code || '') ? '' : code || '')
