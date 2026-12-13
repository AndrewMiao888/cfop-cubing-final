export type RacePlayer = { id: string; displayName: string; score: number; times: number[] }
export type OnlineRace = {
  id: string
  status: 'waiting' | 'active' | 'complete' | 'cancelled'
  players: RacePlayer[]
  round: number
  scramble: string
  winnerId: string | null
  createdAt: string
  updatedAt: string
}

export type RaceResponse = { configured: boolean; race: OnlineRace | null }
