import { authenticatedUser } from '../../utils/user-auth'
import { getRace, onlineRacesConfigured } from '../../utils/race'

export default defineEventHandler(async event => {
  const user = await authenticatedUser(event)
  if (!user) throw createError({ statusCode: 401, statusMessage: 'Sign in to race online.' })
  const id = getQuery(event).id
  if (typeof id !== 'string') throw createError({ statusCode: 400, statusMessage: 'Missing race.' })
  const race = await getRace(id)
  if (race && !race.players.some(item => item.id === user.id)) throw createError({ statusCode: 403, statusMessage: 'This is not your race.' })
  return { configured: onlineRacesConfigured(), race }
})
