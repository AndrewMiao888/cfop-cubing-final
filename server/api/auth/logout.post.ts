import { endUserSession } from '../../utils/user-auth'
import { validRequestOrigin } from '../../utils/cms'

export default defineEventHandler(event => {
  if (!validRequestOrigin(event)) throw createError({ statusCode: 403, statusMessage: 'Invalid request origin.' })
  endUserSession(event)
  setHeader(event, 'Cache-Control', 'no-store')
  return { authenticated: false }
})
