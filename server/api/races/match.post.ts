import { authenticatedUser } from '../../utils/user-auth'
import { matchRace, onlineRacesConfigured } from '../../utils/race'
import { validRequestOrigin } from '../../utils/cms'

export default defineEventHandler(async event => {
  if (!validRequestOrigin(event)) throw createError({ statusCode: 403, statusMessage: 'Invalid request origin.' })
  const user = await authenticatedUser(event)
  if (!user) throw createError({ statusCode: 401, statusMessage: 'Sign in to race online.' })
  return { configured: onlineRacesConfigured(), race: await matchRace(user) }
})
