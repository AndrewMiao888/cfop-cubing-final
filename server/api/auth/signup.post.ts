import { normalizeDisplayName, normalizeEmail, registerUser, startUserSession, userAuthConfigured, validUserPassword } from '../../utils/user-auth'
import { validRequestOrigin } from '../../utils/cms'

export default defineEventHandler(async event => {
  if (!userAuthConfigured()) throw createError({ statusCode: 503, statusMessage: 'User accounts are not configured.' })
  if (!validRequestOrigin(event)) throw createError({ statusCode: 403, statusMessage: 'Invalid request origin.' })
  const body = await readBody(event)
  const email = normalizeEmail(body?.email)
  const displayName = normalizeDisplayName(body?.displayName)
  if (!email || !displayName || !validUserPassword(body?.password)) throw createError({ statusCode: 400, statusMessage: 'Enter a valid email, name and password of at least 10 characters.' })
  const user = await registerUser(email, displayName, body.password)
  startUserSession(event, user)
  setHeader(event, 'Cache-Control', 'no-store')
  return { configured: true, authenticated: true, user }
})
