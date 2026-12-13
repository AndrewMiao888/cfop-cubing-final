import { authenticatedUser } from '../../utils/user-auth'
import { leaveRace } from '../../utils/race'
import { validRequestOrigin } from '../../utils/cms'

export default defineEventHandler(async event => {
  if (!validRequestOrigin(event)) throw createError({ statusCode: 403, statusMessage: 'Invalid request origin.' })
  const user = await authenticatedUser(event)
  if (!user) throw createError({ statusCode: 401, statusMessage: 'Sign in to race online.' })
  const body = await readBody<{ id?: unknown }>(event)
  if (typeof body?.id !== 'string') throw createError({ statusCode: 400, statusMessage: 'Missing race.' })
  return { race: await leaveRace(body.id, user) }
})
