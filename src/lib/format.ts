/** Indonesian decimal comma, one place for every size shown in the app. */
export function formatSize(bytes: number): string {
  const units: [number, string][] = [
    [1073741824, 'GB'],
    [1048576, 'MB'],
    [1024, 'KB'],
  ]
  const [d, u] = units.find(([n]) => bytes >= n) ?? [1, 'B']
  return `${(bytes / d).toFixed(1).replace('.', ',')} ${u}`
}
