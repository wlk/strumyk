const TYPES = '(?:float|vec2|vec3|vec4|bool|int)'

/**
 * Functions of a shader as functions of the page, so that a test can put numbers into them. In both languages they look the same apart from the
 * types; a place in a plane is `{ x, y }`. Arithmetic with whole vectors does not work here.
 */
export const shaderFunctions = <T>(source: string, names: readonly (keyof T & string)[], uniforms: Readonly<Record<string, number>>): T => {
  const script = source
    .replace(/uniform[^;]*;/g, '')
    .replace(new RegExp(`\\b${TYPES}\\s+(\\w+)\\s*\\(([^)]*)\\)\\s*\\{`, 'g'), (_, name: string, values: string) => `function ${name}(${values.replace(new RegExp(`\\b${TYPES}\\s+`, 'g'), '')}) {`)
    .replace(new RegExp(`\\b${TYPES}\\s+(?=\\w+\\s*[=,;])`, 'g'), 'let ')
  const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))
  const known = {
    ...uniforms, clamp,
    pow: Math.pow, min: Math.min, max: Math.max, floor: Math.floor, sqrt: Math.sqrt, exp: Math.exp, abs: Math.abs,
    fract: (value: number) => value - Math.floor(value),
    mix: (a: number, b: number, t: number) => a + (b - a) * t,
    smoothstep: (from: number, to: number, value: number) => { const t = clamp((value - from) / (to - from), 0, 1); return t * t * (3 - 2 * t) },
  }
  return new Function(...Object.keys(known), `${script}\nreturn { ${names.join(', ')} }`)(...Object.values(known)) as T
}
