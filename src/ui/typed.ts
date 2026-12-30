/** What people type as names are written here: without capitals and spaces around it, and with hyphens between the words. */
export const asName = (typed: string): string => typed.trim().toLowerCase().replace(/[\s_]+/g, '-')
