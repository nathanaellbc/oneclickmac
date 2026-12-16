const GIB = 1024 ** 3

/** Bytes as Windows shows them: GiB, labelled "GB", one decimal. */
export function gbNum(bytes: number): number {
  return Math.round((bytes / GIB) * 10) / 10
}
export function gb(bytes: number): string {
  return `${gbNum(bytes).toFixed(1)} GB`
}

/** macOS 11-15 are Darwin 20-24; from macOS 26 on, Darwin is the macOS major minus one. */
export function darwinOf(version: string): number {
  const major = parseInt(version, 10)
  return major >= 26 ? major - 1 : major + 9
}
export function macosOf(darwin: number): string {
  return `macOS ${darwin >= 25 ? darwin + 1 : darwin - 9}`
}

/** Explorer-style: MB below 1 GB (MiB, whole), GB above. */
export function sizeText(bytes: number): string {
  return bytes < 1024 ** 3 ? `${Math.round(bytes / 1024 ** 2)} MB` : gb(bytes)
}
