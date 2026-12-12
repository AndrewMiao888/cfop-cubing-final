import { normalizeEmail, startUserSession, userAuthConfigured, validUserPassword, verifyUser } from '../../utils/user-auth'
import { validRequestOrigin } from '../../utils/cms'

export default defineEventHandler(async event => {
  if (!userAuthConfigured()) throw createError({ statusCode: 503, statusMessage: 'User accounts are not configured.' })
  if (!validRequestOrigin(event)) throw createError({ statusCode: 403, statusMessage: 'Invalid request origin.' })
  const body = await readBody(event)
  const email = normalizeEmail(body?.email)
  const password = body?.password
  if (!email || !validUserPassword(password)) throw createError({ statusCode: 401, statusMessage: 'Invalid email or password.' })
  const user = await verifyUser(email, password)
  if (!user) throw createError({ statusCode: 401, statusMessage: 'Invalid email or password.' })
  startUserSession(event, user)
  setHeader(event, 'Cache-Control', 'no-store')
  return { configured: true, authenticated: true, user }
})
