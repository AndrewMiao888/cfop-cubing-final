// @ts-ignore: The small MIT licensed cube model is plain JavaScript.
import model from '~/lib/cube-model.js'

export type FaceName = 'U' | 'R' | 'F' | 'D' | 'L' | 'B'
export type Facelets = Record<FaceName, string[]>
export type CasePreview = { U: string; F: string; R: string; B: string; L: string }

export type CubeState = { p: number[]; s: (string | null)[] }[]

export const cubeModel = model as {
  solved(): CubeState
  clone(state: CubeState): CubeState
  apply(state: CubeState, algorithm: string): CubeState
  invert(algorithm: string): string
  parse(algorithm: string): { face: string; times: number }[]
  normalize(state: CubeState): CubeState
  facelets(state: CubeState): Facelets
  caseState(algorithm: string): CubeState
  inspect(state: CubeState): { f2lIntact: boolean; oriented: boolean; permuted: boolean; solved: boolean }
  canonical(algorithm: string): string
  checkAlg(base: string, candidate: string, kind: string): { ok: boolean; setup?: string; finish?: string; moves?: number; reason?: string }
  scramble(length: number): string
}

export function isValidAlgorithm(input: string, basicOnly = false): boolean {
  if (typeof input !== 'string' || input.length > 2000) return false
  const cleaned = input.replace(/[’′]/g, "'").replace(/[()[\]]/g, ' ').trim()
  if (!cleaned) return false
  const token = basicOnly ? /^[URFDLB](?:[23]'?|')?$/ : /^[URFDLBMESxyzurfdlb](?:w)?(?:[23]'?|')?$/
  return cleaned.split(/\s+/).every(move => token.test(move))
}

export function previewForAlgorithm(algorithm: string): CasePreview {
  const faces = cubeModel.facelets(cubeModel.caseState(algorithm))
  return {
    U: faces.U.join(''),
    F: faces.F.slice(0, 3).join(''),
    R: faces.R.slice(0, 3).join(''),
    B: faces.B.slice(0, 3).join(''),
    L: faces.L.slice(0, 3).join('')
  }
}

export const stickerColors: Record<string, string> = {
  U: '#f8d45a', R: '#f5a35e', F: '#52b88c', D: '#f3f3ed', L: '#ed6b60', B: '#6486db'
}
